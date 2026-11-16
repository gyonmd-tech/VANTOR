# Security — M8 Data Platform (2026-11-15)
- **Jam simulasi tidak bisa dipakai memalsukan tanggal di produksi** (DP-R01): tiga syarat sekaligus — `SIMULATION_ENABLED=true`, `NODE_ENV≠production` (dipaksa di `AppConfig`), dan izin `core.sim.clock`. Izin ini **tidak** diberikan otomatis ke ADMIN (`admin: false`). Header diabaikan diam-diam (tidak ada pesan yang membocorkan fitur). Diuji unit (produksi, tanpa izin, flag mati) & integration.
- `created_at`/audit tetap waktu nyata, jadi jejak audit tidak bisa dimundurkan.
- **Rute perangkat** hanya memakai sesi simulator untuk jam bisnis; autentikasinya tetap token perangkat.
- **Analitik** (DP-R06): izin per topik `analytics.*.view`; modul `analytics` hanya membaca schema `analytics` (dicek dependency-cruiser). Endpoint `trend` untuk strip terbuka bagi pengguna masuk (angka agregat yang sama dengan ringkasan modul).
- **Usulan min/max** (DP-R04): kirim butuh `inventory.reorder.propose`, putuskan butuh `inventory.reorder.approve` + akses cabang lokasi; persetujuan diaudit (nilai lama/baru, sumber `forecast`).
- **Ruang kerja bukan batas keamanan** (DP-R05): hanya tampilan; tiap endpoint memeriksa izinnya sendiri. Redirect `next` setelah masuk hanya jalur relatif (`//` ditolak; diuji unit).
- **Kredensial**: skrip demo/dbt/forecast membaca `.env` sendiri, tidak mencetak nilai; password akun `simulator` acak tiap run dan tidak disimpan.
