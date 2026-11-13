# SDE — M7a POS Kasir online (2026-11-13)

## Dibangun
- Modul `pos` (schema `pos`): terminal (kode aktivasi 8 karakter sekali pakai 24 jam → token perangkat), penyedia pembayaran (QRIS/EDC/e-wallet/transfer, MDR %, rekening pencairan), hari terminal (buka/tutup + laporan Z), sesi laci per kasir (hitung pecahan, serah-terima, X report, tutup + selisih, verifikasi, **tutup paksa** oleh Kepala Toko), uang laci (cash drop, tambah modal, kas kecil + foto), penjualan (harga & promo dari server, diskon manual dengan batas kasir/kepala, bonus, pembayaran campuran, kembalian hanya dari tunai, bon pelanggan grosir dengan cek kredit), retur (dengan/tanpa struk, kondisi BAIK→rak jual / RUSAK→karantina, refund tunai/voucher/metode asal/nota kredit/tukar barang), voucher, setoran brankas ke bank, pencairan penyedia (MDR), laporan penjualan & override, ringkasan dashboard.
- PIN Kepala Toko (6 digit, argon2, 5 salah → kunci 15 menit) → token override sekali pakai 3 menit per jenis/terminal/kasir; PIN diatur di Profil → Keamanan.
- Accounting: akun 2-1600 Utang Voucher & 6-1900 Beban MDR, kunci pemetaan POS, jurnal ringkas sesi (`POS_SESSION`, tanggal bisnis), modal awal (Dr Kas Laci / Cr brankas), setoran (`POS_DEPOSIT`), pencairan (`POS_SETTLEMENT`); movement POS/PRN dari modul POS tidak dijurnal per baris; 4 butir checklist tutup periode (sesi terbuka memblokir, Kas Laci = modal sesi terbuka, Piutang EDC/QRIS, Utang Voucher).
- Facade baru: `PricingFacade.listPrices`, `ProductsFacade.catalog`, `PartnersFacade.searchCustomers`, `SalesFacade.creditExposure/recordPosCredit/recordPosCreditNote`, `UsersFacade.verifyPin`, `AccountingFacade.storeSafeAccount`.
- Web: register `/pos` (layar penuh tanpa sidebar: aktivasi → buka hari/sesi → kasir dengan scan, F2/F4/F6/F8/F10/Esc, pratinjau total dari server, dialog bayar/diskon/qty/pelanggan/retur/uang laci/tutup, cetak struk, X/Z); menu **Toko** (Terminal & penyedia, Sesi & struk, Uang toko, Laporan); strip Toko di dashboard; akun kasir langsung ke `/pos`.
- Python `uv run seed-pos`: satu hari dagang per toko lewat API (± 40 struk, metode campur, diskon ber-PIN, 2 bon grosir per DUS di TK-BKS, 2 retur, cash drop, kas kecil + foto, hitung & tutup, setoran, pencairan QRIS).
- `infra/demo/`: Dockerfile satu image + `docker-compose.yml` (db, db-init, migrate+seed, api, web, profil `data`).

## Penyimpangan dari spec / rencana
- **Bon** dicatat sebagai baris `ar_items` (sumber = struk POS) lewat `SalesFacade`, bukan faktur penjualan (faktur M5 wajib SO + surat jalan). Retur bon → CREDIT_NOTE.
- **Akun dipakai ulang** (ADR-026 revisi): Kas Laci 1-1150, brankas = rekening Kas Toko yang sudah ada, Piutang EDC/QRIS 1-1350; hanya 2-1600 & 6-1900 baru (2-1500/6-1500 sudah terpakai).
- Tidak ada tabel `client_ops` terpisah: kolom `client_id` unik di setiap entitas sudah membuat tulisan idempoten (ADR-025 §2 dipenuhi tanpa tabel tambahan).
- **Tutup paksa sesi** (tidak ada di spec): dibutuhkan saat PC kasir mati/kasir pulang; wajib alasan dan selalu perlu verifikasi.
- `seed-pos` hanya mengisi **hari ini** (tanggal bisnis register tidak bisa dimundurkan, ADR-025) — spec menyebut "2 minggu"; riwayat dibangun dengan menjalankannya di hari berbeda. Bila semua terminal toko sudah tutup hari ini, toko itu dilewati.
- Grosir di register dijual per **DUS** (daftar harga GROSIR berisi harga DUS).
- Demo Docker Compose ditulis tetapi **belum dijalankan** di mesin pengembang (Docker tidak terpasang).

## Utang teknis
- TD-31: tunai dengan sen (total ber-PPN) → selisih laci sen kecil hampir selalu ada; pembulatan tunai ke Rp 100 belum diterapkan.
- TD-32: daftar sesi menghitung arus kas sesi OPEN per baris (N kueri) — cukup untuk prototipe.
- TD-33: cetak struk masih `window.print()`; ESC/POS & laci uang lewat driver di M7c.
- TD-34: E2E meninggalkan terminal `E2E-*` dan kasir `kasir.e2e*` per run di DB dev (data uji, tidak mengganggu).
- TD-36: header Content-Security-Policy belum dipasang di web (token perangkat kasir ada di `localStorage`).
- TD-35: verifikasi demo Docker Compose di mesin dengan Docker (build image, `up`, profil `data`).
