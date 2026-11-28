# Start the AFI assistant locally: Docker + Qdrant, backend API, frontend.
#   powershell -ExecutionPolicy Bypass -File .\start-afi.ps1
# Ports default to 3101 (API) and 3100 (site) so they never clash with another app on 3000/3001.
param(
  [int]$ApiPort = 3101,
  [int]$WebPort = 3100
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

function Test-Docker { docker info *> $null; return $LASTEXITCODE -eq 0 }

# 1. Docker Desktop
if (-not (Test-Docker)) {
  Write-Host "Starting Docker Desktop..."
  # Docker Desktop sometimes refuses to start after an unclean shutdown because of
  # stale socket files in %LOCALAPPDATA%\Docker\run: move them aside first.
  if (-not (Get-Process "Docker Desktop" -ErrorAction SilentlyContinue)) {
    $run = Join-Path $env:LOCALAPPDATA "Docker\run"
    if (Test-Path $run) {
      Rename-Item $run ("run.stale-" + (Get-Date -Format yyyyMMddHHmmss)) -ErrorAction SilentlyContinue
    }
  }
  Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe"
  $deadline = (Get-Date).AddMinutes(4)
  while (-not (Test-Docker)) {
    if ((Get-Date) -gt $deadline) { throw "Docker Desktop did not start. Open it and check its error dialog (do NOT choose 'Reset to factory defaults': it deletes the Qdrant data)." }
    Start-Sleep -Seconds 4
  }
}

# 2. Qdrant (same container and volume as before, so the indexed documents are kept)
docker start afi-qdrant *> $null
if ($LASTEXITCODE -ne 0) {
  Write-Host "Creating the Qdrant container..."
  docker compose -f (Join-Path $root "docker-compose.yml") up -d qdrant
}

# 3. Backend API (reads backend\.env.local first, then backend\.env)
$backend = Join-Path $root "backend"
if (-not (Test-Path (Join-Path $backend "dist\src\main.js"))) {
  Push-Location $backend; npm run build; Pop-Location
}
Start-Process powershell -WorkingDirectory $backend -ArgumentList @(
  "-NoExit", "-Command",
  "`$env:PORT='$ApiPort'; `$env:FRONTEND_URL='http://localhost:$WebPort'; node dist/src/main.js"
)

# 4. Frontend
$web = Join-Path $root "nextjs\documind-ai"
Start-Process powershell -WorkingDirectory $web -ArgumentList @(
  "-NoExit", "-Command",
  "`$env:NEXT_PUBLIC_API_URL='http://localhost:$ApiPort'; npx next dev -p $WebPort"
)

# 5. Wait until the API answers, then open the site
$deadline = (Get-Date).AddMinutes(2)
do {
  Start-Sleep -Seconds 2
  try { $health = Invoke-RestMethod "http://localhost:$ApiPort/health" -TimeoutSec 3 } catch { $health = $null }
} until ($health -or (Get-Date) -gt $deadline)

if ($health) {
  Write-Host "API: $($health.status) (database ok: $($health.database.ok), Qdrant points: $($health.vectorStore.points))"
} else {
  Write-Host "The API did not answer yet: check its window for errors."
}
Start-Process "http://localhost:$WebPort"
