@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-app.ps1"
exit /b %ERRORLEVEL%
