from vantor_data.distribution.plan import END_STATES, OUTCOMES, plan_trips


def test_plan_is_deterministic() -> None:
    assert plan_trips(30, 40, 10, seed=5) == plan_trips(30, 40, 10, seed=5)


def test_trips_cover_every_case_of_the_spec() -> None:
    plan = plan_trips(30, 40, 10)
    assert len(plan) == 10
    # About two weeks of trips, oldest first.
    assert plan[0].days_ago == 13 and plan[-1].days_ago <= 1
    assert [t.days_ago for t in plan] == sorted((t.days_ago for t in plan), reverse=True)
    # The last three stay open: back but not settled, on the road, planned.
    assert [t.end_state for t in plan[-3:]] == END_STATES
    assert all(t.end_state == "SETTLED" for t in plan[:-3])
    # The trips left for the /driver demo belong to the two drivers with a login.
    assert {t.driver_index for t in plan[-2:]} == {0, 1}
    outcomes = {d.outcome for t in plan for d in t.drops}
    assert outcomes == set(OUTCOMES)
    assert any(t.with_transfer for t in plan) and any(t.with_return_pickup for t in plan)
    assert {t.big_expense for t in plan} == {None, "APPROVE", "REJECT"}
    assert sum(1 for t in plan if t.shortage) == 2
    assert any(t.swap_first_line for t in plan) and any(t.short_one for t in plan)


def test_every_trip_is_valid() -> None:
    for t in plan_trips(8, 12, 12, seed=9):
        assert 0 <= t.vehicle_index < 4 and 0 <= t.driver_index < 6
        assert t.helper_index is None or 0 <= t.helper_index < 3
        assert 2 <= len(t.drops) <= 4
        assert len({d.customer_index for d in t.drops}) == len(t.drops)
        assert t.cash_advance > 0 and t.expenses[0][0] == "BBM"
        for d in t.drops:
            assert 0 <= d.customer_index < 8
            assert d.lines and all(0 <= ln.product_index < 12 and ln.qty > 0 for ln in d.lines)
            assert not (d.collect and d.outcome == "REJECTED")
