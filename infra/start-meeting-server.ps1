<#
  Starts the self-hosted LiveKit media server used by InternSync meetings (development / demo).

  Usage (from the project folder):
      infra\start-meeting-server.cmd                 start for this computer only (node IP 127.0.0.1)
      infra\start-meeting-server.cmd -NodeIp 192.168.1.20   let other computers on the same Wi-Fi/LAN join
      infra\start-meeting-server.cmd -Stop           stop it

  It reads LIVEKIT_API_KEY and LIVEKIT_API_SECRET from backend\.env (the same values the backend signs tokens with).
  The secret is never printed.

  Order of preference:
      1. infra\livekit\bin\livekit-server.exe   (no Docker needed; download once, ~15 MB)
      2. Docker Desktop with infra\docker-compose.meetings.yml
#>
param(
  [string]$NodeIp = "127.0.0.1",
  [switch]$Stop
)

$ErrorActionPreference = "Stop"
$Infra = $PSScriptRoot
$Root = Split-Path $Infra -Parent
$EnvFile = Join-Path $Root "backend\.env"
$Config = Join-Path $Infra "livekit\livekit.yaml"
$Exe = Join-Path $Infra "livekit\bin\livekit-server.exe"
$Compose = Join-Path $Infra "docker-compose.meetings.yml"
$HealthUrl = "http://127.0.0.1:7880/"

function Test-Server {
  try {
    $r = Invoke-WebRequest -Uri $HealthUrl -UseBasicParsing -TimeoutSec 2
    return $true
  } catch {
    if ($_.Exception.Response) { return $true }   # any HTTP answer means the process is up
    return $false
  }
}

function Test-Docker {
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { return $false }
  & docker info *> $null
  return ($LASTEXITCODE -eq 0)
}

if ($Stop) {
  $p = Get-Process -Name "livekit-server" -ErrorAction SilentlyContinue
  if ($p) { $p | Stop-Process -Force; Write-Host "Stopped livekit-server.exe" -ForegroundColor Green }
  if (Test-Docker) { & docker compose -f $Compose down; Write-Host "Stopped the Docker meeting server (if it was running)." -ForegroundColor Green }
  exit 0
}

if (Test-Server) {
  Write-Host "The meeting server is already running at $HealthUrl" -ForegroundColor Green
  exit 0
}

# ---- read the keys from backend\.env (values are not shown) --------------------------------------------------------
if (-not (Test-Path $EnvFile)) {
  Write-Host "backend\.env was not found. Copy backend\.env.example to backend\.env and set the LIVEKIT_* values first." -ForegroundColor Red
  exit 1
}
$vars = @{}
foreach ($line in Get-Content $EnvFile) {
  if ($line -match '^\s*(LIVEKIT_[A-Z_]+)\s*=\s*(.*)\s*$') {
    $v = ($Matches[2] -replace '\s+#.*$', '').Trim().Trim('"').Trim("'")
    $vars[$Matches[1]] = $v
  }
}
$key = $vars["LIVEKIT_API_KEY"]; $secret = $vars["LIVEKIT_API_SECRET"]
if (-not $key -or -not $secret) {
  Write-Host "LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be set in backend\.env." -ForegroundColor Red
  exit 1
}
if ($secret.Length -lt 32) {
  Write-Host "LIVEKIT_API_SECRET in backend\.env is shorter than 32 characters. Generate one with:" -ForegroundColor Red
  Write-Host '  python -c "import secrets; print(secrets.token_urlsafe(48))"'
  exit 1
}
if (-not $vars["LIVEKIT_URL"]) {
  Write-Host "Note: LIVEKIT_URL is empty in backend\.env. For this computer use LIVEKIT_URL=ws://localhost:7880 and LIVEKIT_HTTP_URL=http://localhost:7880, then restart the backend." -ForegroundColor Yellow
}

if (Test-Path $Exe) {
  # ---- 1. native Windows binary -------------------------------------------------------------------------------------
  $env:LIVEKIT_KEYS = "${key}: ${secret}"       # passed through the environment, not the command line
  Start-Process -FilePath $Exe -ArgumentList @("--config", "`"$Config`"", "--bind", "0.0.0.0", "--node-ip", $NodeIp) -WindowStyle Minimized
  Remove-Item Env:\LIVEKIT_KEYS
  Write-Host "Starting livekit-server.exe (minimised window). Allow it through Windows Firewall if asked." -ForegroundColor Cyan
}
elseif (Test-Docker) {
  # ---- 2. Docker Desktop --------------------------------------------------------------------------------------------
  $env:LIVEKIT_API_KEY = $key; $env:LIVEKIT_API_SECRET = $secret; $env:LIVEKIT_NODE_IP = $NodeIp
  & docker compose -f $Compose up -d
  Remove-Item Env:\LIVEKIT_API_SECRET
  if ($LASTEXITCODE -ne 0) { Write-Host "docker compose failed (see the message above)." -ForegroundColor Red; exit 1 }
  Write-Host "Starting the meeting server in Docker..." -ForegroundColor Cyan
}
else {
  Write-Host "No meeting server found. Do ONE of these and run this script again:" -ForegroundColor Yellow
  Write-Host "  A) Download livekit_<version>_windows_amd64.zip from https://github.com/livekit/livekit/releases/latest"
  Write-Host "     and put livekit-server.exe in:  $Infra\livekit\bin\"
  Write-Host "  B) Install and start Docker Desktop."
  exit 1
}

for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 1
  if (Test-Server) {
    Write-Host "The meeting server is running at ws://localhost:7880  (node IP $NodeIp)." -ForegroundColor Green
    Write-Host "Open a meeting in InternSync and click 'Check again' if the lobby still shows a warning."
    exit 0
  }
}
Write-Host "The meeting server did not answer on port 7880 within 30 seconds. Check its window / 'docker compose logs'." -ForegroundColor Red
exit 1
