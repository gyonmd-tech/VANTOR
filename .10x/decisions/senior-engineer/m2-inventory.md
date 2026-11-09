# Senior Engineer — M2 (2026-11-09)
- **Saldo:** `INSERT … ON CONFLICT (product_id, location_id, batch_id) DO NOTHING` untuk memastikan baris ada, lalu `SELECT … FOR UPDATE ORDER BY …`, hitung, `UPDATE`. Pergerakan dicatat append-only.
- **Rata-rata:** qty perusahaan = Σ saldo (termasuk TRANSIT, toko minus dihitung apa adanya); jika qty lama ≤ 0 → avg = harga masuk.
- **FEFO:** kandidat = saldo > 0 di gudang (lokasi STORAGE/STAGING/DISPLAY, bukan TRANSIT/QUARANTINE, tidak terkunci), batch belum ED, urut (expiry NULLS LAST, location code).
- **Event approval:** handler di modul inventory mendaftar ke `OutboxService` (`handles: ['core.ApprovalApproved','core.ApprovalRejected']`), filter `docType === 'ADJ'`, idempoten via status dokumen.
- **Bagian rawan:** konkurensi dua transfer mengambil batch yang sama → urutan kunci + cek ulang saldo setelah kunci.
