from datetime import date

from vantor_data.master.generate import generate
from vantor_data.purchasing.plan import SCENARIOS, plan_orders

TODAY = date(2026, 11, 10)


def _plan():
    m = generate(products=80, customers=0, suppliers=4, seed=7, today=TODAY)
    retail = {
        x["kode_produk"]: int(x["harga"])
        for x in m.prices
        if x["daftar_harga"] == "RETAIL" and x["satuan"] == "PCS"
    }
    return m, plan_orders(m.products, retail, ["SUP-001", "SUP-002"], seed=7, today=TODAY)


def test_plan_is_deterministic_and_covers_every_state() -> None:
    _, a = _plan()
    _, b = _plan()
    assert a == b
    assert {o.scenario for o in a} == set(SCENARIOS)
    assert len(a) == 6  # 2 suppliers × 3 orders


def test_lines_are_valid_purchase_lines() -> None:
    m, plan = _plan()
    by_code = {p["kode"]: p for p in m.products}
    for o in plan:
        assert o.order_date <= TODAY.isoformat() < "2027"
        assert o.expected_date > o.order_date
        assert 3 <= len(o.lines) <= 8
        for ln in o.lines:
            p = by_code[ln.code]
            assert p["aktif"] == "ya" and ln.uom == p["satuan_3"]
            assert ln.qty > 0 and ln.price > 0 and ln.price % 100 == 0
            assert ln.bonus <= ln.qty // 10
            assert not (ln.disc1 == "0" and ln.disc2 != "0")  # second tier only after a first
            assert (ln.batch_no is not None) == ln.track_batch == (ln.expiry is not None)
