"""Generate dummy opening stock & reorder points and import them through the Data Hub API.

Run once after `uv run seed-master` (API must be running):   uv run seed-stock
Re-running with the same products is safe (identical openings are UNCHANGED). Once stock has
moved (transfers, counts), corrections go through adjustments — the import then refuses (INV-R08).
"""

from __future__ import annotations

import argparse
import os
import sys

from vantor_data.env import load_env
from vantor_data.inventory.generate import generate_stock
from vantor_data.master.generate import generate
from vantor_data.master.load import OUT, Api, write_xlsx

ORDER = ["stocks", "reorder"]


def main() -> int:
    load_env()
    p = argparse.ArgumentParser(description="Data dummy stok awal & min/max → Data Hub")
    p.add_argument("--products", type=int, default=800, help="sama dengan seed-master")
    p.add_argument("--seed", type=int, default=42, help="sama dengan seed-master")
    p.add_argument(
        "--api",
        default=os.environ.get(
            "API_ORIGIN", f"http://localhost:{os.environ.get('API_PORT', '4000')}"
        ),
    )
    p.add_argument("--dry-run", action="store_true", help="pratinjau saja, tidak menyimpan")
    a = p.parse_args()

    master = generate(a.products, customers=0, suppliers=0, seed=a.seed)
    retail = {
        x["kode_produk"]: int(x["harga"])
        for x in master.prices
        if x["daftar_harga"] == "RETAIL" and x["satuan"] == "PCS"
    }
    ds = generate_stock(master.products, retail, a.seed)

    OUT.mkdir(exist_ok=True)
    files = {}
    for entity in ORDER:
        rows = getattr(ds, entity)
        path = OUT / f"dummy-{entity}.xlsx"
        write_xlsx(path, rows)
        files[entity] = path
        print(f"tulis {path.name}: {len(rows)} baris")

    password = os.environ.get("SEED_ADMIN_PASSWORD")
    if not password:
        sys.exit("SEED_ADMIN_PASSWORD belum diisi di .env")
    api = Api(a.api)
    api.login(os.environ.get("SEED_ADMIN_USERNAME", "admin"), password)
    for entity in ORDER:
        api.import_file(entity, files[entity], a.dry_run)
    print("Selesai." if not a.dry_run else "Pratinjau selesai (tidak ada yang disimpan).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
