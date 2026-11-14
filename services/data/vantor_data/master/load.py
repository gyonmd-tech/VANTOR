"""Generate dummy master data as Excel files and import them through the Data Hub API.

Run (API must be running):   uv run seed-master
Options:                     uv run seed-master --products 200 --customers 80 --dry-run

The files are also kept in services/data/out/ so they can be opened in Excel or re-imported
manually from Administrasi → Data Hub.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

import httpx
from openpyxl import Workbook

from vantor_data.env import load_env
from vantor_data.master.generate import generate
from vantor_data.sim import clock as sim_clock

ORDER = ["products", "partners", "addresses", "prices"]  # dependencies first
OUT = Path(__file__).resolve().parents[2] / "out"


def write_xlsx(path: Path, rows: list[dict[str, str]]) -> None:
    wb = Workbook()
    ws = wb.active
    ws.title = "data"
    headers = list(rows[0].keys())
    ws.append(headers)
    for r in rows:
        ws.append([r[h] for h in headers])
    for col in ws.iter_cols(min_row=1, max_row=ws.max_row):
        for cell in col:
            cell.number_format = "@"  # text: keep barcodes & codes exact
    wb.save(path)


class Api:
    def __init__(self, base: str) -> None:
        self.client = sim_clock.attach(httpx.Client(base_url=base, timeout=300))
        self.csrf = ""

    def login(self, username: str, password: str) -> None:
        r = self.client.post(
            "/api/v1/auth/login", json={"username": username, "password": password}
        )
        if r.status_code != 200:
            sys.exit(f"Login gagal ({r.status_code}): {r.text}")
        self.csrf = r.json()["csrfToken"]

    def import_file(self, entity: str, path: Path, dry_run: bool) -> dict:
        with path.open("rb") as f:
            r = self.client.post(
                "/api/v1/data-hub/imports",
                headers={"x-csrf-token": self.csrf},
                data={"entity": entity},
                files={
                    "file": (
                        path.name,
                        f,
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    )
                },
            )
        if r.status_code != 201:
            sys.exit(f"[{entity}] unggah gagal ({r.status_code}): {r.text}")
        preview = r.json()
        s = preview["summary"]
        print(
            f"[{entity}] pratinjau: {s['total']} baris · {s['create']} baru · "
            f"{s['update']} diubah · {s['unchanged']} sama · {s['error']} error"
        )
        if s["error"]:
            for row in [x for x in preview["rows"] if x["action"] == "ERROR"][:10]:
                print(f"   baris {row['rowNo']} {row['key']}: {'; '.join(row['errors'])}")
            sys.exit(f"[{entity}] dibatalkan: ada baris error.")
        if dry_run or not preview["canCommit"]:
            return preview
        r = self.client.post(
            f"/api/v1/data-hub/imports/{preview['jobId']}/commit",
            headers={"x-csrf-token": self.csrf},
        )
        if r.status_code != 200:
            sys.exit(f"[{entity}] simpan gagal ({r.status_code}): {r.text}")
        notes = r.json()["summary"].get("notes") or []
        print(f"[{entity}] tersimpan.{(' ' + '; '.join(notes)) if notes else ''}")
        return r.json()


def main() -> int:
    load_env()
    p = argparse.ArgumentParser(description="Data dummy master → Data Hub")
    p.add_argument("--products", type=int, default=800)
    p.add_argument("--customers", type=int, default=300)
    p.add_argument("--suppliers", type=int, default=12)
    p.add_argument("--seed", type=int, default=42)
    p.add_argument(
        "--api",
        default=os.environ.get(
            "API_ORIGIN", f"http://localhost:{os.environ.get('API_PORT', '4000')}"
        ),
    )
    p.add_argument("--dry-run", action="store_true", help="pratinjau saja, tidak menyimpan")
    a = p.parse_args()

    ds = generate(a.products, a.customers, a.suppliers, a.seed)
    OUT.mkdir(exist_ok=True)
    files = {}
    for entity in ORDER:
        rows = getattr(ds, entity)
        path = OUT / f"dummy-{entity}.xlsx"
        write_xlsx(path, rows)
        files[entity] = path
        print(f"tulis {path.name}: {len(rows)} baris")

    user = os.environ.get("SEED_ADMIN_USERNAME", "admin")
    password = os.environ.get("SEED_ADMIN_PASSWORD")
    if not password:
        sys.exit("SEED_ADMIN_PASSWORD belum diisi di .env")
    api = Api(a.api)
    api.login(user, password)
    for entity in ORDER:
        api.import_file(entity, files[entity], a.dry_run)
    print("Selesai." if not a.dry_run else "Pratinjau selesai (tidak ada yang disimpan).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
