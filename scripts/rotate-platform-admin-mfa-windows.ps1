# Private recovery: rotate the exposed initial TOTP secret without changing the saved MFA key.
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
  $stage = 'database-rotation-preflight'
  $state = & node scripts/platform-admin-setup-local-helper.mjs verify-rotate
  Require-Exit 'Existing administrator target check'
  if ($state -ne 'READY') { throw 'Expected existing administrator not found.' }
  Write-Host 'Existing administrator and exact release migration history verified.'
  $stage = 'read-existing-mfa-key'
  Add-Type -AssemblyName System.Security
  $privateDir = Join-Path $env:LOCALAPPDATA 'AkilliBakkal/platform-admin'
  $keyFile = Join-Path $privateDir 'mfa-key.dpapi'
  $saved = Join-Path $privateDir 'vercel-key-saved.txt'
  if (-not (Test-Path -LiteralPath $keyFile) -or -not (Test-Path -LiteralPath $saved) -or (Get-Content -Raw -LiteralPath $saved) -ne 'prj_klolQYFB1lk0NUbCctgfqsUtNTnq/akilli-bakkal-son-surum') { throw 'Existing protected MFA key not found.' }
  $bytes = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($keyFile),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
  try {
    if ($bytes.Length -ne 32) { throw 'Existing MFA key invalid.' }
    $env:SAAS_PLATFORM_MFA_KEY = [Convert]::ToBase64String($bytes)
  } finally { [Array]::Clear($bytes,0,$bytes.Length) }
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
  Add-Type -AssemblyName System.Windows.Forms
  [void][System.Windows.Forms.MessageBox]::Show("Akilli Bakkal / furkanabanoz`n`n$totp`n`nBu anahtari yalnizca telefonundaki Authenticator uygulamasina gir. Sohbete gonderme. Ekledikten sonra Tamam'a bas.","Private authenticator enrollment",[System.Windows.Forms.MessageBoxButtons]::OK,[System.Windows.Forms.MessageBoxIcon]::Information)
  $otp = Read-Private 'Enter the current 6-digit authenticator code'
  $env:SAAS_PLATFORM_ADMIN_SUBJECT = $subject
  $env:SAAS_PLATFORM_PROVISION_CONFIRM = "rotate:$subject"
  $env:SAAS_PLATFORM_ADMIN_PASSWORD = $password
  $env:SAAS_PLATFORM_ADMIN_TOTP_SECRET = $totp
  $env:SAAS_PLATFORM_ADMIN_TOTP_CODE = $otp
  $password = $null; $totp = $null; $otp = $null
  # Run the existing private provisioning CLI with fresh MFA evidence.
  $stage = 'administrator-database-enrollment'
  & node scripts/platform-admin-setup-local-helper.mjs rotate
  Require-Exit 'Administrator enrollment'
  foreach ($name in @('SAAS_PLATFORM_ADMIN_PASSWORD','SAAS_PLATFORM_ADMIN_TOTP_SECRET','SAAS_PLATFORM_ADMIN_TOTP_CODE','SAAS_PLATFORM_MFA_KEY')) {
    [Environment]::SetEnvironmentVariable($name,$null,'Process')
  }
  Write-Host 'PLATFORM_ADMIN_ROTATION_OK'
  Write-Host 'Old authenticator enrollment invalidated; previous sessions revoked. Use a fresh code.'
} catch {
  Write-Host "PLATFORM_ADMIN_ROTATION_STOPPED: $stage. Do not share passwords or codes."
  Write-Host ("Diagnostic type: " + $_.Exception.GetType().Name)
  exit 1
} finally {
  $password = $null; $confirm = $null; $totp = $null; $otp = $null
  foreach ($name in $keys) { [Environment]::SetEnvironmentVariable($name,$previous[$name],'Process') }
}
