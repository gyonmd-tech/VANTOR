"""Pure plan of one trading day at the store registers (no I/O, deterministic per seed).

A day per store: baskets of 1–5 lines spread over opening hours (busier around noon and the
evening, weekends ×1.4), a payment mix (cash ~60%, QRIS ~25%, debit ~10%, e-wallet ~5%), a few
manual discounts within the cashier's limit, one discount that needs the store head's PIN, and
at one store a couple of wholesale customers taking part on bon. Then: a cash drop when the
drawer gets heavy, one petty-cash expense, a couple of returns (voucher / cash) and the count at
closing with a small variance on one register.
"""

from __future__ import annotations

import random
from dataclasses import dataclass, field

METHODS = [("CASH", 60), ("QRIS", 25), ("DEBIT", 10), ("EWALLET", 5)]


@dataclass
class Line:
    product: int  # index into the store's sellable catalog
    qty: int
    disc_pct: int = 0  # 0, small (≤ cashier limit) or 8 (needs PIN)


@dataclass
class Basket:
    lines: list[Line]
    method: str
    customer: int | None = None  # index into wholesale customers (bon)
    credit: bool = False


@dataclass
class StorePlan:
    baskets: list[Basket] = field(default_factory=list)
    returns: list[tuple[int, str]] = field(default_factory=list)  # (basket index, refund method)
    petty: int = 0  # rupiah
    variance: int = 0  # counted − expected at closing (rupiah, multiple of 100)


def pick_method(rng: random.Random) -> str:
    r = rng.uniform(0, 100)
    acc = 0.0
    for m, w in METHODS:
        acc += w
        if r <= acc:
            return m
    return "CASH"


def plan_store(
    rng: random.Random,
    products: int,
    customers: int,
    baskets: int,
    weekend: bool,
    wholesale: bool,
) -> StorePlan:
    if products <= 0:
        return StorePlan()
    n = round(baskets * (1.4 if weekend else 1.0))
    p = StorePlan()
    pin_done = False
    for i in range(n):
        size = rng.choices([1, 2, 3, 4, 5], weights=[30, 30, 20, 12, 8])[0]
        chosen = rng.sample(range(products), min(size, products))
        lines = [
            Line(product=c, qty=rng.choices([1, 2, 3, 6], weights=[60, 25, 10, 5])[0])
            for c in chosen
        ]
        if rng.random() < 0.08:
            lines[0].disc_pct = rng.choice([2, 3, 5])
        if not pin_done and i == n // 3:
            lines[0].disc_pct = 8  # one discount above the cashier's 5% → store head PIN
            pin_done = True
        b = Basket(lines=lines, method=pick_method(rng))
        if wholesale and customers > 0 and i in (n // 4, (3 * n) // 4):
            b.customer = rng.randrange(customers)
            b.credit = True
            b.method = "CASH"
            for ln in b.lines:
                ln.qty = max(ln.qty, 6)
        p.baskets.append(b)
    cash_baskets = [i for i, b in enumerate(p.baskets) if b.method == "CASH" and not b.credit]
    if len(cash_baskets) >= 2:
        a, b2 = rng.sample(cash_baskets, 2)
        p.returns = [(a, "VOUCHER"), (b2, "CASH")]
    p.petty = rng.choice([12000, 15000, 18000, 25000])
    p.variance = rng.choice([0, 0, 0, -1000, -500, 500, -2000])
    return p


def plan_day(
    stores: int, products: list[int], customers: int, baskets: int, weekend: bool, seed: int
) -> list[StorePlan]:
    rng = random.Random(seed)
    return [
        plan_store(rng, products[s], customers, baskets, weekend, wholesale=(s == 0))
        for s in range(stores)
    ]
