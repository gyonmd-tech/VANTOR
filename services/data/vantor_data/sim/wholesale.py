"""Wholesale & distribution actor (spec m8 D2): salesmen's orders become deliveries, the warehouse
picks to STAGING, trucks deliver (some drops partly or wholly rejected, COD paid in cash), drivers
record costs and finance closes the trips. Stores are replenished by transfer trips twice a week.
Customers pay their invoices with their own habits: most on time, some late, a few very late.

The trip mechanics reuse the M6 seeder (`distribution.load.Seeder.run_trip`), driven per day.
"""

from __future__ import annotations

import contextlib
import io
import os
import random
from datetime import date

from vantor_data.distribution.load import PHOTO, Seeder, op, try_post
from vantor_data.distribution.plan import PlannedDrop, PlannedLine, PlannedTrip
from vantor_data.purchasing.load import Client
from vantor_data.sim import calendar
from vantor_data.sim.setup import SIM_USER

BASE_ORDERS = 40  # wholesale orders on an ordinary weekday at scale 1 (≈ 12k a year)
OUTCOMES = ["FULL"] * 16 + ["PARTIAL"] * 3 + ["REJECTED"]


@contextlib.contextmanager
def quiet():
    """The seeder narrates every step; keep only its error lines (`!`)."""
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        yield
    for line in buf.getvalue().splitlines():
        if line.lstrip().startswith("!"):
            print(line)


class Wholesale:
    def __init__(self, ctx, admin: Client) -> None:  # noqa: ANN001
        self.ctx = ctx
        prev = os.environ.get("SEED_ADMIN_USERNAME")
        os.environ["SEED_ADMIN_USERNAME"] = SIM_USER
        try:
            self.s = Seeder(ctx.api, ctx.demo_pw, ctx.sim_pw)
        finally:
            if prev is None:
                os.environ.pop("SEED_ADMIN_USERNAME", None)
            else:
                os.environ["SEED_ADMIN_USERNAME"] = prev
        with quiet():
            self.s.setup()
        # Every wholesale customer buys (the seeder keeps 30), each with a payment habit.
        customers = [
            c
            for c in admin.get("/partners", role="customer", pageSize=200)["data"]
            if c["isActive"]
            and c["customer"]
            and c["customer"]["priceList"]
            and c["customer"]["priceList"]["code"].startswith("GROSIR")
        ]
        self.s.customers = sorted(customers, key=lambda c: c["code"])
        rng = random.Random(ctx.seed * 17)
        self.lateness = {
            c["id"]: rng.choice([0, 0, 0, 0, 3, 7, 7, 14, 30, 45]) for c in self.s.customers
        }
        self.weights = [
            1 / (i + 1) ** 0.9 for i in range(len(self.s.customers))
        ]  # big and small shops
        self.cash = {x["code"]: x for x in self.s.fin.get("/accounting/cash-accounts")}
        self.trip_no = 0

    def _product_ids(self) -> dict[str, str]:
        ids, page = {}, 1
        while True:
            res = self.s.admin.get("/products", page=page, pageSize=200)
            ids.update({x["code"]: x["id"] for x in res["data"] if x.get("isActive", True)})
            if page * 200 >= res["meta"]["total"]:
                break
            page += 1
        return ids

    def _carton(self, code: str, pid: str) -> dict:
        d = self.s.admin.get(f"/products/{pid}")
        uoms = sorted(d["uoms"], key=lambda u: float(u["factorToBase"]))
        return {"id": pid, "code": code, "uom": uoms[-1]["uomCode"] if uoms else d["baseUom"]}

    # ── orders & deliveries ──
    def deliver(self, d: date, rng: random.Random) -> dict[str, int]:
        self.s.today = d
        orders = round(
            BASE_ORDERS
            * self.ctx.profile.scale
            * calendar.wholesale_factor(d, self.ctx.start)
            * rng.uniform(0.85, 1.15)
        )
        if orders <= 0:
            return {}
        n_cust = len(self.s.customers)
        trips, left = [], orders
        while left > 0:
            k = min(left, rng.randint(2, 4))
            left -= k
            t = PlannedTrip(
                days_ago=0,
                vehicle_index=len(trips),
                driver_index=rng.randrange(6),
                helper_index=rng.randrange(3) if rng.random() < 0.7 else None,
                cash_advance=rng.choice([200_000, 300_000]),
            )
            for ci in rng.choices(range(n_cust), weights=self.weights, k=k):
                drop = PlannedDrop(customer_index=ci, outcome=rng.choice(OUTCOMES))
                for pi in rng.sample(
                    range(len(self.s.products)), k=min(len(self.s.products), rng.randint(1, 4))
                ):
                    drop.lines.append(PlannedLine(pi, rng.choice([1, 2, 3, 5, 10])))
                drop.collect = drop.outcome != "REJECTED" and rng.random() < 0.15
                t.drops.append(drop)
            t.expenses.append(("BBM", rng.choice([120_000, 150_000, 180_000])))
            if rng.random() < 0.5:
                t.expenses.append(("TOL_PARKIR", rng.choice([25_000, 34_500, 48_000])))
            t.shortage = 5_000 if rng.random() < 0.03 else 0
            trips.append(t)
        for t in trips:
            self.trip_no += 1
            with quiet():
                self.s.run_trip(self.trip_no, 0, t)
        return {"SO": orders, "trip": len(trips)}

    # ── store replenishment ──
    def replenish(self, d: date, rng: random.Random) -> dict[str, int]:
        self.s.today = d
        stops, n = [], 0
        avail: dict[str, float] = {}
        page = 1
        while True:
            res = self.s.admin.get(
                "/inventory/stock",
                warehouseId=self.s.wh["id"],
                groupBy="product",
                pageSize=200,
                page=page,
            )
            for x in res["data"]:
                avail[x["product"]["id"]] = float(x.get("qtyAvailable", x.get("qtyOnHand", 0)))
            if page * 200 >= res["meta"]["total"]:
                break
            page += 1
        for store in self.s.stores:
            rows = self.s.admin.get(
                "/inventory/reorder", warehouseId=store["id"], onlyNeeded="true"
            )
            lines = []
            for r in rows:
                pid = r["product"]["id"]
                # Keep a reserve at the warehouse for wholesale orders.
                qty = int(min(float(r["suggestedQty"]), max(0.0, avail.get(pid, 0) - 50) * 0.5))
                if qty >= 1:
                    avail[pid] = avail.get(pid, 0) - qty
                    lines.append(
                        {"productId": pid, "uomCode": r["product"]["baseUom"], "qty": str(qty)}
                    )
            lines = lines[:40]
            if not lines:
                continue
            trf = try_post(
                self.s.gh,
                "/inventory/transfers",
                {
                    "fromWarehouseId": self.s.wh["id"],
                    "toWarehouseId": store["id"],
                    "notes": "Simulasi: isi ulang toko",
                    "lines": lines,
                },
                "transfer",
            )
            if trf:
                stops.append({"kind": "TRANSFER", "docId": trf["id"]})
                n += 1
        if not stops:
            return {}
        v = self.s.vehicles[-1]
        drv = self.s.drivers[rng.randrange(len(self.s.drivers))]
        with quiet():
            trip = try_post(
                self.s.dsp,
                "/distribution/trips",
                {
                    "warehouseId": self.s.wh["id"],
                    "vehicleId": v["id"],
                    "driverId": drv["id"],
                    "helperId": None,
                    "tripDate": d.isoformat(),
                    "cashAdvance": "150000",
                    "advanceAccountId": self.s.kas["id"],
                    "notes": "Simulasi: kirim ke toko",
                    "stops": stops,
                },
                "trip toko",
            )
            if not trip:
                return {"transfer": n}
            url = f"/distribution/trips/{trip['id']}"
            trip = try_post(
                self.s.dsp,
                f"{url}/depart",
                {"kmStart": 50_000 + self.trip_no},
                "berangkat trip toko",
            )
            if not trip:
                return {"transfer": n}
            for s in trip["stops"]:
                try_post(
                    self.s.dsp,
                    f"{url}/stops/{s['id']}/confirm",
                    {**op(), "photo": PHOTO, "receiverName": "Kepala Toko"},
                    s["docNo"],
                )
            try_post(
                self.s.dsp,
                f"{url}/expenses",
                {**op(), "kind": "BBM", "amount": "100000", "notes": "Simulasi", "photo": PHOTO},
                "BBM",
            )
            self.s.dsp.post(f"{url}/return", {"kmEnd": 50_060 + self.trip_no})
            cur = self.s.fin.get(url)
            due = max(0.0, float(cur["cash"]["expectedDeposit"]))
            try_post(
                self.s.fin,
                f"{url}/settle",
                {
                    "cashAccountId": self.s.kas["id"],
                    "settleDate": d.isoformat(),
                    "actualDeposit": f"{due:.2f}",
                    "reason": None,
                },
                "tutup trip toko",
            )
        return {"transfer": n}

    # ── customers pay ──
    def collect(self, d: date) -> dict[str, int]:
        items = []
        page = 1
        while True:
            res = self.s.fin.get("/sales/ar", status="OPEN", pageSize=200, page=page)
            items += res["data"]
            if page * 200 >= res["meta"]["total"]:
                break
            page += 1
        bca = self.cash.get("BCA-OPS")
        paid = 0
        by_cust: dict[str, float] = {}
        for it in items:
            if it["kind"] != "INVOICE" or float(it["outstanding"]) <= 0:
                continue
            late = self.lateness.get(it["customer"]["id"], 0)
            if it["daysOverdue"] >= late:
                by_cust[it["customer"]["id"]] = by_cust.get(it["customer"]["id"], 0) + float(
                    it["outstanding"]
                )
        for cid, amount in sorted(by_cust.items()):
            body = {
                "customerId": cid,
                "receiptDate": d.isoformat(),
                "allocations": [],
                "method": "TRANSFER",
                "cashAccountId": bca["id"],
                "amount": f"{amount:.2f}",
                "reference": f"TRF {d:%y%m%d}",
            }
            if try_post(self.s.fin, "/sales/receipts", body, "pelunasan"):
                paid += 1
        return {"pelunasan": paid} if paid else {}

        """Salesmen offer what the warehouse has: every Monday, items with plenty of stock."""
        """Salesmen offer what the warehouse has: every Monday, items with plenty of stock (by carton)."""
        avail: dict[str, float] = {}
        page = 1
        while True:
            res = self.s.admin.get(
                "/inventory/stock",
                warehouseId=self.s.wh["id"],
                groupBy="product",
                pageSize=200,
                page=page,
            )
            for x in res["data"]:
                avail[x["product"]["code"]] = float(x.get("qtyAvailable", x.get("qtyOnHand", 0)))
            if page * 200 >= res["meta"]["total"]:
                break
            page += 1
        known = {p["code"]: p for p in self.all_products}
        keep = [
            known[c]
            for c, q in sorted(avail.items(), key=lambda x: -x[1])
            if c in known and q >= 300
        ][:60]
        if len(keep) >= 10:
            self.s.products = keep

    def day(self, d: date, rng: random.Random) -> dict[str, int]:
        if not calendar.wholesale_open(d):
            return {}
        if d.weekday() == 0 or not hasattr(self, "all_products"):
            if not hasattr(self, "all_products"):
                self.all_products = list(self.s.products)
                for code, pid in self._product_ids().items():
                    if code not in {p["code"] for p in self.all_products}:
                        self.all_products.append(self._carton(code, pid))
            self.refresh_products()
        out = self.deliver(d, rng)
        if d.weekday() in (1, 4):
            out |= self.replenish(d, rng)
        out |= self.collect(d)
        return out
