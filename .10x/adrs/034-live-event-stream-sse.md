# ADR-034: Aliran event Live (SSE) dari outbox

**Status:** Accepted (2026-11-15) · **Feature:** m9a-office-3d · **Author:** 10x-Team (Architect + Security + SRE + DBA)

## Context
Mode Live Kantor 3D (Q5 B) harus bereaksi saat kejadian terjadi (GR diposting, trip berangkat, sesi kasir ditutup, PO diajukan). Semua modul sudah menulis `DomainEvent` ke `core.outbox_events` dalam transaksi yang sama dengan dokumennya (ADR-005); worker outbox memprosesnya untuk akuntansi. Dokumen fondasi 11 §5 sudah menyebut `/api/v1/events/stream`.

## Decision
1. **`GET /api/v1/events/stream`** — Server-Sent Events (`text/event-stream`), sesi cookie yang sama dengan aplikasi; wajib `office.view` (izin lain bisa ditambahkan untuk pemakai SSE berikutnya).
2. **Sumber = baris outbox yang sudah ter-commit**, dibaca dengan kursor `id` (uuidv7, urut waktu sisip), **tidak bergantung status pemrosesan** (event tetap tampil walau handler akuntansi tertunda). Satu `EventStreamHub` per instance API mem-poll `core.outbox_events WHERE id > kursor` tiap 1 detik (batas 500 baris) dan membagikan ke pelanggan di memori; tidak ada poll per koneksi.
3. **Pemetaan ke `OfficeEvent`** di modul `office` (tabel tipe outbox → jenis office); tipe yang tidak dipetakan tidak dikirim. Isi minimal: jenis, waktu bisnis (`occurredAt`), kode cabang/toko/gudang, nomor dokumen, angka ringkas dari `summary`. **Tanpa data pribadi** (OF-R03): nama pelanggan/karyawan dibuang di pemetaan.
4. **Penyaringan per koneksi**: perusahaan aktor + cabang yang boleh diakses aktor (scope yang sama dengan endpoint lain); dihitung saat tersambung, diperbarui saat sambung ulang.
5. **Sambung ulang**: setiap pesan membawa `id:` = id outbox; klien mengirim `Last-Event-ID` → server mengirim ulang yang terlewat (maks 15 menit / 500 event, sisanya diganti satu `KPI_SNAPSHOT`). Heartbeat komentar tiap 20 detik; batas 3 koneksi per pengguna.
6. **Index** `core.outbox_events (company_id, id)` untuk kursor.

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| WebSocket | Dua arah | Tidak perlu dua arah; proxy/auth lebih rumit | SSE cukup & sambung ulang bawaan |
| `LISTEN/NOTIFY` Postgres | Seketika | Koneksi khusus per instance, payload 8 kB, hilang saat putus | Poll 1 dtk cukup untuk tampilan |
| Kirim dari handler outbox | Sekali proses | Tergantung status proses akuntansi; event gagal = tidak tampil | Baca baris ter-commit |
| Polling KPI dari klien | Paling sederhana | Karakter tidak bereaksi pada kejadian | Q5 B |

## Consequences
**Positif:** tanpa infrastruktur baru (tidak ada broker); semua modul otomatis jadi sumber Live; dipakai ulang nanti untuk notifikasi.
**Negatif:** latensi ± 1 detik; koneksi panjang per penonton (dibatasi per pengguna).
**Risiko:** kebocoran data lintas cabang (diuji integration: filter cabang); beban poll di DB (satu query per detik per instance, index kursor).

## Dependencies
ADR-005 (outbox & event), ADR-030 (`occurredAt` = waktu bisnis), ADR-033 (pemutar event). Membatasi: tipe event baru yang ingin tampil di Kantor 3D harus dipetakan di modul `office`.
