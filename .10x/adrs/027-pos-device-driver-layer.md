# ADR-027: Lapisan driver perangkat kasir dengan simulator

**Status:** Accepted (2026-11-12) · **Feature:** m7-pos · **Author:** 10x-Team (Architect + Senior Engineer)

## Context
Pemilik memilih (Q6 C) layar pelanggan, cetak tanpa dialog, printer ESC/POS langsung, laci uang, scan kamera, timbangan, dan EDC terintegrasi. Perangkat nyata belum ditentukan, dan demo/E2E harus jalan tanpa hardware.

## Decision
1. Antarmuka di web (`features/pos/devices/`): `ReceiptPrinter` (print(receipt), openDrawer()), `CustomerDisplay`, `Scale` (read() → kg), `PaymentTerminal` (charge(amount) → APPROVED/DECLINED + ref), `BarcodeSource`.
2. Struk sebagai **data** (`ReceiptDoc`: baris teks, kolom, garis, QR), dirender ke HTML (print browser, M7a), ESC/POS byte (M7c), dan layar pelanggan.
3. Implementasi: **Browser** (dialog print/kiosk, keyboard scanner) — selalu tersedia; **WebUSB/WebSerial** ESC/POS & timbangan serial umum (M7c); **Simulator** untuk printer, timbangan, EDC (M7c) — dipilih di profil perangkat terminal.
4. EDC nyata: hanya antarmuka + simulator; adaptor vendor menunggu pemilik menentukan bank/vendor (parking lot).

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Hanya print browser (Q6 A) | Tanpa risiko perangkat | Dialog cetak, tanpa laci/timbangan | Pemilik memilih C |
| Agen lokal (aplikasi desktop kecil) untuk perangkat | Akses penuh semua merek | Instalasi & update per PC kasir | WebUSB/WebSerial cukup untuk Chrome; agen → nanti bila perlu |

## Consequences
- (+) Logika kasir tidak tahu perangkat apa yang dipakai; E2E memakai simulator.
- (−) WebUSB/WebSerial hanya Chromium; Firefox/Safari jatuh ke print browser.
