"""Opening stock & reorder points for the dummy products (spec m2-inventory C4, C9).

Rules mirror ADR-013: the DC (GD-CKR) keeps batches with an expiry for batch-tracked products,
spread over its storage racks; stores keep stock without batches on the display rack and the back
store. A few DC batches are close to (or past) their expiry so the Exceptions screen has content.
"""

from __future__ import annotations

import random
from dataclasses import dataclass, field
from datetime import date, timedelta

DC = "GD-CKR"
DC_RACKS = ["A-01-01", "A-01-02", "B-01-01"]
STORES = ["GD-BKS", "GD-CBT", "GD-TMB"]


@dataclass
class StockDataset:
    stocks: list[dict[str, str]] = field(default_factory=list)
    reorder: list[dict[str, str]] = field(default_factory=list)


def _carton(product: dict[str, str]) -> int:
    """Pieces per largest unit (DUS/KARTON/...), the unit the DC stores in."""
    return int(product["faktor_3"] or 1)


def generate_stock(
    products: list[dict[str, str]],
    retail_price: dict[str, int],
    seed: int = 42,
    today: date | None = None,
) -> StockDataset:
    rng = random.Random(seed * 7 + 1)
    today = today or date.today()
    ds = StockDataset()

    for p in products:
        if p["aktif"] != "ya":
            continue
        code = p["kode"]
        carton = _carton(p)
        # Cost ≈ 78% of the retail PCS price (distributor margin), per PCS, rounded to Rp 10.
        base_cost = max(100, round(retail_price.get(code, 5_000) * 0.78 / 10) * 10)

        # ── DC: 1–3 batches for batch-tracked products, one lot otherwise ───────────────
        if p["lacak_batch"] == "ya":
            n_batches = rng.choice([1, 2, 2, 3])
            for b in range(n_batches):
                roll = rng.random()
                if roll < 0.02:
                    days = -rng.randint(1, 20)  # already expired, still on the rack
                elif roll < 0.08:
                    days = rng.randint(3, 30)  # near expiry
                else:
                    days = rng.randint(45, 540)
                ed = today + timedelta(days=days)
                ds.stocks.append(
                    {
                        "gudang": DC,
                        "rak": DC_RACKS[(b + rng.randrange(3)) % 3],
                        "kode_produk": code,
                        "satuan": "PCS",
                        "qty": str(carton * rng.randint(2, 40)),
                        "batch": f"B{ed:%y%m}{chr(65 + b)}{rng.randint(10, 99)}",
                        "ed": ed.isoformat(),
                        # Older batches were bought a bit cheaper.
                        "harga_pokok": str(round(base_cost * rng.uniform(0.97, 1.03) / 10) * 10),
                    }
                )
        else:
            ds.stocks.append(
                {
                    "gudang": DC,
                    "rak": DC_RACKS[rng.randrange(3)],
                    "kode_produk": code,
                    "satuan": "PCS",
                    "qty": str(carton * rng.randint(2, 40)),
                    "batch": "",
                    "ed": "",
                    "harga_pokok": str(base_cost),
                }
            )
        ds.reorder.append(
            {"gudang": DC, "kode_produk": code, "min": str(carton * 5), "max": str(carton * 30)}
        )

        # ── Stores: ~65% of products, on display and sometimes in the back store ────────
        for store in STORES:
            if rng.random() > 0.65:
                continue
            ds.stocks.append(
                {
                    "gudang": store,
                    "rak": "RAK-DISPLAY",
                    "kode_produk": code,
                    "satuan": "PCS",
                    "qty": str(rng.randint(3, 36)),
                    "batch": "",
                    "ed": "",
                    "harga_pokok": str(base_cost),
                }
            )
            if rng.random() < 0.4:
                ds.stocks.append(
                    {
                        "gudang": store,
                        "rak": "GUDANG-BELAKANG",
                        "kode_produk": code,
                        "satuan": "PCS",
                        "qty": str(carton * rng.randint(1, 4)),
                        "batch": "",
                        "ed": "",
                        "harga_pokok": str(base_cost),
                    }
                )
            if rng.random() < 0.5:
                low = rng.choice([6, 12, 24])
                ds.reorder.append(
                    {"gudang": store, "kode_produk": code, "min": str(low), "max": str(low * 4)}
                )
    return ds
