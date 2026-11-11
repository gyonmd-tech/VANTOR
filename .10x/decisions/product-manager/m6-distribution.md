# PM — M6 Distribusi (2026-11-11)
- Jawaban pemilik: Q1 C sopir login + Dispatcher cadangan; Q2 C pick → STAGING + ganti batch + kurang; Q3 C tagihan sopir + COD wajib bayar; Q4 C trip DO + transfer + jemput retur/PO; Q5 C foto/TTD/nama/GPS + offline; Q6 C uang jalan + biaya + approval + Tutup trip; Q7 A satu rilis v0.7.0.
- Scope & kriteria: `.10x/specs/2026-11-11-m6-distribution-design.md`. Estimasi ± 4–5 minggu (pemilik memilih satu rilis).
- Demo: Dispatcher buat pick list 3 DO → gudang ambil (1 ganti batch, 1 kurang) → trip (2 DO + 1 transfer toko + jemput retur) dengan uang jalan → sopir di HP berangkat; drop 1 penuh + TTD/GPS; drop 2 pelanggan COD bayar tunai; drop 3 sebagian (offline lalu terkirim) → biaya BBM + tol (satu ≥ batas → approval) → pulang → kasir Tutup trip, setoran kurang Rp 20 rb → laporan ketepatan kirim & utilisasi armada.
- Parking lot: optimasi rute, GPS live, komisi sopir, PWA background sync, pembersihan offline_ops, BBM per km.
