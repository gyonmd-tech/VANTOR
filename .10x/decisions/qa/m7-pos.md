# QA — M7a POS Kasir (2026-11-13)
- Unit: 14 tes domain POS (harga bersih, total struk, pecahan, laci & selisih, otoritas diskon, pelunasan, keputusan kredit, jendela & batas retur, MDR, jurnal sesi seimbang) + 1 tes aturan lewati jurnal stok POS/PRN.
- Integration `m7.int.ts` (15): terminal & aktivasi, buka hari/sesi + jurnal modal, harga server, PIN diskon, total berubah / kartu lebih / perangkat toko lain, bon (limit, PIN, ditolak), retur (rak/karantina, voucher), retur ber-PIN + tukar, cash drop & kas kecil, tutup dengan selisih, serah-terima + tutup paksa + Z, pencairan QRIS, setoran, laporan & checklist (delta, bukan angka absolut — DB uji dipakai ulang), terminal dicabut.
- E2E `m7-pos.spec.ts`: alur penuh di browser dengan produk, terminal, dan kasir per run (bebas sisa run gagal); `window.print` di-stub.
- pytest `test_pos.py`: rencana hari deterministik, akhir pekan lebih ramai, pecahan hitung.
- Regresi: seluruh integration (118) & E2E (13) milestone sebelumnya lulus.
- Belum diuji: demo Docker Compose (TD-35).
