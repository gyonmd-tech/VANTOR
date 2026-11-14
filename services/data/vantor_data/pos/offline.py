"""`seed-pos --offline`: one drawer session per store recorded as an offline register would (M7b).

The generator does what a register without internet does (ADR-028): it takes the offline pack,
opens the cashier's and the approver's signing keys with their PINs (argon2id + AES-GCM, same as
the browser), numbers receipts from the terminal's block and sends the signed events to
`/pos/sync`. One receipt carries a deliberately different price, so "Perlu dicek" has an example.
"""

from __future__ import annotations

import base64
import functools
import hashlib
import hmac
import json
import random
import uuid
from datetime import UTC, datetime

import httpx
from argon2.low_level import Type, hash_secret_raw
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from vantor_data.sim import clock as sim_clock


def open_key(user: dict, pin: str) -> bytes:
    """The user's signing key from the pack, opened with their PIN (ADR-028 §7)."""
    p = user["pin"]
    out = hash_secret_raw(
        secret=pin.encode(),
        salt=base64.b64decode(p["salt"]),
        time_cost=p["t"],
        memory_cost=p["m"],
        parallelism=p["p"],
        hash_len=p["hashLength"],
        type=Type.ID,
        version=19,
    )
    return AESGCM(out).decrypt(base64.b64decode(p["iv"]), base64.b64decode(p["sealed"]), None)


def sign(key: bytes, text: str) -> str:
    return hmac.new(key, text.encode(), hashlib.sha256).hexdigest()


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def envelope(
    key: bytes, actor_id: str, pack_id: str, event: dict, approval: dict | None = None
) -> dict:
    payload = json.dumps(event, separators=(",", ":"))
    at = now_iso()
    return {
        "payload": payload,
        "actorId": actor_id,
        "occurredAt": at,
        "packId": pack_id,
        "signature": sign(key, f"{payload}|{actor_id}|{at}|{pack_id}"),
        "approval": approval,
    }


def _signed(key: bytes, actor_id: str, pack_id: str, event: dict, ap: dict | None = None) -> dict:
    return envelope(key, actor_id, pack_id, event, ap)


def approval(key: bytes, approver_id: str, client_id: str, kind: str, value: str | None) -> dict:
    return {
        "approverId": approver_id,
        "kind": kind,
        "value": value,
        "signature": sign(key, f"{client_id}|{kind}|{value or ''}"),
    }


class OfflineTerminal:
    """A device: token headers only (no cookie), like a register that restarted offline."""

    def __init__(self, api: str, terminal_id: str, token: str) -> None:
        self.http = sim_clock.attach(httpx.Client(base_url=api, timeout=120))
        self.h = {"x-pos-terminal": terminal_id, "x-pos-device": token}

    def pack(self) -> dict:
        r = self.http.get("/api/v1/pos/offline-pack", headers=self.h)
        r.raise_for_status()
        return r.json()

    def sync(self, events: list[dict]) -> list[dict]:
        r = self.http.post(
            "/api/v1/pos/sync", json={"events": events, "queued": len(events)}, headers=self.h
        )
        if r.status_code >= 400:
            raise RuntimeError(f"/pos/sync {r.status_code}: {r.text[:600]}")
        return r.json()["results"]


def run_offline_store(seeder, store: dict, rng: random.Random, baskets: int = 6) -> dict:  # noqa: ANN001
    from vantor_data.pos.load import Register, count_of  # local: avoid an import cycle
    from vantor_data.purchasing.load import Client

    code = store["code"]
    cashier = Client(seeder.api, f"kasir.{code.split('-')[-1].lower()}", seeder.pw)
    pin = "".join(rng.choice("0123456789") for _ in range(6))
    while len(set(pin)) < 3:
        pin = "".join(rng.choice("0123456789") for _ in range(6))
    cashier.post(
        "/me/pin", {"currentPassword": seeder.pw, "pin": pin, "pinConfirm": pin}, method="PUT"
    )
    seeder.close_leftovers(store["id"])
    terms = [t for t in seeder.admin.get("/store/terminals", branchId=store["id"]) if t["isActive"]]
    for t in sorted(terms, key=lambda x: (not x["code"].startswith(code), x["code"])):
        act = seeder.admin.post(f"/store/terminals/{t['id']}/activation", {})
        dev = cashier.post(
            "/pos/activate", {"terminalCode": t["code"], "activationCode": act["activationCode"]}
        )
        term = OfflineTerminal(seeder.api, dev["terminalId"], dev["token"])
        reg = Register(cashier, dev["terminalId"], dev["token"])
        pack = term.pack()
        me = next(u for u in pack["users"] if u["username"] == cashier.username)
        head = next(u for u in pack["users"] if u["username"] == seeder.admin_user)
        k_me, k_head = open_key(me, pin), open_key(head, seeder.pin)
        env = functools.partial(_signed, k_me, me["id"], pack["id"])
        day_id = (
            pack["day"]["id"]
            if pack["day"] and pack["day"]["businessDate"] == seeder.today
            else None
        )
        events = []
        if not day_id:
            day_id = str(uuid.uuid4())
            events.append(
                env({"type": "DAY_OPEN", "clientId": day_id, "businessDate": seeder.today})
            )
        session_id = str(uuid.uuid4())
        float_count = {"100000": 3, "50000": 2}
        events.append(
            env(
                {
                    "type": "SESSION_OPEN",
                    "clientId": session_id,
                    "dayId": day_id,
                    "count": float_count,
                }
            )
        )
        res = term.sync(events)
        if any(r["status"] != "OK" for r in res):
            print(f"  {t['code']}: {res[0].get('message')} — terminal berikutnya")
            continue
        return _sell(
            seeder,
            store,
            t,
            term,
            reg,
            pack,
            me,
            head,
            k_head,
            env,
            session_id,
            day_id,
            rng,
            baskets,
            count_of,
        )
    print(f"{code}: tidak ada terminal yang bisa dibuka offline hari ini — dilewati")
    return {}


def _sell(
    seeder,
    store,
    t,
    term,
    reg,
    pack,
    me,
    head,
    k_head,
    env,
    session_id,
    day_id,
    rng,
    baskets,
    count_of,
):  # noqa: ANN001, PLR0913
    prices = pack["snapshot"]["prices"]
    products = [p for p in pack["products"] if f"{p['id']}|{p['baseUom']}" in prices]
    rng.shuffle(products)
    providers = {p["method"]: p["id"] for p in pack["providers"]}
    active = next(r for r in pack["ranges"] if r["status"] == "ACTIVE")
    n = active["startNo"]
    cash = 300000 + 100000
    events, issues = [], 0
    for i in range(baskets):
        lines = [
            {
                "productId": p["id"],
                "uomCode": p["baseUom"],
                "qty": str(rng.choice([1, 1, 2, 3])),
                "discPct": "8" if i == 1 and j == 0 else "0",
            }
            for j, p in enumerate(products[i * 2 : i * 2 + rng.choice([1, 2])])
        ]
        code_, pv = reg.post("/pos/sales/preview", {"customerId": None, "lines": lines})
        if code_ != 200:
            continue
        priced = [
            {
                "id": str(uuid.uuid4()),
                "productId": x["productId"],
                "uomCode": x["uomCode"],
                "qty": x["qty"],
                "discPct": x["discPct"],
                "listPrice": x["listPrice"],
                "promoPct": x["promoPct"],
                "netPrice": x["netPrice"],
                "amount": x["amount"],
                "isBonus": x["isBonus"],
                "promotionId": None,
            }
            for x in pv["lines"]
        ]
        total = pv["total"]
        if i == 2:
            # The register showed an old shelf price: kept as-is and reported (POS-R17).
            priced[0]["amount"] = f"{max(0.0, float(priced[0]['amount']) - 1000):.2f}"
            total = f"{max(0.0, float(total) - 1000):.2f}"
        doc_no = f"{active['prefix']}-{n:06d}"
        n += 1
        client_id = str(uuid.uuid4())
        if i % 3 == 1 and "QRIS" in providers:
            pay = [
                {
                    "method": "QRIS",
                    "providerId": providers["QRIS"],
                    "reference": f"RRN{rng.randrange(10**8):08d}",
                    "amount": total,
                }
            ]
        else:
            tendered = -(-int(float(total)) // 1000) * 1000
            pay = [
                {
                    "method": "CASH",
                    "providerId": None,
                    "reference": None,
                    "amount": f"{tendered:.2f}",
                }
            ]
            cash += float(total)
        ap = approval(k_head, head["id"], client_id, "DISCOUNT", "8%") if i == 1 else None
        events.append(
            env(
                {
                    "type": "SALE",
                    "clientId": client_id,
                    "sessionId": session_id,
                    "docNo": doc_no,
                    "lines": lines,
                    "priced": priced,
                    "payments": pay,
                    "total": total,
                },
                ap,
            )
        )
    counted = int(cash) - int(cash) % 100
    events.append(
        env(
            {
                "type": "SESSION_CLOSE",
                "clientId": str(uuid.uuid4()),
                "sessionId": session_id,
                "count": count_of(counted),
                "note": "Sesi offline (seed-pos)",
            }
        )
    )
    events.append(env({"type": "DAY_CLOSE", "clientId": str(uuid.uuid4()), "dayId": day_id}))
    res = term.sync(events)
    issues = sum(len(r["issues"]) for r in res)
    bad = [r for r in res if r["status"] not in ("OK", "DUPLICATE")]
    print(
        f"{store['code']} (offline, {t['code']}): {len(events) - 2} struk"
        f" · {len(res) - len(bad)}/{len(res)} diterima · {issues} perlu dicek"
    )
    for r in bad:
        print(f"  ! {r['status']}: {r['message']}")
    return {"counted": counted}
