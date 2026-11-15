"""Cashier actor (spec m8 D2/D3): every store sells every open day through the signed offline sync.

Receipts are priced by the Node pricing companion (the same `@vantor/pos-core` the register runs),
so the server never sees a price difference. Traffic follows `calendar.retail_factor` (weekends,
Ramadan & Lebaran, payday) and the busy hours 10–12 and 17–19; products follow a Pareto curve so
the ABC analysis means something. The offline pack is fetched per day with the simulated date, so
prices and promotions are those valid that day.
"""

from __future__ import annotations

import functools
import random
from concurrent.futures import ThreadPoolExecutor
from datetime import date

from vantor_data.pos.history import Numbers, envelope_at, jakarta_at
from vantor_data.pos.load import count_of
from vantor_data.pos.offline import OfflineTerminal, open_key
from vantor_data.purchasing.load import Client
from vantor_data.sim import calendar
from vantor_data.sim.clock import client_id
from vantor_data.sim.pricer import Pricer

BASE_RECEIPTS = (
    250  # an ordinary weekday per store at scale 1 (≈ 270k receipts / year for 3 stores)
)
HOUR_WEIGHTS = {
    8: 3,
    9: 5,
    10: 9,
    11: 10,
    12: 8,
    13: 5,
    14: 4,
    15: 5,
    16: 6,
    17: 9,
    18: 10,
    19: 9,
    20: 5,
    21: 2,
}
PAY_MIX = [("CASH", 58), ("QRIS", 27), ("DEBIT", 11), ("EWALLET", 4)]
BATCH = 50  # the API takes at most 50 events per sync call


class StoreRegister:
    def __init__(self, ctx, store: dict, admin: Client, pricer: Pricer, seed: int) -> None:  # noqa: ANN001
        self.ctx, self.store, self.pricer = ctx, store, pricer
        suffix = store["code"].split("-")[-1].lower()
        self.cashier = Client(ctx.api, f"kasir.{suffix}", ctx.demo_pw)
        rng = random.Random(f"pin:{seed}:{store['code']}")
        self.pin = "".join(rng.choice("0123456789") for _ in range(6))
        while len(set(self.pin)) < 3:
            self.pin = "".join(rng.choice("0123456789") for _ in range(6))
        self.cashier.post(
            "/me/pin",
            {"currentPassword": ctx.demo_pw, "pin": self.pin, "pinConfirm": self.pin},
            method="PUT",
        )
        terms = sorted(
            (t for t in admin.get("/store/terminals", branchId=store["id"]) if t["isActive"]),
            key=lambda t: t["code"],
        )
        t = terms[0]
        act = admin.post(f"/store/terminals/{t['id']}/activation", {})
        dev = self.cashier.post(
            "/pos/activate", {"terminalCode": t["code"], "activationCode": act["activationCode"]}
        )
        self.term = OfflineTerminal(ctx.api, dev["terminalId"], dev["token"])
        # The cashier's session rides along so the pack is built at the simulated date (ADR-030).
        self.term.http.cookies = self.cashier.http.cookies
        self.code = t["code"]
        self.rank_seed = seed
        self.admin = admin

    def recover(self) -> int:
        """A run stopped mid-day (API down) leaves this store's drawer session open, and every
        later day is then refused. Close it the way a store manager would, at its own business
        date, so its stock journal posts and the next day can open. Returns sessions closed."""
        rows = self.admin.get(
            "/store/sessions", branchId=self.store["id"], status="OPEN", pageSize=50
        )["data"]
        if not rows:
            return 0
        mgr = Client(self.ctx.api, "manajer.ops", self.ctx.demo_pw)
        for s in rows:
            cash = int(float(s.get("expectedCash") or 0))
            r = mgr.http.post(
                f"/api/v1/store/sessions/{s['id']}/close",
                json={
                    "count": count_of(cash - cash % 100),
                    "note": "Simulasi: sesi tertinggal setelah run berhenti, ditutup saat lanjut",
                },
                headers={"x-csrf-token": mgr.csrf, "x-sim-date": s["businessDate"][:10]},
            )
            if r.status_code >= 400:
                raise RuntimeError(f"{self.code}: sesi {s['docNo']} gagal ditutup: {r.text[:200]}")
            day = s["businessDate"][:10]
            print(f"  ~ {self.code}: sesi {s['docNo']} ({day}) ditutup saat lanjut")
        return len(rows)

    def day(self, d: date, rng: random.Random) -> dict[str, int]:
        # A resumed run: the server already has this store's day — never build it a second time.
        if self.admin.get(
            "/store/control",
            branchId=self.store["id"],
            **{"from": d.isoformat(), "to": d.isoformat()},
        ):
            return {"lewati": 1}
        pack = self.term.pack()
        if pack["day"] and pack["day"]["businessDate"] >= d.isoformat():
            return {"lewati": 1}  # already done (resumed run)
        me = next(u for u in pack["users"] if u["username"] == self.cashier.username)
        key = open_key(me, self.pin)
        env = functools.partial(envelope_at, key, me["id"], pack["id"])
        pkey = self.pricer.context(pack)
        prices = pack["snapshot"]["prices"]
        products = sorted(
            (
                p
                for p in pack["products"]
                if f"{p['id']}|{p['baseUom']}" in prices and not p.get("soldByWeight")
            ),
            key=lambda p: p["code"],
        )
        # Pareto: a stable popularity rank per store (20% of SKUs ≈ 80% of turnover).
        # Everyday items sell most: rank by price with per-store noise, cheap first.
        noise = random.Random(f"rank:{self.rank_seed}:{self.store['code']}")
        order = sorted(
            products,
            key=lambda p: float(prices[p["id"] + "|" + p["baseUom"]]) * noise.uniform(0.3, 3),
        )
        weights = [1 / (i + 1) ** 1.05 for i in range(len(order))]
        providers = {p["method"]: p["id"] for p in pack["providers"]}
        nums = Numbers(pack["ranges"])
        n = max(
            1,
            round(
                BASE_RECEIPTS
                * self.ctx.profile.scale
                * calendar.retail_factor(d, self.ctx.start)
                * rng.uniform(0.9, 1.1)
            ),
        )
        hours = [h for h, w in HOUR_WEIGHTS.items() for _ in range(w)]
        times = sorted(rng.choice(hours) * 60 + rng.randrange(60) - 8 * 60 for _ in range(n))

        day_id = client_id("day", self.code, d)
        session_id = client_id("session", self.code, d)
        events = []
        if pack["day"]:  # yesterday's day still open after a stopped run: close it first
            events.append(
                env(
                    jakarta_at(d.isoformat(), 0),
                    {
                        "type": "DAY_CLOSE",
                        "clientId": client_id("dayclose", self.code, pack["day"]["id"]),
                        "dayId": pack["day"]["id"],
                    },
                )
            )
        events.append(
            env(
                jakarta_at(d.isoformat(), 0),
                {"type": "DAY_OPEN", "clientId": day_id, "businessDate": d.isoformat()},
            )
        )
        events.append(
            env(
                jakarta_at(d.isoformat(), 1),
                {
                    "type": "SESSION_OPEN",
                    "clientId": session_id,
                    "dayId": day_id,
                    "count": {"100000": 3, "50000": 4},
                },
            )
        )
        cash, stats = 500000.0, {"struk": 0, "void": 0}
        for i, minute in enumerate(times):
            picks = rng.choices(order, weights=weights, k=rng.choice([1, 1, 1, 2, 2, 3, 4]))
            seen, lines = set(), []
            for p in picks:
                if p["id"] in seen:
                    continue
                seen.add(p["id"])
                lines.append(
                    {
                        "productId": p["id"],
                        "uomCode": p["baseUom"],
                        "qty": str(rng.choice([1, 1, 1, 1, 2, 3])),
                        "discPct": "0",
                    }
                )
            try:
                priced = self.pricer.price(pkey, lines)
            except Exception:  # noqa: BLE001 — a product without a price that day: skip the basket
                continue
            doc_no = nums.next()
            if not doc_no:
                break
            total = priced["total"]
            method = rng.choices([m for m, _ in PAY_MIX], weights=[w for _, w in PAY_MIX])[0]
            if method != "CASH" and method in providers:
                pay = [
                    {
                        "method": method,
                        "providerId": providers[method],
                        "reference": f"{method[:2]}{rng.randrange(10**8):08d}",
                        "amount": total,
                    }
                ]
            else:
                tendered = -(-int(float(total)) // 1000) * 1000 + rng.choice(
                    [0, 0, 0, 5000, 10000, 50000]
                ) * (float(total) > 20000)
                pay = [
                    {
                        "method": "CASH",
                        "providerId": None,
                        "reference": None,
                        "amount": f"{tendered:.2f}",
                    }
                ]
                cash += float(total)
            at = jakarta_at(d.isoformat(), max(2, minute))
            voids = []
            if rng.random() < 0.06:
                p = rng.choice(order)
                voids.append(
                    {
                        "clientId": client_id("void", self.code, d, i),
                        "kind": "LINE",
                        "productId": p["id"],
                        "uomCode": p["baseUom"],
                        "qty": "1",
                        "amount": f"{float(prices[p['id'] + '|' + p['baseUom']]):.2f}",
                        "lines": 1,
                        "occurredAt": at,
                    }
                )
            ev_lines = [{**ln, "weightSource": None} for ln in lines]
            pr = [
                {
                    k: x[k]
                    for k in (
                        "productId",
                        "uomCode",
                        "qty",
                        "discPct",
                        "listPrice",
                        "promoPct",
                        "netPrice",
                        "amount",
                        "isBonus",
                        "promotionId",
                    )
                }
                | {"id": client_id("line", doc_no, x["key"])}
                for x in priced["priced"]
            ]
            events.append(
                env(
                    at,
                    {
                        "type": "SALE",
                        "clientId": client_id("sale", doc_no),
                        "sessionId": session_id,
                        "docNo": doc_no,
                        "lines": ev_lines,
                        "priced": pr,
                        "payments": pay,
                        "total": total,
                        "voids": voids,
                    },
                )
            )
            stats["struk"] += 1
            stats["void"] += len(voids)
        variance = rng.choice([0, 0, 0, 0, -500, -1000, 500, -2000])
        counted = int(cash) - int(cash) % 100 + variance
        events.append(
            env(
                jakarta_at(d.isoformat(), 13 * 60 + 30),
                {
                    "type": "SESSION_CLOSE",
                    "clientId": client_id("sclose", self.code, d),
                    "sessionId": session_id,
                    "count": count_of(counted),
                    "note": "Selisih kecil" if variance else None,
                },
            )
        )
        events.append(
            env(
                jakarta_at(d.isoformat(), 13 * 60 + 40),
                {
                    "type": "DAY_CLOSE",
                    "clientId": client_id("dclose", self.code, d),
                    "dayId": day_id,
                },
            )
        )
        bad = 0
        for k in range(0, len(events), BATCH):
            res = self.term.sync(events[k : k + BATCH])
            bad += sum(1 for r in res if r["status"] not in ("OK", "DUPLICATE"))
            for r in res:
                if r["status"] not in ("OK", "DUPLICATE"):
                    print(f"  ! {self.code} {d}: {r['status']} {r.get('message')}")
                    break
        if bad:
            stats["gagal"] = bad
        return stats


class Cashiers:
    """All stores sell in parallel (one pricing process per store: its pipe is not shared)."""

    def __init__(self, ctx, admin: Client) -> None:  # noqa: ANN001
        stores = sorted(admin.get("/store/stores"), key=lambda s: s["code"])
        if ctx.profile.stores:
            stores = stores[: ctx.profile.stores]
        self.pricers = [Pricer() for _ in stores]
        self.registers = [
            StoreRegister(ctx, s, admin, p, ctx.seed)
            for s, p in zip(stores, self.pricers, strict=True)
        ]
        self.pool = ThreadPoolExecutor(max_workers=max(1, len(self.registers)))
        for r in self.registers:  # a resumed run: close drawer sessions a stopped run left open
            r.recover()

    def day(self, d: date, rng: random.Random) -> dict[str, int]:
        seeds = [
            f"{rng.random()}:{r.code}" for r in self.registers
        ]  # drawn in order: runs stay reproducible
        out: dict[str, int] = {}
        for res in self.pool.map(
            lambda rs: rs[0].day(d, random.Random(rs[1])), zip(self.registers, seeds, strict=True)
        ):
            for k, v in res.items():
                out[k] = out.get(k, 0) + v
        return out

    def close(self) -> None:
        self.pool.shutdown()
        for p in self.pricers:
            p.close()
