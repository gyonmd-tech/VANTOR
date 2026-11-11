# ADR-022: Pick list dengan STAGING, ganti batch, dan trip multi-dokumen

**Status:** Accepted (2026-11-11) · **Feature:** m6-distribution · **Author:** 10x-Team (Architect + Staff Engineer)

## Context
M5 (ADR-019) mengeluarkan stok DO langsung dari batch & rak yang dipesan saat berangkat. Pemilik memilih (Q2 C) picking yang memindahkan barang ke STAGING dan boleh mengganti batch/rak, serta (Q4 C) trip yang membawa DO, transfer toko, dan muatan balik (jemput retur & PO).

## Decision
1. **Modul baru `distribution`** (schema `distribution`): pick_lists(+lines), trips, trip_stops, trip_expenses, trip_settlements, attachments, offline_ops. Master `core.vehicles`, `core.employees` di modul core (organisasi). Distribution hanya memakai facade: Sales, Inventory, Purchasing, Accounting, Approval, Numbering.
2. **Reservasi ikut barang.** `InventoryFacade.moveReserved(pick → STAGING)` memindahkan on-hand **dan** reserved dari rak ke STAGING (movement `PCK`, internal, nilai tetap → tanpa jurnal). Ganti batch/rak = `InventoryFacade.swapReservation(...)` (lepas dari yang lama, pesan yang baru dengan validasi DST-R02) lalu `moveReserved`. Kurang = `SalesFacade.reduceDeliveryLine` + `release`.
3. **Picks M5 diperbarui** ke lokasi STAGING setelah pick, sehingga `issueReserved` saat berangkat tidak berubah (keluar dari lokasi yang tercatat di picks).
4. **Trip stop polimorfik**: `kind` DELIVERY | TRANSFER | RETURN_PICKUP | PO_PICKUP + `doc_id`; aksi ke dokumen asal lewat facade pemiliknya. Jemput hanya mencatat qty + foto; stok bertambah saat penerimaan gudang (dokumen asal).
5. **Berangkat satu transaksi** untuk semua stop + uang jalan; gagal salah satu → seluruhnya batal.

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Pick list hanya daftar centang (Q2 A) | Paling sederhana | Stok rak tidak jujur selama barang menunggu dimuat | Pemilik memilih C |
| Trip memiliki salinan baris barang | Trip mandiri | Duplikasi dengan DO/transfer, rawan beda | Dokumen asal tetap sumber kebenaran |
| Lokasi "di truk" per armada | Muatan balik terlacak | Lokasi bergerak, rumit untuk opname & valuasi | Jemput dicatat, stok masuk saat diterima gudang |

## Consequences
- (+) Stok rak, STAGING, dan dalam perjalanan selalu jelas; dokumen asal tetap satu-satunya sumber status.
- (−) Facade inventory bertambah (moveReserved, swapReservation); regresi reservasi M5 wajib diuji.
- Risiko: konkurensi pick dan SO baru di batch yang sama → lock saldo `FOR UPDATE` dengan urutan tetap (produk, batch, lokasi).
