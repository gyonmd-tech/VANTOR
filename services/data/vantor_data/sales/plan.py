"""Deterministic plan of wholesale orders and what happens to them (spec m5-sales C12)."""

from __future__ import annotations

import random
from dataclasses import dataclass, field

PAYMENTS = ["TRANSFER", "TRANSFER", "FIELD_CASH", "GIRO", "PARTIAL", "NONE"]


@dataclass
class PlannedLine:
    product_code: str
    qty: int
    disc_pct: str


@dataclass
class PlannedOrder:
    customer_code: str
    days_ago: int
    lines: list[PlannedLine] = field(default_factory=list)
    reject_one: bool = False
    payment: str = "NONE"
    returns_one: bool = False


def plan_orders(
    customer_codes: list[str], product_codes: list[str], n: int = 30, seed: int = 42
) -> list[PlannedOrder]:
    rng = random.Random(seed * 17 + 3)
    out: list[PlannedOrder] = []
    for i in range(n):
        o = PlannedOrder(customer_code=rng.choice(customer_codes), days_ago=rng.randint(0, 20))
        for code in rng.sample(product_codes, k=min(len(product_codes), rng.randint(2, 5))):
            disc = "3" if rng.random() < 0.12 else "0"
            o.lines.append(PlannedLine(code, rng.choice([1, 2, 3, 5, 10, 12]), disc))
        o.reject_one = rng.random() < 0.15
        o.payment = PAYMENTS[i % len(PAYMENTS)]
        o.returns_one = i in (4, 11)
        out.append(o)
    return out
