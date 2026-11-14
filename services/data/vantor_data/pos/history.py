"""`seed-pos --days N`: past business days per store via the signed offline sync (M7c C13).

A register that was offline for a while sends its queue later: days, sessions and receipts with
their past business dates. Each day carries what the control report looks at (spec m7c C12):
voids inside receipts, cancelled carts, weighed lines (scale, label or typed by hand) and drawer
events. The first store's cashier is the "suspicious" one: many voids and hand-typed weights on
a few days, so Toko › Laporan toko › Kontrol kasir has flagged rows to show. Returns without a
receipt are online-only (POS-R27); the regular `seed-pos` run adds one for today.
"""

from __future__ import annotations

import functools
import json
import random
import uuid
from datetime import UTC, date, datetime, timedelta

from vantor_data.pos.offline import OfflineTerminal, open_key, sign


def jakarta_at(day: str, minutes: int) -> str:
    """ISO timestamp (UTC) for `day` 08:00 WIB + minutes."""
    d = date.fromisoformat(day)
    t = datetime(d.year, d.month, d.day, 1, 0, tzinfo=UTC) + timedelta(minutes=minutes)
    return t.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def envelope_at(
    key: bytes, actor_id: str, pack_id: str, at: str, event: dict, ap: dict | None = None
) -> dict:
    payload = json.dumps(event, separators=(",", ":"))
    return {
        "payload": payload,
        "actorId": actor_id,
        "occurredAt": at,
        "packId": pack_id,
        "signature": sign(key, f"{payload}|{actor_id}|{at}|{pack_id}"),
        "approval": ap,
    }


def plan_history(today: str, days: int) -> list[str]:
    """Business dates from `days` ago up to yesterday, oldest first."""
    t = date.fromisoformat(today)
    return [(t - timedelta(days=k)).isoformat() for k in range(days, 0, -1)]


def void(kind: str, product: dict | None, qty: str, amount: float, at: str, lines: int = 1) -> dict:
    return {
        "clientId": str(uuid.uuid4()),
        "kind": kind,
        "productId": product["id"] if product else None,
        "uomCode": product["baseUom"] if product else None,
        "qty": qty,
        "amount": f"{amount:.2f}",
        "lines": lines,
        "occurredAt": at,
    }


class Numbers:
    """Receipt numbers from the terminal's blocks (ACTIVE first, then NEXT)."""

    def __init__(self, ranges: list[dict]) -> None:
        self.blocks = sorted(ranges, key=lambda r: r["status"] != "ACTIVE")
        self.i, self.n = 0, self.blocks[0]["startNo"]

    def next(self) -> str | None:
        while self.i < len(self.blocks) and self.n > self.blocks[self.i]["endNo"]:
            self.i += 1
            if self.i < len(self.blocks):
                self.n = self.blocks[self.i]["startNo"]
        if self.i >= len(self.blocks):
            return None
        b = self.blocks[self.i]
        no = f"{b['prefix']}-{self.n:06d}"
        self.n += 1
        return no


def run_history(
    seeder, store: dict, rng: random.Random, days: int, suspicious: bool, baskets: int = 8
) -> None:  # noqa: ANN001, C901, PLR0912, PLR0915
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
    # Like the other seed-pos modes: sessions left open would clash with the past ones (POS-R01).
    seeder.close_leftovers(store["id"])
    # Days that already have cashier activity (an earlier run) are left alone.
    dates = plan_history(seeder.today, days)
    busy = {
        r["date"]
        for r in seeder.admin.get(
            "/store/control", branchId=store["id"], **{"from": dates[0], "to": dates[-1]}
        )
    }
    todo = [d for d in dates if d not in busy]
    if not todo:
        print(f"{code}: riwayat {days} hari sudah ada — dilewati")
        return
    terms = [t for t in seeder.admin.get("/store/terminals", branchId=store["id"]) if t["isActive"]]
    for t in sorted(terms, key=lambda x: (not x["code"].startswith(code), x["code"])):
        act = seeder.admin.post(f"/store/terminals/{t['id']}/activation", {})
        dev = cashier.post(
            "/pos/activate", {"terminalCode": t["code"], "activationCode": act["activationCode"]}
        )
        term = OfflineTerminal(seeder.api, dev["terminalId"], dev["token"])
        pack = term.pack()
        if pack["day"]:
            continue  # a day is open on this register: past days cannot be opened before it closes
        reg = Register(cashier, dev["terminalId"], dev["token"])
        me = next(u for u in pack["users"] if u["username"] == cashier.username)
        head = next(u for u in pack["users"] if u["username"] == seeder.admin_user)
        k_me = open_key(me, pin)
        open_key(
            head, seeder.pin
        )  # the store head's key opens: the pack carries their PIN material
        env = functools.partial(envelope_at, k_me, me["id"], pack["id"])
        prices = pack["snapshot"]["prices"]
        products = [p for p in pack["products"] if f"{p['id']}|{p['baseUom']}" in prices]
        weighed = [p for p in products if p.get("soldByWeight")]
        plain = [p for p in products if not p.get("soldByWeight")]
        providers = {p["method"]: p["id"] for p in pack["providers"]}
        nums = Numbers(pack["ranges"])
        bad_days = rng.sample(todo, k=min(3, len(todo))) if suspicious else []
        totals = {
            "days": 0,
            "sales": 0,
            "voids": 0,
            "carts": 0,
            "weighed": 0,
            "issues": 0,
            "failed": 0,
        }
        for day in todo:
            heavy = day in bad_days
            minute = 0

            def at() -> str:
                nonlocal minute
                minute += rng.randint(4, 18)
                return jakarta_at(day, minute)  # noqa: B023

            day_id, session_id = str(uuid.uuid4()), str(uuid.uuid4())
            events = [
                env(at(), {"type": "DAY_OPEN", "clientId": day_id, "businessDate": day}),
                env(
                    at(),
                    {
                        "type": "SESSION_OPEN",
                        "clientId": session_id,
                        "dayId": day_id,
                        "count": {"100000": 3, "50000": 2},
                    },
                ),
            ]
            cash = 400000.0
            for i in range(baskets + rng.randint(-2, 3)):
                picks = rng.sample(plain, k=min(len(plain), rng.choice([1, 2, 3])))
                lines = [
                    {
                        "productId": p["id"],
                        "uomCode": p["baseUom"],
                        "qty": str(rng.choice([1, 1, 2, 3])),
                        "discPct": "0",
                        "weightSource": None,
                    }
                    for p in picks
                ]
                if weighed and rng.random() < (0.6 if heavy else 0.3):
                    w = rng.choice(weighed)
                    src = (
                        "MANUAL"
                        if heavy or rng.random() < 0.15
                        else rng.choice(["SCALE", "BARCODE"])
                    )
                    lines.append(
                        {
                            "productId": w["id"],
                            "uomCode": w["baseUom"],
                            "qty": f"{rng.uniform(0.2, 2.5):.3f}",
                            "discPct": "0",
                            "weightSource": src,
                        }
                    )
                code_, pv = reg.post(
                    "/pos/sales/preview",
                    {
                        "customerId": None,
                        "lines": [
                            {k: v for k, v in ln.items() if k != "weightSource"} for ln in lines
                        ],
                    },
                )
                if code_ != 200:
                    continue
                voids = []
                n_voids = rng.choice([2, 3, 4]) if heavy else (1 if rng.random() < 0.15 else 0)
                for _ in range(n_voids):
                    p = rng.choice(plain)
                    voids.append(
                        void(
                            rng.choice(["LINE", "QTY"]),
                            p,
                            "1",
                            float(prices[f"{p['id']}|{p['baseUom']}"]),
                            at(),
                        )
                    )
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
                doc_no = nums.next()
                if not doc_no:
                    break
                total = pv["total"]
                if i % 4 == 1 and "QRIS" in providers:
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
                t_sale = at()
                events.append(
                    env(
                        t_sale,
                        {
                            "type": "SALE",
                            "clientId": str(uuid.uuid4()),
                            "sessionId": session_id,
                            "docNo": doc_no,
                            "lines": lines,
                            "priced": priced,
                            "payments": pay,
                            "total": total,
                            "voids": voids,
                        },
                    )
                )
                if pay[0]["method"] == "CASH":
                    events.append(
                        env(
                            t_sale,
                            {
                                "type": "DRAWER",
                                "clientId": str(uuid.uuid4()),
                                "sessionId": session_id,
                                "drawer": {"reason": "SALE", "ref": doc_no, "occurredAt": t_sale},
                            },
                        )
                    )
                totals["sales"] += 1
                totals["voids"] += len(voids)
                totals["weighed"] += sum(1 for ln in lines if ln["weightSource"] == "MANUAL")
                # A shopper walks away now and then: the whole cart is cancelled (POS-R28).
                if rng.random() < (0.35 if heavy else 0.08):
                    p = rng.choice(plain)
                    price = float(prices[f"{p['id']}|{p['baseUom']}"])
                    t_c = at()
                    events.append(
                        env(
                            t_c,
                            {
                                "type": "VOID",
                                "clientId": str(uuid.uuid4()),
                                "sessionId": session_id,
                                "voids": [
                                    void("LINE", p, "1", price, t_c),
                                    void("CART", None, "0", price * 1.11, t_c, 2),
                                ],
                            },
                        )
                    )
                    totals["carts"] += 1
                    totals["voids"] += 1
            counted = (
                int(cash) - int(cash) % 100 - (rng.choice([0, 0, 500, 2000]) if not heavy else 5000)
            )
            events.append(
                env(
                    at(),
                    {
                        "type": "SESSION_CLOSE",
                        "clientId": str(uuid.uuid4()),
                        "sessionId": session_id,
                        "count": count_of(counted),
                        "note": "Riwayat offline (seed-pos --days)",
                    },
                )
            )
            events.append(
                env(at(), {"type": "DAY_CLOSE", "clientId": str(uuid.uuid4()), "dayId": day_id})
            )
            res = term.sync(events)
            bad = [r for r in res if r["status"] not in ("OK", "DUPLICATE")]
            totals["issues"] += sum(len(r["issues"]) for r in res)
            totals["failed"] += len(bad)
            totals["days"] += 1
            for r in bad[:3]:
                print(f"  ! {day} {r['status']}: {r.get('message')}")
            if bad:
                break
        print(
            f"{code} ({t['code']}): {totals['days']} hari · {totals['sales']} struk"
            f" · {totals['voids']} void"
            f" · {totals['carts']} batal keranjang · {totals['weighed']} berat manual"
            f" · {totals['issues']} perlu dicek{' · kasir ditandai' if suspicious else ''}"
        )
        return
    print(f"{code}: tidak ada terminal tanpa hari terbuka — riwayat dilewati")
