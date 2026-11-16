# QA — M9a Kantor 3D (2026-11-16)
- Unit contracts (+15): tata letak (ruangan tidak bertumpuk, peran di ruangannya, izin tautan), ruang kerja, skema event, narator + prioritas + pembatas laju, rupiah singkat, hari penting, reducer pemutar (rak/antrean/truk/PO/lampu, gelembung, misi).
- Unit API (+6): pemetaan outbox → event (tanpa data pribadi, angka rusak dibuang), lantai uuidv7, KPI per jam.
- Integration `m9a.int.ts` (6): SSE 401/403, filter cabang, `Last-Event-ID`; replay izin, filter toko/cabang, KPI, daftar hari + tanda.
- dbt: uji mart timeline + rekonsiliasi struk (57/57 di `vantor_demo`).
- E2E `m9a-office` (2): scene + mode kualitas + klik ruangan → modul; replay berjalan, geser jam, papan nama, narator, misi, Tim → kartu Direktur. Regresi seluruh E2E di stack dev.
- fps (GPU nyata Intel UHD 620, 1366×768): HD 54 · Halus 57 · Retro 57 (sebelum pembatasan bayangan: 45/52/55).
