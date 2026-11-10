from datetime import date, timedelta

from vantor_data.inventory.generate import DC, STORES, generate_stock
from vantor_data.master.generate import generate

TODAY = date(2026, 11, 9)


def _data():
    m = generate(products=80, customers=0, suppliers=0, seed=7, today=TODAY)
    retail = {
        x["kode_produk"]: int(x["harga"])
        for x in m.prices
        if x["daftar_harga"] == "RETAIL" and x["satuan"] == "PCS"
    }
    return m, generate_stock(m.products, retail, seed=7, today=TODAY)


def test_stock_is_deterministic_and_follows_adr_013() -> None:
    m, a = _data()
    _, b = _data()
    assert a == b
    by_code = {p["kode"]: p for p in m.products}
    keys = set()
    for s in a.stocks:
        p = by_code[s["kode_produk"]]
        assert p["aktif"] == "ya"
        assert int(s["qty"]) > 0 and int(s["harga_pokok"]) > 0
        if s["gudang"] == DC and p["lacak_batch"] == "ya":
            assert s["batch"] and s["ed"]  # DC batch-tracked → batch + expiry required
        else:
            assert s["batch"] == "" and s["ed"] == ""  # stores & non-batch products: no batch
        assert s["gudang"] in {DC, *STORES}
        key = (s["gudang"], s["rak"], s["kode_produk"], s["batch"])
        assert key not in keys  # one row per warehouse × rack × product × batch (import key)
        keys.add(key)


def test_reorder_rules_are_valid() -> None:
    _, a = _data()
    seen = set()
    for r in a.reorder:
        assert 0 < int(r["min"]) <= int(r["max"])
        assert (r["gudang"], r["kode_produk"]) not in seen
        seen.add((r["gudang"], r["kode_produk"]))
    assert any(r["gudang"] == DC for r in a.reorder)
    assert any(r["gudang"] in STORES for r in a.reorder)


def test_some_batches_need_attention() -> None:
    _, a = _data()
    eds = [date.fromisoformat(s["ed"]) for s in a.stocks if s["ed"]]
    assert eds
    assert all(d > TODAY - timedelta(days=30) for d in eds)
