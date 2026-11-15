"""Finance actor (spec m8 D2): starting capital, monthly operating costs, store cash to the bank,
QRIS/EDC settlements, and the month-end close that keeps the simulation moving forward in time
(a closed month cannot be written to — ADR-030 §3)."""

from __future__ import annotations

import time
from datetime import date, timedelta

from vantor_data.accounting.plan import EXPENSES, STORES
from vantor_data.distribution.load import try_post
from vantor_data.purchasing.load import Client, approve_all
from vantor_data.sim import calendar


class Finance:
    def __init__(self, ctx, admin: Client) -> None:  # noqa: ANN001
        self.ctx, self.admin = ctx, admin
        self.staff = Client(ctx.api, "staf.keuangan", ctx.demo_pw)
        self.fm = Client(ctx.api, "manajer.keuangan", ctx.demo_pw)
        self.accounts = {
            x["code"]: x["id"] for x in self.staff.get("/accounting/accounts/postable")
        }
        self.branches = {b["code"]: b["id"] for b in self.staff.get("/branches")}
        cash = {c["code"]: c for c in self.staff.get("/accounting/cash-accounts")}
        self.bank = cash["BCA-OPS"]
        self.store_cash = {
            "HO": cash["KAS-HO"],
            "TK-BKS": cash["KAS-BKS"],
            "TK-CBT": cash["KAS-CBT"],
            "TK-TMB": cash["KAS-TMB"],
        }
        self.stores = admin.get("/store/stores")

    def _voucher(self, body: dict) -> None:
        v = try_post(
            self.staff, "/accounting/cash-vouchers", body, body.get("description", "voucher")
        )
        if v and v["status"] == "PENDING_APPROVAL":
            approve_all(self.fm, v["docNo"])

    def opening(self, d: date) -> dict[str, int]:
        self._voucher(
            {
                "kind": "IN",
                "cashAccountId": self.bank["id"],
                "voucherDate": d.isoformat(),
                "description": "Setoran modal kerja",
                "partyName": "Pemegang saham",
                "lines": [
                    {
                        "accountId": self.accounts["3-1000"],
                        "branchId": self.branches["HO"],
                        "amount": "5000000000",
                    }
                ],
            }
        )
        for code in ["HO", *STORES]:
            self._voucher(
                {
                    "kind": "TRANSFER",
                    "cashAccountId": self.bank["id"],
                    "toCashAccountId": self.store_cash[code]["id"],
                    "voucherDate": d.isoformat(),
                    "description": f"Isi kas {code}",
                    "amount": "20000000",
                }
            )
        return {"modal": 1}

    def expenses(self, d: date) -> dict[str, int]:
        n = 0
        for account, label, day, amounts, paid_from in EXPENSES:
            if d.day != day:
                continue
            for branch, amount in amounts.items():
                if branch not in self.branches:
                    continue
                src = (
                    self.bank
                    if paid_from == "bank"
                    else self.store_cash.get(branch, self.store_cash["HO"])
                )
                grow = 1 + 0.004 * (
                    (d.year - self.ctx.start.year) * 12 + d.month - self.ctx.start.month
                )
                self._voucher(
                    {
                        "kind": "OUT",
                        "cashAccountId": src["id"],
                        "voucherDate": d.isoformat(),
                        "description": f"{label} {d:%m/%Y}",
                        "lines": [
                            {
                                "accountId": self.accounts[account],
                                "branchId": self.branches[branch],
                                "amount": str(round(amount * grow, -3)),
                            }
                        ],
                    }
                )
                n += 1
        return {"biaya": n} if n else {}

    def store_money(self, d: date) -> dict[str, int]:
        """Yesterday's store cash to the bank; yesterday's QRIS/EDC settlements."""
        banks = self.admin.get("/store/banks")
        if not banks:
            return {}
        bank = banks[0]["id"]
        n = 0
        for s in self.stores:
            safe = self.admin.get("/store/safe", branchId=s["id"])
            amount = (
                int(float(safe["balance"])) // 100000 * 100000 - 500000
            )  # keep a float in the safe
            if amount >= 100000:
                if try_post(
                    self.admin,
                    "/store/deposits",
                    {
                        "branchId": s["id"],
                        "bankCashAccountId": bank,
                        "depositDate": d.isoformat(),
                        "amountTaken": str(amount),
                        "amountReceived": str(amount),
                        "reference": f"SLIP-{s['code']}-{d}",
                    },
                    "setoran toko",
                ):
                    n += 1
        y = (d - timedelta(days=1)).isoformat()
        for p in self.admin.get("/store/providers"):
            if not p["isActive"]:
                continue
            pv = self.admin.get(
                "/store/settlements/preview", providerId=p["id"], dateFrom=y, dateTo=y
            )
            if pv["payments"] + pv["refunds"] == 0:
                continue
            if try_post(
                self.admin,
                "/store/settlements",
                {
                    "providerId": p["id"],
                    "dateFrom": y,
                    "dateTo": y,
                    "bankCashAccountId": p["bankCashAccount"]["id"]
                    if p["bankCashAccount"]
                    else bank,
                    "settleDate": d.isoformat(),
                    "receivedAmount": pv["expectedNet"],
                },
                "pencairan",
            ):
                n += 1
        return {"setoran/cair": n} if n else {}

    def close_month(self, d: date) -> dict[str, int]:
        time.sleep(1)  # let the outbox post the month's last events
        ok = try_post(
            self.fm,
            "/accounting/periods/close",
            {"year": d.year, "month": d.month},
            f"tutup {d:%m/%Y}",
        )
        return {"tutup buku": 1} if ok else {"tutup buku gagal": 1}

    def day(self, d: date, first: bool) -> dict[str, int]:
        out: dict[str, int] = {}
        if first:
            out |= self.opening(d)
        out |= self.expenses(d)
        if calendar.wholesale_open(d):
            out |= self.store_money(d)
        return out
