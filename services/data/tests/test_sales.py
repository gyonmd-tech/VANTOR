from vantor_data.sales.plan import PAYMENTS, plan_orders

CUSTOMERS = [f"PLG-{i:04d}" for i in range(1, 21)]
PRODUCTS = [f"PRD-{i:04d}" for i in range(1, 31)]


def test_plan_is_deterministic() -> None:
    assert plan_orders(CUSTOMERS, PRODUCTS, 12, seed=3) == plan_orders(
        CUSTOMERS, PRODUCTS, 12, seed=3
    )


def test_orders_are_valid_and_cover_every_payment_kind() -> None:
    plan = plan_orders(CUSTOMERS, PRODUCTS, 30)
    assert {o.payment for o in plan} == set(PAYMENTS)
    assert sum(o.returns_one for o in plan) == 2
    for o in plan:
        assert o.customer_code in CUSTOMERS
        assert 0 <= o.days_ago <= 20
        assert 2 <= len(o.lines) <= 5
        assert len({ln.product_code for ln in o.lines}) == len(o.lines)
        assert all(ln.qty > 0 and ln.disc_pct in {"0", "3"} for ln in o.lines)
