# Architect — M7b POS offline (2026-11-13)
- ADR-028: `@vantor/pos-core` sebagai satu-satunya implementasi harga/promo/total/retur/laci, dipakai API & browser.
- Paket offline berversi hash, isi harga disimpan server agar hitung ulang memakai versi yang sama (Q1 B).
- Sinkron lewat endpoint tulis yang ada (`clientId` unik), bukan jalur sinkron baru; urutan dijaga terminal.
- Ketidakcocokan → `pos.sync_issues` (Perlu dicek); tidak ada pembatalan otomatis.
- Batas: bon, grosir, voucher, retur tanpa struk, setoran, pencairan, aktivasi tetap online.
