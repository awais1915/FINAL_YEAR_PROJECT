@echo off
rem InternSync - start backend + frontend in two windows and open Chrome.
rem Double-click this file (it lives in the project folder).
cd /d "%~dp0"

rem ---- backend window ----
if exist "backend\.venv\Scripts\activate.bat" (
  set "VENV=.venv"
) else (
  set "VENV=venv"
)
start "InternSync Backend" cmd /k "cd /d "%~dp0backend" && call %VENV%\Scripts\activate.bat && uvicorn app.main:app --reload --port 8000"

rem ---- frontend window ----
start "InternSync Frontend" cmd /k "cd /d "%~dp0frontend" && (if not exist node_modules npm install) && npm run dev"

rem ---- open Chrome after the servers have had time to start ----
echo Waiting for the servers to start...
timeout /t 12 /nobreak >nul
start "" chrome "http://localhost:5173" || start "" "http://localhost:5173"
exit /b 0
