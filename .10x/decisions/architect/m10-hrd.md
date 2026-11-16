# Architect — M10 HRD-1 (2026-11-17)

ADR-037 (saklar modul), ADR-038 (modul HRD). Spec `.10x/specs/2026-11-17-m10-hrd-design.md`.

## Komponen
- **contracts**: `modules.ts` (`MODULES`: id, nama, ruang kerja, awalan izin, kebutuhan; `effectivePermissions(perms, disabled)`; `moduleOfPermission`), `hr.ts` (skema karyawan, kolom tambahan, organisasi, jadwal/shift, event & hari kehadiran, jenis cuti, buku besar, pengajuan; `computeAttendanceDay(schedule, events, leave, holiday)` murni; `leaveBalance(ledger)`; `maskSensitive`), izin `P.hr.*`, ruang kerja `hrd` & `karyawan`.
- **API platform**: `core.company_modules` + `ModulesService` (daftar, ubah dengan cek ketergantungan, audit); `SessionService.resolve` menerapkan `effectivePermissions`; endpoint `GET/PUT /admin/modules`.
- **API `hr`** (schema `hr`): `EmployeesService` (CRUD, kolom tambahan, dokumen, buatkan akun lewat `UsersFacade`, mutasi), `OrgService` (departemen, jabatan, atasan & cakupan), `ScheduleService` (pola, shift, jadwal, tukar shift, libur), `AttendanceService` (event dari HP/mesin/impor/koreksi → hitung ulang hari; papan hari ini; rekap), `DevicesService` (token, `POST /hr/devices/punches`), `LeaveService` (jenis, buku besar, pengajuan; approval handler), `OvertimeService` (pengajuan; approval handler), `SelfService` (data saya & perubahan → approval HR), `HrScope` (cakupan: HR penuh / atasan / diri sendiri; penyamaran), `HrAssistantTools`, importer Data Hub (karyawan, file mesin dengan profil pemetaan), worker retensi foto.
- **Web**: ruang kerja HRD (`/hr/...`), Karyawan (`/me/...` atau `/self/...`), menu **Tim saya**, Administrasi › Modul; komponen kalender jadwal, papan kehadiran, tombol absen HP (geolokasi + kamera + antrean offline memakai pola `features/driver/queue`).

## Aliran
- Absen HP: tombol → geolokasi + foto → `POST /hr/attendance/punch` (atau antre offline, dikirim dengan `queuedAt`) → server cek radius cabang & izin di luar lokasi → event → hitung ulang hari → outbox.
- Mesin: agen/mesin `POST /hr/devices/punches` (Bearer token) atau impor file → pemetaan ID mesin → event (dedup per perangkat+ID+waktu) → hitung ulang.
- Cuti: pengajuan → Approval (atasan dalam cakupan) → disetujui → baris `use` di buku besar + hari-hari terdampak dihitung ulang + event `hr.leave.approved` → profil `workStatus=LEAVE` pada rentang itu.
- Modul nonaktif: `resolve` membuang izin `hr.*` → semua menu/API/alat hilang.

## Mode gagal
- Mesin mengirim ulang batch → dedup; ID mesin tak dikenal → disimpan "belum dipetakan" untuk dipetakan HR.
- Geolokasi ditolak browser → absen ditolak dengan pesan cara mengizinkan (kecuali izin di luar lokasi).
- Hitung ulang gagal → event tetap tersimpan; hari ditandai perlu hitung ulang (worker mencoba lagi).
