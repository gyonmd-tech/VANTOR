"""Deterministic plan of delivery trips and what happens on the road (spec m6-distribution D12)."""

from __future__ import annotations

import random
from dataclasses import dataclass, field

OUTCOMES = ["FULL", "FULL", "FULL", "PARTIAL", "FULL", "REJECTED"]
# How far each trip gets; the last three stay open so the demo has work for every role.
END_STATES = ["RETURNED", "DEPARTED", "PLANNED"]
FUEL = [120_000, 150_000, 180_000, 200_000, 250_000]
TOLL = [25_000, 34_500, 48_000, 62_000]


@dataclass
class PlannedLine:
    product_index: int
    qty: int


@dataclass
class PlannedDrop:
    customer_index: int
    lines: list[PlannedLine] = field(default_factory=list)
    outcome: str = "FULL"
    """Collect half of the fresh invoice in cash (non-COD customers only)."""
    collect: bool = False


@dataclass
class PlannedTrip:
    days_ago: int
    vehicle_index: int
    driver_index: int
    helper_index: int | None
    cash_advance: int
    drops: list[PlannedDrop] = field(default_factory=list)
    with_transfer: bool = False
    with_return_pickup: bool = False
    expenses: list[tuple[str, int]] = field(default_factory=list)
    """An expense at/above the approval limit: None, 'APPROVE' or 'REJECT'."""
    big_expense: str | None = None
    shortage: int = 0
    end_state: str = "SETTLED"
    swap_first_line: bool = False
    short_one: bool = False


def plan_trips(
    n_customers: int,
    n_products: int,
    n: int = 10,
    seed: int = 42,
    n_vehicles: int = 4,
    n_drivers: int = 6,
    n_helpers: int = 3,
) -> list[PlannedTrip]:
    """`n` trips over about two weeks; indexes point into the loader's sorted master lists."""
    rng = random.Random(seed * 31 + 7)
    out: list[PlannedTrip] = []
    for i in range(n):
        open_slot = i - (n - len(END_STATES))  # ≥ 0 for the last trips
        # The two open "driver" trips go to the drivers who have a login (index 0 and 1).
        driver = (0, 1, 0)[open_slot] if open_slot >= 0 else rng.randrange(n_drivers)
        t = PlannedTrip(
            days_ago=max(0, 13 - (i * 14) // max(1, n)),
            vehicle_index=i % n_vehicles,
            driver_index=driver if open_slot != 0 else rng.randrange(2, n_drivers),
            helper_index=rng.randrange(n_helpers) if rng.random() < 0.7 else None,
            cash_advance=rng.choice([200_000, 300_000, 400_000]),
            end_state=END_STATES[open_slot] if open_slot >= 0 else "SETTLED",
        )
        customers = rng.sample(range(n_customers), k=min(n_customers, rng.randint(2, 4)))
        for k, ci in enumerate(customers):
            d = PlannedDrop(customer_index=ci, outcome=OUTCOMES[(i * 3 + k) % len(OUTCOMES)])
            for pi in rng.sample(range(n_products), k=min(n_products, rng.randint(1, 3))):
                d.lines.append(PlannedLine(pi, rng.choice([2, 3, 5, 6, 10])))
            d.collect = d.outcome != "REJECTED" and rng.random() < 0.3
            t.drops.append(d)
        t.with_transfer = i % 3 == 1
        t.with_return_pickup = i in (3, 6)
        t.expenses.append(("BBM", rng.choice(FUEL)))
        if rng.random() < 0.6:
            t.expenses.append(("TOL_PARKIR", rng.choice(TOLL)))
        if i == 2:
            t.big_expense = "APPROVE"
        elif i == 5:
            t.big_expense = "REJECT"
        t.shortage = 5_000 if i in (1, 4) else 0
        t.swap_first_line = i == 0
        t.short_one = i == 2
        out.append(t)
    return out
