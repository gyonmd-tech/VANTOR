"""`uv run analytics-dbt` — build the `analytics` schema with dbt (spec m8 D4, ADR-031).

Connects as the read-only analytics role (ANALYTICS_DATABASE_URL in .env); `--db vantor_demo`
targets the demo database. Extra arguments go to dbt (default: `build`).

    uv run analytics-dbt                    # dbt build on the dev database
    uv run analytics-dbt --db vantor_demo   # … on the demo database
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path
from urllib.parse import unquote, urlparse

from vantor_data.env import load_env

PROJECT = Path(__file__).resolve().parents[2] / "dbt"


def env_for(db: str | None) -> dict[str, str]:
    url = os.environ.get("ANALYTICS_DATABASE_URL")
    if not url:
        sys.exit("Isi ANALYTICS_DATABASE_URL di .env (role analytics_ro)")
    u = urlparse(url)
    return {
        "DBT_HOST": u.hostname or "localhost",
        "DBT_PORT": str(u.port or 5432),
        "DBT_USER": unquote(u.username or ""),
        "DBT_PASSWORD": unquote(u.password or ""),
        "DBT_DBNAME": db or u.path.lstrip("/").split("?")[0],
    }


def run(db: str | None, args: list[str]) -> bool:
    os.environ.update(env_for(db))
    from dbt.cli.main import dbtRunner  # noqa: PLC0415 — dbt is heavy; import on use

    res = dbtRunner().invoke(
        [*(args or ["build"]), "--project-dir", str(PROJECT), "--profiles-dir", str(PROJECT)]
    )
    return bool(res.success)


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    load_env()
    p = argparse.ArgumentParser(description="Bangun schema analytics dengan dbt")
    p.add_argument("--db", default=None, help="nama database (bawaan: dari ANALYTICS_DATABASE_URL)")
    a, rest = p.parse_known_args()
    return 0 if run(a.db, rest) else 1


if __name__ == "__main__":
    raise SystemExit(main())
