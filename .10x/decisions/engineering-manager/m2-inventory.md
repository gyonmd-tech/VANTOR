# EM — M2 (2026-11-09)
1. Schema `inventory` + migrasi; kontrak Zod inventory
2. Domain murni + unit test (FEFO, rata-rata, aturan minus, status)
3. Mesin stok + facade + kunci rak (+ integration)
4. Stok awal (importer `stocks`) + format CNT + seed izin/peran
5. Penyesuaian + approval ADJ + handler event
6. Transfer (minta / buat, setujui, kirim FEFO, terima, selisih)
7. Opname (sesi, kunci, hitung, ajukan, posting)
8. Laporan (stok, kartu, ED dekat, pengecualian) + titik pesan ulang (+ importer `reorder`)
9. Web: Stok & kartu stok, Pengecualian, Titik pesan ulang
10. Web: Transfer (HP), Opname (HP + scan), Penyesuaian
11. Data dummy stok awal & reorder, E2E, state, rilis v0.3.0
