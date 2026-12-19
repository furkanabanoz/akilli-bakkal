param(
  [ValidateSet('manual', 'daily', 'weekly', 'monthly')][string]$Kind = 'manual',
  [ValidateSet('Backup', 'Verify')][string]$Action = 'Backup',
  [string]$BackupId,
  [switch]$CheckMigrations,
  [switch]$RestoreAfterBackup,
  [string]$FailureEventSource
)
$ErrorActionPreference = 'Stop'
$projectDirectory = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectDirectory
$privateDirectory = Join-Path $projectDirectory 'backups/encrypted'
if (-not $env:BACKUP_DIRECTORY) { $env:BACKUP_DIRECTORY = $privateDirectory }
if (-not $env:POSTGRES_BIN_DIRECTORY -and (Test-Path -LiteralPath 'C:/Program Files/PostgreSQL/18/bin/pg_dump.exe')) {
  $env:POSTGRES_BIN_DIRECTORY = 'C:/Program Files/PostgreSQL/18/bin'
}
$previousKey = $env:BACKUP_ENCRYPTION_KEY
try {
  if (-not $previousKey) {
    # Local convenience only. Portable disaster recovery requires the external key option.
    Add-Type -AssemblyName System.Security
    [System.IO.Directory]::CreateDirectory($privateDirectory) | Out-Null
    $keyPath = Join-Path $privateDirectory 'key.dpapi'
    if (-not (Test-Path -LiteralPath $keyPath)) {
      if ($Action -eq 'Verify') { throw 'BACKUP_KEY_NOT_FOUND' }
      $keyBytes = New-Object byte[] 32
      $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
      try { $generator.GetBytes($keyBytes) } finally { $generator.Dispose() }
      $protected = [System.Security.Cryptography.ProtectedData]::Protect($keyBytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
      # CreateNew prevents concurrent initializations from overwriting the key.
      $stream = [System.IO.File]::Open($keyPath, [System.IO.FileMode]::CreateNew)
      try { $stream.Write($protected, 0, $protected.Length) } finally { $stream.Dispose() }
      [Array]::Clear($keyBytes, 0, $keyBytes.Length)
    }
    $unprotected = [System.Security.Cryptography.ProtectedData]::Unprotect([System.IO.File]::ReadAllBytes($keyPath), $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
    $env:BACKUP_ENCRYPTION_KEY = [Convert]::ToBase64String($unprotected)
    [Array]::Clear($unprotected, 0, $unprotected.Length)
  }
  if ($Action -eq 'Verify') {
    if ($BackupId -notmatch '^[\dTZ-]+-[a-f0-9]{12}$') { throw 'BACKUP_INVALID_ID' }
    if ($CheckMigrations) { & npx.cmd --no-install tsx scripts/verify-backup-restore.ts $BackupId --check-migrations }
    else { & npx.cmd --no-install tsx scripts/verify-backup-restore.ts $BackupId }
  } else {
    $result = & npx.cmd --no-install tsx scripts/backup-database.ts $Kind
    if ($LASTEXITCODE -ne 0) { throw 'BACKUP_COMMAND_FAILED' }
    $result
    if ($RestoreAfterBackup) {
      $createdBackup = ($result -join "`n") | ConvertFrom-Json
      if ($createdBackup.id -notmatch '^[\dTZ-]+-[a-f0-9]{12}$') { throw 'BACKUP_INVALID_ID' }
      $restoreArgs = @('scripts/verify-backup-restore.ts', $createdBackup.id)
      if ($CheckMigrations) { $restoreArgs += '--check-migrations' }
      & npx.cmd --no-install tsx @restoreArgs
    }
  }
  if ($LASTEXITCODE -ne 0) { throw 'BACKUP_COMMAND_FAILED' }
} catch {
  if ($FailureEventSource) {
    try {
      Write-EventLog -LogName Application -Source $FailureEventSource -EntryType Error -EventId 4101 -Message 'Akilli Bakkal backup or isolated restore failed.'
    } catch {
      Write-Warning 'BACKUP_FAILURE_EVENT_NOT_WRITTEN'
    }
  }
  throw
} finally {
  $env:BACKUP_ENCRYPTION_KEY = $previousKey
}
