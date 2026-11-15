"""`uv run forecast` — demand forecast & min/max proposals (spec m8 D7/D8, ADR-031, DP-R04).

Per product × location (warehouse/store) from `analytics.mart_demand_daily`:
- level: a seasonal moving average — weekly totals smoothed (EWMA) with the Lebaran calendar factor
  for the weeks ahead; with ≥ 26 weeks of history an ETS model (damped trend) is used instead;
- 8 weeks ahead with an 80% band → `analytics.forecast_daily`;
- backtest: the last 4 weeks are forecast from the weeks before; MAPE per ABC class →
  `analytics.forecast_accuracy`;
- min = daily × lead time + z(ABC) × σ × √lead time, max = min + 7 days of demand, rounded up to the
  purchase carton at the central warehouse; sent to the API as proposals (a person decides).
"""

from __future__ import annotations

import argparse
import math
import os
import sys
import warnings
from datetime import date, timedelta

import httpx
import psycopg

from vantor_data.analytics.dbt_run import env_for
from vantor_data.env import load_env
from vantor_data.sim import calendar

Z = {"A": 1.65, "B": 1.28, "C": 0.84}
HORIZON_WEEKS = 8
LEAD = {"central": 5, "store": 3}  # days: supplier lead time / transfer cadence


def lebaran_factor(d: date) -> float:
    """Demand lift for the days before Lebaran (same calendar as the simulator)."""
    days_to = (calendar.LEBARAN - d).days
    if 5 <= days_to <= 30:
        return 1.6
    if -1 <= days_to < 5:
        return 0.5
    if d.month == 12 and d.day >= 15:
        return 1.2
    return 1.0


def weekly(series: dict[date, float], end: date, weeks: int) -> list[float]:
    out = []
    for w in range(weeks, 0, -1):
        start = end - timedelta(days=7 * w - 1)
        out.append(sum(series.get(start + timedelta(days=i), 0.0) for i in range(7)))
    return out


def level(weeks: list[float]) -> float:
    """Average weekly demand ahead: ETS (damped trend) with ≥ 26 weeks, else an EWMA."""
    hist = [w for w in weeks]
    if len([w for w in hist if w > 0]) >= 26:
        try:
            from statsmodels.tsa.holtwinters import ExponentialSmoothing  # noqa: PLC0415

            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                fit = ExponentialSmoothing(
                    hist, trend="add", damped_trend=True, initialization_method="estimated"
                ).fit()
            f = [max(0.0, x) for x in fit.forecast(HORIZON_WEEKS)]
            return sum(f) / len(f)
        except Exception:  # noqa: BLE001 — fall back to the moving average
            pass
    a, lv = 0.3, None
    for w in hist:
        lv = w if lv is None else a * w + (1 - a) * lv
    return lv or 0.0


def mape(actual: list[float], fc: list[float]) -> float | None:
    pairs = [(a, f) for a, f in zip(actual, fc, strict=True) if a > 0]
    if not pairs:
        return None
    return 100 * sum(abs(a - f) / a for a, f in pairs) / len(pairs)


def connect(db: str | None) -> psycopg.Connection:
    e = env_for(db)
    return psycopg.connect(
        host=e["DBT_HOST"],
        port=e["DBT_PORT"],
        user=e["DBT_USER"],
        password=e["DBT_PASSWORD"],
        dbname=e["DBT_DBNAME"],
    )


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    load_env()
    p = argparse.ArgumentParser(description="Forecast permintaan & usulan min/max (M8)")
    p.add_argument("--db", default=None, help="database (bawaan: dari ANALYTICS_DATABASE_URL)")
    p.add_argument(
        "--api",
        default=os.environ.get("SIM_API", f"http://localhost:{os.environ.get('API_PORT', '4000')}"),
    )
    p.add_argument("--user", default=os.environ.get("SEED_ADMIN_USERNAME", "admin"))
    p.add_argument("--dry-run", action="store_true", help="hitung saja, tidak mengirim usulan")
    a = p.parse_args()

    with connect(a.db) as cx:
        rows = cx.execute(
            "select product_id::text, warehouse_id::text, sales_date, qty_base::float from analytics.mart_demand_daily"  # noqa: E501 — SQL kept on one line
        ).fetchall()
        if not rows:
            print("Belum ada data permintaan (jalankan dbt dulu).")
            return 0
        end = max(r[2] for r in rows)
        abc = {
            r[0]: (r[1], r[2])
            for r in cx.execute(
                "select product_id::text, abc, xyz from analytics.mart_product_abc_xyz"
            ).fetchall()
        }
        wh_kind = {
            r[0]: r[1]
            for r in cx.execute(
                "select warehouse_id::text, branch_kind from analytics.stg_warehouses"
            ).fetchall()
        }
        rules = {
            (r[0], r[1]): (float(r[2]), float(r[3]))
            for r in cx.execute(
                "select product_id::text, warehouse_id::text, min_qty, max_qty from inventory.reorder_rules"  # noqa: E501 — SQL kept on one line
            ).fetchall()
        }
        carton = {
            r[0]: float(r[1])
            for r in cx.execute(
                "select product_id::text, max(factor_to_base)::float from core.product_uoms group by 1"  # noqa: E501 — SQL kept on one line
            ).fetchall()
        }
        series: dict[tuple[str, str], dict[date, float]] = {}
        for pid, wid, d, q in rows:
            series.setdefault((pid, wid), {})[d] = q

        hist_weeks = 52
        fc_rows, proposals, acc = [], [], {}
        for (pid, wid), s in series.items():
            weeks = weekly(s, end, hist_weeks)
            if sum(weeks[-8:]) <= 0:
                continue
            per_week = level(weeks)
            # Backtest: forecast the last 4 weeks from the weeks before them.
            bt = level(weeks[:-4])
            m = mape(weeks[-4:], [bt] * 4)
            cls = abc.get(pid, ("C", "Z"))[0] or "C"
            if m is not None:
                acc.setdefault(cls, []).append(m)
            daily_hist = [s.get(end - timedelta(days=i), 0.0) for i in range(56)]
            mean = sum(daily_hist) / 56
            sigma = math.sqrt(sum((x - mean) ** 2 for x in daily_hist) / 56)
            days_ahead = [end + timedelta(days=i) for i in range(1, HORIZON_WEEKS * 7 + 1)]
            daily = [per_week / 7 * lebaran_factor(d) for d in days_ahead]
            for d, f in zip(days_ahead, daily, strict=True):
                fc_rows.append((pid, wid, d, f, max(0.0, f - 1.28 * sigma), f + 1.28 * sigma))
            avg = sum(daily[:28]) / 28  # the next four weeks drive the reorder point
            central = wh_kind.get(wid) != "STORE"
            lt = LEAD["central"] if central else LEAD["store"]
            mn = avg * lt + Z.get(cls, 0.84) * sigma * math.sqrt(lt)
            mx = mn + 7 * avg
            step = carton.get(pid, 1.0) if central else 1.0
            mn = math.ceil(mn / step) * step
            mx = max(mn, math.ceil(mx / step) * step)
            if mn <= 0:
                continue
            cur = rules.get((pid, wid))
            if (
                cur
                and abs(mn - cur[0]) <= 0.1 * max(cur[0], 1)
                and abs(mx - cur[1]) <= 0.1 * max(cur[1], 1)
            ):
                continue  # close enough to the active min/max: nothing for a person to decide
            reason = (
                "Musim Lebaran"
                if any(lebaran_factor(d) > 1.5 for d in days_ahead[:28])
                else f"Rata-rata {avg:.1f}/hari, kelas {cls}"
            )
            proposals.append(
                {
                    "productId": pid,
                    "warehouseId": wid,
                    "proposedMin": f"{mn:.4f}",
                    "proposedMax": f"{mx:.4f}",
                    "dailyForecast": f"{avg:.4f}",
                    "leadTimeDays": lt,
                    "abc": cls if cls in "ABC" else None,
                    "xyz": (abc.get(pid, (None, None))[1] or None),
                    "reason": reason[:200],
                }
            )

        cx.execute(
            "create table if not exists analytics.forecast_daily (product_id uuid, warehouse_id uuid, forecast_date date, qty numeric, lo numeric, hi numeric, run_at timestamptz default now())"  # noqa: E501 — SQL kept on one line
        )
        cx.execute(
            "create table if not exists analytics.forecast_accuracy (abc text, mape numeric, series int, run_at timestamptz default now())"  # noqa: E501 — SQL kept on one line
        )
        cx.execute("truncate analytics.forecast_daily")
        with cx.cursor() as cur:
            cur.executemany(
                "insert into analytics.forecast_daily (product_id, warehouse_id, forecast_date, qty, lo, hi) values (%s, %s, %s, %s, %s, %s)",  # noqa: E501 — SQL kept on one line
                fc_rows,
            )
        cx.execute("truncate analytics.forecast_accuracy")
        for cls, ms in sorted(acc.items()):
            cx.execute(
                "insert into analytics.forecast_accuracy (abc, mape, series) values (%s, %s, %s)",
                (cls, sum(ms) / len(ms), len(ms)),
            )
        cx.execute(
            "grant select on analytics.forecast_daily, analytics.forecast_accuracy to app_rw"
        )
        cx.commit()
    print(
        f"Forecast: {len(series)} seri, {len(proposals)} usulan · MAPE "
        + ", ".join(f"{k} {sum(v) / len(v):.0f}%" for k, v in sorted(acc.items()))
    )
    if a.dry_run or not proposals:
        return 0
    pw = (
        os.environ.get("SEED_ADMIN_PASSWORD")
        if a.user == os.environ.get("SEED_ADMIN_USERNAME", "admin")
        else os.environ.get("FORECAST_PASSWORD")
    )
    if not pw:
        sys.exit("Password akun forecast tidak ada di .env")
    http = httpx.Client(base_url=a.api, timeout=300)
    r = http.post("/api/v1/auth/login", json={"username": a.user, "password": pw})
    r.raise_for_status()
    csrf = r.json()["csrfToken"]
    run_id = f"fc-{end.isoformat()}"
    sent = 0
    for k in range(0, len(proposals), 500):
        r = http.post(
            "/api/v1/inventory/reorder-proposals",
            json={"runId": run_id, "proposals": proposals[k : k + 500]},
            headers={"x-csrf-token": csrf},
        )
        if r.status_code != 201:
            sys.exit(f"Kirim usulan gagal ({r.status_code}): {r.text[:300]}")
        sent += r.json()["created"]
    print(f"Usulan terkirim: {sent} (run {run_id})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
