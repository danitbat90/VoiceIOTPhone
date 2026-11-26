# Start the local Firebase app: Auth, Firestore, and Functions emulators,
# demo seed, guest web (:5175), and manager console (:5174).
# If an app port is already taken, the listening process is stopped first.
# The emulator project is always demo-voice-iot-waiter. .env is not modified.
# Functions secrets are read only from functions/.secret.local. Missing names may be
# filled from .env once; values are never printed. Secret Manager is not a fallback.
# Usage from the repo root: scripts\start-app.cmd
# npm.ps1 is blocked when PowerShell script execution is disabled; npm.cmd run start:app also works.

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

# Ports this stack binds. Hub/logging/websocket ports are included so a
# previous emulator process cannot keep the next start from binding.
$AppPorts = @(
  5173, # device simulator
  5174, # manager console
  5175, # guest web
  4000, # emulator UI
  4400, # emulator hub
  4500, # emulator logging
  5001, # Functions
  8080, # Firestore
  9099, # Auth
  9150  # Firestore websocket
)

function Get-ListeningProcessIds {
  param([int]$Port)
  $ids = New-Object System.Collections.Generic.List[int]
  $pattern = ":$Port\s+\S+\s+LISTENING\s+(\d+)\s*$"
  foreach ($line in @(netstat -ano -p TCP)) {
    if ($line -match $pattern) {
      $procId = [int]$Matches[1]
      if ($procId -gt 4 -and -not $ids.Contains($procId)) {
        $ids.Add($procId)
      }
    }
  }
  return @($ids)
}

function Get-AppProcessRoot {
  param([int]$ProcessId)
  $current = $ProcessId
  $root = $ProcessId
  while ($current -gt 4) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$current" -ErrorAction SilentlyContinue
    if (-not $proc) { break }
    # Stop at the terminal or editor that launched the app. Killing those
    # would close this session along with the dev servers.
    if ($proc.Name -match '^(powershell|pwsh|WindowsTerminal|explorer|Code|Cursor)\.exe$') {
      break
    }
    $root = $current
    $current = [int]$proc.ParentProcessId
  }
  return $root
}

function Stop-AppPorts {
  $roots = New-Object System.Collections.Generic.List[int]
  foreach ($port in $AppPorts) {
    foreach ($procId in @(Get-ListeningProcessIds -Port $port)) {
      $name = (Get-Process -Id $procId -ErrorAction SilentlyContinue).ProcessName
      if (-not $name) { $name = "process" }
      $root = Get-AppProcessRoot -ProcessId $procId
      Write-Host "Port $port is in use by $name ($procId). Stopping process tree $root."
      if (-not $roots.Contains($root)) {
        $roots.Add($root)
      }
    }
  }

  foreach ($root in $roots) {
    & taskkill.exe /F /T /PID $root | Out-Host
    if ($LASTEXITCODE -ne 0 -and $LASTEXITCODE -ne 128) {
      throw "Could not stop process $root (taskkill exit $LASTEXITCODE)."
    }
  }

  if ($roots.Count -eq 0) {
    return
  }

  $deadline = (Get-Date).AddSeconds(15)
  do {
    $busy = @($AppPorts | Where-Object { @(Get-ListeningProcessIds -Port $_).Count -gt 0 })
    if ($busy.Count -eq 0) {
      return
    }
    Start-Sleep -Milliseconds 300
  } while ((Get-Date) -lt $deadline)

  throw "Ports still in use after stopping listeners: $($busy -join ', ')."
}

function Read-DotEnvValue {
  param([string]$Path, [string]$Key)
  if (-not (Test-Path $Path)) {
    return $null
  }
  foreach ($line in @(Get-Content -Path $Path)) {
    if ($line -match "^\s*$([regex]::Escape($Key))\s*=\s*(.*)\s*$") {
      $value = $Matches[1].Trim()
      if (
        ($value.StartsWith('"') -and $value.EndsWith('"') -and $value.Length -ge 2) -or
        ($value.StartsWith("'") -and $value.EndsWith("'") -and $value.Length -ge 2)
      ) {
        $value = $value.Substring(1, $value.Length - 2)
      }
      return $value
    }
  }
  return $null
}

function Wait-Tcp {
  param([string]$TargetHost, [int]$Port, [int]$TimeoutSec)
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  do {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
      $wait = $client.BeginConnect($TargetHost, $Port, $null, $null)
      if ($wait.AsyncWaitHandle.WaitOne(500) -and $client.Connected) {
        $client.EndConnect($wait) | Out-Null
        return
      }
    } catch {
      # not ready yet
    } finally {
      $client.Close()
    }
    Start-Sleep -Milliseconds 300
  } while ((Get-Date) -lt $deadline)
  throw "Timed out waiting for ${TargetHost}:$Port."
}

function Wait-Http {
  param([string]$Url, [int]$TimeoutSec)
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  do {
    try {
      $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
      if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 500) {
        return
      }
    } catch {
      # not ready yet
    }
    Start-Sleep -Milliseconds 300
  } while ((Get-Date) -lt $deadline)
  throw "Timed out waiting for $Url."
}

function Wait-FunctionsLoaded {
  param([string]$LogPath, [int]$TimeoutSec)
  # Port 5001 can open before discovery finishes. Without this check the UI looks
  # "up" while every callable returns Firebase internal/not-found.
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  do {
    if (Test-Path $LogPath) {
      $text = Get-Content -Path $LogPath -Raw -ErrorAction SilentlyContinue
      if ($text -match 'Loaded functions definitions from source:') {
        return
      }
      if ($text -match 'Failed to load function definition from source:') {
        # Discovery can retry after a timeout; keep waiting until success or deadline.
      }
    }
    Start-Sleep -Milliseconds 500
  } while ((Get-Date) -lt $deadline)

  if (Test-Path $LogPath) {
    $text = Get-Content -Path $LogPath -Raw -ErrorAction SilentlyContinue
    if ($text -match 'Failed to load function definition from source:') {
      throw "Functions emulator failed to load source (discovery timeout). Check $LogPath and restart; FUNCTIONS_DISCOVERY_TIMEOUT is already raised in this script."
    }
  }
  throw "Timed out waiting for Functions emulator to load definitions. Check $LogPath."
}

function Show-LogTail {
  param([string]$Path)
  if (Test-Path $Path) {
    Write-Host "Last lines of $Path :"
    Get-Content -Path $Path -Tail 40 | ForEach-Object { Write-Host $_ }
  }
}

function Start-LoggedCommand {
  param([string]$FilePath, [string]$Arguments, [string]$LogPath)
  # Use a detached shared-write logger so clean-logs can truncate while the
  # app is running. cmd `>` redirects take an exclusive lock on Windows.
  $helper = Join-Path $PSScriptRoot "run-logged.ps1"
  $payload = @{
    filePath = $FilePath
    arguments = $Arguments
    logPath = $LogPath
    workingDirectory = $Root
  } | ConvertTo-Json -Compress
  $payloadBase64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($payload))

  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = "powershell.exe"
  $psi.WorkingDirectory = $Root
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$helper`" -PayloadBase64 $payloadBase64"
  [void][System.Diagnostics.Process]::Start($psi)
}

function Read-SecretFile {
  param([string]$Path)
  $map = @{}
  if (-not (Test-Path -LiteralPath $Path)) {
    return $map
  }
  foreach ($line in @(Get-Content -LiteralPath $Path)) {
    if ($line -match '^\s*#' -or $line -notmatch '^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$') {
      continue
    }
    $key = $Matches[1]
    $value = $Matches[2].Trim()
    if (
      ($value.StartsWith('"') -and $value.EndsWith('"') -and $value.Length -ge 2) -or
      ($value.StartsWith("'") -and $value.EndsWith("'") -and $value.Length -ge 2)
    ) {
      $value = $value.Substring(1, $value.Length - 2)
    }
    $map[$key] = $value
  }
  return $map
}

function Sync-FunctionSecrets {
  param([string]$EnvPath)
  # Fill missing names from .env only when that produces a complete local file.
  # A partial file would make the Functions emulator call Secret Manager.
  $secretPath = Join-Path $Root "functions\.secret.local"
  $existing = Read-SecretFile -Path $secretPath
  $merged = @{}
  foreach ($key in @($existing.Keys)) {
    $merged[$key] = $existing[$key]
  }
  foreach ($key in @("GEMINI_API_KEY", "OPENAI_API_KEY")) {
    if ($merged[$key]) {
      continue
    }
    $value = Read-DotEnvValue -Path $EnvPath -Key $key
    if ($value) {
      $merged[$key] = $value
    }
  }
  foreach ($key in @("GEMINI_API_KEY", "OPENAI_API_KEY")) {
    if (-not $merged[$key]) {
      return
    }
  }
  $changed = -not (Test-Path -LiteralPath $secretPath)
  if (-not $changed) {
    foreach ($key in @($merged.Keys)) {
      if ([string]$existing[$key] -ne [string]$merged[$key]) {
        $changed = $true
      }
    }
  }
  if (-not $changed) {
    return
  }
  $lines = New-Object System.Collections.Generic.List[string]
  foreach ($key in @($merged.Keys | Sort-Object)) {
    $lines.Add("$key=$($merged[$key])")
  }
  $utf8 = New-Object System.Text.UTF8Encoding $false
  [System.IO.File]::WriteAllLines($secretPath, $lines, $utf8)
}

function Get-LanIPv4 {
  $route = Get-NetRoute -AddressFamily IPv4 -DestinationPrefix "0.0.0.0/0" -ErrorAction SilentlyContinue |
    Where-Object { $_.NextHop -and $_.NextHop -ne "0.0.0.0" } |
    Sort-Object RouteMetric, InterfaceMetric |
    Select-Object -First 1
  if (-not $route) {
    return $null
  }
  $address = Get-NetIPAddress -InterfaceIndex $route.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -and $_.IPAddress -notlike "169.254.*" -and $_.PrefixOrigin -ne "WellKnown" } |
    Select-Object -First 1
  if ($address) {
    return $address.IPAddress
  }
  return $null
}

$envFile = Join-Path $Root ".env"
if (-not (Test-Path $envFile)) {
  throw "Missing .env. Copy .env.example to .env and set the local Firebase emulator values before starting."
}

$useEmulators = Read-DotEnvValue -Path $envFile -Key "VITE_USE_FIREBASE_EMULATORS"
if ($useEmulators -ne "true") {
  throw "Set VITE_USE_FIREBASE_EMULATORS=true in .env so the dev servers use the emulators this script starts."
}

# Ignore the hosted project id in .env. Demo projects cannot reach live Firebase.
$projectId = "demo-voice-iot-waiter"
$env:VITE_FIREBASE_PROJECT_ID = $projectId
$env:GCLOUD_PROJECT = $projectId
$env:GOOGLE_CLOUD_PROJECT = $projectId
$env:FIREBASE_PROJECT = $projectId

$firebase = Join-Path $Root "node_modules\.bin\firebase.cmd"
$npmCmd = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
if (-not (Test-Path $firebase) -or -not $npmCmd) {
  throw "Dependencies are missing. Run npm install from the repo root, then start the app again."
}
if (-not (Test-Path (Join-Path $Root "functions\node_modules"))) {
  throw "Functions dependencies are missing. Run npm install --prefix functions, then start the app again."
}

$logDir = Join-Path $Root ".run\logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

Sync-FunctionSecrets -EnvPath $envFile
& node (Join-Path $Root "scripts\assert-local-emulator-isolation.mjs")
if ($LASTEXITCODE -ne 0) {
  throw "Local emulator isolation check failed. No emulators were started and no live Firebase call was made."
}
$secretFile = Read-SecretFile -Path (Join-Path $Root "functions\.secret.local")
$geminiReady = -not [string]::IsNullOrWhiteSpace([string]($secretFile["GEMINI_API_KEY"]))
if (-not $geminiReady) {
  throw "GEMINI_API_KEY is missing from functions/.secret.local. No emulators were started."
}
Write-Host "Functions will use local secrets from functions/.secret.local."

Write-Host "Saving dish images before restart..."
$previousImageFirestore = $env:FIRESTORE_EMULATOR_HOST
$previousImageAuth = $env:FIREBASE_AUTH_EMULATOR_HOST
$env:FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080"
$env:FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099"
& node (Join-Path $Root "scripts\snapshot-menu-images.mjs")
if ($LASTEXITCODE -ne 0) {
  throw "Could not save dish images from the local emulator. Restart was not started."
}
if ($null -eq $previousImageFirestore) {
  Remove-Item Env:FIRESTORE_EMULATOR_HOST -ErrorAction SilentlyContinue
} else {
  $env:FIRESTORE_EMULATOR_HOST = $previousImageFirestore
}
if ($null -eq $previousImageAuth) {
  Remove-Item Env:FIREBASE_AUTH_EMULATOR_HOST -ErrorAction SilentlyContinue
} else {
  $env:FIREBASE_AUTH_EMULATOR_HOST = $previousImageAuth
}

Write-Host "Checking app ports..."
Stop-AppPorts

$emulatorLog = Join-Path $logDir "emulators.log"
$guestLog = Join-Path $logDir "guest.log"
$managerLog = Join-Path $logDir "manager.log"

# Windows cold starts often exceed the default 10s Functions discovery timeout,
# which leaves Auth/Firestore up but no callables loaded — UI then shows "internal".
$env:FUNCTIONS_DISCOVERY_TIMEOUT = "120"

Write-Host "Starting Auth, Firestore, and Functions emulators for $projectId..."
Start-LoggedCommand -FilePath $firebase -Arguments "emulators:start --only auth,firestore,functions --project $projectId" -LogPath $emulatorLog

try {
  Wait-Tcp -TargetHost "127.0.0.1" -Port 8080 -TimeoutSec 120
  Wait-Tcp -TargetHost "127.0.0.1" -Port 9099 -TimeoutSec 30
  Wait-Tcp -TargetHost "127.0.0.1" -Port 5001 -TimeoutSec 180
  Wait-Tcp -TargetHost "127.0.0.1" -Port 4000 -TimeoutSec 30
  Write-Host "Waiting for Functions definitions to finish loading..."
  Wait-FunctionsLoaded -LogPath $emulatorLog -TimeoutSec 180
} catch {
  Show-LogTail -Path $emulatorLog
  throw
}

Write-Host "Seeding the local emulator when demo data is missing..."
$previousFirestore = $env:FIRESTORE_EMULATOR_HOST
$previousAuth = $env:FIREBASE_AUTH_EMULATOR_HOST
$env:FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080"
$env:FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099"
try {
  & node (Join-Path $Root "scripts\bootstrap-emulator.mjs")
  if ($LASTEXITCODE -ne 0) {
    throw "Emulator bootstrap failed with exit code $LASTEXITCODE."
  }
  if ($geminiReady) {
    Write-Host "Enabling Gemini for the local demo restaurant..."
    $env:VITE_FIREBASE_PROJECT_ID = $projectId
    & node --input-type=module -e "import { initializeApp } from 'firebase-admin/app'; import { FieldValue, getFirestore } from 'firebase-admin/firestore'; const projectId = process.env.VITE_FIREBASE_PROJECT_ID; const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST; const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST; if (projectId !== 'demo-voice-iot-waiter' || firestoreHost !== '127.0.0.1:8080' || authHost !== '127.0.0.1:9099') throw new Error('Refusing demo Gemini enable outside the local demo emulators.'); initializeApp({ projectId }); const db = getFirestore(); const now = FieldValue.serverTimestamp(); await db.doc('restaurantAiConfigs/demo-restaurant').set({ enabled: true, provider: 'GEMINI', model: 'gemini-3.5-flash-lite', knowledgeMode: 'FIRESTORE', updatedAt: now }, { merge: true }); await db.doc('restaurants/demo-restaurant').set({ voiceEnabled: true, updatedAt: now }, { merge: true });"
    if ($LASTEXITCODE -ne 0) {
      throw "Could not enable Gemini on the local demo restaurant."
    }
  }
} finally {
  if ($null -eq $previousFirestore) {
    Remove-Item Env:FIRESTORE_EMULATOR_HOST -ErrorAction SilentlyContinue
  } else {
    $env:FIRESTORE_EMULATOR_HOST = $previousFirestore
  }
  if ($null -eq $previousAuth) {
    Remove-Item Env:FIREBASE_AUTH_EMULATOR_HOST -ErrorAction SilentlyContinue
  } else {
    $env:FIREBASE_AUTH_EMULATOR_HOST = $previousAuth
  }
}

Write-Host "Starting guest web and manager console..."
Start-LoggedCommand -FilePath $npmCmd -Arguments "run dev --workspace guest-web" -LogPath $guestLog
Start-LoggedCommand -FilePath $npmCmd -Arguments "run dev --workspace manager-console" -LogPath $managerLog

try {
  Wait-Http -Url "http://127.0.0.1:5175/g/" -TimeoutSec 60
  Wait-Http -Url "http://127.0.0.1:5174/" -TimeoutSec 60
} catch {
  Show-LogTail -Path $guestLog
  Show-LogTail -Path $managerLog
  throw
}

$httpsLog = Join-Path $Root ".run\logs\https-proxy.log"
Start-LoggedCommand -FilePath "node" -Arguments "scripts/dev-https-proxy.mjs" -LogPath $httpsLog

$lanIp = Get-LanIPv4
Write-Host ""
Write-Host "App is up for demo project ${projectId}:"
Write-Host "  This PC, localhost:  http://127.0.0.1:5174/"
if ($lanIp) {
  Write-Host "  Manager for a phone QR: https://${lanIp}:8443/"
  Write-Host "  Accept the certificate warning once. The QR from that page opens on the phone."
} else {
  Write-Host "  No private IPv4 route was found. Open Manager Console by this PC's LAN address before generating a QR."
}
Write-Host "  Kitchen screen:      http://127.0.0.1:5174/kds"
Write-Host "  Emulator UI:         http://127.0.0.1:4000/"
Write-Host "Logs: .run/logs/"
