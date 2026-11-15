"""`uv run sim` — the business simulator (spec m8 D2/D3, ADR-030).

Runs day by day through the API with the business clock set to the simulated date. Every action
uses a deterministic client id, and the last finished day is kept in a state file, so a stopped
run is simply started again: what already reached the server answers DUPLICATE.

    uv run sim --api http://localhost:4100                  # 12 months up to yesterday
    uv run sim --api http://localhost:4100 --profile small  # 1 month, 1 store (development)
"""

from __future__ import annotations

import argparse
import json
import os
import random
import sys
import time
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path

from vantor_data.env import load_env
from vantor_data.sim import calendar
from vantor_data.sim import clock as sim_clock
from vantor_data.sim.setup import SIM_USER, accounts, master_and_stock

STATE = Path(__file__).resolve().parents[2] / "out" / "sim-state.json"


@dataclass
class Profile:
    name: str
    months: int
    stores: int | None  # None = all stores
    products: int
    customers: int
    scale: float = 1.0


PROFILES = {
    "full": Profile("full", 12, None, 800, 300),
    "small": Profile("small", 1, 1, 200, 60, 0.25),
}


@dataclass
class Ctx:
    api: str
    start: date
    end: date
    profile: Profile
    seed: int
    sim_pw: str
    demo_pw: str
    stats: dict[str, int] = field(default_factory=dict)

    def count(self, key: str, n: int = 1) -> None:
        self.stats[key] = self.stats.get(key, 0) + n


def load_state() -> dict:
    try:
        return json.loads(STATE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save_state(state: dict) -> None:
    STATE.parent.mkdir(exist_ok=True)
    STATE.write_text(json.dumps(state, indent=2), encoding="utf-8")


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    load_env()
    p = argparse.ArgumentParser(description="Simulator bisnis 12 bulan lewat API (M8)")
    p.add_argument("--api", default=os.environ.get("SIM_API", "http://localhost:4100"))
    p.add_argument("--profile", choices=list(PROFILES), default="full")
    p.add_argument("--from", dest="start", type=date.fromisoformat, default=None)
    p.add_argument("--to", dest="end", type=date.fromisoformat, default=None)
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--scale", type=float, default=None, help="pengali volume (bawaan dari profil)")
    p.add_argument("--setup-only", action="store_true")
    p.add_argument("--dbt-db", default="vantor_demo", help="database untuk dbt di akhir run")
    p.add_argument("--no-dbt", action="store_true", help="jangan jalankan dbt di akhir")
    p.add_argument("--restart", action="store_true", help="abaikan file state (mulai dari awal)")
    a = p.parse_args()

    admin_pw, demo_pw = os.environ.get("SEED_ADMIN_PASSWORD"), os.environ.get("SEED_DEMO_PASSWORD")
    if not admin_pw or not demo_pw:
        sys.exit("Isi SEED_ADMIN_PASSWORD dan SEED_DEMO_PASSWORD di .env")
    prof = PROFILES[a.profile]
    if a.scale is not None:
        prof.scale = a.scale
    yesterday = date.today() - timedelta(days=1)
    end = a.end or yesterday
    start = a.start or (yesterday - timedelta(days=30 * prof.months - 1))

    state = {} if a.restart else load_state()
    if state and (state.get("api") != a.api or state.get("start") != start.isoformat()):
        print("File state milik run lain — mulai dari awal (pakai --restart untuk memaksa).")
        state = {}
    _sim, sim_pw = accounts(a.api, os.environ.get("SEED_ADMIN_USERNAME", "admin"), admin_pw)
    if not state.get("setup"):
        print(f"Persiapan: data master & stok awal per {start - timedelta(days=1)}")
        master_and_stock(a.api, SIM_USER, sim_pw, start, prof.products, prof.customers, a.seed)
        state = {"api": a.api, "start": start.isoformat(), "setup": True, "done": None}
        save_state(state)
    if a.setup_only:
        return 0

    from vantor_data.sim.actors import Actors  # noqa: PLC0415 — heavy imports only when simulating

    ctx = Ctx(a.api, start, end, prof, a.seed, sim_pw, demo_pw)
    actors = Actors(ctx)
    first = date.fromisoformat(state["done"]) + timedelta(days=1) if state.get("done") else start
    t0 = time.time()
    try:
        for d in calendar.days(first, end):
            rng = random.Random(f"{a.seed}:{d.isoformat()}")
            sim_clock.set_today(d)
            actors.day(d, rng)
            state["done"] = d.isoformat()
            save_state(state)
            hol = calendar.holiday(d)
            print(
                f"{d} {d.strftime('%a')}{' · ' + hol if hol else ''} — "
                + ", ".join(f"{k} {v}" for k, v in sorted(actors.today.items()))
                + f" ({time.time() - t0:,.0f} dtk)"
            )
    finally:
        sim_clock.set_today(None)
        actors.close()
    print("Selesai: " + ", ".join(f"{k} {v}" for k, v in sorted(ctx.stats.items())))
    if not a.no_dbt:
        from vantor_data.analytics.dbt_run import run as dbt_run  # noqa: PLC0415

        print("dbt build (schema analytics) …")
        if not dbt_run(a.dbt_db, ["build", "--quiet"]):
            print("  ! dbt build gagal — lihat services/data/dbt/logs")
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
