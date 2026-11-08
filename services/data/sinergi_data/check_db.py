"""Task 0.13: verify the read-only analytics role can read module schemas but cannot write.

Run: uv run check-db
"""

from __future__ import annotations

import os
import sys

import psycopg

from sinergi_data.env import load_env


def main() -> int:
    load_env()
    url = os.environ.get("ANALYTICS_DATABASE_URL")
    if not url:
        print("ANALYTICS_DATABASE_URL belum diisi di .env", file=sys.stderr)
        return 1

    with psycopg.connect(url, connect_timeout=5) as conn, conn.cursor() as cur:
        cur.execute("select current_user, version()")
        user, version = cur.fetchone()  # type: ignore[misc]
        print(f"Terhubung sebagai {user} — {version.split(',')[0]}")

        cur.execute("select count(*) from core.products")
        print(f"core.products dapat dibaca: {cur.fetchone()[0]} baris")  # type: ignore[index]

        try:
            cur.execute("update core.products set name = name where false")
            print("PERINGATAN: role analytics bisa menulis ke core!", file=sys.stderr)
            return 2
        except psycopg.errors.InsufficientPrivilege:
            conn.rollback()
            print("OK: role analytics tidak bisa menulis ke schema core (read-only).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
