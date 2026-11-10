"""Deterministic plan of cash vouchers (spec m4-accounting C12).

Monthly operating costs of a distributor with a head office, a DC and three stores. Amounts get a
small random spread so months differ; dates never lie in the future.
"""

from __future__ import annotations

import random
from dataclasses import dataclass
from datetime import date

STORES = ["TK-BKS", "TK-CBT", "TK-TMB"]

# (account code, label, day of month, {branch: base amount}, paid from: "bank" | "kas")
EXPENSES: list[tuple[str, str, int, dict[str, int], str]] = [
    (
        "6-1100",
        "Gaji & tunjangan",
        25,
        {"HO": 85_000_000, "DC-CKR": 62_000_000, **{s: 24_000_000 for s in STORES}},
        "bank",
    ),
    ("6-1200", "Sewa ruko", 5, {s: 15_000_000 for s in STORES}, "bank"),
    (
        "6-1300",
        "Listrik, air & telepon",
        20,
        {"HO": 4_200_000, "DC-CKR": 9_500_000, **{s: 3_100_000 for s in STORES}},
        "bank",
    ),
    ("6-1400", "BBM armada", 15, {"DC-CKR": 12_000_000}, "bank"),
    ("6-1500", "Servis kendaraan", 18, {"DC-CKR": 3_500_000}, "bank"),
    ("6-1600", "ATK & perlengkapan", 10, {"HO": 1_400_000, **{s: 450_000 for s in STORES}}, "kas"),
    ("6-1700", "Promosi toko", 12, {s: 1_800_000 for s in STORES}, "kas"),
]


@dataclass(frozen=True)
class PlannedVoucher:
    date: str
    account_code: str
    branch: str
    amount: int
    description: str
    paid_from: str  # "bank" or "kas"


def months_back(today: date, n: int) -> list[tuple[int, int]]:
    out = []
    y, m = today.year, today.month
    for _ in range(n):
        out.append((y, m))
        y, m = (y - 1, 12) if m == 1 else (y, m - 1)
    return list(reversed(out))


def plan_expenses(today: date, months: int = 3, seed: int = 42) -> list[PlannedVoucher]:
    rng = random.Random(seed * 31 + 7)
    out: list[PlannedVoucher] = []
    for y, m in months_back(today, months):
        for code, label, dom, per_branch, paid_from in EXPENSES:
            d = date(y, m, min(dom, 28))
            if d > today:
                continue
            for branch, base in per_branch.items():
                amount = int(round(base * rng.uniform(0.92, 1.08), -3))
                out.append(
                    PlannedVoucher(
                        d.isoformat(),
                        code,
                        branch,
                        amount,
                        f"{label} {d:%m/%Y} — {branch}",
                        paid_from,
                    )
                )
    out.sort(key=lambda v: (v.date, v.branch, v.account_code))
    return out
