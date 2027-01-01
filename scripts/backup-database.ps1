# Backs up the database named in .env.db.local into backup\<date-time>\.
# Only reads the database. Needs Docker Desktop running. See docs\BACKUP_AND_APPLY.md.
param(
  [string]$EnvFile = (Join-Path $PSScriptRoot '..\.env.db.local'),
  [string]$OutputRoot = (Join-Path $PSScriptRoot '..\backup')
)
$ErrorActionPreference = 'Stop'

if (-not (Test-Path $EnvFile)) { throw "Missing $EnvFile. See docs\BACKUP_AND_APPLY.md." }
$line = Get-Content $EnvFile | Where-Object { $_ -match '^\s*SUPABASE_DB_URL\s*=\s*\S' } | Select-Object -First 1
if (-not $line) { throw "SUPABASE_DB_URL is empty in $EnvFile." }
$url = ($line -replace '^\s*SUPABASE_DB_URL\s*=\s*', '').Trim().Trim('"')
if ($url -match '\[YOUR-PASSWORD\]') { throw 'Replace [YOUR-PASSWORD] with the database password.' }
if ($url -match '\s') { throw 'The connection string has a space. Special characters in the password must be percent-encoded.' }

$folder = Join-Path $OutputRoot (Get-Date -Format 'yyyyMMdd-HHmmss')
New-Item -ItemType Directory -Force $folder | Out-Null
$folder = (Resolve-Path $folder).Path

# The connection string goes to the container as an environment variable, not on the command line.
$env:SUPABASE_DB_URL = $url
function Invoke-Postgres([string]$Command) {
  docker run --rm -e SUPABASE_DB_URL -v "${folder}:/backup" postgres:17 sh -c $Command
  if ($LASTEXITCODE -ne 0) { throw "Backup FAILED (exit $LASTEXITCODE). Do not rely on $folder." }
}
try {
  $schemas = '-n public -n auth -n storage -n supabase_migrations'
  Invoke-Postgres "pg_dump --dbname=`$SUPABASE_DB_URL -Fc $schemas -f /backup/database.dump"
  Invoke-Postgres 'pg_dump --dbname=$SUPABASE_DB_URL --schema-only -n public -f /backup/public-schema.sql'
  Invoke-Postgres 'pg_restore --list /backup/database.dump > /backup/contents.txt'
} finally { Remove-Item Env:\SUPABASE_DB_URL -ErrorAction SilentlyContinue }

$tables = @(Select-String -Path (Join-Path $folder 'contents.txt') -Pattern ' TABLE DATA public ').Count
if ($tables -eq 0) { throw "Backup FAILED: no table data in $folder." }
Get-ChildItem $folder | Format-Table Name, Length -AutoSize
Write-Output "Backup written to $folder ($tables public tables with data entries)."
