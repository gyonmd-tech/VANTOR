"""Purchasing actor (spec m8 D2): the central warehouse reorders what falls under its minimum,
suppliers deliver after their lead time (sometimes short or with damaged goods), invoices follow,
finance pays before the due date. Factory price rises (2–3× a year) raise the buying price."""

from __future__ import annotations

import random
import time
from datetime import date, timedelta

from vantor_data.master.generate import generate
from vantor_data.purchasing.load import Client, approve_all
from vantor_data.sim import calendar

ORDER_DAYS = {0, 3}  # Monday & Thursday
PRICE_RISES = [date(2026, 1, 5), date(2026, 5, 4), date(2026, 9, 7)]


def _wait(c: Client, url: str, ok: set[str], tries: int = 60) -> dict:
    for _ in range(tries):
        doc = c.get(url)
        if doc["status"] in ok:
            return doc
        time.sleep(0.25)  # approval outcomes arrive through the outbox worker
    return doc


class Purchasing:
    def __init__(self, ctx, admin: Client) -> None:  # noqa: ANN001
        self.ctx, self.admin = ctx, admin
        self.ops = Client(ctx.api, "manajer.ops", ctx.demo_pw)
        self.director = Client(ctx.api, "direktur", ctx.demo_pw)
        self.finance = Client(ctx.api, "manajer.keuangan", ctx.demo_pw)
        self.staff = Client(ctx.api, "staf.keuangan", ctx.demo_pw)
        master = generate(ctx.profile.products, customers=0, suppliers=12, seed=ctx.seed)
        self.meta = {p["kode"]: p for p in master.products}
        self.retail = {
            x["kode_produk"]: int(x["harga"])
            for x in master.prices
            if x["daftar_harga"] == "RETAIL" and x["satuan"] == "PCS"
        }
        self.wh = next(w for w in admin.get("/inventory/warehouses") if w["code"] == "GD-CKR")
        self.suppliers = sorted(
            (
                s
                for s in admin.get("/partners", role="supplier", pageSize=200)["data"]
                if s["isActive"]
            ),
            key=lambda s: s["code"],
        )
        self.lead = {s["id"]: 2 + i % 6 for i, s in enumerate(self.suppliers)}  # 2–7 days
        cash = {c["code"]: c for c in self.staff.get("/accounting/cash-accounts")}
        self.bank = cash.get("BCA-OPS") or next(iter(cash.values()))

    def _supplier(self, code: str) -> dict:
        return self.suppliers[sum(map(ord, code)) % len(self.suppliers)]

    def _price(self, code: str, d: date) -> int:
        factor = int(self.meta[code]["faktor_3"] or 1)
        rises = sum(1 for r in PRICE_RISES if d >= r)
        unit = max(100, round(self.retail.get(code, 5000) * 0.78 * (1.04**rises)))
        return round(unit * factor / 100) * 100

    def _open_orders(self) -> list[dict]:
        out = []
        for st in ("APPROVED", "PARTIAL"):
            out += self.admin.get("/purchasing/orders", status=st, pageSize=200)["data"]
        return out

    def order(self, d: date, rng: random.Random) -> dict[str, int]:
        rows = self.admin.get("/inventory/reorder", warehouseId=self.wh["id"], onlyNeeded="true")
        on_order: dict[str, float] = {}
        for po in self._open_orders():
            for ln in self.admin.get(f"/purchasing/orders/{po['id']}")["lines"]:
                left = (float(ln["qty"]) - float(ln["qtyReceived"])) * float(ln["factor"])
                on_order[ln["product"]["id"]] = on_order.get(ln["product"]["id"], 0) + max(0, left)
        by_sup: dict[str, list[dict]] = {}
        for r in rows:
            code = r["product"]["code"]
            if code not in self.meta:
                continue
            need = float(r["suggestedQty"]) - on_order.get(r["product"]["id"], 0)
            factor = int(self.meta[code]["faktor_3"] or 1)
            cartons = int(-(-need // factor))
            if cartons <= 0:
                continue
            s = self._supplier(code)
            m = self.meta[code]
            track = m["lacak_batch"] == "ya"
            ed = d + timedelta(days=rng.randint(180, 540))
            by_sup.setdefault(s["id"], []).append(
                {
                    "productId": r["product"]["id"],
                    "uomCode": m["satuan_3"] or r["product"]["baseUom"],
                    "qty": str(cartons),
                    "bonusQty": str(cartons // 10 if rng.random() < 0.2 else 0),
                    "price": str(self._price(code, d)),
                    "disc1": rng.choice(["0", "5", "10"]),
                    "disc2": "0",
                    "_track": track,
                    "_batch": f"P{ed:%y%m}{rng.randint(100, 999)}" if track else None,
                    "_ed": ed.isoformat() if track else None,
                }
            )
        made = 0
        for sid, lines in by_sup.items():
            for k in range(0, len(lines), 25):
                chunk = lines[k : k + 25]
                body = {
                    "supplierId": sid,
                    "warehouseId": self.wh["id"],
                    "orderDate": d.isoformat(),
                    "expectedDate": (d + timedelta(days=self.lead[sid])).isoformat(),
                    "notes": "Simulasi: isi ulang di bawah minimum",
                    "lines": [
                        {k2: v for k2, v in ln.items() if not k2.startswith("_")} for ln in chunk
                    ],
                }
                po = self.admin.post("/purchasing/orders", body)
                po = self.admin.post(
                    f"/purchasing/orders/{po['id']}/submit", {"version": po["version"]}
                )
                approve_all(self.ops, po["docNo"])
                if float(po["subtotal"]) >= 50_000_000:
                    _wait(
                        self.admin,
                        f"/purchasing/orders/{po['id']}",
                        {"PENDING_APPROVAL", "APPROVED"},
                    )
                    approve_all(self.director, po["docNo"])
                _wait(self.admin, f"/purchasing/orders/{po['id']}", {"APPROVED"})
                made += 1
        return {"PO": made} if made else {}

    def receive(self, d: date, rng: random.Random) -> dict[str, int]:
        got = 0
        for po in self._open_orders():
            if (po["expectedDate"] or po["orderDate"]) > d.isoformat():
                continue
            full = self.admin.get(f"/purchasing/orders/{po['id']}")
            lines = []
            for ln in full["lines"]:
                left = float(ln["qty"]) - float(ln.get("qtyReceived", 0) or 0)
                if left <= 0:
                    continue
                qty = (
                    left if rng.random() > 0.08 else max(0, left - max(1, round(left * 0.1)))
                )  # short delivery now and then
                if qty <= 0:
                    continue
                code = ln["product"]["code"]
                track = self.meta.get(code, {}).get("lacak_batch") == "ya"
                ed = d + timedelta(days=rng.randint(180, 540))
                lines.append(
                    {
                        "orderLineId": ln["id"],
                        "qtyAccepted": str(qty),
                        "bonusQty": str(float(ln.get("bonusQty", 0) or 0)) if qty == left else "0",
                        "batchNo": f"P{ed:%y%m}{rng.randint(100, 999)}" if track else None,
                        "expiryDate": ed.isoformat() if track else None,
                    }
                )
            if not lines:
                continue
            gr = self.admin.post(
                "/purchasing/receipts",
                {
                    "orderId": po["id"],
                    "deliveryNo": f"SJ-{po['docNo'][-5:]}-{d:%m%d}",
                    "lines": lines,
                },
            )
            got += 1
            inv = self.admin.post(
                "/purchasing/invoices",
                {
                    "supplierId": full["supplier"]["id"],
                    # GR numbers restart monthly: keep the year-month in the invoice number.
                    "supplierInvoiceNo": f"INV/{full['supplier']['code']}/"
                    + gr["docNo"][-13:].replace("/", ""),
                    "invoiceDate": d.isoformat(),
                    "lines": [
                        {
                            "receiptLineId": gl["id"],
                            "qty": str(float(gl["qtyAccepted"])),
                            "netPrice": gl["netPrice"],
                        }
                        for gl in gr["lines"]
                    ],
                },
            )
            if inv["status"] == "PENDING_APPROVAL":
                approve_all(self.finance, inv["docNo"])
        return {"GR": got} if got else {}

    def pay(self, d: date) -> dict[str, int]:
        """Pay supplier invoices falling due within 3 days (one payment per supplier)."""
        items = self.staff.get("/accounting/ap", status="OPEN", pageSize=200)["data"]
        due = (d + timedelta(days=3)).isoformat()
        by_sup: dict[str, list[dict]] = {}
        for it in items:
            if it["dueDate"] <= due and float(it["outstanding"]) > 0:
                by_sup.setdefault(it["supplier"]["id"], []).append(it)
        paid = 0
        for sid, its in sorted(by_sup.items()):
            pay = self.staff.post(
                "/accounting/payments",
                {
                    "supplierId": sid,
                    "cashAccountId": self.bank["id"],
                    "paymentDate": d.isoformat(),
                    "reference": f"TRF-{d:%y%m%d}-{paid + 1:02d}",
                    "bankFee": "6500",
                    "allocations": [{"apItemId": x["id"], "amount": x["outstanding"]} for x in its],
                },
            )
            if pay["status"] == "PENDING_APPROVAL":
                approve_all(self.finance, pay["docNo"])
            paid += 1
        return {"bayar supplier": paid} if paid else {}

    def day(self, d: date, rng: random.Random) -> dict[str, int]:
        out: dict[str, int] = {}
        if not calendar.wholesale_open(d):
            return out
        out |= self.receive(d, rng)
        if d.weekday() in ORDER_DAYS:
            out |= self.order(d, rng)
        if d.weekday() in (1, 4):  # finance pays twice a week
            out |= self.pay(d)
        return out
