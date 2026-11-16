"""Business calendar for the simulator (spec m8 D2, docs/foundation/10 §2).

Indonesian public holidays and Ramadan/Lebaran for the simulated year (Nov 2025 – Nov 2026).
Islamic dates follow the government's approximate calendar; a wrong day here only shifts the
seasonal curve by a day, it never breaks a rule. Lebaran moves ~11 days earlier every year, so it
lives in this table rather than as a fixed month.
"""

from __future__ import annotations

from datetime import date, timedelta

HOLIDAYS: dict[date, str] = {
    date(2025, 12, 25): "Natal",
    date(2025, 12, 26): "Cuti bersama Natal",
    date(2026, 1, 1): "Tahun Baru",
    date(2026, 1, 16): "Isra Mikraj",
    date(2026, 2, 17): "Tahun Baru Imlek",
    date(2026, 3, 19): "Nyepi",
    date(2026, 3, 20): "Idulfitri",
    date(2026, 3, 21): "Idulfitri",
    date(2026, 3, 23): "Cuti bersama Idulfitri",
    date(2026, 3, 24): "Cuti bersama Idulfitri",
    date(2026, 4, 3): "Wafat Isa Almasih",
    date(2026, 5, 1): "Hari Buruh",
    date(2026, 5, 14): "Kenaikan Isa Almasih",
    date(2026, 5, 27): "Iduladha",
    date(2026, 5, 31): "Waisak",
    date(2026, 6, 1): "Hari Lahir Pancasila",
    date(2026, 6, 16): "Tahun Baru Islam",
    date(2026, 8, 17): "Hari Kemerdekaan",
    date(2026, 8, 25): "Maulid Nabi",
    date(2026, 12, 25): "Natal",
}
RAMADAN = (date(2026, 2, 18), date(2026, 3, 19))
LEBARAN = date(2026, 3, 20)


def holiday(d: date) -> str | None:
    return HOLIDAYS.get(d)


def ramadan_day(d: date) -> int | None:
    """1-based day of Ramadan, or None."""
    a, b = RAMADAN
    return (d - a).days + 1 if a <= d <= b else None


def _growth(d: date, start: date, monthly: float) -> float:
    months = (d.year - start.year) * 12 + d.month - start.month
    return (1 + monthly) ** max(0, months)


def retail_factor(d: date, start: date, monthly_growth: float = 0.01) -> float:
    """Expected store traffic relative to an ordinary weekday (stores open every day)."""
    f = {5: 1.3, 6: 1.4}.get(d.weekday(), 1.0)
    rd = ramadan_day(d)
    if rd is not None:
        f *= 1.2 if rd <= 7 else 1.8  # the last three weeks: shopping for Lebaran
    days_after = (d - LEBARAN).days
    if 0 <= days_after <= 1:
        f *= 0.35  # Lebaran itself: most shoppers are visiting family
    elif 2 <= days_after <= 9:
        f *= 0.8
    if holiday(d) and rd is None and not 0 <= days_after <= 1:
        f *= 1.15  # a day off is a shopping day
    if d.month == 12 and d.day >= 15:
        f *= 1.2
    if d.day >= 25 or d.day <= 2:
        f *= 1.1  # payday
    return f * _growth(d, start, monthly_growth)


def wholesale_open(d: date) -> bool:
    """Wholesale (orders, trips, receiving) runs Monday–Saturday except public holidays."""
    return d.weekday() != 6 and holiday(d) is None


def wholesale_factor(d: date, start: date, monthly_growth: float = 0.01) -> float:
    """Expected wholesale orders relative to an ordinary weekday (0 when closed)."""
    if not wholesale_open(d):
        return 0.0
    f = 0.6 if d.weekday() == 5 else 1.0  # Saturday is a half day
    # Shops stock up for Lebaran from a month before Ramadan's last week.
    if LEBARAN - timedelta(days=45) <= d <= LEBARAN - timedelta(days=5):
        f *= 1.6
    if d.month == 12 and d.day <= 20:
        f *= 1.2
    return f * _growth(d, start, monthly_growth)


def days(start: date, end: date):
    d = start
    while d <= end:
        yield d
        d += timedelta(days=1)


def month_end(d: date) -> bool:
    return (d + timedelta(days=1)).day == 1
