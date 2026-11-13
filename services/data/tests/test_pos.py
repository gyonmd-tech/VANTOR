from vantor_data.pos.load import count_of
from vantor_data.pos.plan import plan_day


def test_plan_is_deterministic_and_covers_the_spec_cases():
    a = plan_day(3, [60, 60, 60], 8, 40, weekend=False, seed=7)
    b = plan_day(3, [60, 60, 60], 8, 40, weekend=False, seed=7)
    assert [len(p.baskets) for p in a] == [len(p.baskets) for p in b] == [40, 40, 40]
    first = a[0]
    # One discount above the cashier's 5% (store head PIN), bon only at the first store.
    assert sum(1 for x in first.baskets for ln in x.lines if ln.disc_pct == 8) == 1
    assert any(x.credit for x in first.baskets)
    assert not any(x.credit for p in a[1:] for x in p.baskets)
    assert {m for _, m in first.returns} == {"VOUCHER", "CASH"}
    methods = {x.method for p in a for x in p.baskets}
    assert {"CASH", "QRIS"} <= methods
    assert all(p.variance % 100 == 0 for p in a)


def test_weekend_is_busier():
    wk = plan_day(1, [30], 0, 40, weekend=True, seed=1)[0]
    assert len(wk.baskets) == 56


def test_count_of_denominations():
    assert count_of(438_200) == {
        "100000": 4,
        "20000": 1,
        "10000": 1,
        "5000": 1,
        "2000": 1,
        "1000": 1,
        "200": 1,
    }
    assert count_of(0) == {}


def test_offline_key_opens_with_the_pin_and_signs():
    import base64
    import os

    from argon2.low_level import Type, hash_secret_raw
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    from vantor_data.pos.offline import envelope, open_key

    salt, key, iv = os.urandom(16), os.urandom(32), os.urandom(12)
    out = hash_secret_raw(
        b"284617", salt, time_cost=2, memory_cost=19456, parallelism=1, hash_len=32, type=Type.ID
    )
    sealed = AESGCM(out).encrypt(iv, key, None)
    b = lambda v: base64.b64encode(v).decode()  # noqa: E731
    user = {
        "pin": {
            "salt": b(salt),
            "m": 19456,
            "t": 2,
            "p": 1,
            "hashLength": 32,
            "iv": b(iv),
            "sealed": b(sealed),
        }
    }
    assert open_key(user, "284617") == key
    e = envelope(key, "u1", "p1", {"type": "DAY_OPEN", "clientId": "c"})
    assert len(e["signature"]) == 64 and e["occurredAt"].endswith("Z")
