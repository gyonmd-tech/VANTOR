# ADR-005: Transactional outbox untuk event lintas modul

**Status:** Accepted (2026-11-08)
**Date:** 2026-11-08
**Feature:** sinergi-erp-foundation
**Author:** 10x-Team (Architect + Staff Engineer)

## Context
Setiap dokumen operasional harus menghasilkan jurnal akuntansi, notifikasi, dan (nantinya) animasi di Office 3D. Kalau modul operasional memanggil Accounting secara langsung, terjadi coupling yang kuat dan risiko kegagalan berantai. Kalau event dikirim setelah commit tanpa jaminan, event bisa hilang.

## Decision
- Tabel **`core.outbox_events`** ditulis **dalam transaksi yang sama** dengan dokumen.
- **Outbox worker** di dalam proses API memproses event (`FOR UPDATE SKIP LOCKED`, batch, retry dengan backoff eksponensial, maks. 5 kali, lalu `FAILED`).
- Handler wajib **idempoten** (contoh: `journal_entries.source_event_id` UNIQUE).
- Event yang sama diteruskan ke **SSE stream** untuk UI dan Office 3D.
- Bentuk event standar (lihat [11-ai-office-3d §6](../../docs/foundation/11-ai-office-3d.md#6-kontrak-data-yang-harus-disiapkan-sejak-awal)): `id, type, occurredAt, companyId, branchId, actor, aggregate, summary, correlationId` + `payload` khusus.
- Halaman admin untuk melihat dan mengulang event gagal. Tutup periode diblokir jika masih ada event `FAILED`/`PENDING` di periode itu.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Panggil Accounting sinkron di transaksi yang sama | Konsistensi instan | Coupling erat, Accounting error → kasir gagal jualan | Jurnal boleh menyusul beberapa detik |
| NestJS EventEmitter in-memory | Sangat sederhana | Event hilang jika proses mati setelah commit | Tidak andal untuk akuntansi |
| Redis/BullMQ atau Kafka | Antrean matang, skala besar | Infrastruktur tambahan | Belum perlu. Bisa diganti nanti tanpa mengubah kontrak event |
| pg-boss | Antrean di Postgres, siap pakai | Abstraksi job, bukan outbox murni | Opsi valid. Bisa dipakai sebagai implementasi worker jika outbox manual jadi rumit |

## Consequences
### Positive
- Event tidak pernah hilang dan tidak pernah terkirim untuk transaksi yang gagal.
- Modul operasional tidak tahu Accounting itu ada, sehingga mudah menambah konsumen baru (notifikasi, 3D, analitik).

### Negative
- Konsistensi eventual: jurnal muncul beberapa detik setelah dokumen.
- Butuh pemantauan antrean dan penanganan event gagal.

### Risks
- Urutan event per agregat. **Mitigasi:** proses berurutan per `aggregate_id`, dan handler tidak bergantung pada urutan antar agregat.
- Antrean menumpuk saat simulator berjalan. **Mitigasi:** batch processing, metrik panjang antrean.

## Dependencies
- ADR-001, ADR-003. Dipakai oleh ADR-004 (nilai HPP) dan Office 3D (M9).
