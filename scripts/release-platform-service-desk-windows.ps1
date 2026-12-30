# Execute only from the reviewed release checkout after CI has passed.
param(
  [Parameter(Mandatory=$true)][string]$OriginalProject,
  [Parameter(Mandatory=$true)][string]$ExpectedCommit,
  [switch]$ApplyMigration
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$original = (Resolve-Path -LiteralPath $OriginalProject).Path
Set-Location -LiteralPath $root
$head = (& git rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or $ExpectedCommit -notmatch '^[a-f0-9]{40}$' -or $head -ne $ExpectedCommit) { throw 'RELEASE_COMMIT_MISMATCH' }
# Refuse tracked changes to reviewed release scripts or migrations.
& git diff --quiet HEAD -- scripts prisma
if ($LASTEXITCODE -ne 0) { throw 'RELEASE_TRACKED_FILES_CHANGED' }
$privateEnv = Join-Path $original '.env'
$privateDir = Join-Path $original 'backups/encrypted'
$keyFile = Join-Path $privateDir 'key.dpapi'
if (-not (Test-Path -LiteralPath $privateEnv -PathType Leaf)) { throw 'PRIVATE_ENV_NOT_FOUND' }
if (-not (Test-Path -LiteralPath $keyFile -PathType Leaf)) { throw 'EXISTING_BACKUP_KEY_NOT_FOUND' }
$variables = @('DOTENV_CONFIG_PATH','DIRECT_URL','DATABASE_URL','BACKUP_DIRECTORY','BACKUP_ENCRYPTION_KEY','BACKUP_MIRROR_DIRECTORY','POSTGRES_BIN_DIRECTORY','SAAS_SERVICE_RELEASE_CONFIRM')
$previous = @{}
foreach ($name in $variables) { $previous[$name] = [Environment]::GetEnvironmentVariable($name,'Process') }
function Require-Exit([string]$stage) {
  if ($LASTEXITCODE -ne 0) { throw "$stage failed. No live release was continued." }
}
try {
  $env:DOTENV_CONFIG_PATH = $privateEnv
  Remove-Item Env:DIRECT_URL,Env:DATABASE_URL,Env:BACKUP_MIRROR_DIRECTORY -ErrorAction SilentlyContinue
  $env:BACKUP_DIRECTORY = $privateDir
  if (-not $env:POSTGRES_BIN_DIRECTORY -and (Test-Path -LiteralPath 'C:/Program Files/PostgreSQL/18/bin/pg_dump.exe')) {
    $env:POSTGRES_BIN_DIRECTORY = 'C:/Program Files/PostgreSQL/18/bin'
  }
  $baseline = & node scripts/platform-service-release-local.mjs verify
  Require-Exit 'Verified production target and history'
  Write-Host "Database target and release history verified: $baseline"
  Add-Type -AssemblyName System.Security
  $key = [System.Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($keyFile),$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)
  try {
    if ($key.Length -ne 32) { throw 'EXISTING_BACKUP_KEY_INVALID' }
    $env:BACKUP_ENCRYPTION_KEY = [Convert]::ToBase64String($key)
  } finally { [Array]::Clear($key,0,$key.Length) }
  $backup = & pnpm.cmd exec tsx scripts/backup-database.ts manual
  Require-Exit 'Encrypted backup'
  $manifest = ($backup -join "`n") | ConvertFrom-Json
  if (-not $manifest.verified -or $manifest.id -notmatch '^[\dTZ-]+-[a-f0-9]{12}$') { throw 'BACKUP_VERIFICATION_MISSING' }
  $backup
  & pnpm.cmd exec tsx scripts/verify-backup-restore.ts $manifest.id --check-migrations
  Require-Exit 'Isolated restore and migration rehearsal'
  if (-not $ApplyMigration) {
    Write-Host 'SERVICE_DESK_REHEARSAL_OK (live database unchanged)'
    return
  }
  $env:SAAS_SERVICE_RELEASE_CONFIRM = 'approved-service-desk-60'
  & node scripts/platform-service-release-local.mjs apply $manifest.id
  Require-Exit 'Live migration'
  Write-Host 'SERVICE_DESK_MIGRATION_OK (feature flag remains disabled)'
} finally {
  foreach ($name in $variables) { [Environment]::SetEnvironmentVariable($name,$previous[$name],'Process') }
}
