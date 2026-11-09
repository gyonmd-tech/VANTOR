from datetime import date

from vantor_data.master.generate import ean13, generate, round_price


def test_ean13_checksum_and_prefix() -> None:
    import random

    rng = random.Random(1)
    for _ in range(50):
        code = ean13(rng)
        assert len(code) == 13 and code.startswith("899")
        digits = [int(d) for d in code]
        assert (
            sum(d * (3 if i % 2 else 1) for i, d in enumerate(digits[:12])) + digits[12]
        ) % 10 == 0


def test_round_price() -> None:
    assert round_price(3_449) == 3_400
    assert round_price(12_340) == 12_500


def test_dataset_shape_is_deterministic_and_consistent() -> None:
    a = generate(products=60, customers=30, suppliers=4, seed=7, today=date(2026, 11, 9))
    b = generate(products=60, customers=30, suppliers=4, seed=7, today=date(2026, 11, 9))
    assert a == b  # deterministic
    assert len(a.products) == 60
    assert len(a.partners) == 34
    codes = {p["kode"] for p in a.products}
    assert {p["kode_produk"] for p in a.prices} <= codes  # prices only for generated products
    barcodes = [
        p[k] for p in a.products for k in ("barcode_dasar", "barcode_2", "barcode_3") if p[k]
    ]
    assert len(barcodes) == len(set(barcodes))  # unique barcodes (CORE-R18)
    partner_codes = {p["kode"] for p in a.partners}
    assert {x["kode_mitra"] for x in a.addresses} <= partner_codes
    for p in a.products:  # every price unit exists on its product
        units = {p["satuan_dasar"], p["satuan_2"], p["satuan_3"]} - {""}
        assert all(x["satuan"] in units for x in a.prices if x["kode_produk"] == p["kode"])
