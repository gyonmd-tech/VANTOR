"""Create dummy purchasing history through the API (run after seed-master & seed-stock).

    uv run seed-purchasing            # once; refuses when POs already exist (use --force)

Roles do their own steps: admin creates POs & receipts, `manajer.ops` (and `direktur` for
PO ≥ Rp 50 jt) approve, `manajer.keuangan` approves invoices that do not match. The demo users
come from the API seed when SEED_DEMO_PASSWORD is set.
"""

from __future__ import annotations

import argparse
import os
import sys
from datetime import date

import httpx

from vantor_data.env import load_env
from vantor_data.master.generate import generate
from vantor_data.purchasing.plan import plan_orders
from vantor_data.sim import clock as sim_clock


class Client:
    def __init__(self, base: str, username: str, password: str) -> None:
        self.http = sim_clock.attach(httpx.Client(base_url=base, timeout=120))
        r = self.http.post("/api/v1/auth/login", json={"username": username, "password": password})
        if r.status_code != 200:
            sys.exit(f"Login {username} gagal ({r.status_code}): {r.text}")
        self.csrf = r.json()["csrfToken"]
        self.username = username

    def get(self, url: str, **params: object):
        import time

        for attempt in range(4):  # a read under load may time out on the server: try again
            r = self.http.get(f"/api/v1{url}", params=params)
            if r.status_code < 500:
                break
            time.sleep(1 + 2 * attempt)
        if r.status_code != 200:
            sys.exit(f"GET {url} gagal ({r.status_code}): {r.text}")
        return r.json()

    def post(self, url: str, body: object, query: dict | None = None, method: str = "POST"):
        r = self.http.request(
            method, f"/api/v1{url}", json=body, params=query, headers={"x-csrf-token": self.csrf}
        )
        if r.status_code not in (200, 201):
            sys.exit(f"{method} {url} ({self.username}) gagal ({r.status_code}): {r.text}")
        return r.json()


def approve_all(c: Client, doc_no: str) -> bool:
    """Approve the pending request of a document if this user is the current approver."""
    page = c.get("/approvals", box="mine", pageSize=100)
    for req in page["data"]:
        if req["docNo"] == doc_no and req["canDecide"]:
            c.post(f"/approvals/{req['id']}/decide", {"decision": "APPROVE", "note": "Data dummy"})
            return True
    return False


def wait_status(c: Client, url: str, wanted: set[str], tries: int = 40) -> dict:
    import time

    for _ in range(tries):
        doc = c.get(url)
        if doc["status"] in wanted:
            return doc
        time.sleep(0.5)  # the approval outcome arrives through the outbox worker
    sys.exit(f"{url} tidak mencapai status {wanted}")


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")  # Windows consoles default to cp1252
    load_env()
    p = argparse.ArgumentParser(description="Data dummy pembelian → API")
    p.add_argument(
        "--api",
        default=os.environ.get(
            "API_ORIGIN", f"http://localhost:{os.environ.get('API_PORT', '4000')}"
        ),
    )
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--products", type=int, default=800, help="sama dengan seed-master")
    p.add_argument("--suppliers", type=int, default=6, help="jumlah supplier yang dipakai")
    p.add_argument("--force", action="store_true", help="tetap buat walau sudah ada PO")
    a = p.parse_args()

    admin_pw = os.environ.get("SEED_ADMIN_PASSWORD")
    demo_pw = os.environ.get("SEED_DEMO_PASSWORD")
    if not admin_pw or not demo_pw:
        sys.exit(
            "Isi SEED_ADMIN_PASSWORD dan SEED_DEMO_PASSWORD di .env "
            "(user demo dibuat oleh seed API)"
        )
    admin = Client(a.api, os.environ.get("SEED_ADMIN_USERNAME", "admin"), admin_pw)
    if admin.get("/purchasing/orders", pageSize=1)["meta"]["total"] and not a.force:
        print("Sudah ada PO — dilewati (pakai --force untuk menambah lagi).")
        return 0
    ops = Client(a.api, "manajer.ops", demo_pw)
    director = Client(a.api, "direktur", demo_pw)
    finance = Client(a.api, "manajer.keuangan", demo_pw)

    master = generate(a.products, customers=0, suppliers=12, seed=a.seed)
    retail = {
        x["kode_produk"]: int(x["harga"])
        for x in master.prices
        if x["daftar_harga"] == "RETAIL" and x["satuan"] == "PCS"
    }
    suppliers = [
        s for s in admin.get("/partners", role="supplier", pageSize=200)["data"] if s["isActive"]
    ][: a.suppliers]
    if not suppliers:
        sys.exit("Belum ada supplier — jalankan uv run seed-master dulu")
    sup_by_code = {s["code"]: s for s in suppliers}
    wh = next(w for w in admin.get("/inventory/warehouses") if w["code"] == "GD-CKR")

    # Product ids by code (5 pages of 200).
    ids: dict[str, str] = {}
    page = 1
    while True:
        res = admin.get("/products", page=page, pageSize=200)
        ids.update({x["code"]: x["id"] for x in res["data"]})
        if page * 200 >= res["meta"]["total"]:
            break
        page += 1

    plan = plan_orders(master.products, retail, list(sup_by_code), a.seed, date.today())
    counts: dict[str, int] = {}
    for n, o in enumerate(plan, 1):
        lines = [ln for ln in o.lines if ln.code in ids]
        body = {
            "supplierId": sup_by_code[o.supplier_code]["id"],
            "warehouseId": wh["id"],
            "orderDate": o.order_date,
            "expectedDate": o.expected_date,
            "notes": "Data dummy",
            "lines": [
                {
                    "productId": ids[ln.code],
                    "uomCode": ln.uom,
                    "qty": str(ln.qty),
                    "bonusQty": str(ln.bonus),
                    "price": str(ln.price),
                    "disc1": ln.disc1,
                    "disc2": ln.disc2,
                }
                for ln in lines
            ],
        }
        po = admin.post("/purchasing/orders", body)
        po = admin.post(f"/purchasing/orders/{po['id']}/submit", {"version": po["version"]})
        counts[o.scenario] = counts.get(o.scenario, 0) + 1
        if o.scenario == "pending":
            print(f"[{n}/{len(plan)}] {po['docNo']} menunggu approval")
            continue
        approve_all(ops, po["docNo"])
        if float(po["subtotal"]) >= 50_000_000:
            wait_status(admin, f"/purchasing/orders/{po['id']}", {"PENDING_APPROVAL", "APPROVED"})
            approve_all(director, po["docNo"])
        po = wait_status(admin, f"/purchasing/orders/{po['id']}", {"APPROVED"})
        if o.scenario == "approved":
            print(f"[{n}/{len(plan)}] {po['docNo']} disetujui, belum datang")
            continue

        partial = o.scenario == "partial"
        gr_lines = []
        for po_line, ln in zip(po["lines"], lines, strict=True):
            qty = ln.qty // 2 if partial else ln.qty
            if qty <= 0:
                continue
            gr_lines.append(
                {
                    "orderLineId": po_line["id"],
                    "qtyAccepted": str(qty),
                    "bonusQty": "0" if partial else str(ln.bonus),
                    "batchNo": ln.batch_no,
                    "expiryDate": ln.expiry,
                }
            )
        gr = admin.post(
            "/purchasing/receipts",
            {"orderId": po["id"], "deliveryNo": f"SJ-{po['docNo'][-5:]}", "lines": gr_lines},
        )
        if o.scenario in ("partial", "received"):
            print(
                f"[{n}/{len(plan)}] {po['docNo']} → {gr['docNo']} "
                f"({'sebagian' if partial else 'penuh'})"
            )
            continue

        inv_lines = []
        for k, gl in enumerate(gr["lines"]):
            price = float(gl["netPrice"])
            if o.scenario == "mismatch" and k == 0:
                price = round(price * 1.03, 2)  # factory billed 3% more → needs the finance manager
            inv_lines.append(
                {
                    "receiptLineId": gl["id"],
                    "qty": str(float(gl["qtyAccepted"])),
                    "netPrice": str(price),
                }
            )
        inv = admin.post(
            "/purchasing/invoices",
            {
                "supplierId": po["supplier"]["id"],
                "supplierInvoiceNo": f"INV/{o.supplier_code}/{po['docNo'][-5:]}",
                "invoiceDate": date.today().isoformat(),
                "lines": inv_lines,
            },
        )
        if inv["status"] == "PENDING_APPROVAL" and o.scenario != "mismatch":
            approve_all(finance, inv["docNo"])
        print(f"[{n}/{len(plan)}] {po['docNo']} → {gr['docNo']} → {inv['docNo']} ({inv['status']})")

    print("Selesai: " + ", ".join(f"{k} {v}" for k, v in counts.items()))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
