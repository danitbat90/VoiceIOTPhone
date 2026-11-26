# Detached logger used by start-app.ps1.
# Opens the log with FileShare.ReadWrite so scripts/clean-logs can truncate
# while this process is still writing. Seeks to end before each line so a
# truncate from another process does not leave a sparse gap.
param(
  [Parameter(Mandatory = $true)]
  [string]$PayloadBase64
)

$ErrorActionPreference = "Stop"

$json = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($PayloadBase64))
$payload = $json | ConvertFrom-Json
$filePath = [string]$payload.filePath
$arguments = [string]$payload.arguments
$logPath = [string]$payload.logPath
$workingDirectory = [string]$payload.workingDirectory

$logDir = Split-Path -Parent $logPath
if ($logDir -and -not (Test-Path -LiteralPath $logDir)) {
  New-Item -ItemType Directory -Force -Path $logDir | Out-Null
}

Add-Type -Language CSharp -TypeDefinition @"
using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;

public static class VoiceIoTSharedLogger {
  public static int Run(string fileName, string args, string cwd, string logPath) {
    var utf8 = new UTF8Encoding(false);
    using (var stream = new FileStream(logPath, FileMode.Create, FileAccess.Write, FileShare.ReadWrite))
    using (var writer = new StreamWriter(stream, utf8) { AutoFlush = true }) {
      var psi = new ProcessStartInfo {
        FileName = fileName,
        Arguments = args ?? "",
        WorkingDirectory = cwd,
        UseShellExecute = false,
        CreateNoWindow = true,
        RedirectStandardOutput = true,
        RedirectStandardError = true,
        StandardOutputEncoding = utf8,
        StandardErrorEncoding = utf8
      };
      using (var proc = new Process { StartInfo = psi }) {
        Action<string> writeLine = line => {
          if (line == null) return;
          try {
            stream.Seek(0, SeekOrigin.End);
            writer.WriteLine(line);
          } catch {
            // Best-effort logging only.
          }
        };
        proc.OutputDataReceived += (s, e) => writeLine(e.Data);
        proc.ErrorDataReceived += (s, e) => writeLine(e.Data);
        proc.Start();
        proc.BeginOutputReadLine();
        proc.BeginErrorReadLine();
        proc.WaitForExit();
        Thread.Sleep(100);
        return proc.ExitCode;
      }
    }
  }
}
"@

[void][VoiceIoTSharedLogger]::Run($filePath, $arguments, $workingDirectory, $logPath)
