# Clears local app + Firebase emulator log files.
# Works while the app is running when start-app uses the shared-write logger
# (scripts/run-logged.ps1). An older start-app session that still used cmd
# redirects may keep exclusive locks until that session is restarted.
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$deleted = New-Object System.Collections.Generic.List[string]
$truncated = New-Object System.Collections.Generic.List[string]
$locked = New-Object System.Collections.Generic.List[string]
$missing = New-Object System.Collections.Generic.List[string]
$failed = New-Object System.Collections.Generic.List[string]

function Clear-LogFile {
  param([string]$Path)

  if (-not (Test-Path -LiteralPath $Path)) {
    [void]$missing.Add($Path)
    return
  }

  try {
    Remove-Item -LiteralPath $Path -Force -ErrorAction Stop
    [void]$deleted.Add($Path)
    return
  } catch {
    # Fall through; file may be locked.
  }

  try {
    $stream = [System.IO.File]::Open(
      $Path,
      [System.IO.FileMode]::Open,
      [System.IO.FileAccess]::Write,
      [System.IO.FileShare]::ReadWrite
    )
    try {
      $stream.SetLength(0)
      $stream.Flush()
    } finally {
      $stream.Dispose()
    }
    [void]$truncated.Add($Path)
  } catch {
    $message = $_.Exception.Message
    if ($message -match "being used by another process") {
      [void]$locked.Add($Path)
    } else {
      [void]$failed.Add(("$Path :: $message"))
    }
  }
}

$logDir = Join-Path $Root ".run\logs"
if (Test-Path -LiteralPath $logDir) {
  Get-ChildItem -LiteralPath $logDir -Force | ForEach-Object {
    if ($_.PSIsContainer) {
      try {
        Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction Stop
        [void]$deleted.Add($_.FullName)
      } catch {
        [void]$failed.Add(("$($_.FullName) :: $($_.Exception.Message)"))
      }
    } else {
      Clear-LogFile -Path $_.FullName
    }
  }
} else {
  [void]$missing.Add($logDir)
}

@(
  "firebase-debug.log",
  "firestore-debug.log",
  "database-debug.log",
  "pubsub-debug.log",
  "ui-debug.log"
) | ForEach-Object {
  Clear-LogFile -Path (Join-Path $Root $_)
}

if ($deleted.Count -gt 0) {
  Write-Host ("Deleted {0} log path(s):" -f $deleted.Count)
  $deleted | ForEach-Object { Write-Host ("  - {0}" -f $_) }
}
if ($truncated.Count -gt 0) {
  Write-Host ("Truncated {0} log file(s):" -f $truncated.Count)
  $truncated | ForEach-Object { Write-Host ("  - {0}" -f $_) }
}
if ($locked.Count -gt 0) {
  Write-Host ("Locked by a running process ({0}):" -f $locked.Count)
  $locked | ForEach-Object { Write-Host ("  - {0}" -f $_) }
  Write-Host "Restart once with .\scripts\start-app.cmd so logs use shared write access,"
  Write-Host "then .\scripts\clean-logs.cmd works without stopping the app."
}
if ($deleted.Count -eq 0 -and $truncated.Count -eq 0 -and $locked.Count -eq 0) {
  Write-Host "No log files found to clear."
}
if ($failed.Count -gt 0) {
  Write-Host "Failed to clear:"
  $failed | ForEach-Object { Write-Host ("  - {0}" -f $_) }
  exit 1
}
if ($locked.Count -gt 0) {
  exit 2
}
