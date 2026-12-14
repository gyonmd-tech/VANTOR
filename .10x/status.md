# Status Project — Vantor ERP

**Fase saat ini:** M11 HRD-2 — v0.12.4 laporan & pajak tahunan (1721-A1) siap ditinjau di `feat/m11-tax-reports`
**Terakhir diupdate:** 2026-11-22

## Lingkungan
- Node 26.13 LTS (CI juga 26), pnpm 10.34, uv 0.11, Python 3.12 (via uv), PostgreSQL 16.14 native, Chrome untuk E2E.

## Fase fondasi
- [x] Phase 0–3: brainstorming, strategi, desain (ADR-001..007 Accepted), planning M0
- [x] Phase 4: implementasi M0 — branch `feat/m0-walking-skeleton`
- [x] Phase 5: verifikasi M0 — `.10x/reviews/2026-11-09-qa-report.md`
- [x] Merge ke `main` + tag `v0.0.1` (2026-11-09)
- [ ] Phase 6 (delivery) untuk demo: dijadwalkan M7 (deploy VPS)

## Hasil test M0
41 unit · 14 integration · 2 E2E · boundaries 0 pelanggaran · pytest/ruff lulus. CI GitHub hijau: https://github.com/gyonmd-tech/VANTOR/actions/runs/42553216879

## Blocker / tindakan pemilik
- Tidak ada blocker.
- 2026-11-09: Node di-upgrade ke 26.13; semua test lulus ulang.
- 2026-11-09: `pg_hba.conf` sudah kembali `scram-sha-256` (terverifikasi).

## M1a (2026-11-09)
- [x] Spec, ADR-009/010, rencana
- [x] API + web + seed
- [x] Verifikasi: 69 unit · 27 integration · 4 E2E · review `.10x/reviews/2026-11-09-m1a-review.md`
- [x] Merge ke main + tag v0.1.0; CI hijau (run 42580546124)

## M1b Master Data & Data Hub — Phase 0 Brainstorming (mulai 2026-11-09)
- Diketahui dari pemilik: harga beda per saluran & cabang; banyak alamat per pelanggan; data harga asli masuk lewat impor.
- [x] Q1 (2026-11-09): harga punya **tanggal berlaku** (harga terjadwal + riwayat harga)
- [x] Q2 (2026-11-09): Excel (.xlsx) + CSV untuk impor & ekspor
- [x] Q3 (2026-11-09): impor **semua-atau-tidak** (simpan terkunci selama ada error); cocokkan per kode (baru/ubah)
- [x] Desain M1b disetujui 2026-11-09 → spec `.10x/specs/2026-11-09-m1b-master-data-hub-design.md`

## M1b (2026-11-09)
- [x] Brainstorm (Q1 tanggal berlaku, Q2 Excel+CSV, Q3 semua-atau-tidak), spec, ADR-011/012, rencana
- [x] API + web + migrasi data + data dummy
- [x] Verifikasi: 110 unit · 38 integration · 5 E2E · review `.10x/reviews/2026-11-09-m1b-review.md`
- [x] Merge ke main + tag v0.2.0; CI hijau (run 42587360171)

## M2 Inventory — Phase 0 Brainstorming (mulai 2026-11-09)
- Dasar: ADR-004 (stock ledger append-only, moving average, facade sinkron), docs/modules/inventory.md, studi kasus §2/§4/§6.
- [x] Q1 (2026-11-09): **gudang tidak boleh minus; toko boleh minus sementara** + laporan pengecualian (HPP saat minus = rata-rata terakhir)
- [x] Q2 (2026-11-09): transfer bisa **diminta toko** atau **dikirim langsung gudang pusat** (satu dokumen, dua titik awal)
- [x] Q3 (2026-11-09): opname **mengunci per rak** (rak lain jalan normal; mendukung cycle count)
- [x] Desain M2 disetujui 2026-11-09 → spec `.10x/specs/2026-11-09-m2-inventory-design.md`

## M2 Inventory (2026-11-10)
- [x] Brainstorm (Q1 minus per jenis gudang, Q2 transfer minta/kirim, Q3 kunci per rak), spec, ADR-013/014, rencana
- [x] API (schema `inventory`, mesin stok, transfer, opname, penyesuaian, laporan, importer) + web + data dummy stok
- [x] Verifikasi: 142 unit · 53 integration · 6 E2E · 7 pytest · review `.10x/reviews/2026-11-10-m2-review.md`
- [x] Merge ke main + tag v0.3.0; CI hijau (run 42743748545)

## Desain v1 + revisi 1 (2026-11-10)
- [x] Design system v1, dashboard per peran — merge ke main (CI hijau, run 42752277568)
- [x] Revisi 1 (tema terang, dropdown, tanggal, sidebar bertingkat, scrollbar) di `feat/design-polish` — belum di-merge; M3 dibangun di atasnya

## M3 Purchasing — Phase 0 Brainstorming (mulai 2026-11-10)
- Dasar: docs/modules/purchasing.md, alur procure-to-pay (foundation/04 §1), facade `InventoryFacade.receive`, approval PO di seed.
- [x] Q1 (2026-11-10): **diskon bertingkat per baris + bonus barang** (bonus masuk stok dengan harga 0 → HPP rata-rata turun); diskon dokumen ditunda ke M4
- [x] Q2 (2026-11-10): **PR opsional** — normal: saran "perlu dipesan" → PR (Kepala Gudang) → digabung jadi PO per supplier; Purchasing boleh PO langsung (asal baris tercatat)
- [x] Q3 (2026-11-10): **GR ≤ sisa PO + toleransi lebih-kirim per supplier (default 0%)**; barang rusak ditolak di tempat **atau** masuk rak karantina → retur pembelian / penyesuaian
- [x] Q4 (2026-11-10): **3-way match per baris** (selisih harga > 1% atau qty → approval Manajer Keuangan); satu tagihan boleh banyak GR/PO supplier yang sama; no. faktur pajak + PPN masukan terpisah (PKP → tidak masuk HPP); jatuh tempo dari termin supplier
- [ ] Persetujuan desain M3

## M3 Purchasing (2026-11-10)
- [x] Brainstorm Q1 B · Q2 C · Q3 C · Q4 C, spec, ADR-015/016 (Accepted), rencana
- [x] API + web + seed + data dummy `seed-purchasing`
- [x] Verifikasi: 158 unit · 63 integration · 7 E2E · 9 pytest · boundaries bersih — review `.10x/reviews/2026-11-10-m3-review.md`
- [x] Merge ke main (+ `feat/design-polish`) + tag v0.4.0; CI hijau (run 42786071701)

## M4 Accounting — Phase 0 Brainstorming (mulai 2026-11-10)
- Scope dari ROADMAP: COA, jurnal otomatis dari M2/M3, AP + pembayaran supplier, kas/bank, jurnal manual, periode, neraca saldo, L/R, neraca. AR menyusul di M5.
- Fakta: event outbox M2/M3 tersimpan lengkap (payload + occurred_at) → bisa diputar ulang.
- [x] Q1 (2026-11-10): **B** — stok awal M2 jadi jurnal saldo awal (Persediaan lawan Ekuitas Saldo Awal), lalu semua event lama diputar ulang dengan tanggal aslinya memakai aturan posting yang sama
- [x] Q2 (2026-11-10): **B** — bukti pembayaran per supplier melunasi banyak tagihan (penuh/sebagian), biaya transfer & potongan, approval Manajer Keuangan, daftar jatuh tempo; pembayaran massal & giro → parking lot
- [x] Q3 (2026-11-10): **B** — cabang otomatis di setiap baris jurnal dari dokumen; neraca saldo & L/R per cabang / perbandingan; rekening kas/bank bertanda cabang; biaya HO tidak dialokasikan (alokasi → parking lot)
- [x] Q4 (2026-11-10): **B** — dokumen baru di periode tertutup ditolak (cek lewat facade accounting); event terlambat dialihkan ke tgl 1 periode terbuka berikutnya + daftar periksa Akuntan (tanpa approval); buka ulang periode oleh Manajer Keuangan dengan alasan (audit) — ACC-R04 diperbarui
- [x] Q5 (2026-11-10): **B** — bukti kas masuk/keluar/transfer antar rekening dengan akun dari dropdown + cabang, approval Manajer Keuangan ≥ Rp 5 jt (bisa diubah), buku kas/bank per rekening; jurnal manual tetap untuk koreksi; rekonsiliasi bank → parking lot
- [x] Desain disetujui ("Setuju, kerjakan") → spec `.10x/specs/2026-11-10-m4-accounting-design.md`, ADR-017/018 Accepted, keputusan PM/architect/staff/EM/senior
- [x] Implementasi tugas 1–11 (API, web, seed, data dummy, replay dev: 98 event → 68 jurnal, selisih 0)
- [x] Verifikasi: 173 unit · 72 integration · 8 E2E · 12 pytest · boundaries bersih — review `.10x/reviews/2026-11-10-m4-review.md`
- [x] Merge ke main + tag v0.5.0; CI hijau (run 42821090646)

## M5 Sales Grosir + AR — Phase 0 Brainstorming (mulai 2026-11-11)
- Scope dari ROADMAP: SO, limit kredit, faktur, pelunasan, retur, umur piutang. Distribusi (pick list, trip, halaman sopir) = M6.
- Fakta: harga per saluran & cabang sudah ada (M1b), FEFO & facade stok (M2), mesin posting & approval (M4); reservasi stok masih di parking lot.
- [x] Q1 (2026-11-11): **A** — DO sederhana di M5: dari SO terkonfirmasi, berangkat = stok keluar (HPP), diterima = qty terima/tolak (tolak kembali ke gudang) → faktur otomatis dari qty diterima; M6 menambah pick list/trip/sopir di atas DO yang sama
- [x] Q2 (2026-11-11): **B** — eksposur (piutang + SO terkonfirmasi belum difaktur + SO ini) > limit atau faktur lewat tempo > 30 hari → approval Manajer Penjualan (kartu menampilkan angka); aman → langsung terkonfirmasi + reservasi FEFO; pelanggan tunai hanya dicek tunggakan; status "ditahan" → parking lot
- [x] Q3 (2026-11-11): **C** — pelunasan di kantor (transfer/tunai, banyak faktur, sebagian, alokasi faktur tertua dulu) + giro (akun Giro Diterima, cair via bukti kas transfer, daftar giro jatuh tempo; tolakan → parking lot) + salesman menagih di lapangan lewat HP (akun Kas Salesman), setoran ke kantor dicocokkan, selisih dijurnal
- [x] Q4 (2026-11-11): **B** — diajukan dari faktur (qty ≤ difaktur − diretur) → approval Manajer Penjualan → gudang terima & periksa (baik ke rak, rusak ke karantina) → posting stok (HPP saat jual) + nota kredit (Retur Penjualan + PPN / Piutang); faktur lunas → saldo kredit pelanggan
- [x] Q5 (2026-11-11): **C** — harga dari daftar harga (harga terbaik bila qty memenuhi minimum) + diskon baris berbatas peran (Salesman 2%, Admin Sales 5%, bisa diubah) → di atas batas approval Manajer Penjualan (satu kartu dengan kredit) + **promo grosir** (beli N gratis M, diskon % periode) di M5; mesin promo dipakai ulang M7
- [x] Desain disetujui ("Setuju, kerjakan") → spec `.10x/specs/2026-11-11-m5-sales-design.md`, ADR-019/020/021 Accepted, keputusan per peran
- [x] Implementasi tugas 1–11 (API, web, seed, `seed-sales`; checklist dev: piutang & utang selisih 0)
- [x] Verifikasi — review `.10x/reviews/2026-11-11-m5-review.md`
- [x] Merge ke main + tag v0.6.0; CI hijau (run 42990354574)

## Antara M5 dan M6 (2026-11-11)
- [x] Profil karyawan (`/account`), halaman masuk baru, logo resmi & palet brand — merge ke main, CI hijau (run 43000543977)

## M6 Distribusi — Phase 0–3 (mulai 2026-11-11)
- [x] Q1 **C** sopir login `/driver` + Dispatcher boleh konfirmasi atas nama sopir
- [x] Q2 **C** pick list → STAGING + ganti batch/rak (reservasi pindah) + tandai kurang
- [x] Q3 **C** sopir menagih tunai/giro ke Kas Sopir; pelanggan COD wajib bayar saat terima
- [x] Q4 **C** trip: DO + transfer toko + jemput retur & PO
- [x] Q5 **C** foto + nama + TTD + GPS + mode offline idempoten
- [x] Q6 **C** uang jalan + biaya (foto, approval ≥ Rp 500 rb) + Tutup trip (setoran & selisih)
- [x] Q7 **A** satu rilis v0.7.0 (± 4–5 minggu)
- [x] Desain 3 bagian disetujui → spec `.10x/specs/2026-11-11-m6-distribution-design.md`, ADR-022/023/024, keputusan PM/architect/staff/EM/senior
- [x] Review spec oleh pemilik (setuju, 2026-11-12)
- [x] Implementasi tugas 1–11 di branch `feat/m6-distribution` (API, web, `/driver` offline, `seed-distribution`; checklist dev: Kas Sopir, piutang, utang selisih Rp 0)
- [x] Verifikasi — review `.10x/reviews/2026-11-12-m6-review.md`
- [x] Verifikasi: 204 unit · 103 integration · 12 E2E · 17 pytest · typecheck, lint, ruff, boundaries bersih
- [x] Merge ke main + tag v0.7.0 (disetujui pemilik 2026-11-12); CI hijau (run 43174882273)

## M7 POS Kasir — Phase 0–3 (mulai 2026-11-12)
- [x] Q1 **C** offline penuh (ADR-006 diganti ADR-025)
- [x] Q2 **C** retail + pelanggan grosir (harga & promo grosir) + bon (online, cek kredit)
- [x] Q3 **C** tunai/QRIS/debit/kartu/e-wallet/transfer/voucher, campuran, perantara per penyedia + MDR
- [x] Q4 **C** hari terminal + sesi laci per kasir (serah-terima) + cash drop + kas kecil + setoran + X/Z
- [x] Q5 **C** retur dengan & tanpa struk, kondisi, tukar, refund voucher
- [x] Q6 **C** perangkat lengkap lewat lapisan driver + simulator
- [x] Q7 **A** Docker Compose lokal (VPS → parking lot)
- [x] Q8 **B** tiga rilis: M7a v0.8.0, M7b v0.8.1, M7c v0.8.2
- [x] Desain 3 bagian disetujui → spec `.10x/specs/2026-11-12-m7-pos-design.md`, ADR-025/026/027, keputusan PM/architect/staff/EM/senior
- [x] Perbaikan kecil: sinkron izin saat startup timeout 60 dtk (API gagal start di mesin sibuk)
- [x] Review spec oleh pemilik ("Setuju, kerjakan")

## M7a POS Kasir online (2026-11-13)
- [x] Schema `pos` + kontrak + aturan domain + API register & toko + kaitan akuntansi/penjualan/stok
- [x] Web: `/pos`, menu Toko, PIN di profil, strip dashboard, tutup paksa sesi
- [x] `uv run seed-pos` (hari ini) + demo Docker Compose `infra/demo/` (belum dijalankan: Docker tidak terpasang)
- [x] Verifikasi: review `.10x/reviews/2026-11-13-m7a-review.md`
- [x] Merge ke main + tag v0.8.0; CI hijau (run 43354963192, setelah perbaikan tes -0 vs 0 di run 43354475813)
- [ ] M7b offline penuh → v0.8.1 · M7c perangkat & kontrol → v0.8.2

## M7b POS offline penuh — Phase 0 Brainstorming (mulai 2026-11-13)
- Dasar: ADR-025 (server sumber kebenaran, `client_id` sudah ada sejak M7a, rentang nomor per terminal, PIN offline ≤ 7 hari, bon/retur tanpa struk/setoran/pencairan/aktivasi tetap online, konflik → "Perlu dicek"), spec m7 P11.
- Fakta: mesin promo (`core/pricing/domain/promo.ts`) & aturan POS (`pos/domain/pos.ts`) murni, hanya bergantung pada `domain-kit` → bisa dipakai bersama oleh register di browser.
- [x] Q1 **B** harga terminal yang berlaku untuk struk offline: rumus harga & promo yang sama (paket bersama), struk menyimpan versi salinan harga; server menghitung ulang dengan versi itu, selisih → "Perlu dicek" (struk tetap sah)
- [x] Q2 **C** offline: tunai + non-tunai dengan nomor referensi (QRIS statis, EDC, e-wallet, transfer; dicocokkan saat pencairan); **voucher hanya online**
- [x] Q3 **C** service worker: register `/pos` bisa dibuka ulang tanpa internet (PC restart), batas offline **24 jam**; lewat itu register terkunci sampai sinkron
- [x] Q4 **C** PIN kasir 6 digit (diatur di Profil); terminal menyimpan hash PIN kasir toko itu ≤ 24 jam, dihapus saat terminal dicabut; untuk masuk & serah-terima sesi offline
- [x] Q5 **B** retur offline hanya untuk struk dari terminal itu (salinan 7 hari di perangkat), aturan sama (kondisi, qty, PIN ≥ batas via hash), refund tunai / metode asal + referensi (tanpa voucher), tukar barang boleh
- [x] Desain 3 bagian disetujui → spec `.10x/specs/2026-11-13-m7b-pos-offline-design.md`, ADR-028, rencana 9 tugas (`decisions/engineering-manager/m7-pos.md`)
- [x] Persetujuan pemilik ("Setuju, kerjakan")

## M7b POS offline (2026-11-13)
- [x] `pos-core`, schema & kontrak, paket offline, jatah nomor, sinkron bertanda tangan, Perlu dicek
- [x] Web: mesin offline (IndexedDB), layar kasir offline, service worker, status, back-office
- [x] `seed-pos --offline`; E2E offline (dev + build produksi); perbaikan build produksi `/admin/audit`
- [x] Review `.10x/reviews/2026-11-13-m7b-review.md`
- [x] Merge ke main + tag v0.8.1; CI hijau (run 43419351471, setelah perbaikan E2E/`navigator.onLine` di run 43417734518)

## Perbaikan & desain ulang kasir (2026-11-13)
- [x] Tombol Ganti terminal; layar kasir baru (canvas 13–14): barang cepat, numpad, panel bayar, kartu total; `/pos/quick-items` — main 1c1efc5, CI hijau (run 43453412676)

## M7c POS perangkat & kontrol — Phase 0 Brainstorming (mulai 2026-11-14)
- Dasar: ADR-027 (antarmuka perangkat di web, ReceiptDoc, WebUSB/WebSerial + simulator, EDC vendor → parking lot), spec m7 P12/P13.
- [x] Q1 **C** layar pelanggan: monitor kedua di PC yang sama (standar, jalan offline) + perangkat terpisah (tablet/HP) dipasangkan lewat QR, data lewat server (online saja)
- [x] Q2 **C** barang timbang: timbangan di meja kasir (serial/USB, atau ketik berat) + barcode timbang EAN-13 awalan 2 (berat/harga tertanam, format diatur di Pengaturan)
- [x] Q3 **B** kontrol: laporan kontrol per kasir (void, retur tanpa struk, diskon, override, selisih) + void dicatat (juga offline) + tanda otomatis bila melewati batas (Pengaturan) di laporan & dashboard Kepala Toko
- [x] Q4 **A** satu rilis v0.8.2 (perangkat + kontrol, ± 3 minggu)
- [x] Desain 3 bagian disetujui → spec `.10x/specs/2026-11-14-m7c-pos-devices-design.md`, ADR-029, rencana 8 tugas
- [x] Persetujuan pemilik → implementasi (2026-11-14)

## M7c POS perangkat & kontrol (2026-11-14)
- [x] Skema & API: profil perangkat, void, buka laci, retur tanpa struk, laporan kontrol, pemasangan layar; `pos-core` ReceiptDoc/ESC-POS/EAN-13 timbang/ambang kontrol
- [x] Lapisan perangkat web: printer (browser/kiosk/ESC-POS USB & serial/simulator), laci, simulator panel, profil di form terminal
- [x] Kedua register: layar pelanggan, kamera, timbangan & barcode timbang, EDC simulator, void
- [x] Retur tanpa struk, Kontrol kasir + rincian, "Kasir ditandai" di dashboard, Pengaturan › Kasir toko
- [x] Tes: integration `m7c.int.ts` (10), E2E simulator (1), pytest history (3); `seed-pos --days 14` di DB dev
- [x] Review `.10x/reviews/2026-11-14-m7c-review.md`, keputusan `decisions/{sde,dba,security}/m7c-pos-devices.md`, CHANGELOG 0.8.2
- [x] Merge ke main + tag v0.8.2; CI hijau (run 43567207959)

## M8 Data Platform & Dashboard — Phase 0 Brainstorming (mulai 2026-11-14)
- Dasar: docs/foundation/10-platform-data-python.md (simulator lewat API, dbt staging/marts, analytics), ROADMAP M8 (± 3 mgg).
- Temuan: semua `seed-*` hanya membuat transaksi hari ini (kecuali `seed-pos --days` lewat sinkron offline); "hari ini" tersebar di ± 59 file modul API; belum ada schema `analytics`/dbt.
- [x] Q1 **C** riwayat 12 bulan: jam simulasi di API (hanya pengguna simulator, dev/demo) untuk semua modul + struk kasir lewat sinkron offline (tanggal lampau sudah didukung)
- [x] Q2 **A** 12 bulan volume penuh (± 270 rb struk, ± 12 rb SO, ± 300 PO, ± 1,5 jt pergerakan stok); simulator tetap punya `--profile small` & skala volume
- [x] Q3 **B** menu Analitik per topik (Penjualan, Stok, Piutang & kas, Toko & kasir, Pengiriman) sesuai izin; beranda per peran dapat 1–2 kartu tren yang menautkan
- [x] Q4 **A** forecast menghitung ulang min/max (permintaan × lead time + stok pengaman, ABC/XYZ) → usulan lewat API, disetujui Manajer Purchasing; alur PR tidak berubah
- [x] Q5 **A** satu rilis v0.9.0 (± 4–5 mgg)
- [x] Q6 **A** masuk M8: halaman pilih ruang kerja (hanya pengguna dengan ≥ 2 ruang kerja, pilihan diingat, pindah lewat kepala sidebar) + strip ringkasan seragam di halaman daftar utama; direktori karyawan → parking lot; estimasi M8 ± 5–6 mgg
- [x] Desain bagian 1 (jam simulasi & simulator) disetujui; bagian 2 (dbt, Analitik 5 halaman) + visual canvas 15–19; ruang kerja + strip ringkasan visual canvas 20–23 (kartu 1:1 bold, HP 2 kolom) + alur auth disetujui
- [x] Desain bagian 3 (forecast, usulan min/max, ruang kerja, tes, rilis) disetujui → spec `.10x/specs/2026-11-14-m8-data-platform-design.md`, ADR-030/031/032, rencana 10 tugas (`decisions/engineering-manager/m8-data-platform.md`), branch `feat/m8-data-platform`
- [x] Tinjauan spec oleh pemilik → implementasi
- [x] Tugas 1 jam simulasi (de3c70e); DB demo `vantor_demo` + api-demo :4100; setup simulator + aktor kasir (4d0f921, uji 3 hari: 245 struk, 0 Perlu dicek)
- [x] Simulator lengkap: purchasing, grosir & distribusi (pakai ulang Seeder M6), kasir, keuangan + tutup buku; uji profil kecil 30 hari di `vantor_demo` (986 struk, 119 SO, 45 trip, 12 PO, Okt ditutup)
- [x] dbt: 15 mart + uji rekonsiliasi (49 lulus), `uv run analytics-dbt`, otomatis di akhir `sim`
- [x] Ruang kerja: `/start`, sidebar per ruang kerja, alur masuk, preferensi server; E2E
- [x] Modul API `analytics` + 5 halaman Analitik + strip ringkasan di 9 halaman daftar; E2E
- [x] Forecast + usulan min/max (API propose/list/decide, UI persetujuan + grafik); integration 5/5, E2E
- [x] Pemilik setuju DB demo dibuat ulang (2026-11-15); `vantor_demo` dihapus & dibuat ulang
- [x] ~~Run penuh 12 bulan~~ (dipangkas, lihat di bawah). Catatan run (`services/data/out/sim-full.log`, state `out/sim-state.json`; lanjut otomatis dari hari terakhir bila dijalankan ulang). Toko & grosir paralel sejak 25 Nov 2025; insiden mulai-ulang 25 Nov: 257 Perlu dicek diselesaikan dengan catatan, sesi TK-CBT ditutup pada tanggalnya

## M9 — AI Office 3D (brainstorm, 2026-11-15)
- Dasar: `docs/foundation/11-ai-office-3d.md` (zona, mode Live/Replay, asisten AI, R3F); data setahun dari M8 di `vantor_demo`
- [x] Q1 **A** milestone berikutnya = M9 AI Office 3D (persiapan produksi & parking lot ERP menyusul)
- [x] Q2 **C** keduanya, showcase dulu: rilis pertama Replay + narator untuk demo; klik ruangan = tautan ke modul terkait; panel kerja di dalam 3D menyusul
- [x] Q3 gaya visual: **pixel + 3D (render HD default, tekstur pixel; mode Halus/Retro), karakter per peran dengan papan nama + gelembung, HUD game menyatu (jam, sumber daya, misi hari ini, daftar tim, dialog narator AI, minimap), kantor besar**: gudang, armada, toko, ruang Direktur/Purchasing/Keuangan + gedung kantor pusat (lobi, ruang kerja terbuka, ruang rapat, pantry, musholla, lounge, ruang server); 10 peran. Contoh: artifact FiurtJs3PBQHixVQZXdKLk (voxel, efek pixel, pixel 2D top-down ditolak)
- [x] Q4 **C** hibrida: narasi Replay/Live dari template (aturan + event, gratis, offline, akurat); tanya-jawab bebas lewat LLM (Claude) dengan tool hanya-baca (endpoint analitik terkurasi, tanpa SQL bebas), hanya saat pengguna bertanya
- [x] Q5 **B** Replay (data historis vantor_demo, pilih tanggal, ×60–×3600, play/pause/maju) + Live (SSE dari outbox event yang sudah ada; karakter bereaksi saat kejadian)
- [x] Q6 **A** di dalam apps/web: route `/office` + kartu ruang kerja baru "Kantor 3D" (izin baru mis. `office.view` untuk Direktur/Manajer/Admin), login & kontrak bersama, "Buka modul" ke halaman ERP; pustaka 3D dimuat hanya di `/office`; demo publik → parking lot
- [x] Q7 **B** dua rilis: **M9a v0.10.0** (kantor 3D, 10 peran, HUD, narator template, Replay + Live, klik ke modul; ± 3–4 mgg) lalu **M9b v0.10.1** (tanya-jawab AI Claude + tool hanya-baca, API key, batas biaya, log percakapan; ± 2 mgg)
- [x] Desain M9a bagian 1 disetujui: `/office` di apps/web (R3F + drei, dimuat hanya di halaman itu, izin `office.view`), tata letak kantor sebagai data (zona ↔ GD-CKR, toko pilihan, trip DC, rak A/B/C ↔ kelompok produk), 10 peran di contracts, HUD React bergaya pixel; Replay dari mart dbt `mart_office_timeline` lewat `GET /office/replay`, Live lewat SSE `GET /events/stream` dari outbox (filter perusahaan & cabang), satu tipe `OfficeEvent`; narator template `narrate(event)` berprioritas; tes unit/int/E2E
- [x] Desain M9a bagian 2 disetujui: karakter & perabot dari bentuk dasar lewat kode, mesin keadaan per peran digerakkan event (trip, GR, stok kritis, PO, struk, sesi/setoran) + rutinitas terjadwal (rapat, Dzuhur, backup); kamera isometrik + ikuti peran; bar kontrol Live/Replay (tanggal + hari penting, toko, ×60–×3600, geser jam, lompat kejadian; Live sambung ulang otomatis); HP 4:3 + panel bawah, default Halus; instancing, ±30 karakter, mode ringkas tanpa WebGL, kurangi gerakan, keyboard/screen reader; parking lot: panel kerja 3D, demo publik, audio, editor tata letak
- [x] Desain M9a bagian 3 disetujui → spec `.10x/specs/2026-11-15-m9a-office-3d-design.md`, ADR-033 (Kantor 3D) & ADR-034 (aliran event Live SSE), rencana 8 tugas (`decisions/engineering-manager/m9a-office-3d.md`); branch `feat/m9a-office` dari `main` sesudah M8 v0.9.0 dirilis
- [x] Implementasi M9a (8 tugas) di `feat/m9a-office`: contracts, SSE Live, Replay + mart, `/office` R3F, karakter & pemutar, HUD game, uji & fps, review `.10x/reviews/2026-11-16-m9a-review.md`; CHANGELOG 0.10.0
- [ ] Persetujuan pemilik: merge `feat/m9a-office` → main, tag v0.10.0, push

### Insiden run penuh M8 (2026-11-15)
- Run dihentikan di 2026-04-19. Sejak lanjut-ulang 26 Feb (API demo mati karena preview tertutup), toko **TK-CBT & TK-BKS** punya sesi kasir menggantung: tiap hari "Sesi belum diterima server" + tutup hari REJECTED → ±52 hari tanpa penjualan 2 toko (±700 kejadian gagal/hari).
- Tutup buku akhir bulan gagal sejak Des 2025: checklist "Persediaan buku besar = nilai buku stok" tidak cocok → perlu investigasi (bug posting/valuasi atau simulator).
- Keputusan pemilik: **perbaiki & ulang dari awal**. Penyebab: sesi menggantung setelah API mati (simulator kini menutupnya saat lanjut) + pembulatan nilai stok per baris (kini sekali per dokumen; toleransi Rp 0,005/dokumen). `vantor_demo` dibuat ulang; run penuh ke-2 berjalan sejak 2026-11-15 malam (±45 dtk/hari). Log run pertama: `out/sim-full-run1.log`.
- 2026-11-16: bug zona waktu koneksi DB ditemukan (instan tersimpan −7 jam karena server berzona Asia/Bangkok) → diperbaiki di kode (`PG_UTC`). Pemilik memilih **demo lanjut**: API demo tidak di-restart sehingga seluruh data run ke-2 konsisten tergeser −7 jam (jam per jam di Analitik toko & tanggal WIB sebelum 07:00 bergeser); dicatat untuk review QA.
- 2026-11-16: **keputusan pemilik — cakupan data demo dipangkas (C: berhenti sekarang)**; 12 bulan terlalu lama di laptop ini. Data `vantor_demo`: 19 Nov 2025 – 23 Jan 2026 (50.109 struk, 2.090 SO, 111 PO, 672 trip, 111.846 pergerakan stok); tutup buku Nov & Des berhasil (perbaikan pembulatan terbukti), Jan terbuka; sesi kasir 23 Jan ditutup lewat pemulihan. dbt 57/57 lulus (`--vars '{app_ts_fix_hours: 7}'`), forecast 2.667 usulan, MAPE A 66% · B 67% · C 59% (riwayat ± 9 minggu). Spec D2/D3 (12 bulan) disesuaikan: simulator tetap bisa diperpanjang kapan saja.
- [x] Tugas 10 rilis: review `.10x/reviews/2026-11-16-m8-review.md`, `decisions/qa/m8-data-platform.md`, CHANGELOG 0.9.0 (2026-11-16), README, makro dbt `wib`/`app_ts` (+ var koreksi data lama), TD-49; lint/typecheck/unit/integration 145/E2E 17/pytest 27/dbt 49/next build lulus
- [ ] Persetujuan pemilik: merge `feat/m8-data-platform` → main, tag v0.9.0, push

## M9b — Tanya-jawab AI di Kantor 3D (brainstorm, 2026-11-16)
- Dasar: M9 Q4 **C** (narasi template + tanya-jawab LLM dengan tool hanya-baca), Q7 **B** (M9b v0.10.1 ± 2 mgg); `docs/foundation/11-ai-office-3d.md` §4; M9a v0.10.0 dirilis (`/office`, narator, HUD)
- [x] Q1 **B** analitik (mart) + pencarian operasional (status dokumen per nomor, sisa piutang pelanggan, stok produk per gudang, trip hari ini); setiap tool berjalan dengan izin & akses cabang penanya, lewat facade/endpoint yang ada, tanpa SQL bebas; aksi/draf → di luar M9b
- [x] Q2 (pemilik) **model bebas, diatur di Administrasi**: adaptor penyedia (Anthropic SDK resmi untuk Claude + penyedia kompatibel OpenAI: model lokal/gratis/lainnya), halaman Administrasi › Asisten AI (penyedia, base URL, model, API key tersimpan terenkripsi & hanya-tulis, harga per 1 jt token masuk/keluar untuk hitung biaya — gratis = 0, uji koneksi, aktif/nonaktif); tabel perkiraan biaya per model (Claude Opus 5.5 $4/$20, Sonnet 5.5 $2/$10, Haiku 5.5 $0,10/$0,50, model gratis Rp 0); awal pakai model gratis
- [x] Q3 **B** untuk sekarang: layanan cloud bertarif gratis lewat API kompatibel OpenAI (tanpa instal); konsekuensi dicatat: data dikirim ke pihak ketiga (halaman Administrasi menampilkan peringatan untuk penyedia non-lokal), kuota/syarat bisa berubah; model lokal & Claude tetap bisa dipilih lewat pengaturan
- [x] Q4 (pemilik) **modul / ruang kerja baru "Asisten AI"** untuk semua karyawan (halaman chat sendiri); tool tetap dibatasi izin & cabang tiap penanya
- [x] Q5 **A** kartu ruang kerja "Asisten AI" di `/start` + tombol "Tanya AI" di kepala aplikasi (juga di layar kasir & halaman sopir); tidak dihitung saat menentukan tujuan setelah masuk (kasir/sopir tetap langsung ke layar kerjanya)
- [x] Q6 **A** batas per orang per hari (mis. 50 pertanyaan) + batas perusahaan per hari (Rp; model gratis → jumlah pertanyaan), pesan jelas saat habis; log per pertanyaan (isi, tool, token, biaya, waktu, 👍/👎) 90 hari, dilihat Admin; pengguna diberi tahu pertanyaan dicatat; angka batas diatur di Administrasi
- [x] Q7 **A** jawaban teks + tabel kecil (dari hasil tool, bukan karangan model) + sumber & waktu data + tautan "Buka di …"; grafik mini → nanti
- [x] Desain M9b bagian 1 disetujui: modul API `assistant` (pengaturan per perusahaan, key terenkripsi hanya-tulis, adaptor Anthropic SDK + kompatibel OpenAI, loop tool di server maks 5 putaran), ± 8 tool hanya-baca berjalan sebagai penanya (tool tak berizin tidak dikirim ke model), data yang dikirim/tidak dikirim, keamanan prompt (hasil tool = data), log `ai_conversations`/`ai_messages` 90 hari + batas dicek sebelum memanggil model
- [x] Desain M9b bagian 2 disetujui: halaman `/assistant` (design system biasa; riwayat, kuota, jawaban teks + tabel + sumber & waktu data + tautan, 👍/👎, contoh pertanyaan per izin, status langkah streaming, pesan keadaan khusus, catatan pencatatan; HP), tombol "Tanya AI" di header/kasir/sopir → panel samping, tombol di narator Kantor 3D, Administrasi › Asisten AI (pengaturan, uji koneksi, peringatan penyedia non-lokal, pemakaian, log + hapus, perbandingan biaya per model), izin `assistant.chat.use` (semua peran), `assistant.settings.manage` & `assistant.log.view` (Admin)
- [x] Desain M9b bagian 3 disetujui: branch `feat/m9b-assistant` dari main (v0.10.0) → v0.10.1, ADR-035, 7 tugas (contracts & data, adaptor, tool + loop + batas + log, API streaming, web chat + panel + tombol Kantor 3D, Admin, uji nyata + rilis); tes otomatis memakai penyedia tiruan; key diisi pemilik sendiri
- 2026-11-16 (pemilik): **arah produk — modul kerja lintas industri** (HRD, data center/analyst, IT support/security, aftersales, digital marketing, admin sosmed, designer, auditor, manajer/PM; ROADMAP "Arah produk"). Dampak ke M9b: tool Asisten AI **didaftarkan per modul** (registri tool; tiap modul menambah tool-nya sendiri) dan istilah instruksi sistem tidak terkunci ke distribusi
- [x] Spec `.10x/specs/2026-11-16-m9b-assistant-design.md`, ADR-035 (Asisten AI), rencana 7 tugas (`decisions/engineering-manager/m9b-assistant.md`); branch `feat/m9b-assistant`
- [x] Tinjauan spec oleh pemilik → implementasi
- [x] Implementasi M9b (7 tugas) di `feat/m9b-assistant`: contracts & data, adaptor Claude/kompatibel OpenAI, registri alat + loop + batas + log, API SSE & Admin, web `/assistant` + panel Tanya AI + narator Kantor 3D, Administrasi › Asisten AI, uji nyata
- [x] Uji nyata (pemilik mengisi key Google AI Studio): Gemini `gemini-3.5-flash-lite`, 21 pertanyaan — percobaan 1 menemukan bug `thought_signature` (16 gagal) dan bug alat `piutang_pelanggan` ("Rp 0"); setelah diperbaiki 21/21 benar; review `.10x/reviews/2026-11-16-m9b-review.md`; CHANGELOG 0.10.1
- [x] Persetujuan pemilik: merge `feat/m9b-assistant` → main, tag v0.10.1, push (2026-11-16)

## v0.10.2 — Revisi tampilan (brainstorm, 2026-11-16)
- Dasar: daftar revisi pemilik sesudah M9b (logo AI, panel Tanya AI di halaman ruang kerja + bug latar ter-scroll, halaman AI riwayat kanan & kotak tanya polos, Kantor 3D rapi + layar penuh tanpa sidebar, sidebar & animasi lebih modern); HRD menyusul sesudah rilis ini
- [x] Arah sidebar **c — mengambang** (contoh a/b/c); contoh visual digambar di design system **Vantor Brand System — ERP**: kanvas https://claude.ai/artifact/1Zz4cJA5YSzxgVLrrWFJYn (sidebar, Asisten AI, logo AI, panel Tanya AI, Kantor 3D layar penuh)
- [x] Poin 2 = panel Tanya AI di halaman ruang kerja (bukan `/start`)
- [x] Warna & font aplikasi **mengikuti design system** (lime #A3D30F, ink #0F141B, Inter + JetBrains Mono)
- [x] Desain bagian 1 (fondasi & sidebar), 2 (panel & halaman Asisten AI), 3 (Kantor 3D layar penuh & HUD) disetujui
- [x] Spec `.10x/specs/2026-11-16-v0102-ui-design.md`, ADR-036, rencana 7 tugas (`decisions/engineering-manager/v0102-ui.md`); branch `feat/v0102-ui`
- [x] Tinjauan spec oleh pemilik → implementasi
- [x] Implementasi 7 tugas di `feat/v0102-ui`: token & font design system, ikon & logo AI, sidebar mengambang, komponen percakapan, panel & halaman Asisten AI, Kantor 3D layar penuh & HUD; review `.10x/reviews/2026-11-16-v0102-review.md`; CHANGELOG 0.10.2
- [x] Persetujuan pemilik: merge `feat/v0102-ui` → main, tag v0.10.2, push (2026-11-16)

## M10 — HRD-1 (brainstorm, 2026-11-17)
- Dasar: arah produk modul lintas industri; HRD modul pertama; penyempurnaan modul lain menyusul satu per satu (Q **a**)
- [x] Daftar lengkap HRD (A–P) → 4 rilis: HRD-1 (karyawan, organisasi, jadwal & kehadiran, cuti, pengajuan lembur, layanan mandiri, saklar modul), HRD-2 (upah lembur, penggajian, klaim & pinjaman), HRD-3 (rekrutmen — Q **c**, onboarding/offboarding, hubungan industrial), HRD-4 (kinerja, pelatihan, analitik)
- [x] Q lembur **b** (pengajuan & persetujuan di HRD-1) · Q absensi **d** (HP lokasi+foto & mesin, per cabang) · Q akun **a** · Q modul **a** (Administrasi › Modul) · Q akses **c** (atasan lewat peran + cakupan) · Q cuti **b** (diatur bebas HR) · Q jadwal **a** (pola + shift bergilir + tukar shift) · Q mesin **a** (impor file + API ber-token) · Q kolom **a** (standar + tambahan)
- [x] Desain bagian 1 (arsitektur & data), 2 (alur & layar), 3 (keamanan, demo, uji, rencana) disetujui
- [x] Spec `.10x/specs/2026-11-17-m10-hrd-design.md`, ADR-037 (saklar modul), ADR-038 (modul HRD), rencana 10 tugas (`decisions/engineering-manager/m10-hrd.md`); branch `feat/m10-hrd`
- [x] Contoh visual di kanvas "Vantor M10 — HRD-1" (26 artboard: desktop HRD, HP karyawan & atasan, keadaan khusus, pedoman bahasa) — direvisi bersama pemilik
- [x] Rencana ulang (ADR-039): dua modul — **Absensi** (karyawan mengajukan, atasan Tim saya) & **HRD** (HR mengelola, menerima/menolak cuti & lembur); **frontend dulu** dengan lapisan data contoh (F1–F9), backend menyusul (B1–B8)
- [x] F1 Fondasi: `contracts` hr.ts (bentuk data + skema zod), hr-logic.ts (kehadiran harian termasuk shift malam, saldo cuti dari buku besar, jatah prorata, sisa dibawa, hari kerja cuti, jarak lokasi, penyamaran, hak lihat data sensitif, langkah persetujuan; 17 uji), modules.ts (MODULES + `absensi` butuh `hrd`); izin `hr.*` & `attendance.*`; ruang kerja HRD & Absensi; web `features/hr` (data contoh 128 karyawan ± 105 hari, lapisan `HrdData`/`AbsensiData` + hook react-query, komponen bersama), pratinjau hanya untuk admin (`withHrPreview`, `NEXT_PUBLIC_HR_DATA`), menu & 15 rute (Dasbor HRD awal dari data contoh, sisanya penanda); E2E `m10-f1-fondasi` + regresi m1a/m8/v0102 hijau
- [x] F2 HRD › Karyawan: daftar (5 kartu angka berwarna, tampilan tersimpan, cari & filter, urut, aksi massal, halaman 25), panel kanan 6 tab (ringkasan + peta kehadiran bulan ini, saldo cuti, dokumen, aktivitas; data diri; pekerjaan + kolom tambahan; kontrak; kehadiran; riwayat buku saldo & pengajuan), penyamaran per peran dengan "Lihat sebagai" Manajer/Staf HRD + buka dengan alasan yang tercatat di log; Karyawan baru 7 langkah (validasi per langkah, draf otomatis di peramban, status kepegawaian dinamis, kolom tambahan per jabatan, cek NIK & peringatan rekrut ulang, simpan → terbuka di daftar); E2E `m10-f2-karyawan` (2) + F1 hijau
- [x] F3: Dasbor HRD lengkap (sapaan + kalimat ringkas, 5 kartu, grafik kehadiran 30 hari bertumpuk, agenda HR 30 hari — maks 3 ulang tahun, komposisi, Tanya AI); Organisasi (bagan otomatis dari departemen + kursi terisi/kosong, panel unit: atasan & cakupan, jabatan & kursi, peringatan; mode daftar unit); Jadwal shift (perencana mingguan per tim: kebutuhan staf, ganti shift lewat menu sel, draf → terbitkan, salin minggu lalu, aturan istirahat 11 jam / 40 jam / bentrok cuti, staf per jam, templat, permintaan tukar); tabel karyawan ringkas saat panel terbuka; perbaikan: jam dibaca hanya di peramban (prerender Next), kolom dasbor bisa menyusut di HP; E2E `m10-f3-organisasi-jadwal` + F1 & F2 hijau
- [x] F4: Kehadiran (papan hari ini/hari lalu: kartu status, arus kedatangan per 10 menit, per cabang, tab Perlu dicek/Terlambat/Belum absen/Di luar lokasi/Lupa pulang, linimasa shift per orang dengan garis "sekarang", sumber & verifikasi, umpan absen langsung, kesehatan mesin, persetujuan menunggu); Rekap & tutup periode (matriks karyawan × hari + total, alur 4 langkah, isi jam lupa pulang sebagai koreksi HR, petakan/abaikan ID mesin, konfirmasi alpa, centang atasan, kunci periode → terkunci); data contoh: indeks per karyawan (rekap cepat), lembur & cuti lampau, absen pulang lewat tengah malam ikut hari shift-nya; jam "sekarang" lewat `useNowMinute` (aman prerender); E2E `m10-f4-kehadiran-rekap` (2) + F1–F3 hijau
- [x] F5: Cuti & lembur — tab Cuti & izin (4 kartu: menunggu atasan/HR + yang lewat 2 hari, sedang cuti, 5 minggu ke depan dengan minggu terpadat, sisa yang akan hangus + ingatkan), kalender cuti tim per bulan (warna per jenis, menunggu putus-putus, libur nasional), daftar pengajuan dengan tahap Atasan → HR, peringatan (belum berhak, saldo kurang, rekan libur bersamaan), Setujui/Tolak di tahap HR (alasan wajib), Ingatkan atasan, Catat cuti oleh HR (langsung disetujui), panel buku saldo dengan saldo berjalan + penyesuaian ±0,5 beralasan; tab Lembur (pengajuan, lembur aktual dari absen, tanpa pengajuan); E2E `m10-f5-cuti-lembur` (2)
- [x] F6: Pengaturan HRD 9 bagian yang benar-benar mengubah data contoh — jenis cuti (tabel + editor dengan contoh perhitungan, aktif/nonaktif), aturan absen (toleransi telat dipakai hitung kehadiran, foto & skor wajah, di luar lokasi, antrean offline, retensi foto, radius & cara absen per cabang), kalender libur (per tahun, tambah/hapus, isi perkiraan), shift (ubah jam & istirahat), lembur (batas PP 35/2021), alur persetujuan (dipakai saat pengajuan dibuat + pratinjau), kolom tambahan (pembuat kolom + arsip), mesin absensi (status, token, petakan/abaikan ID, impor file), akses data sensitif (matriks); Log akses (filter, kartu "Perlu dicek": tanya/cabut/tandai wajar); Panduan mulai (daftar periksa dari data); E2E `m10-f6-pengaturan` (2) + F1 hijau
- [x] F7 Absensi (HP): kerangka layar HP + menu bawah (Absen, Jadwal, Ajukan, Saya); Absen (jam besar, kalimat keadaan hari ini, tombol bulat Masuk/Pulang, kartu shift dengan progres & istirahat, sisa cuti, rekap bulan) + 3 keadaan khusus — di luar lokasi (peta & jarak, absen beralasan), wajah kurang jelas (3 percobaan, ke-3 tetap tercatat untuk dicek atasan), tanpa sinyal (tersimpan di HP, kirim ulang) — dengan panel simulasi pratinjau & "ulang absen hari ini"; Jadwal saya (strip 7 hari, kartu hari, rekan sesama shift, tukar menunggu, jam/minggu); Riwayat absen (ringkasan, kalender bulan, daftar masuk→pulang, lembar koreksi lupa pulang/alpa → terkirim ke atasan); E2E `m10-f7-absensi-hp` (2) lebar 390 px
- [x] F8 Absensi (HP): Ajukan (cuti dengan kalender & saldo, lembur, tukar shift + persetujuan rekan, koreksi, Pengajuanku), Data saya (ringkasan, pemberitahuan, ubah data → dicek HR di tab "Ubah data"), Tim saya (tim hari ini, setujui/tolak dengan alasan wajib); E2E alur penuh karyawan → atasan → HR
- [x] F9: Administrasi › Modul (kartu per kelompok, saklar dengan ketergantungan terkunci, panel detail: butuh/dibutuhkan, dampak −/+/✓, riwayat; pratinjau di browser), `MODULES.prefixes` + `effectivePermissions` (ADR-037 §3) di contracts dengan uji unit (setiap izin tepat satu pemilik), `useMe` menerapkan izin efektif sehingga ruang kerja/menu/`/start` ikut, halaman modul mati menampilkan "Modul … sedang dimatikan"; regresi E2E penuh 38 lolos (1 dilewati karena env); pemindaian axe 18 halaman HRD/Absensi/Modul bersih dari pelanggaran serius & kritis (kontras, nama tombol); review bahasa sesuai Pedoman bahasa; E2E `m10-f9-modul`, `m10-a11y`
- [x] Demo Fase A ke pemilik; `feat/m10-hrd` & `feat/office-rooms` di-merge ke main (lokal, belum di-push) → lanjut Fase B
- [x] B1 saklar modul platform (ADR-037) di `feat/m10-b1-modules`: tabel `core.company_modules` (tanpa baris = aktif), izin `core.module.manage` (Admin), `GET/PUT /company-modules` dengan audit & 409 bila ketergantungan putus (`applyModuleChange` di contracts), izin efektif di `SessionService.resolve` (cache 5 dtk, dikosongkan saat berubah) → guard API, alat Asisten AI, ruang kerja ikut; `/auth/me` mengirim `modulesOff`; Administrasi › Modul memakai API (riwayat dari audit, hanya-lihat tanpa izin); uji integrasi `m10-b1` (4) + E2E F9/F1
- [x] B2 di `feat/m10-b2-hr-schema` (ADR-040): schema `hr` (departemen, jabatan, karyawan, data sensitif terpisah & tersegel + `nik_hash` HMAC, kolom tambahan, log akses), `HR_DATA_KEY` (kunci khusus dev di luar produksi; produksi tanpa kunci → `HR_KEY_MISSING`), izin `hr.*` & `attendance.*` terdaftar di API, peran bawaan Manajer HRD/Staf HRD/Atasan/Karyawan dibuat saat start (yang ada tidak diubah), `hrRoleFromCodes` + matriks akses yang sama dengan web, `POST /hr/employees/:id/reveal` (alasan bila wajib, setiap pembukaan tercatat) & `GET /hr/access-log` (tanda di luar jam kerja / >20 kali sehari); uji integrasi `m10-b2` (5)
- [x] B3a (server) di `feat/m10-b3-employees`: migrasi detail organisasi (warna departemen, kursi jabatan, pola kerja, tanggal keluar, definisi kolom tambahan lengkap); `/hr/lookups`, departemen (tolak siklus induk, kode unik), jabatan, kolom tambahan (`hr.settings.manage`), karyawan (daftar/detail tersamar, buat: validasi relasi + kolom tambahan per tipe/jabatan, NIK aktif ganda 409, kode EMP-#### otomatis, kontrak/percobaan; ubah: keluar → `left_on`; cek NIK rekrut ulang), "Buatkan akun" (username baru + kata sandi sementara sekali tampil, peran Karyawan [+Atasan bila punya tim], atau tautkan pengguna lama) lewat `UsersFacade`; importer Data Hub `employees` (izin HR dicek, atasan ditaut setelah dibuat, sensitif tersegel & tidak diekspor); seed demo `db:seed:hr` (9 departemen, 17 jabatan, 49 karyawan); audit tanpa nilai sensitif; uji integrasi `m10-b3` (7)
- [x] B3b (web): lapisan data `api` (`data/api.ts`) untuk daftar & detail karyawan, karyawan baru (+ data sensitif), "Buatkan akun", cek NIK rekrut ulang, buka data dengan alasan, log akses, kolom tambahan; lookups organisasi dari server (shift/cuti/libur masih contoh sampai B4/B6). Sumber: `NEXT_PUBLIC_HR_DATA=api` atau, di luar produksi, `localStorage['vantor.hr.data']='api'` (`useHrDataSource` aman untuk hidrasi). Mode API: peran dari sesi (tanpa pemilih peran), Impor/Ekspor → Data Hub. E2E `m10-b3-karyawan-api` lolos; regresi F1/F2/F7/a11y lolos (+ perbaikan kontras sel alpa di Riwayat absen).
  - Catatan: halaman Organisasi hanya-lihat di web; API ubah departemen/jabatan (B3a) siap dipakai saat form ubahnya dibuat.
- [x] B1–B3 di-merge ke `main` (lokal, belum di-push) → `feat/m10-b4-schedule`
- [x] B4 (server) di `feat/m10-b4-schedule`: migrasi `hr.shifts`, `hr.holidays`, `hr.schedule_entries` (shift terbit + draf HR per karyawan-hari), `hr.schedule_publications`, `hr.requests` (tabel pengajuan umum + rantai persetujuan; B4 memakai TUKAR, B5–B6 menambah jenis lain). API: shift (kode unik, jam dicek, arsip), kalender libur, `/hr/schedule` (HR melihat draf), ubah sel → draf (kembali ke nilai terbit = bukan perubahan), salin minggu (Senin → Senin), Terbitkan (422 bila tak ada perubahan; tercatat), `/hr/requests` + keputusan tahap HR; Absensi: `/absensi/schedule` (hanya yang terbit), tukar shift (rekan aktif cabang sama, shift harus beda, satu pengajuan per tanggal) → rekan → atasan (tanpa atasan → HR) → shift bertukar; jadwal yang berubah sejak diajukan → 409; batal oleh pengaju; akun tanpa data karyawan → 403. `lookups` kini membawa shift & libur. Seed `db:seed:hr` menambah 7 shift, libur 3 tahun, jadwal terbit 60 hari ke belakang & 45 ke depan. Uji integrasi `m10-b4` (5)
- [x] B4 (web): mode API untuk Jadwal (minggu dari server, ubah → draf, salin minggu, Terbitkan, tetap setelah dimuat ulang), ubah shift & libur di Pengaturan; tim bawaan dicari dari kode cabang (bukan id contoh). E2E `m10-b4-jadwal-api`; regresi F3/F8/a11y/B3 lolos
  - Regresi: API unit 181/181, contracts 77/77, integrasi 187/188 — gagal 1: `m5` checklist (replay) timeout 30 dtk karena DB `vantor_test` menumpuk ribuan event dari run-run sebelumnya (B4 tidak menambah event); perlu dibersihkan/dibatasi — tunggu persetujuan pemilik
  - Absensi di HP disambung di B5 (lihat di bawah)
- [x] DB uji `vantor_test` dibuat ulang kosong (disetujui pemilik) → integrasi penuh 188/188 lolos (m5 tidak timeout lagi)
- [x] B5 (server) di `feat/m10-b5-attendance`: migrasi `hr.settings`, `hr.branch_attendance` (lokasi, radius, cara absen per cabang), `hr.attendance_events` (HP/MESIN/KOREKSI, append-only), `hr.attendance_photos` (selfie; dihapus otomatis setelah `photoRetentionDays`, job tiap jam), `hr.devices` (token mesin: hash sha256, tampil sekali, bisa diganti), `hr.machine_pins`, `hr.machine_punches` (data mentah, dedup mesin+ID+waktu; ID belum dipetakan menunggu lalu jadi event saat dipetakan), `hr.periods`. Status harian dihitung saat dibaca dari jadwal terbit × tap × libur dengan `computeAttendanceDay` (sama dengan web; tap pulang dini hari ikut shift malam kemarin). API: Pengaturan HRD + lokasi cabang; papan/rentang/event/tren/rekap bulanan; koreksi HR (`KOREKSI`, alasan wajib); periode (centang atasan, konfirmasi alpa, tutup bulan yang sudah lewat → snapshot, absen bulan itu terkunci 409); mesin (daftar, token, pemetaan ID + saran, impor file CSV/ZKTeco attlog, API penerima publik ber-token yang ikut saklar modul). Absensi: `/absensi/me|today|days|tap|lookups|team`, tap HP (radius diperiksa server, alasan di luar lokasi, wajah 3 percobaan lalu diterima dengan skor rendah, tap ganda 1 menit = sama, antrean offline maks `offlineMaxHours`, foto JPEG opsional), koreksi absen karyawan → atasan (→ HR bila aturan) → tap koreksi. Seed `db:seed:hr`: lokasi 5 cabang, ±4.300 tap 60 hari, 1 mesin + ID. Uji integrasi `m10-b5` (7)
- [x] B5 (web): mode API untuk Kehadiran, Rekap & tutup periode, Pengaturan (aturan, cabang, mesin), dan Absensi HP (absen, hari ini, riwayat, jadwal saya, tukar shift, koreksi, Tim saya); percobaan wajah dikirim ke server. E2E `m10-b5-kehadiran-api` (2; akun karyawan uji diberi kata sandi acak tiap run lewat reset admin). Regresi: API integrasi 195/195, unit 181/181; E2E F4/F6/F7/F8/a11y/B3/B4/B5 lolos setelah 2 perbaikan lama yang muncul karena tanggal/data: urutan pemberitahuan contoh (bandingkan waktu, bukan teks UTC vs WIB) dan kontras angka penghalang di Rekap
  - Belum: foto selfie belum dikirim dari web (kamera masih simulasi), server sudah menerima & menghapusnya sesuai retensi
- [x] B6 (server) di `feat/m10-b6-leave`: migrasi `hr.leave_types` (diatur HR; tanpa templat — seed demo berisi 9 contoh) dan `hr.leave_ledger` (saldo = jumlah baris; GRANT/CARRY/EXPIRE dibuat sekali per tahun saat saldo dibaca, prorata & sisa dibawa maks `carryMax`, sisa yang dibawa hangus setelah `carryExpires`; PENDING saat menunggu → USE saat disetujui, dilepas saat ditolak/dibatalkan), `hr.requests.date_from/date_to` (+ isi ulang data lama). API: jenis cuti (buat/ubah, kode tetap), buku saldo, penyesuaian HR beralasan (kelipatan 0,5), HR mencatat cuti (langsung disetujui), pengingat ke atasan (tercatat). Absensi: ajukan cuti (aturan jenis: berlaku untuk L/P, masa kerja, pemberitahuan, setengah hari, maks berturut, jatah tahunan per jenis, saldo; tumpang tindih 409; periode tertutup 409), lembur (maks per hari, satu per tanggal), ubah data diri (HP/email; alamat & rekening **tersegel** di pengajuan dan tampil tersamar sampai HR setuju), rekan satu cabang (`/absensi/colleagues`, tanpa kontak/data sensitif). Alur dua tahap ATASAN → HR menurut aturan persetujuan. Hari cuti jadi CUTI/SAKIT/IZIN di kehadiran & rekap. Profil **Cuti** otomatis (`UsersFacade.setLeaveStatus`) saat disetujui dan tiap jam (mulai/selesai). Baris karyawan tunggal & Data saya membawa sisa cuti dari buku besar. Uji integrasi `m10-b6` (5)
- [x] B6 (web): mode API untuk Cuti & lembur HRD (daftar, setujui tahap HR, catat cuti, buku saldo & penyesuaian), Pengaturan › Jenis cuti, dan Absensi (ajukan cuti/lembur/ubah data, saldo, pemberitahuan dari pengajuan, persetujuan rekan); jenis cuti di halaman dicocokkan lewat **kode** (bukan id contoh). E2E `m10-b6-cuti-api`: Dewi ajukan dari HP → Fitri setujui di Tim saya → HR setujui → saldo turun & pemberitahuan (3 sesi nyata; aturan sementara "selalu ke HR" dipulihkan setelahnya). Regresi: API integrasi 200/200, unit 181/181, contracts 77/77; E2E M10 F1–F9, a11y, B3–B6 lolos. Perbaikan: Tim saya memakai `mutateAsync` — pesan konfirmasi hilang karena kartu sudah lepas dari daftar sebelum `onSuccess` per panggilan sempat jalan (terlihat di mode API)
- [x] ADR-038 diberi amandemen: hari dihitung saat dibaca (+ snapshot tutup periode), rute & impor mesin, persetujuan lewat `hr.requests` (penyetuju orang tertentu, bukan peran), atasan = `supervisor_id` (cakupan belum)
  - Belum: pengajuan HR belum tampil di kotak Approval umum; `supervisor_scopes`; lampiran surat dokter (unggah) — dicatat untuk B8 / HRD berikutnya
- [x] B4–B6 di-merge ke `main` (lokal, belum di-push) → `feat/m10-b7-integration`
- [x] B7 (integrasi) di `feat/m10-b7-integration`:
  - **Asisten AI** — 5 alat HR (`kehadiran_hari_ini` hr.attendance, `cuti_tim` attendance.team, `saldo_cuti_saya` & `jadwal_saya` attendance.self, `karyawan_kontrak_habis` hr.view), berjalan sebagai penanya. AI-R03: `data` ke model hanya angka/tanggal/angka milik penanya; nama karyawan hanya di `table` (dibangun server, tidak lewat model). Ikut saklar modul lewat izin efektif.
  - **Kantor 3D** — HR menulis event outbox (`hr.AttendanceTapped` HP & API mesin, `hr.LeaveApproved`, `hr.SchedulePublished`, `hr.PeriodClosed`, `hr.StaffOnLeaveChanged`) → jenis kantor baru `STAFF_TAP`, `LEAVE_APPROVED`, `SCHEDULE_PUBLISHED`, `PERIOD_CLOSED`, `STAFF_ON_LEAVE` (angka saja, OF-R03); karakter **Staf HRD** bicara & berstatus; narator punya kalimat HRD; **meja karyawan yang cuti kosong** sesuai porsi cuti hari ini (`HrOfficeFacade.onLeavePct`, dikirim di awal putar ulang & saat sambungan Live dibuka, berubah lewat event; tidak ada bila HRD mati atau 0 %).
  - **Data demo** — `pnpm db:seed` kini juga menjalankan seed HR (idempoten per bagian); README diperbarui.
  - Uji: unit pemetaan event HR → kantor (tanpa nama), integrasi `m10-b7` (3: alat & izin & tanpa nama di data, event outbox, putar ulang + saklar modul)
  - Regresi: API integrasi 202/203 → perbaikan (id agregat event tutup periode harus UUID — sempat 500) → B5/B7 ulang lolos; integrasi penuh 203/203 dikonfirmasi di B8, unit 182/182, contracts 77/77; E2E Kantor 3D (m9a, ruangan), Asisten (m9b), modul, a11y, B3–B6 lolos (1 dilewati: m9a butuh data dbt di DB ini)
  - Belum diverifikasi visual: meja kosong di adegan 3D (porsi cuti demo hari ini ±2 % → 0 meja); logika diuji di reducer & pemetaan

## Kantor 3D — ruangan & skin (2026-11-18, branch `feat/office-rooms`)
- [x] Desain di kanvas "Vantor Kantor 3D — Ruangan & Skin" (denah, 5 tema + waktu, 6 ruangan isometrik, skin karakter, katalog furnitur) disetujui pemilik
- [x] Contracts: denah 64×32 (ruang kerja petak, HRD, wawancara, lobi + 3 mesin absen, kantin, ruang olahraga, kamar mandi), peran Staf HRD, sistem skin `office-look.ts` (6 kulit, 12 rambut/hijab, 8 warna, 16 baju, 5 bawahan, 4 sepatu, 13 aksesori, preset per peran, kerumunan), 5 tema; uji unit
- [x] Web: furnitur sisi timur baru & warna ikut tema, orang dibangun dari skin (duduk, makan, lari, mengayuh, angkat beban, tap absen, mengepel), layar mesin absen berkilat, cahaya mengikuti jam replay, pilihan tema tersimpan; E2E `office-rooms` + `m9a-office`
- [x] B8 di `feat/m10-b7-integration`: regresi penuh — integrasi 203/203, unit API 182/182, contracts 77/77, E2E 46/47 (1 dilewati: m9a butuh data dbt), typecheck & eslint bersih, `next build` produksi lulus (107 halaman). Temuan & perbaikan: build produksi rusak sejak F9 (`ModuleGate` + `usePathname` di luar Suspense → `<Suspense fallback={children}>`), kunci per karyawan untuk pengajuan bersamaan (uji: 201 + 409), batas impor mesin ±1,9 MB (muat batas API 2 MB), data rekan diminimalkan. Review `.10x/reviews/2026-11-19-m10-review.md`, keamanan UU PDP `decisions/security/m10-hrd.md`, utang TD-60..69 `decisions/sde/m10-hrd.md`. CHANGELOG [0.11.0] + catatan upgrade (`HR_DATA_KEY` wajib di produksi). Usulan: `next build` di CI
  - Disetujui pemilik: di-merge ke `main` (`01b1e16`), tag `v0.11.0`, di-push ke GitHub (2026-11-19). **M10 HRD-1 selesai.**

## v0.11.1 – v0.11.2 (2026-11-20 – 2026-11-22)
- [x] v0.11.1 revisi tampilan 10 halaman HRD — merge, tag, push (2026-11-22)
- [x] v0.11.2 perbaikan batas modul (CI merah sejak v0.11.0: office → hr internals, 2 impor melingkar) — merge, tag, push
- [ ] CI E2E hijau: PR #1 (sapuan 3D hanya lokal, selektor B6) — menunggu CI & persetujuan merge
- [ ] Revisi tampilan 6 halaman Absensi HP — ditunda pemilik

## M11 HRD-2 Penggajian — brainstorm (2026-11-22)
- [x] Q1 **B** bulanan (tetap/kontrak/magang) + mingguan (harian/lepas)
- [x] Q2 **C** PPh 21 gross/gross-up per golongan/karyawan (bawaan gross), TER bulanan/harian, hitung setahun Desember/keluar
- [x] Q3 **C** file bank massal + tunai + status per orang + kirim ulang + pembayaran dipecah
- [x] Q4 **C** THR otomatis + siklus bonus berbasis aturan + bonus manual
- [x] Q5 **C** kasbon & pinjaman dari HP, cicilan otomatis berbatas, pelunasan dipercepat, potong saat keluar, tunda cicilan
- [x] Q6 **C** approval M1a (tahap & ambang, pemisahan tugas, HP, kotak Approval umum → TD-60)
- [x] Q7 **B** tiga rilis: v0.12.0 inti, v0.12.1 kasbon/pinjaman/THR/bonus, v0.12.2 laporan & pajak tahunan
- [x] Spec `.10x/specs/2026-11-22-hrd2-payroll-design.md`, ADR-041 (Proposed)
- [x] Tinjauan spec oleh pemilik ("oke setuju", 2026-11-22); ADR-041 Accepted
- [x] Rencana implementasi v0.12.0 (`.10x/decisions/engineering-manager/m11-payroll.md`, C1–C6)
- [x] C1 kontrak & mesin hitung `@vantor/payroll-core` (93 unit; kasus acuan kasir: bersih Rp 5.335.350, biaya perusahaan Rp 6.047.740)
- [x] C2 skema `payroll` (migrasi `20261127100000_m11_payroll`), izin `payroll.*`, modul perusahaan `penggajian`, pengaturan, golongan, tarif bertanggal, profil gaji tersegel, `HrPayrollFacade`
- [x] C3 siklus bulanan (butuh periode HRD tertutup) & mingguan, tanda cek, penyesuaian, hitung ulang, nominal tersamar tanpa `payroll.amount.view`
- [x] C4 approval `PAYROLL` (HRD → Keuangan → Direktur ≥ 500 jt), jurnal `payroll.RunApproved`/`PaymentPaid`, tahap pembayaran transfer/tunai, file bank, gagal & bayar ulang, tutup siklus. Tes integrasi `m11-payroll.int.ts` 13/13. Catatan & TD-70..74 `decisions/sde/m11-payroll.md`
- [x] C5 tampilan HRD › Penggajian: dasbor & riwayat siklus, detail siklus (tabel, panel slip, tanda cek, penyesuaian, kirim/tarik pengajuan, tutup), pembayaran (tahap, rekening sumber, file bank, dibayar/gagal), profil gaji (riwayat, ubah gaji), struktur/tarif/aturan; seed demo 5 golongan + profil (TD-74 selesai); E2E `m11-penggajian.spec.ts`. Dicek di browser dev dengan Oktober 2026 (49 orang, bersih Rp 308 jt) sampai tahap persetujuan
- [x] C6 Absensi › Gaji (PIN slip, slip baru, Simpan PDF), reset PIN oleh HR, alat AI `biaya_gaji_periode` & `slip_saya` (tanpa nominal), CHANGELOG [0.12.0]. Integrasi payroll 16/16, E2E m11 2/2. Kantor 3D bereaksi saat gaji dibayar ditunda (TD-77)

## M11 — sisa tahapan C = v0.12.1 (2026-11-28, `feat/m11-c-finish`)
- Pemilik setuju nomor rilis digeser: kasbon/THR/bonus → v0.12.2, laporan & pajak tahunan → v0.12.3
- [x] Lembur gaji hanya yang disetujui (TD-73), staf tanpa jadwal (TD-71), jurnal per departemen (TD-72)
- [x] Approval: event batal dari kotak Approval (TD-76), peringatan penyetuju kosong (TD-75), label jenis dokumen "Penggajian"
- [x] Kantor 3D bereaksi saat gaji disetujui/dibayar (TD-77), menu Slip gaji ikut saklar (TD-78), notifikasi slip baru (TD-79 sebagian)
- [x] Akun uji (Rini Kartika = Manajer HRD, manajer.keuangan, Dewi) dengan kata sandi acak; E2E alur penuh `m11-alur-penuh.spec.ts`: siklus → setujui dari HP → transfer + file BCA → dibayar → slip dengan PIN
- [x] E2E `m10-b5` stabil (terbitkan draf jadwal yang tertunda), axe untuk halaman Penggajian & Slip gaji (kontras avatar diperbaiki)

## M11 v0.12.2 kasbon & pinjaman — brainstorm (2026-11-28)
- [x] Q1 B berjenjang masa kerja · Q2 C pencairan + file bank · Q3 C THR per agama otomatis · Q4 C bonus + insentif penjualan · Q5 C tunda/piutang/pelunasan · Q6 B dua rilis (v0.12.2 pinjaman, v0.12.3 THR & bonus, v0.12.4 laporan)
- [x] Spec `.10x/specs/2026-11-28-m11-kasbon-thr-bonus.md` disetujui pemilik ("oke setuju")
- [x] D1 logika pinjaman (payroll-core +9 unit) · D2 skema & pengajuan lewat HR requests (PINJAMAN/TUNDA) + Approval LOAN · D3 pencairan tunai/file bank + jurnal · D4 cicilan di siklus, tunda, pelunasan, karyawan keluar · D5 tampilan HRD/HP + Asisten AI · D6 tes: integrasi m11-loans 8/8, E2E m11-kasbon, axe

## M11 v0.12.3 THR & bonus (2026-12-09, `feat/m11-thr-bonus`)
- [x] Q7 PPh THR/bonus = selisih TER · Q8 insentif dari faktur terbit + struk kasir; spec dirinci (T1–T9, TB-R01..04)
- [x] E1 payroll-core (+10 unit) · E2 agama, runs.meta, bonus_rules, facade omzet Penjualan/POS · E3 usulan & siklus THR · E4 aturan bonus, pratinjau, siklus BONUS / ke bulanan · E5 tampilan + AI `thr_bonus_ringkas`
- [x] Tes: integrasi m11-thr-bonus 8/8; E2E m11-thr-bonus; kasbon E2E diperbaiki (jatah kasbon maks 99, PUT dicek); hari libur uji dipindah ke +27..29 agar tidak bentrok dengan B6

## M11 v0.12.4 Laporan & pajak tahunan (2026-12-14, `feat/m11-tax-reports`)
- [x] Q9 C rekap + templat Coretax · Q10 C slip + PDF + notifikasi · Q11 C laporan + dasbor & AI · Q12 C penanda otomatis + pemberi kerja sebelumnya · Q13 C cek kelengkapan + pengaturan pemotong; spec `2026-12-13-m11-laporan-pajak-tahunan.md`
- [x] G1 payroll-core (1721-A1, kelengkapan, +38 unit) · G2–G3 migrasi + API pajak/laporan/unduhan · G4–G5 web (Laporan & pajak, Pemotong pajak, pemberi kerja sebelumnya, spanduk Desember, 1721-A1 di HP, kartu dasbor) + 3 alat AI
- [x] Tes:
  - unit: payroll-core 150, API 436;
  - integrasi: lengkap 247/247, termasuk m11-tax 10/10;
  - E2E: m11-laporan-pajak, ditambah halaman baru di a11y.
- [ ] Pemilik: satu impor uji templat BPMP/BPA1 di Coretax.
