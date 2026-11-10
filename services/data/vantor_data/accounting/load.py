"""Create dummy finance activity through the API (run after seed-purchasing).

    uv run seed-accounting            # once; skipped when cash vouchers already exist (use --force)

`staf.keuangan` records capital, cash top-ups to the stores, monthly expenses and supplier
payments; `manajer.keuangan` approves what needs approval (payments, vouchers >= Rp 5 jt).
"""

from __future__ import annotations

import argparse
import os
import sys
import time
from datetime import date

from vantor_data.accounting.plan import STORES, plan_expenses
from vantor_data.env import load_env
from vantor_data.purchasing.load import Client, approve_all


def approve(fm: Client, doc: dict, url: str, staff: Client) -> dict:
    if doc["status"] != "PENDING_APPROVAL":
        return doc
    approve_all(fm, doc["docNo"])
    for _ in range(40):  # the outcome arrives through the outbox worker
        cur = staff.get(f"{url}/{doc['id']}")
        if cur["status"] != "PENDING_APPROVAL":
            return cur
        time.sleep(0.5)
    sys.exit(f"{doc['docNo']} tidak diposting")


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")  # Windows consoles default to cp1252
    load_env()
    p = argparse.ArgumentParser(description="Data dummy keuangan → API")
    p.add_argument(
        "--api",
        default=os.environ.get(
            "API_ORIGIN", f"http://localhost:{os.environ.get('API_PORT', '4000')}"
        ),
    )
    p.add_argument("--months", type=int, default=3)
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--force", action="store_true")
    a = p.parse_args()
    pw = os.environ.get("SEED_DEMO_PASSWORD")
    if not pw:
        sys.exit("Isi SEED_DEMO_PASSWORD di .env (user demo dibuat oleh seed API)")
    staff = Client(a.api, "staf.keuangan", pw)
    fm = Client(a.api, "manajer.keuangan", pw)
    if staff.get("/accounting/cash-vouchers", pageSize=1)["meta"]["total"] and not a.force:
        print("Sudah ada bukti kas — dilewati (pakai --force untuk menambah lagi).")
        return 0

    accounts = {x["code"]: x["id"] for x in staff.get("/accounting/accounts/postable")}
    branches = {b["code"]: b["id"] for b in staff.get("/branches")}
    cash = {c["code"]: c for c in staff.get("/accounting/cash-accounts")}
    bank = cash["BCA-OPS"]
    store_cash = {
        "HO": cash["KAS-HO"],
        "TK-BKS": cash["KAS-BKS"],
        "TK-CBT": cash["KAS-CBT"],
        "TK-TMB": cash["KAS-TMB"],
    }
    today = date.today()
    plan = plan_expenses(today, a.months, a.seed)
    start = min(v.date for v in plan) if plan else today.isoformat()

    def voucher(body: dict) -> dict:
        v = staff.post("/accounting/cash-vouchers", body)
        return approve(fm, v, "/accounting/cash-vouchers", staff)

    v = voucher(
        {
            "kind": "IN",
            "cashAccountId": bank["id"],
            "voucherDate": start,
            "description": "Setoran modal kerja",
            "partyName": "Pemegang saham",
            "lines": [
                {
                    "accountId": accounts["3-1000"],
                    "branchId": branches["HO"],
                    "amount": "2500000000",
                }
            ],
        }
    )
    print(f"{v['docNo']} setoran modal ({v['status']})")
    for code in ["HO", *STORES]:
        v = voucher(
            {
                "kind": "TRANSFER",
                "cashAccountId": bank["id"],
                "toCashAccountId": store_cash[code]["id"],
                "voucherDate": start,
                "description": f"Isi kas {code}",
                "amount": "20000000",
            }
        )
        print(f"{v['docNo']} isi kas {code} ({v['status']})")

    for n, e in enumerate(plan, 1):
        src = bank if e.paid_from == "bank" else store_cash.get(e.branch, store_cash["HO"])
        v = voucher(
            {
                "kind": "OUT",
                "cashAccountId": src["id"],
                "voucherDate": e.date,
                "description": e.description,
                "lines": [
                    {
                        "accountId": accounts[e.account_code],
                        "branchId": branches[e.branch],
                        "amount": str(e.amount),
                    }
                ],
            }
        )
        if n % 10 == 0 or n == len(plan):
            print(f"[{n}/{len(plan)}] biaya operasional ({v['docNo']})")

    # Supplier payments: settle the oldest open invoices of each supplier, the last one partly.
    items = staff.get("/accounting/ap", status="OPEN", pageSize=200)["data"]
    by_sup: dict[str, list[dict]] = {}
    for it in items:
        by_sup.setdefault(it["supplier"]["id"], []).append(it)
    paid = 0
    for k, (sid, its) in enumerate(sorted(by_sup.items())):
        if k % 2 == 1:
            continue  # leave some suppliers unpaid so the due list has content
        its.sort(key=lambda x: x["dueDate"])
        allocs = [{"apItemId": x["id"], "amount": x["outstanding"]} for x in its[:-1]]
        last = its[-1]
        allocs.append(
            {"apItemId": last["id"], "amount": f"{round(float(last['outstanding']) * 0.4, 2):.2f}"}
        )
        pay = staff.post(
            "/accounting/payments",
            {
                "supplierId": sid,
                "cashAccountId": bank["id"],
                "paymentDate": today.isoformat(),
                "reference": f"TRF-{today:%y%m%d}-{k + 1:02d}",
                "bankFee": "6500",
                "allocations": allocs,
            },
        )
        pay = approve(fm, pay, "/accounting/payments", staff)
        paid += 1
        print(
            f"{pay['docNo']} bayar {its[0]['supplier']['code']} "
            f"{len(allocs)} tagihan ({pay['status']})"
        )

    print(f"Selesai: {len(plan)} biaya, {paid} pembayaran")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
