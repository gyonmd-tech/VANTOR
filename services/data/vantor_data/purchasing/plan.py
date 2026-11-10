"""Deterministic plan of dummy purchase orders (spec m3-purchasing C12).

Each supplier gets a few POs in different states so lists, the outstanding report, the dashboard
and approvals all have content. Prices: ~78% of the retail PCS price × units per carton, with the
tiered discounts and bonus goods factories typically give (ADR-015).
"""

from __future__ import annotations

import random
from dataclasses import dataclass, field
from datetime import date, timedelta

# What happens to each PO after it is created, in order of how far it gets.
SCENARIOS = ["pending", "approved", "partial", "received", "invoiced", "mismatch"]


@dataclass
class PlannedLine:
    code: str
    uom: str
    qty: int
    price: int
    disc1: str
    disc2: str
    bonus: int
    track_batch: bool
    batch_no: str | None
    expiry: str | None


@dataclass
class PlannedOrder:
    supplier_code: str
    scenario: str
    order_date: str
    expected_date: str
    lines: list[PlannedLine] = field(default_factory=list)


def plan_orders(
    products: list[dict[str, str]],
    retail_price: dict[str, int],
    supplier_codes: list[str],
    seed: int = 42,
    today: date | None = None,
    per_supplier: int = 3,
) -> list[PlannedOrder]:
    rng = random.Random(seed * 13 + 5)
    today = today or date.today()
    active = [p for p in products if p["aktif"] == "ya"]
    rng.shuffle(active)
    orders: list[PlannedOrder] = []
    cursor = 0
    for s_index, sup in enumerate(supplier_codes):
        for k in range(per_supplier):
            scenario = SCENARIOS[(s_index * per_supplier + k) % len(SCENARIOS)]
            ordered = today - timedelta(days=rng.randint(1, 20))
            o = PlannedOrder(
                supplier_code=sup,
                scenario=scenario,
                order_date=ordered.isoformat(),
                expected_date=(ordered + timedelta(days=rng.randint(2, 10))).isoformat(),
            )
            for _ in range(rng.randint(3, 8)):
                p = active[cursor % len(active)]
                cursor += 1
                factor = int(p["faktor_3"] or 1)
                unit_cost = max(100, round(retail_price.get(p["kode"], 5_000) * 0.78))
                price = round(unit_cost * factor / 100) * 100
                qty = rng.randint(5, 40)
                d1 = rng.choice(["0", "5", "10", "10"])
                d2 = rng.choice(["0", "0", "2"]) if d1 != "0" else "0"
                bonus = qty // 10 if rng.random() < 0.25 else 0
                track = p["lacak_batch"] == "ya"
                ed = today + timedelta(days=rng.randint(120, 540))
                o.lines.append(
                    PlannedLine(
                        code=p["kode"],
                        uom=p["satuan_3"],
                        qty=qty,
                        price=price,
                        disc1=d1,
                        disc2=d2,
                        bonus=bonus,
                        track_batch=track,
                        batch_no=f"P{ed:%y%m}{rng.randint(100, 999)}" if track else None,
                        expiry=ed.isoformat() if track else None,
                    )
                )
            orders.append(o)
    return orders
