# Sinergi ERP - buat role & database lokal di PostgreSQL native (Windows).
# Pemakaian (dari root repo):  powershell -ExecutionPolicy Bypass -File infra\db\setup-local.ps1
# Password superuser 'postgres' akan diminta oleh psql (tidak disimpan di mana pun).
param(
  [string]$PsqlPath = "C:\Program Files\PostgreSQL\16\bin\psql.exe",
  [string]$SuperUser = "postgres"
)
$ErrorActionPreference = "Stop"
$root = Resolve-Path "$PSScriptRoot\..\.."
$envFile = Join-Path $root ".env"
if (-not (Test-Path $envFile)) { throw ".env tidak ditemukan. Salin .env.example menjadi .env terlebih dahulu." }

$vars = @{}
Get-Content $envFile | Where-Object { $_ -match '^\s*([A-Z_]+)=(.*)$' } | ForEach-Object {
  $vars[$Matches[1]] = $Matches[2]
}
foreach ($k in "APP_DB_PASSWORD", "ANALYTICS_DB_PASSWORD") {
  if (-not $vars[$k] -or $vars[$k] -eq "change-me") { throw "Isi $k di .env terlebih dahulu." }
}
if (-not (Test-Path $PsqlPath)) { throw "psql tidak ditemukan di $PsqlPath (pakai -PsqlPath)." }

& $PsqlPath -h localhost -U $SuperUser -d postgres -v ON_ERROR_STOP=1 `
  -v "app_password=$($vars['APP_DB_PASSWORD'])" `
  -v "analytics_password=$($vars['ANALYTICS_DB_PASSWORD'])" `
  -f (Join-Path $PSScriptRoot "init\01-roles-and-databases.sql")
if ($LASTEXITCODE -ne 0) { throw "psql gagal (exit $LASTEXITCODE)" }
Write-Host "Selesai. Lanjutkan: pnpm db:migrate ; pnpm db:seed" -ForegroundColor Green
