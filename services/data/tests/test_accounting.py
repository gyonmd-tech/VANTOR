from datetime import date

from vantor_data.accounting.plan import EXPENSES, months_back, plan_expenses

TODAY = date(2026, 11, 10)


def test_months_back_crosses_the_year() -> None:
    assert months_back(date(2026, 2, 3), 3) == [(2025, 12), (2026, 1), (2026, 2)]


def test_plan_is_deterministic_and_never_in_the_future() -> None:
    a = plan_expenses(TODAY, 3, seed=1)
    assert a == plan_expenses(TODAY, 3, seed=1)
    assert all(v.date <= TODAY.isoformat() for v in a)
    assert min(v.date for v in a) >= "2026-09-01"
    # November: only expenses dated up to the 10th exist yet (rent on the 5th, ATK on the 10th).
    nov = {v.account_code for v in a if v.date.startswith("2026-11")}
    assert nov == {"6-1200", "6-1600"}


def test_amounts_stay_near_the_base_and_are_round() -> None:
    base = {(code, b): amt for code, _, _, per, _ in EXPENSES for b, amt in per.items()}
    for v in plan_expenses(TODAY, 3):
        assert v.amount % 1000 == 0
        assert (
            0.9 * base[(v.account_code, v.branch)]
            <= v.amount
            <= 1.1 * base[(v.account_code, v.branch)]
        )
        assert v.paid_from in {"bank", "kas"}
