"""Create dummy distribution data through the API (run after seed-sales).

    uv run seed-distribution     # once; skipped when trips already exist (use --force)

About two weeks of trips: sales admin takes orders, the warehouse head picks to STAGING (one
substitution, one short line), the dispatcher plans trips (deliveries, a store transfer, a return
pickup), drivers confirm drops (in full / in part / rejected, COD paid in cash, some collections),
expenses are recorded (one approved and one rejected by the operations manager) and finance closes
the trips (two with a shortage). The last three trips stay open: back but not settled, on the road,
planned — so every role has something to do in the demo.
"""

from __future__ import annotations

import argparse
import base64
import os
import sys
import time
import uuid
from datetime import date, timedelta

from vantor_data.distribution.plan import PlannedTrip, plan_trips
from vantor_data.env import load_env
from vantor_data.purchasing.load import Client, approve_all

# A tiny JPEG header is enough for the server's magic-byte check (the demo has no real photos).
PHOTO = (
    "data:image/jpeg;base64,"
    + base64.b64encode(
        bytes(
            [
                0xFF,
                0xD8,
                0xFF,
                0xE0,
                0,
                16,
                74,
                70,
                73,
                70,
                0,
                1,
                1,
                0,
                0,
                1,
                0,
                1,
                0,
                0,
                0xFF,
                0xD9,
            ]
        )
    ).decode()
)
COD_CUSTOMERS = 4


def op() -> dict:
    return {"clientOpId": str(uuid.uuid4())}


def try_post(c: Client, url: str, body: dict, label: str) -> dict | None:
    """POST that reports a business error and carries on (dummy data must not stop halfway)."""
    r = c.http.post(f"/api/v1{url}", json=body, headers={"x-csrf-token": c.csrf})
    if r.status_code in (200, 201):
        return r.json()
    print(f"  ! {label}: {r.json().get('detail', r.text)[:110]}")
    return None


def wait(c: Client, url: str, ok: set[str], tries: int = 60) -> dict:
    for _ in range(tries):
        d = c.get(url)
        if d["status"] in ok:
            return d
        time.sleep(0.5)  # approval outcomes arrive through the outbox worker
    sys.exit(f"{url} tidak mencapai {ok}")


def decide(c: Client, doc_no: str, decision: str) -> bool:
    for req in c.get("/approvals", box="mine", pageSize=100)["data"]:
        if req["docNo"] == doc_no and req["canDecide"]:
            c.post(f"/approvals/{req['id']}/decide", {"decision": decision, "note": "Data dummy"})
            return True
    return False


class Seeder:
    def __init__(self, api: str, pw: str, admin_pw: str) -> None:
        self.admin = Client(api, os.environ.get("SEED_ADMIN_USERNAME", "admin"), admin_pw)
        self.dsp = Client(api, "dispatcher", pw)
        self.gh = Client(api, "kepala.gudang", pw)
        self.sales = Client(api, "admin.sales", pw)
        self.mgr = Client(api, "manajer.sales", pw)
        self.ops = Client(api, "manajer.ops", pw)
        self.fin = Client(api, "staf.keuangan", pw)
        self.api, self.pw = api, pw
        self.driver_clients: dict[str, Client] = {}
        self.today = date.today()
        self.invoices: list[tuple[str, dict]] = []  # (customer id, invoice) for return pickups

    def driver_client(self, employee: dict) -> Client | None:
        """The driver's own login when he has one (Q1 C); otherwise the dispatcher confirms."""
        user = employee.get("user")
        if not user:
            return None
        if user["username"] not in self.driver_clients:
            self.driver_clients[user["username"]] = Client(self.api, user["username"], self.pw)
        return self.driver_clients[user["username"]]

    def setup(self) -> None:
        self.wh = next(w for w in self.admin.get("/inventory/warehouses") if w["code"] == "GD-CKR")
        self.stores = [w for w in self.admin.get("/inventory/warehouses") if w["isStore"]]
        self.vehicles = sorted(
            (v for v in self.dsp.get("/vehicles") if v["isActive"]), key=lambda v: v["code"]
        )
        crew = [e for e in self.dsp.get("/employees") if e["isActive"]]
        self.drivers = sorted(
            (e for e in crew if e["position"] == "DRIVER"), key=lambda e: e["code"]
        )
        self.helpers = sorted(
            (e for e in crew if e["position"] == "HELPER"), key=lambda e: e["code"]
        )
        if not self.vehicles or not self.drivers:
            sys.exit("Belum ada armada/sopir — jalankan `pnpm db:seed` dulu")
        cash = self.dsp.get("/distribution/cash-accounts")
        self.kas = next(x for x in cash if x["code"] == "KAS-HO")

        customers = [
            c
            for c in self.admin.get("/partners", role="customer", pageSize=200)["data"]
            if c["isActive"]
            and c["customer"]
            and c["customer"]["priceList"]
            and c["customer"]["priceList"]["code"].startswith("GROSIR")
        ]
        self.customers = sorted(customers, key=lambda c: c["code"])[:30]
        # A few wholesale customers pay on delivery (DST-R07).
        for c in self.customers[:COD_CUSTOMERS]:
            if c["customer"].get("cod"):
                continue
            body = {
                k: c[k]
                for k in (
                    "code",
                    "name",
                    "isCustomer",
                    "isSupplier",
                    "phone",
                    "email",
                    "npwp",
                    "notes",
                    "isActive",
                )
            }
            cust = c["customer"]
            body["customer"] = {
                "customerClass": cust["customerClass"],
                "priceListId": cust["priceList"]["id"],
                "creditLimit": cust["creditLimit"],
                "paymentTermDays": cust["paymentTermDays"],
                "salesmanId": (cust.get("salesman") or {}).get("id"),
                "cod": True,
            }
            body["supplier"] = c["supplier"]
            r = self.admin.post(
                f"/partners/{c['id']}", body, query={"version": c["version"]}, method="PUT"
            )
            c["customer"]["cod"] = r["customer"]["cod"]

        stock = self.admin.get("/inventory/stock", warehouseId=self.wh["id"], pageSize=200)["data"]
        prods = {
            s["product"]["code"]: s["product"]["id"]
            for s in stock
            if float(s.get("qtyAvailable", s.get("qtyOnHand", 0))) > 600
        }
        self.products = []
        for code in sorted(prods)[:40]:
            d = self.admin.get(f"/products/{prods[code]}")
            uoms = sorted(d["uoms"], key=lambda u: float(u["factorToBase"]))
            self.products.append(
                {
                    "id": prods[code],
                    "code": code,
                    "uom": uoms[-1]["uomCode"] if uoms else d["baseUom"],
                }
            )
        if not self.products or not self.customers:
            sys.exit(
                "Belum ada stok/pelanggan — jalankan seed-master, seed-stock & seed-sales dulu"
            )

    # ── one trip ──
    def delivery(self, customer: dict, lines: list[dict]) -> dict | None:
        """SO (sales admin) → confirmed (manager when needed) → DRAFT delivery (warehouse head)."""
        body = {
            "customerId": customer["id"],
            "warehouseId": self.wh["id"],
            "orderDate": self.today.isoformat(),
            "lines": lines,
        }
        so = try_post(self.sales, "/sales/orders", body, f"SO {customer['code']}")
        if not so:
            return None
        s = try_post(
            self.sales, f"/sales/orders/{so['id']}/submit", {"version": so["version"]}, so["docNo"]
        )
        if not s:
            self.sales.post(f"/sales/orders/{so['id']}/cancel", {"version": so["version"]})
            return None
        if s["status"] == "PENDING_APPROVAL":
            approve_all(self.mgr, s["docNo"])
            s = wait(self.gh, f"/sales/orders/{s['id']}", {"CONFIRMED", "DRAFT"})
            if s["status"] != "CONFIRMED":
                return None
        return self.gh.post(
            "/sales/deliveries",
            {
                "orderId": s["id"],
                "deliveryDate": self.today.isoformat(),
                "lines": [{"orderLineId": ln["id"], "qty": ln["qty"]} for ln in s["lines"]],
            },
        )

    def pick(self, deliveries: list[dict], t: PlannedTrip) -> None:
        """Warehouse head: all to STAGING; one substitution and one short line where planned."""
        pl = self.gh.post(
            "/distribution/pick-lists",
            {"warehouseId": self.wh["id"], "deliveryIds": [d["id"] for d in deliveries]},
        )
        base = f"/distribution/pick-lists/{pl['id']}/lines"
        for i, ln in enumerate(pl["lines"]):
            if i == 0 and t.swap_first_line:
                alts = [
                    a
                    for a in self.gh.get(f"{base}/{ln['id']}/alternatives")
                    if float(a["availableBase"]) >= float(ln["qtyBase"])
                ]
                if alts:
                    body = {
                        "locationId": alts[0]["locationId"],
                        "batchId": alts[0]["batchId"],
                        "reason": "Dus di rak asal penyok",
                    }
                    try_post(self.gh, f"{base}/{ln['id']}/swap", body, "ganti batch")
            if i == 1 and t.short_one and float(ln["qtyBase"]) > 1:
                half = int(float(ln["qtyBase"]) // 2)
                if try_post(
                    self.gh,
                    f"{base}/{ln['id']}/short",
                    {"pickedQtyBase": str(half), "reason": "Stok fisik kurang"},
                    "kurang",
                ):
                    continue
            self.gh.post(f"{base}/{ln['id']}/pick", {})
        print(f"  {pl['docNo']} — {len(pl['lines'])} baris ke STAGING")

    def run_trip(self, n: int, total: int, t: PlannedTrip) -> None:
        deliveries = []
        for d in t.drops:
            c = self.customers[d.customer_index % len(self.customers)]
            lines = []
            for ln in d.lines:
                p = self.products[ln.product_index % len(self.products)]
                lines.append(
                    {"productId": p["id"], "uomCode": p["uom"], "qty": str(ln.qty), "discPct": "0"}
                )
            row = self.delivery(c, lines)
            if row:
                deliveries.append((d, c, row))
        if not deliveries:
            print(f"[{n}/{total}] dilewati: tidak ada surat jalan")
            return
        self.pick([row for _, _, row in deliveries], t)

        stops = [{"kind": "DELIVERY", "docId": row["id"]} for _, _, row in deliveries]
        if t.with_transfer and self.stores:
            store = self.stores[n % len(self.stores)]
            p = self.products[n % len(self.products)]
            trf = try_post(
                self.gh,
                "/inventory/transfers",
                {
                    "fromWarehouseId": self.wh["id"],
                    "toWarehouseId": store["id"],
                    "notes": "Data dummy trip",
                    "lines": [{"productId": p["id"], "uomCode": p["uom"], "qty": "2"}],
                },
                "transfer",
            )
            if trf:
                stops.append({"kind": "TRANSFER", "docId": trf["id"]})
        if t.with_return_pickup and self.invoices:
            ret = self.sales_return()
            if ret:
                stops.append({"kind": "RETURN_PICKUP", "docId": ret["id"]})

        vehicle = self.vehicles[t.vehicle_index % len(self.vehicles)]
        driver = self.drivers[t.driver_index % len(self.drivers)]
        helper = (
            self.helpers[t.helper_index % len(self.helpers)]
            if t.helper_index is not None and self.helpers
            else None
        )
        trip = self.dsp.post(
            "/distribution/trips",
            {
                "warehouseId": self.wh["id"],
                "vehicleId": vehicle["id"],
                "driverId": driver["id"],
                "helperId": helper["id"] if helper else None,
                "tripDate": (self.today - timedelta(days=t.days_ago)).isoformat(),
                "cashAdvance": str(t.cash_advance),
                "advanceAccountId": self.kas["id"],
                "notes": "Data dummy",
                "stops": stops,
            },
        )
        head = f"[{n}/{total}] {trip['docNo']} {vehicle['plateNo']} · {driver['name']}"
        if t.end_state == "PLANNED":
            print(f"{head} — direncanakan ({len(stops)} drop)")
            return

        me = self.driver_client(driver)
        actor, base = (me, "/driver/trips") if me else (self.dsp, "/distribution/trips")
        url = f"{base}/{trip['id']}"
        km = 40_000 + n * 137
        trip = actor.post(f"{url}/depart", {"kmStart": km})
        by_doc = {row["id"]: (d, c) for d, c, row in deliveries}
        keep_pending = t.end_state == "DEPARTED"
        for i, s in enumerate(trip["stops"]):
            if keep_pending and i == len(trip["stops"]) - 1:
                break  # the driver is still on the road
            body: dict = {**op(), "photo": PHOTO}
            if s["kind"] == "DELIVERY":
                d, c = by_doc[s["docId"]]
                acc = []
                for k, ln in enumerate(s["lines"]):
                    q = float(ln["qty"])
                    if d.outcome == "REJECTED":
                        q = 0
                    elif d.outcome == "PARTIAL" and k == 0 and q > 1:
                        q -= 1
                    acc.append({"deliveryLineId": ln["deliveryLineId"], "qtyAccepted": str(q)})
                rejected = all(float(a["qtyAccepted"]) == 0 for a in acc)
                full = all(
                    float(a["qtyAccepted"]) == float(ln["qty"])
                    for a, ln in zip(acc, s["lines"], strict=True)
                )
                body["lines"] = acc
                if not rejected:
                    body["receiverName"] = f"Pemilik {c['name'][:30]}"
                    body["gps"] = {
                        "lat": -6.26 - n * 0.003,
                        "lng": 107.15 + i * 0.004,
                        "accuracy": 15,
                    }
                    if s["cod"]:
                        body["payment"] = {"method": "CASH"}
                if not full:
                    body["reason"] = "Toko tutup" if rejected else "1 dus penyok, ditolak pelanggan"
                r = try_post(actor, f"{url}/stops/{s['id']}/confirm", body, s["docNo"])
                if not r:
                    continue
                done = next(x for x in r["trip"]["stops"] if x["id"] == s["id"])
                if done["invoice"]:
                    self.invoices.append((c["id"], done["invoice"]))
                    if d.collect and not s["cod"]:
                        half = round(float(done["invoice"]["total"]) / 2, -3)
                        if half > 0:
                            try_post(
                                actor,
                                f"{url}/stops/{s['id']}/collect",
                                {**op(), "method": "CASH", "amount": f"{half:.2f}"},
                                "tagihan",
                            )
            elif s["kind"] == "TRANSFER":
                try_post(
                    actor,
                    f"{url}/stops/{s['id']}/confirm",
                    {**body, "receiverName": "Kepala Toko"},
                    s["docNo"],
                )
            else:
                picked = [{"label": it["label"], "qty": it["qty"]} for it in s["items"]]
                try_post(
                    actor,
                    f"{url}/stops/{s['id']}/confirm",
                    {**body, "pickedUp": picked, "receiverName": "Pemilik toko"},
                    s["docNo"],
                )

        for kind, amount in t.expenses:
            try_post(
                actor,
                f"{url}/expenses",
                {
                    **op(),
                    "kind": kind,
                    "amount": str(amount),
                    "notes": "Data dummy",
                    "photo": PHOTO,
                },
                kind,
            )
        if t.big_expense:
            r = try_post(
                actor,
                f"{url}/expenses",
                {
                    **op(),
                    "kind": "LAINNYA",
                    "amount": "650000",
                    "notes": "Ganti ban di jalan",
                    "photo": PHOTO,
                },
                "biaya besar",
            )
            if r:
                count = len(r["trip"]["expenses"])
                decide(self.ops, f"{trip['docNo']}-B{count}", t.big_expense)
        if t.end_state == "DEPARTED":
            print(f"{head} — di jalan")
            return

        actor.post(f"{url}/return", {"kmEnd": km + 45 + n * 7})
        if t.end_state == "RETURNED":
            print(f"{head} — pulang, belum ditutup")
            return
        for _ in range(60):  # the approval outcome arrives through the outbox worker
            cur = self.fin.get(f"/distribution/trips/{trip['id']}")
            if float(cur["cash"]["expensePending"]) == 0:
                break
            time.sleep(0.5)
        due = max(0.0, float(cur["cash"]["expectedDeposit"]))
        short = t.shortage if due > t.shortage else 0
        done = self.fin.post(
            f"/distribution/trips/{trip['id']}/settle",
            {
                "cashAccountId": self.kas["id"],
                "settleDate": self.today.isoformat(),
                "actualDeposit": f"{due - short:.2f}",
                "reason": "Uang kembalian kurang" if short else None,
            },
        )
        st = done["settlement"]
        print(
            f"{head} — ditutup {st['docNo']}: "
            f"setor {st['actualDeposit']} (selisih {st['difference']})"
        )

    def sales_return(self) -> dict | None:
        """A return approved by the sales manager; the truck brings the goods back on this trip."""
        _, inv = self.invoices.pop(0)
        full = self.sales.get(f"/sales/invoices/{inv['id']}")
        line = next(
            (
                ln
                for ln in full["lines"]
                if not ln["isBonus"] and float(ln["qty"]) - float(ln["qtyReturned"]) >= 1
            ),
            None,
        )
        if not line:
            return None
        r = try_post(
            self.sales,
            "/sales/returns",
            {
                "invoiceId": inv["id"],
                "reason": "RUSAK",
                "lines": [{"invoiceLineId": line["id"], "qty": "1"}],
            },
            "retur",
        )
        if not r:
            return None
        approve_all(self.mgr, r["docNo"])
        return wait(self.gh, f"/sales/returns/{r['id']}", {"APPROVED"})


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")  # Windows consoles default to cp1252
    load_env()
    p = argparse.ArgumentParser(
        description="Data dummy distribusi (pick list, trip, setoran) → API"
    )
    p.add_argument(
        "--api",
        default=os.environ.get(
            "API_ORIGIN", f"http://localhost:{os.environ.get('API_PORT', '4000')}"
        ),
    )
    p.add_argument("--trips", type=int, default=10)
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--force", action="store_true")
    a = p.parse_args()
    admin_pw, pw = os.environ.get("SEED_ADMIN_PASSWORD"), os.environ.get("SEED_DEMO_PASSWORD")
    if not admin_pw or not pw:
        sys.exit("Isi SEED_ADMIN_PASSWORD dan SEED_DEMO_PASSWORD di .env")
    s = Seeder(a.api, pw, admin_pw)
    if s.dsp.get("/distribution/trips", pageSize=1)["meta"]["total"] and not a.force:
        print("Sudah ada trip — dilewati (pakai --force untuk menambah lagi).")
        return 0
    s.setup()
    plan = plan_trips(
        len(s.customers),
        len(s.products),
        a.trips,
        a.seed,
        len(s.vehicles),
        len(s.drivers),
        max(1, len(s.helpers)),
    )
    for n, t in enumerate(plan, 1):
        s.run_trip(n, len(plan), t)
    summary = s.dsp.get("/distribution/summary")
    print(
        f"Selesai: {len(plan)} trip · di jalan {summary['tripsOnRoad']} · "
        f"menunggu tutup {summary['tripsToSettle']} · "
        f"direncanakan {summary['tripsPlanned']} · kas sopir {summary['driverCash']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
