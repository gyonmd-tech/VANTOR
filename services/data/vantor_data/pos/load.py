"""Create a day of cashier trading through the API (run after seed-stock / seed-sales).

    uv run seed-pos                 # today, ~40 receipts per store
    uv run seed-pos --baskets 80    # a busier day

Every store opens its terminal day, the store cashier opens a drawer session and rings up baskets
(retail prices & promos from the server, a mix of cash, QRIS, debit and e-wallet, small discounts,
one discount approved with the store head's PIN, bon for wholesale customers at TK-BKS), the head
takes cash to the safe when the drawer gets heavy, records petty cash, takes two returns (voucher
and cash), then the drawer is counted and the day closed (Z). Finally the safes are deposited to the
bank and today's QRIS money is settled with its MDR.

The register's business date is always today (ADR-025): run it on several days to build history.
The approver PIN is random per run and never stored.
"""

from __future__ import annotations

import argparse
import base64
import os
import random
import sys
import uuid
from datetime import UTC, date, datetime

from vantor_data.env import load_env
from vantor_data.pos.plan import StorePlan, plan_day
from vantor_data.purchasing.load import Client

DENOMS = [100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100]
PHOTO = (
    "data:image/jpeg;base64,"
    + base64.b64encode(
        bytes([0xFF, 0xD8, 0xFF, 0xE0, 0, 16, 74, 70, 73, 70, 0, 1, 0xFF, 0xD9])
    ).decode()
)


def count_of(amount: int) -> dict[str, int]:
    out: dict[str, int] = {}
    left = max(0, amount)
    for d in DENOMS:
        n, left = divmod(left, d)
        if n:
            out[str(d)] = n
    return out


class Register:
    """A cashier at one activated terminal (device headers on every call, ADR-025 §3)."""

    def __init__(self, cashier: Client, terminal_id: str, token: str) -> None:
        self.c = cashier
        self.h = {
            "x-pos-terminal": terminal_id,
            "x-pos-device": token,
            "x-csrf-token": cashier.csrf,
        }

    def get(self, url: str, **params: object) -> dict:
        r = self.c.http.get(f"/api/v1{url}", params=params, headers=self.h)
        if r.status_code != 200:
            sys.exit(f"GET {url} gagal ({r.status_code}): {r.text}")
        return r.json()

    def post(self, url: str, body: dict) -> tuple[int, dict]:
        r = self.c.http.post(f"/api/v1{url}", json=body, headers=self.h)
        return r.status_code, (r.json() if r.content else {})


class Seeder:
    def __init__(self, api: str, admin_pw: str, pw: str) -> None:
        self.api, self.pw = api, pw
        self.admin_user = os.environ.get("SEED_ADMIN_USERNAME", "admin")
        self.admin = Client(api, self.admin_user, admin_pw)
        self.pin = "".join(random.SystemRandom().choice("0123456789") for _ in range(6))
        while len(set(self.pin)) < 3:
            self.pin = "".join(random.SystemRandom().choice("0123456789") for _ in range(6))
        self.admin.post(
            "/me/pin",
            {"currentPassword": admin_pw, "pin": self.pin, "pinConfirm": self.pin},
            method="PUT",
        )
        self.today = date.today().isoformat()

    def override(self, reg: Register, kind: str, value: str | None = None) -> str:
        code, body = reg.post(
            "/pos/overrides",
            {"kind": kind, "username": self.admin_user, "pin": self.pin, "value": value},
        )
        if code != 200:
            sys.exit(f"PIN {kind} gagal: {body}")
        return body["token"]

    def close_leftovers(self, branch_id: str) -> None:
        """Sessions left open by an earlier run are closed by the store head at expected cash."""
        q = {"branchId": branch_id, "status": "OPEN", "pageSize": 50}
        for s in self.admin.get("/store/sessions", **q)["data"]:
            expected = int(float(s["expectedCash"]))
            self.admin.post(
                f"/store/sessions/{s['id']}/close",
                {
                    "count": count_of(expected - expected % 100),
                    "note": "Ditutup otomatis oleh seed-pos (sisa run sebelumnya)",
                },
            )
            print(f"  · sesi {s['docNo']} lama ditutup")

    def open_register(self, cashier: Client, t: dict) -> tuple[dict, Register, dict] | None:
        """Activate the terminal, open today's day (if not closed yet) and a drawer session."""
        act = self.admin.post(f"/store/terminals/{t['id']}/activation", {})
        dev = cashier.post(
            "/pos/activate", {"terminalCode": t["code"], "activationCode": act["activationCode"]}
        )
        reg = Register(cashier, dev["terminalId"], dev["token"])
        ctx = reg.get("/pos/context")
        if ctx["day"] and ctx["day"]["businessDate"] != self.today:
            reg.post("/pos/days/close", {})
            ctx = reg.get("/pos/context")
        if not ctx["day"]:
            code_, body = reg.post("/pos/days/open", {"clientId": str(uuid.uuid4())})
            if code_ != 200:
                print(f"  {t['code']}: {body.get('detail', body)}")
                return None
        count = {"100000": 4, "50000": 1, "20000": 2, "10000": 1}
        code_, body = reg.post(
            "/pos/sessions/open", {"clientId": str(uuid.uuid4()), "count": count}
        )
        if code_ != 200:
            print(f"  {t['code']}: {body.get('detail', body)}")
            return None
        return t, reg, ctx

    def run_store(self, store: dict, plan: StorePlan, rng: random.Random) -> dict:
        code = store["code"]
        suffix = code.split("-")[-1].lower()
        cashier = Client(self.api, f"kasir.{suffix}", self.pw)
        terms = [
            t for t in self.admin.get("/store/terminals", branchId=store["id"]) if t["isActive"]
        ]
        if not terms:
            print(f"{code}: tidak ada terminal aktif — dilewati")
            return {}
        self.close_leftovers(store["id"])
        opened = None
        for t in sorted(terms, key=lambda x: (not x["code"].startswith(code), x["code"])):
            opened = self.open_register(cashier, t)
            if opened:
                break
        if not opened:
            print(f"{code}: semua terminal sudah tutup hari ini — dilewati")
            return {}
        t, reg, ctx = opened
        providers: dict[str, str] = {}
        for p in ctx["providers"]:
            providers.setdefault(p["method"], p["id"])
        catalog = [
            p
            for p in reg.get("/pos/catalog")
            if any(u["code"] == p["baseUom"] and u["price"] for u in p["uoms"])
        ]
        stock = self.admin.get(
            "/inventory/stock", warehouseId=t["warehouse"]["id"], groupBy="product", pageSize=200
        ).get("data", [])
        in_store = {s["product"]["id"] for s in stock if float(s.get("qtyOnHand", 0)) > 0}
        sellable = [p for p in catalog if p["productId"] in in_store] or catalog[:60]
        customers = [
            c
            for c in reg.get("/pos/customers", q="")
            if c["termDays"] > 0 and float(c["creditLimit"]) > 0
        ]
        sales: list[dict] = []
        stats = {"sales": 0, "total": 0.0, "bon": 0, "returns": 0}
        limits = ctx["limits"]
        # Wholesale lists price whole cartons (GROSIR-1/2 per DUS).
        cartons = [p for p in sellable if any(u["code"] == "DUS" for u in p["uoms"])]
        for b in plan.baskets:
            token = None
            customer = (
                customers[b.customer % len(customers)]["id"]
                if (b.customer is not None and customers)
                else None
            )
            # A wholesale price list may not price every product: try other products then.
            for attempt in range(8 if customer else 1):
                lines = []
                for ln in b.lines:
                    pool = (cartons or sellable) if customer else sellable
                    p = pool[(ln.product + attempt * 7) % len(pool)]
                    dus = customer and any(u["code"] == "DUS" for u in p["uoms"])
                    line = {
                        "productId": p["productId"],
                        "uomCode": "DUS" if dus else p["baseUom"],
                        "qty": "1" if dus else str(ln.qty),
                        "discPct": str(ln.disc_pct),
                    }
                    if ln.disc_pct > limits["maxDiscountCashier"]:
                        token = token or self.override(reg, "DISCOUNT", f"{ln.disc_pct}%")
                        line["overrideToken"] = token
                    lines.append(line)
                body = {"customerId": customer, "lines": lines}
                code_, pv = reg.post("/pos/sales/preview", body)
                if code_ == 200:
                    break
            if code_ != 200:
                print(f"  ! pratinjau gagal: {pv.get('detail', pv)}")
                continue
            total = float(pv["total"])
            if b.credit and customer:
                pay = (
                    [{"method": "CASH", "amount": str(round(total * 0.3, -3) or 1000)}]
                    if total > 10000
                    else []
                )
            elif b.method == "CASH" or b.method not in providers:
                pay = [
                    {
                        "method": "CASH",
                        "amount": str(
                            -(-int(total) // 1000) * 1000
                            + rng.choice([0, 0, 5000, 50000]) * (total > 40000)
                        ),
                    }
                ]
            else:
                pay = [
                    {
                        "method": b.method,
                        "providerId": providers[b.method],
                        "reference": f"{b.method[:2]}{rng.randrange(10**8):08d}",
                        "amount": pv["total"],
                    }
                ]
            body = {
                "clientId": str(uuid.uuid4()),
                "customerId": customer,
                "lines": lines,
                "payments": pay,
                "credit": bool(b.credit and customer),
                "expectedTotal": pv["total"],
            }
            code_, sale = reg.post("/pos/sales", body)
            if code_ == 422 and sale.get("code") == "POS_OVERRIDE_REQUIRED" and b.credit:
                body["creditOverrideToken"] = self.override(reg, "CREDIT_LIMIT")
                code_, sale = reg.post("/pos/sales", body)
            if code_ == 422 and b.credit:
                body.update(
                    credit=False,
                    payments=[{"method": "CASH", "amount": pv["total"]}],
                    creditOverrideToken=None,
                )
                code_, sale = reg.post("/pos/sales", body)
            if code_ != 201:
                print(f"  ! struk gagal: {sale.get('detail', sale)}")
                continue
            sales.append(sale)
            stats["sales"] += 1
            stats["total"] += float(sale["total"])
            stats["bon"] += float(sale["creditAmount"]) > 0
            # Store head takes cash to the safe when the drawer gets heavy (POS-R14).
            x = reg.get("/pos/sessions/current")
            if float(x["expectedCash"]) >= limits["cashDropAt"]:
                amount = int(float(x["expectedCash"]) * 0.6) // 100000 * 100000
                reg.post(
                    "/pos/cash-moves",
                    {
                        "clientId": str(uuid.uuid4()),
                        "kind": "DROP",
                        "amount": str(amount),
                        "overrideToken": self.override(reg, "CASH_DROP", str(amount)),
                    },
                )
        for idx, method in plan.returns:
            if idx >= len(sales):
                continue
            s = sales[idx]
            ln = next((x for x in s["lines"] if not x["isBonus"]), None)
            if not ln:
                continue
            code_, r = reg.post(
                "/pos/returns",
                {
                    "clientId": str(uuid.uuid4()),
                    "saleId": s["id"],
                    "lines": [
                        {
                            "saleLineId": ln["id"],
                            "qty": "1",
                            "condition": rng.choice(["GOOD", "DAMAGED"]),
                        }
                    ],
                    "refundMethod": method,
                    "reason": rng.choice(["Kemasan penyok", "Salah beli varian", "Mendekati ED"]),
                    "overrideToken": self.override(reg, "RETURN"),
                },
            )
            stats["returns"] += code_ == 201
        # M7c: a cart the shopper gave up (voids) and one return without a receipt (POS-R27/R28).
        if sellable:
            p = sellable[rng.randrange(len(sellable))]
            price = next(float(u["price"]) for u in p["uoms"] if u["code"] == p["baseUom"])
            now = datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
            line = {
                "productId": p["productId"],
                "uomCode": p["baseUom"],
                "qty": "1",
                "amount": f"{price:.2f}",
                "occurredAt": now,
            }
            reg.post(
                "/pos/voids",
                {
                    "voids": [
                        {"clientId": str(uuid.uuid4()), "kind": "LINE", "lines": 1, **line},
                        {
                            "clientId": str(uuid.uuid4()),
                            "kind": "CART",
                            "productId": None,
                            "uomCode": None,
                            "qty": "0",
                            "amount": f"{price * 1.11:.2f}",
                            "lines": 2,
                            "occurredAt": now,
                        },
                    ]
                },
            )
            code_, _r = reg.post(
                "/pos/returns/no-receipt",
                {
                    "clientId": str(uuid.uuid4()),
                    "lines": [
                        {
                            "productId": p["productId"],
                            "uomCode": p["baseUom"],
                            "qty": "1",
                            "condition": "GOOD",
                        }
                    ],
                    "refundMethod": "CASH",
                    "reason": "Struk hilang, barang masih tersegel",
                    "overrideToken": self.override(reg, "RETURN"),
                },
            )
            stats["returns"] += code_ == 201
        reg.post(
            "/pos/cash-moves",
            {
                "clientId": str(uuid.uuid4()),
                "kind": "PETTY",
                "amount": str(plan.petty),
                "category": rng.choice(["SUPPLIES", "TRANSPORT", "OTHER"]),
                "notes": "Galon & plastik",
                "photo": PHOTO,
                "overrideToken": self.override(reg, "PETTY_CASH", str(plan.petty)),
            },
        )
        expected = int(float(reg.get("/pos/sessions/current")["expectedCash"]))
        counted = expected - expected % 100 + plan.variance
        stats["counted"] = counted
        code_, closed = reg.post(
            "/pos/sessions/close",
            {"count": count_of(counted), "note": "Selisih kecil" if plan.variance else None},
        )
        if code_ != 200:
            print(f"  ! tutup sesi gagal: {closed}")
        reg.post("/pos/days/close", {})
        total = f"{stats['total']:,.0f}".replace(",", ".")
        print(
            f"{code}: {stats['sales']} struk · Rp {total} · bon {stats['bon']}"
            f" · retur {stats['returns']} · selisih laci {closed.get('variance', '?')}"
        )
        return stats

    def money(self, stores: list[dict], counted: dict[str, int]) -> None:
        """Deposit today's counted drawer cash of each store (not older safe balances)."""
        banks = self.admin.get("/store/banks")
        if not banks:
            return
        bank = banks[0]["id"]
        for s in stores:
            safe = self.admin.get("/store/safe", branchId=s["id"])
            amount = min(int(float(safe["balance"])), counted.get(s["id"], 0)) // 100000 * 100000
            if amount >= 100000:
                self.admin.post(
                    "/store/deposits",
                    {
                        "branchId": s["id"],
                        "bankCashAccountId": bank,
                        "depositDate": self.today,
                        "amountTaken": str(amount),
                        "amountReceived": str(amount),
                        "reference": f"SLIP-{s['code']}-{self.today}",
                    },
                )
                print(f"  setoran {s['code']} Rp {amount:,}".replace(",", "."))
        for p in self.admin.get("/store/providers"):
            if p["method"] != "QRIS" or not p["isActive"]:
                continue
            pv = self.admin.get(
                "/store/settlements/preview",
                providerId=p["id"],
                dateFrom=self.today,
                dateTo=self.today,
            )
            if pv["payments"] + pv["refunds"] == 0:
                continue
            self.admin.post(
                "/store/settlements",
                {
                    "providerId": p["id"],
                    "dateFrom": self.today,
                    "dateTo": self.today,
                    "bankCashAccountId": p["bankCashAccount"]["id"]
                    if p["bankCashAccount"]
                    else bank,
                    "settleDate": self.today,
                    "receivedAmount": pv["expectedNet"],
                },
            )
            net = f"{float(pv['expectedNet']):,.0f}".replace(",", ".")
            print(f"  pencairan {p['name']} Rp {net} (MDR {pv['mdrAmount']})")


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    load_env()
    p = argparse.ArgumentParser(description="Data dummy kasir toko (satu hari) → API")
    p.add_argument(
        "--api",
        default=os.environ.get(
            "API_ORIGIN", f"http://localhost:{os.environ.get('API_PORT', '4000')}"
        ),
    )
    p.add_argument("--baskets", type=int, default=40)
    p.add_argument("--seed", type=int, default=None)
    p.add_argument(
        "--days",
        type=int,
        default=0,
        help="riwayat N hari per toko lewat sinkron offline (M7c: void, timbang, kasir ditandai)",
    )
    p.add_argument(
        "--offline",
        action="store_true",
        help="satu sesi per toko seperti register tanpa internet (M7b, kiriman bertanda tangan)",
    )
    a = p.parse_args()
    admin_pw, pw = os.environ.get("SEED_ADMIN_PASSWORD"), os.environ.get("SEED_DEMO_PASSWORD")
    if not admin_pw or not pw:
        sys.exit("Isi SEED_ADMIN_PASSWORD dan SEED_DEMO_PASSWORD di .env")
    s = Seeder(a.api, admin_pw, pw)
    stores = s.admin.get("/store/stores")
    seed = a.seed if a.seed is not None else int(date.today().strftime("%Y%m%d"))
    rng = random.Random(seed)
    catalog_sizes = [60] * len(stores)
    plans = plan_day(len(stores), catalog_sizes, 8, a.baskets, date.today().weekday() >= 5, seed)
    counted: dict[str, int] = {}
    if a.days:
        from vantor_data.pos.history import run_history

        for i, store in enumerate(stores):
            run_history(s, store, rng, a.days, suspicious=i == 0)
        return 0
    if a.offline:
        from vantor_data.pos.offline import run_offline_store

        for store in stores:
            run_offline_store(s, store, rng)
        return 0
    for store, plan in zip(stores, plans, strict=True):
        counted[store["id"]] = int(s.run_store(store, plan, rng).get("counted", 0))
    s.money(stores, counted)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
