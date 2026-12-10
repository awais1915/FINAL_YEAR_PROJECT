@echo off
rem Double-click or run from a terminal. Passes any options (for example -Stop or -NodeIp 192.168.1.20) to the PowerShell script.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-meeting-server.ps1" %*
if errorlevel 1 pause
