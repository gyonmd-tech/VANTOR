"""Create dummy wholesale sales through the API (run after seed-purchasing / accounting).

    uv run seed-sales            # once; skipped when sales orders already exist (use --force)

Each role does its own step: salesmen take orders (and collect cash in the field), the sales
manager approves, the warehouse head ships and confirms, finance records receipts & deposits.
"""

from __future__ import annotations

import argparse
import os
import sys
import time
from datetime import date, timedelta

from vantor_data.env import load_env
from vantor_data.purchasing.load import Client, approve_all
from vantor_data.sales.plan import plan_orders


def safe(c: Client, url: str, body: dict, label: str) -> dict | None:
    """POST that reports a business error and carries on (dummy data must not stop halfway)."""
    r = c.http.post(f"/api/v1{url}", json=body, headers={"x-csrf-token": c.csrf})
    if r.status_code in (200, 201):
        return r.json()
    print(f"  ! {label}: {r.json().get('detail', r.text)[:100]}")
    return None


def wait(c: Client, url: str, ok: set[str], tries: int = 40) -> dict:
    for _ in range(tries):
        d = c.get(url)
        if d["status"] in ok:
            return d
        time.sleep(0.5)  # approval outcomes arrive through the outbox worker
    sys.exit(f"{url} tidak mencapai {ok}")


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")  # Windows consoles default to cp1252
    load_env()
    p = argparse.ArgumentParser(description="Data dummy penjualan grosir → API")
    p.add_argument(
        "--api",
        default=os.environ.get(
            "API_ORIGIN", f"http://localhost:{os.environ.get('API_PORT', '4000')}"
        ),
    )
    p.add_argument("--orders", type=int, default=30)
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--force", action="store_true")
    a = p.parse_args()
    admin_pw, pw = os.environ.get("SEED_ADMIN_PASSWORD"), os.environ.get("SEED_DEMO_PASSWORD")
    if not admin_pw or not pw:
        sys.exit("Isi SEED_ADMIN_PASSWORD dan SEED_DEMO_PASSWORD di .env")
    admin = Client(a.api, os.environ.get("SEED_ADMIN_USERNAME", "admin"), admin_pw)
    if admin.get("/sales/orders", pageSize=1)["meta"]["total"] and not a.force:
        print("Sudah ada sales order — dilewati (pakai --force untuk menambah lagi).")
        return 0
    sm = {u: Client(a.api, u, pw) for u in ("salesman.1", "salesman.2")}
    mgr = Client(a.api, "manajer.sales", pw)
    gh = Client(a.api, "kepala.gudang", pw)
    fin = Client(a.api, "staf.keuangan", pw)
    salesmen = {s["username"]: s["id"] for s in admin.get("/sales/salesmen")}

    # Wholesale customers get a salesman (alternating) — SAL-R09.
    customers = [
        c
        for c in admin.get("/partners", role="customer", pageSize=200)["data"]
        if c["isActive"]
        and c["customer"]
        and c["customer"]["priceList"]
        and c["customer"]["priceList"]["code"].startswith("GROSIR")
    ][:40]
    owner: dict[str, str] = {}
    for i, c in enumerate(customers):
        u = "salesman.1" if i % 2 == 0 else "salesman.2"
        owner[c["code"]] = u
        if (c["customer"].get("salesman") or {}).get("id") == salesmen[u]:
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
            "salesmanId": salesmen[u],
        }
        body["supplier"] = c["supplier"]
        admin.post(f"/partners/{c['id']}", body, query={"version": c["version"]}, method="PUT")
    by_code = {c["code"]: c for c in customers}
    wh = next(w for w in admin.get("/inventory/warehouses") if w["code"] == "GD-CKR")

    # Products with stock in the DC (stock list) that have a DUS unit price in GROSIR lists.
    stock = admin.get("/inventory/stock", warehouseId=wh["id"], pageSize=200)["data"]
    prods = {
        s["product"]["code"]: s["product"]["id"]
        for s in stock
        if float(s.get("qtyAvailable", s.get("qtyOnHand", 0))) > 400
    }
    codes = sorted(prods)[:60]
    if not codes or not customers:
        sys.exit("Belum ada stok/pelanggan — jalankan seed-master & seed-stock dulu")
    detail = {pc: admin.get(f"/products/{prods[pc]}") for pc in codes}

    today = date.today()
    plan = plan_orders(sorted(by_code), codes, a.orders, a.seed)
    invoices: list[tuple[dict, str, object]] = []
    done = 0
    for n, o in enumerate(plan, 1):
        c = by_code[o.customer_code]
        who = sm[owner[o.customer_code]]
        lines = []
        for ln in o.lines:
            uoms = [
                u["uomCode"]
                for u in sorted(
                    detail[ln.product_code]["uoms"], key=lambda u: float(u["factorToBase"])
                )
            ]
            uom = uoms[-1] if uoms else detail[ln.product_code]["baseUom"]
            lines.append(
                {
                    "productId": prods[ln.product_code],
                    "uomCode": uom,
                    "qty": str(ln.qty),
                    "discPct": ln.disc_pct,
                }
            )
        body = {
            "customerId": c["id"],
            "warehouseId": wh["id"],
            "orderDate": today.isoformat(),  # dummy price lists start recently
            "lines": lines,
        }
        r = who.http.post("/api/v1/sales/orders", json=body, headers={"x-csrf-token": who.csrf})
        if r.status_code != 201:
            print(f"[{n}] dilewati: {r.json().get('detail', r.text)[:90]}")
            continue
        so = r.json()
        r = who.http.post(
            f"/api/v1/sales/orders/{so['id']}/submit",
            json={"version": so["version"]},
            headers={"x-csrf-token": who.csrf},
        )
        if r.status_code != 200:
            who.post(f"/sales/orders/{so['id']}/cancel", {"version": so["version"]})
            print(f"[{n}] {so['docNo']} batal: {r.json().get('detail', '')[:80]}")
            continue
        so = r.json()
        if so["status"] == "PENDING_APPROVAL":
            approve_all(mgr, so["docNo"])
            so = wait(gh, f"/sales/orders/{so['id']}", {"CONFIRMED", "DRAFT"})
            if so["status"] != "CONFIRMED":
                print(f"[{n}] {so['docNo']} tidak terkonfirmasi")
                continue
        d = gh.post(
            "/sales/deliveries",
            {
                "orderId": so["id"],
                "deliveryDate": today.isoformat(),
                "lines": [{"orderLineId": ln["id"], "qty": ln["qty"]} for ln in so["lines"]],
            },
        )
        # M6 (DST-R03): pick to STAGING first, then the delivery may leave.
        pl = gh.post(
            "/distribution/pick-lists", {"warehouseId": wh["id"], "deliveryIds": [d["id"]]}
        )
        for ln in pl["lines"]:
            gh.post(f"/distribution/pick-lists/{pl['id']}/lines/{ln['id']}/pick", {})
        d = gh.post(f"/sales/deliveries/{d['id']}/depart", {})
        acc = []
        for k, dl in enumerate(d["lines"]):
            q = float(dl["qty"])
            if o.reject_one and k == 0 and q > 1:
                q -= 1
            acc.append({"deliveryLineId": dl["id"], "qtyAccepted": str(q)})
        d = gh.post(
            f"/sales/deliveries/{d['id']}/confirm",
            {"receiverName": f"Pemilik {c['name'][:30]}", "lines": acc},
        )
        if d.get("invoice"):
            invoices.append((c, d["invoice"]["id"], o))
        done += 1
        print(
            f"[{n}/{len(plan)}] {so['docNo']} → {d['docNo']} → "
            f"{d['invoice']['docNo'] if d.get('invoice') else 'ditolak'}"
        )

    bca = next(x for x in fin.get("/accounting/cash-accounts") if x["code"] == "BCA-OPS")
    kas = next(x for x in fin.get("/accounting/cash-accounts") if x["code"] == "KAS-HO")
    for c, inv_id, o in invoices:
        inv = fin.get(f"/sales/invoices/{inv_id}")
        out = float(inv["outstanding"])
        if out <= 0 or o.payment == "NONE":
            continue
        base = {"customerId": c["id"], "receiptDate": today.isoformat(), "allocations": []}
        if o.payment == "FIELD_CASH":
            body = {**base, "method": "CASH", "amount": f"{out:.2f}"}
            safe(sm[owner[c["code"]]], "/sales/collections", body, inv["docNo"])
        elif o.payment == "GIRO":
            body = {
                **base,
                "method": "GIRO",
                "amount": f"{out:.2f}",
                "giroNo": f"GR{inv['docNo'][-5:]}",
                "giroBank": "BRI",
                "giroDueDate": (today + timedelta(days=10)).isoformat(),
            }
            safe(fin, "/sales/receipts", body, inv["docNo"])
        else:
            amt = out if o.payment == "TRANSFER" else round(out * 0.5, 2)
            body = {
                **base,
                "method": "TRANSFER",
                "cashAccountId": bca["id"],
                "amount": f"{amt:.2f}",
                "reference": f"TRF {inv['docNo'][-5:]}",
            }
            safe(fin, "/sales/receipts", body, inv["docNo"])

    for k, (u, sid) in enumerate(sorted(salesmen.items())):
        recs = fin.get("/sales/receipts", collectorId=sid, undeposited="true", pageSize=200)["data"]
        if not recs:
            continue
        cash = sum(float(r["amount"]) for r in recs if r["method"] != "GIRO")
        short = 5000 if k == 0 and cash > 5000 else 0
        dep = fin.post(
            "/sales/deposits",
            {
                "salesmanId": sid,
                "cashAccountId": kas["id"],
                "depositDate": today.isoformat(),
                "receivedCash": f"{cash - short:.2f}",
                "reason": "Kembalian kurang" if short else None,
                "receiptIds": [r["id"] for r in recs],
            },
        )
        print(f"{dep['docNo']} setoran {u}: {dep['receivedCash']} (kurang {dep['shortage']})")

    for c, inv_id, o in invoices:
        if not o.returns_one:
            continue
        inv = fin.get(f"/sales/invoices/{inv_id}")
        line = next((ln for ln in inv["lines"] if not ln["isBonus"]), None)
        if not line:
            continue
        r = sm[owner[c["code"]]].post(
            "/sales/returns",
            {
                "invoiceId": inv_id,
                "reason": "RUSAK",
                "lines": [{"invoiceLineId": line["id"], "qty": "1"}],
            },
        )
        approve_all(mgr, r["docNo"])
        r = wait(gh, f"/sales/returns/{r['id']}", {"APPROVED"})
        r = gh.post(
            f"/sales/returns/{r['id']}/receive",
            {"lines": [{"lineId": r["lines"][0]["id"], "qtyGood": "0", "qtyDamaged": "1"}]},
        )
        print(f"{r['docNo']} retur diterima")

    print(f"Selesai: {done} SO terkirim, {len(invoices)} faktur")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
