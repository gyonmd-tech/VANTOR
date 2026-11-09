"""Deterministic dummy master data for PT Sumber Makmur Distribusi (docs/foundation/02 §1–§6).

Produces rows shaped exactly like the Data Hub templates (column keys = template headers), so the
same files can be imported through the real API (ADR-007: dummy data goes through business rules).
All brand and company names are fictional.
"""

from __future__ import annotations

import random
from dataclasses import dataclass, field
from datetime import date, timedelta

from faker import Faker

BRANDS = [
    "Nusa Rasa",
    "Mentari",
    "Cahaya Pagi",
    "Sinar Kencana",
    "Bintang Laut",
    "Segar Jaya",
    "Arunika",
    "Melati Putih",
    "Surya Kembang",
    "Padi Mas",
    "Tirta Alam",
    "Rumah Bersih",
]

# category → (product name templates, base price range per PCS, units [(code, factor)], track batch)
CATEGORIES: dict[str, tuple[list[str], tuple[int, int], list[tuple[str, int]], bool]] = {
    "Sembako": (
        [
            "Beras Premium 5kg",
            "Gula Pasir 1kg",
            "Minyak Goreng 1L",
            "Minyak Goreng 2L",
            "Tepung Terigu 1kg",
            "Garam Beryodium 250g",
            "Kecap Manis 520ml",
            "Saus Sambal 340ml",
            "Telur Ayam 10 butir",
            "Beras Medium 5kg",
        ],
        (4_000, 80_000),
        [("DUS", 12)],
        True,
    ),
    "Mi & Makanan Instan": (
        [
            "Mi Goreng Spesial 85g",
            "Mi Kuah Ayam Bawang 70g",
            "Mi Kuah Soto 75g",
            "Bihun Instan 55g",
            "Mi Goreng Pedas 90g",
            "Bubur Instan 45g",
            "Mi Cup Ayam 65g",
        ],
        (2_800, 7_500),
        [("PAK", 5), ("DUS", 40)],
        True,
    ),
    "Minuman": (
        [
            "Air Mineral 600ml",
            "Air Mineral 1500ml",
            "Teh Melati Botol 350ml",
            "Kopi Susu Kaleng 240ml",
            "Minuman Isotonik 500ml",
            "Sirup Jeruk 460ml",
            "Susu UHT Cokelat 200ml",
            "Teh Celup 25s",
        ],
        (2_500, 22_000),
        [("PAK", 6), ("DUS", 24)],
        True,
    ),
    "Perawatan Diri": (
        [
            "Sabun Mandi Batang 85g",
            "Sampo Sachet 10ml",
            "Pasta Gigi 190g",
            "Sabun Cair 450ml",
            "Deodoran Roll-on 50ml",
            "Sikat Gigi Medium",
        ],
        (1_000, 35_000),
        [("LSN", 12), ("DUS", 72)],
        False,
    ),
    "Kebersihan Rumah": (
        [
            "Deterjen Bubuk 800g",
            "Sabun Cuci Piring 780ml",
            "Pembersih Lantai 800ml",
            "Pewangi Pakaian 900ml",
            "Pemutih Pakaian 1L",
            "Tisu Wajah 250s",
        ],
        (6_000, 38_000),
        [("DUS", 12)],
        False,
    ),
    "Snack": (
        [
            "Keripik Kentang 68g",
            "Biskuit Kelapa 300g",
            "Wafer Cokelat 130g",
            "Kacang Atom 140g",
            "Kerupuk Udang 100g",
            "Permen Mint 125g",
        ],
        (2_000, 18_000),
        [("PAK", 10), ("DUS", 60)],
        True,
    ),
}

AREAS = [
    "Bekasi Timur",
    "Bekasi Barat",
    "Bekasi Utara",
    "Bekasi Selatan",
    "Cikarang Utara",
    "Cikarang Barat",
    "Cibitung",
    "Tambun Selatan",
    "Tambun Utara",
    "Setu",
    "Mustika Jaya",
    "Rawalumbu",
    "Medan Satria",
]

BRANCHES_STORE = ["TK-BKS", "TK-CBT", "TK-TMB"]


def ean13(rng: random.Random) -> str:
    """Valid EAN-13 with the Indonesian GS1 prefix 899."""
    body = "899" + "".join(str(rng.randint(0, 9)) for _ in range(9))
    total = sum(int(d) * (3 if i % 2 else 1) for i, d in enumerate(body))
    return body + str((10 - total % 10) % 10)


def round_price(v: float) -> int:
    """Indonesian shelf prices end in 00 (or 500 above Rp 10.000)."""
    step = 500 if v >= 10_000 else 100
    return int(round(v / step) * step)


@dataclass
class Dataset:
    products: list[dict[str, str]] = field(default_factory=list)
    partners: list[dict[str, str]] = field(default_factory=list)
    addresses: list[dict[str, str]] = field(default_factory=list)
    prices: list[dict[str, str]] = field(default_factory=list)


def generate(
    products: int = 800,
    customers: int = 300,
    suppliers: int = 12,
    seed: int = 42,
    today: date | None = None,
) -> Dataset:
    rng = random.Random(seed)
    fake = Faker("id_ID")
    Faker.seed(seed)
    today = today or date.today()
    ds = Dataset()
    barcodes: set[str] = set()

    def new_barcode() -> str:
        while True:
            b = ean13(rng)
            if b not in barcodes:
                barcodes.add(b)
                return b

    # ── Products (with units, barcodes, and prices) ─────────────────────────
    cats = list(CATEGORIES.items())
    for n in range(1, products + 1):
        cat, (names, (lo, hi), units, batch) = cats[(n - 1) % len(cats)]
        brand = BRANDS[rng.randrange(len(BRANDS))]
        name = f"{rng.choice(names)} {brand}"
        code = f"PRD-{n:04d}"
        u2 = units[0] if len(units) > 1 else None
        u3 = units[-1]
        row = {
            "kode": code,
            "nama": name,
            "kategori": cat,
            "merek": brand,
            "satuan_dasar": "PCS",
            "satuan_2": u2[0] if u2 else "",
            "faktor_2": str(u2[1]) if u2 else "",
            "satuan_3": u3[0],
            "faktor_3": str(u3[1]),
            "barcode_dasar": new_barcode(),
            "barcode_2": new_barcode() if u2 else "",
            "barcode_3": new_barcode(),
            "satuan_beli": u3[0],
            "satuan_jual": "PCS",
            "lacak_batch": "ya" if batch else "tidak",
            "aktif": "ya" if rng.random() > 0.02 else "tidak",
        }
        ds.products.append(row)

        retail = round_price(rng.uniform(lo, hi))
        valid = (today - timedelta(days=rng.randint(0, 0))).isoformat()  # prices valid from today
        g1 = retail * 0.92  # Grosir 1 ≈ 8% below retail (docs/foundation/02 §4)
        g2 = retail * 0.88  # Grosir 2 ≈ 12% below retail
        add = ds.prices.append
        add(
            {
                "daftar_harga": "RETAIL",
                "kode_produk": code,
                "satuan": "PCS",
                "cabang": "",
                "min_qty": "1",
                "harga": str(retail),
                "berlaku_mulai": valid,
            }
        )
        if u2:
            add(
                {
                    "daftar_harga": "RETAIL",
                    "kode_produk": code,
                    "satuan": u2[0],
                    "cabang": "",
                    "min_qty": "1",
                    "harga": str(round_price(retail * u2[1] * 0.97)),
                    "berlaku_mulai": valid,
                }
            )
            add(
                {
                    "daftar_harga": "GROSIR-1",
                    "kode_produk": code,
                    "satuan": u2[0],
                    "cabang": "",
                    "min_qty": "1",
                    "harga": str(round_price(g1 * u2[1])),
                    "berlaku_mulai": valid,
                }
            )
        add(
            {
                "daftar_harga": "GROSIR-1",
                "kode_produk": code,
                "satuan": u3[0],
                "cabang": "",
                "min_qty": "1",
                "harga": str(round_price(g1 * u3[1])),
                "berlaku_mulai": valid,
            }
        )
        add(
            {
                "daftar_harga": "GROSIR-2",
                "kode_produk": code,
                "satuan": u3[0],
                "cabang": "",
                "min_qty": "1",
                "harga": str(round_price(g2 * u3[1])),
                "berlaku_mulai": valid,
            }
        )
        add(
            {
                "daftar_harga": "GROSIR-2",
                "kode_produk": code,
                "satuan": u3[0],
                "cabang": "",
                "min_qty": "10",
                "harga": str(round_price(g2 * u3[1] * 0.98)),
                "berlaku_mulai": valid,
            }
        )
        # ~10%: store-specific retail price; ~10%: factory price increase scheduled in 2 weeks
        if rng.random() < 0.10:
            add(
                {
                    "daftar_harga": "RETAIL",
                    "kode_produk": code,
                    "satuan": "PCS",
                    "cabang": rng.choice(BRANCHES_STORE),
                    "min_qty": "1",
                    "harga": str(round_price(retail * rng.uniform(1.02, 1.06))),
                    "berlaku_mulai": valid,
                }
            )
        if rng.random() < 0.10:
            add(
                {
                    "daftar_harga": "RETAIL",
                    "kode_produk": code,
                    "satuan": "PCS",
                    "cabang": "",
                    "min_qty": "1",
                    "harga": str(round_price(retail * 1.05)),
                    "berlaku_mulai": (today + timedelta(days=14)).isoformat(),
                }
            )

    # ── Suppliers (fictional factories) ─────────────────────────────────────
    for n in range(1, suppliers + 1):
        ds.partners.append(
            {
                "kode": f"SUP-{n:03d}",
                "nama": f"PT {BRANDS[(n - 1) % len(BRANDS)]} {rng.choice(['Makmur', 'Sentosa', 'Abadi', 'Utama'])} Industri",
                "pelanggan": "tidak",
                "supplier": "ya",
                "telepon": f"021{rng.randint(5_000_000, 8_999_999)}",
                "email": f"sales{n}@pabrik{n}.example",
                "npwp": "",
                "kelas_pelanggan": "",
                "daftar_harga": "",
                "limit_kredit": "",
                "termin_pelanggan_hari": "",
                "termin_supplier_hari": str(rng.choice([14, 30, 45])),
                "lead_time_hari": str(rng.randint(2, 7)),
                "catatan": "",
                "aktif": "ya",
            }
        )
        ds.addresses.append(
            {
                "kode_mitra": f"SUP-{n:03d}",
                "label": "Pabrik",
                "penerima": "Bagian Penjualan",
                "telepon": "",
                "alamat": f"Kawasan Industri Blok {rng.choice('ABCDEFG')}{rng.randint(1, 40)}",
                "kota": rng.choice(["Cikarang", "Karawang", "Bekasi", "Tangerang"]),
                "utama": "ya",
                "aktif": "ya",
            }
        )

    # ── Customers: warung (60%), minimarket (25%), agen (15%) ───────────────
    classes = ["WARUNG"] * 60 + ["MINIMARKET"] * 25 + ["AGEN"] * 15
    for n in range(1, customers + 1):
        cls = rng.choice(classes)
        owner = fake.first_name()
        name = {
            "WARUNG": f"Warung {owner}",
            "MINIMARKET": f"Minimarket {fake.last_name()} Jaya",
            "AGEN": f"Agen {owner} {fake.last_name()}",
        }[cls]
        credit = {
            "WARUNG": rng.choice([0, 2_000_000, 5_000_000]),
            "MINIMARKET": rng.choice([15_000_000, 25_000_000]),
            "AGEN": rng.choice([50_000_000, 100_000_000]),
        }[cls]
        term = 0 if credit == 0 else rng.choice([14, 30])
        code = f"PLG-{n:04d}"
        ds.partners.append(
            {
                "kode": code,
                "nama": name,
                "pelanggan": "ya",
                "supplier": "tidak",
                "telepon": f"08{rng.randint(1_100_000_000, 9_999_999_999)}",
                "email": "",
                "npwp": "",
                "kelas_pelanggan": cls,
                "daftar_harga": "GROSIR-2" if cls == "AGEN" else "GROSIR-1",
                "limit_kredit": str(credit),
                "termin_pelanggan_hari": str(term),
                "termin_supplier_hari": "",
                "lead_time_hari": "",
                "catatan": "",
                "aktif": "ya" if rng.random() > 0.03 else "tidak",
            }
        )
        area = rng.choice(AREAS)
        ds.addresses.append(
            {
                "kode_mitra": code,
                "label": "Toko",
                "penerima": owner,
                "telepon": "",
                "alamat": f"{fake.street_address()}, {area}",
                "kota": "Bekasi",
                "utama": "ya",
                "aktif": "ya",
            }
        )
        if cls != "WARUNG" and rng.random() < 0.6:
            ds.addresses.append(
                {
                    "kode_mitra": code,
                    "label": "Gudang",
                    "penerima": "Penerima barang",
                    "telepon": "",
                    "alamat": f"{fake.street_address()}, {rng.choice(AREAS)}",
                    "kota": "Bekasi",
                    "utama": "tidak",
                    "aktif": "ya",
                }
            )
    return ds
