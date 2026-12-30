# Private, one-time operator wizard. Run in Windows PowerShell, not CI or chat.
param([Parameter(Mandatory=$true)][string]$EnvFile)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$projectRef = 'jpoloqivyyqdvqlktfhs'
$vercelProject = 'akilli-bakkal'
$scope = 'furkan-94f4'
$branch = 'akilli-bakkal-son-surum'
$cli = 'vercel@69.11.0'
$subject = 'furkanabanoz'
$keys = @('DOTENV_CONFIG_PATH','DIRECT_URL','SAAS_PLATFORM_PROVISION_DATABASE_URL','SAAS_PLATFORM_ADMIN_SUBJECT','SAAS_PLATFORM_PROVISION_CONFIRM','SAAS_PLATFORM_ADMIN_PASSWORD','SAAS_PLATFORM_ADMIN_TOTP_SECRET','SAAS_PLATFORM_ADMIN_TOTP_CODE','SAAS_PLATFORM_MFA_KEY')
$stage = "initialization"
$previous = @{}
foreach ($name in $keys) { $previous[$name] = [Environment]::GetEnvironmentVariable($name,'Process') }
function Read-Private([string]$prompt) {
  $secure = Read-Host $prompt -AsSecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $secure.Dispose() }
}
function Require-Exit([string]$stage) {
  if ($LASTEXITCODE -ne 0) { throw "$stage failed. No credentials printed." }
}
try {
  if (-not (Test-Path -LiteralPath $EnvFile -PathType Leaf)) { throw 'Private original .env file not found.' }
  $env:DOTENV_CONFIG_PATH = (Resolve-Path -LiteralPath $EnvFile).Path
  $stage = 'dependencies'
  & pnpm.cmd install --frozen-lockfile
  Require-Exit 'Dependency installation'
  # Read the explicit local .env, never an ambient or Vercel preview target.
  # Avoid any ambient database environment overriding the explicit private .env.
  Remove-Item Env:DIRECT_URL -ErrorAction SilentlyContinue
  Remove-Item Env:SAAS_PLATFORM_PROVISION_DATABASE_URL -ErrorAction SilentlyContinue
  $stage = 'database-target'
  & pnpm.cmd exec prisma generate
  Require-Exit 'Prisma client generation'
  # Verify that this initial enrollment cannot alter another administrator.
  $stage = 'database-preflight'
  $state = & node scripts/platform-admin-setup-local-helper.mjs verify
  Require-Exit 'Initial enrollment database check'
  if ($state -ne 'READY') { throw 'Initial enrollment is unavailable.' }
  Write-Host 'Database target and exact release migration history verified. No existing administrator.'

  $stage = 'vercel-link'
  & npx.cmd --yes $cli link --project $vercelProject --scope $scope --yes
  if ($LASTEXITCODE -ne 0) {
    Write-Host 'Sign in to Vercel privately if prompted.'
    & npx.cmd --yes $cli login
    Require-Exit 'Vercel login'
    & npx.cmd --yes $cli link --project $vercelProject --scope $scope --yes
    Require-Exit 'Vercel project link'
  }
  $link = Get-Content -Raw -LiteralPath '.vercel/project.json' | ConvertFrom-Json
  if ($link.projectId -ne 'prj_klolQYFB1lk0NUbCctgfqsUtNTnq' -or $link.orgId -ne 'team_4CV7OxctZbj3XTcl1ybZUP1v') { throw 'Wrong Vercel project or scope.' }
  Write-Host 'Vercel project verified.'
  # Keep the independent encryption key outside the repository, encrypted to this Windows account.
  $stage = 'mfa-key'
  Add-Type -AssemblyName System.Security
  $privateDir = Join-Path $env:LOCALAPPDATA 'AkilliBakkal/platform-admin'
  [IO.Directory]::CreateDirectory($privateDir) | Out-Null
  $keyFile = Join-Path $privateDir 'mfa-key.dpapi'
  $saved = Join-Path $privateDir 'vercel-key-saved.txt'
  if (-not (Test-Path -LiteralPath $keyFile)) {
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $protected = [Security.Cryptography.ProtectedData]::Protect($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
    $stream = [IO.File]::Open($keyFile,[IO.FileMode]::CreateNew)
    try { $stream.Write($protected,0,$protected.Length) } finally { $stream.Dispose(); [Array]::Clear($bytes,0,$bytes.Length) }
  }
  $bytes = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($keyFile),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
  try { $mfaKey = [Convert]::ToBase64String($bytes) } finally { [Array]::Clear($bytes,0,$bytes.Length) }
  if (-not (Test-Path -LiteralPath $saved)) {
    # Never overwrite an existing Vercel key. Send the value on stdin, not command line.
    $mfaKey | & npx.cmd --yes $cli env add SAAS_PLATFORM_MFA_KEY --environment preview --git-branch $branch --scope $scope --sensitive --yes | Out-Null
    Require-Exit 'Vercel secret creation'
    [IO.File]::WriteAllText($saved,'prj_klolQYFB1lk0NUbCctgfqsUtNTnq/akilli-bakkal-son-surum')
  } elseif ((Get-Content -Raw -LiteralPath $saved) -ne 'prj_klolQYFB1lk0NUbCctgfqsUtNTnq/akilli-bakkal-son-surum') {
    throw 'Stored Vercel key marker does not match the live branch.'
  }
  $env:SAAS_PLATFORM_MFA_KEY = $mfaKey
  $stage = 'password-input'
  Write-Host "Administrator identity: $subject"
  do {
    [string]$password = Read-Private 'Choose a new password (at least 16 characters, not echoed)'
    [string]$confirm = Read-Private 'Repeat the password'
    $passwordValid = ($password -ceq $confirm -and $password.Length -ge 16 -and [Text.Encoding]::UTF8.GetByteCount([string]$password) -le 512)
    if (-not $passwordValid) { Write-Host 'Passwords must match and satisfy length requirements.' }
  } until ($passwordValid)
  $confirm = $null
  # Native Windows CSPRNG, then canonical RFC 4648 base32 encoding. No subprocess output or secret arguments.
  $stage = 'authenticator-key-generation'
  $bytes = New-Object byte[] 20
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  try {
    $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
    $builder = New-Object System.Text.StringBuilder
    for ($i=0; $i -lt $bytes.Length; $i+=5) {
      [void]$builder.Append($alphabet[($bytes[$i] -shr 3)])
      [void]$builder.Append($alphabet[((($bytes[$i] -band 7) -shl 2) -bor ($bytes[$i+1] -shr 6))])
      [void]$builder.Append($alphabet[(($bytes[$i+1] -shr 1) -band 31)])
      [void]$builder.Append($alphabet[((($bytes[$i+1] -band 1) -shl 4) -bor ($bytes[$i+2] -shr 4))])
      [void]$builder.Append($alphabet[((($bytes[$i+2] -band 15) -shl 1) -bor ($bytes[$i+3] -shr 7))])
      [void]$builder.Append($alphabet[(($bytes[$i+3] -shr 2) -band 31)])
      [void]$builder.Append($alphabet[((($bytes[$i+3] -band 3) -shl 3) -bor ($bytes[$i+4] -shr 5))])
      [void]$builder.Append($alphabet[($bytes[$i+4] -band 31)])
    }
    $totp = $builder.ToString()
    [void]$builder.Clear()
  } finally { [Array]::Clear($bytes,0,$bytes.Length) }
  if ($totp -cnotmatch '^[A-Z2-7]{32}$') { throw 'Authenticator secret generation failed.' }
  $stage = 'authenticator-code-input'
  Write-Host 'Add a time-based account to your authenticator: Akilli Bakkal / furkanabanoz (SHA1, 6 digits, 30 seconds).'
  Write-Host "Private enrollment key (do NOT send in chat or screenshots): $totp"
  $otp = Read-Private 'Enter the current 6-digit authenticator code'
  $env:SAAS_PLATFORM_ADMIN_SUBJECT = $subject
  $env:SAAS_PLATFORM_PROVISION_CONFIRM = "create:$subject"
  $env:SAAS_PLATFORM_ADMIN_PASSWORD = $password
  $env:SAAS_PLATFORM_ADMIN_TOTP_SECRET = $totp
  $env:SAAS_PLATFORM_ADMIN_TOTP_CODE = $otp
  $password = $null; $totp = $null; $otp = $null
  # Run the existing private provisioning CLI with fresh MFA evidence.
  $stage = 'administrator-database-enrollment'
  & node scripts/platform-admin-setup-local-helper.mjs provision
  Require-Exit 'Administrator enrollment'
  foreach ($name in @('SAAS_PLATFORM_ADMIN_PASSWORD','SAAS_PLATFORM_ADMIN_TOTP_SECRET','SAAS_PLATFORM_ADMIN_TOTP_CODE','SAAS_PLATFORM_MFA_KEY')) {
    [Environment]::SetEnvironmentVariable($name,$null,'Process')
  }
  # Only enable the exact live branch after successful enrollment.
  $stage = 'enablement'
  'true' | & npx.cmd --yes $cli env add SAAS_PLATFORM_ENABLED --environment preview --git-branch $branch --scope $scope --no-sensitive --yes | Out-Null
  Require-Exit 'Platform enablement configuration'
  Write-Host 'PLATFORM_ADMIN_SETUP_OK'
  Write-Host 'Admin enrolled and branch configuration saved. Redeploy canonical branch; use a fresh authenticator code at login.'
  Write-Host 'Keep the DPAPI key safely backed up; Windows account loss prevents using the local encrypted key. Vercel recovery/rotation is a separate operator action.'
} catch {
  Write-Host "PLATFORM_ADMIN_SETUP_STOPPED: $stage. Do not share passwords, authenticator keys, codes or database URLs."
  Write-Host ("Diagnostic type: " + $_.Exception.GetType().Name)
  Write-Host 'If a step failed after the key was stored, preserve the local DPAPI key and do not rotate it. Ask the operator to verify the recorded stage.'
  exit 1
} finally {
  $connection = $null; $password = $null; $confirm = $null; $totp = $null; $otp = $null; $mfaKey = $null
  foreach ($name in $keys) { [Environment]::SetEnvironmentVariable($name,$previous[$name],'Process') }
}
