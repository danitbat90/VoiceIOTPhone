@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0clean-logs.ps1"
exit /b %ERRORLEVEL%
