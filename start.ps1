# CHECKPOINT 360 Launcher (Windows PowerShell)
# Starts FastAPI backend (port 8000) and Vite React frontend (port 5173) in separate windows.

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $Root "backend"
$FrontendDir = Join-Path $Root "frontend"
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"

if (-not (Test-Path $VenvPython)) {
    Write-Host "Creating Python virtual environment..." -ForegroundColor Cyan
    python -m venv (Join-Path $BackendDir ".venv")
    & $VenvPython -m pip install -r (Join-Path $BackendDir "requirements.txt")
}

Write-Host "Starting CHECKPOINT 360 FastAPI backend on http://127.0.0.1:8000 ..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$BackendDir'; .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload"

Start-Sleep -Seconds 2

Write-Host "Starting CHECKPOINT 360 React GIS frontend on http://localhost:5173 ..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$FrontendDir'; npm run dev"

Write-Host ""
Write-Host "CHECKPOINT 360 is launching!" -ForegroundColor Cyan
Write-Host "Frontend UI : http://localhost:5173"
Write-Host "Backend API : http://127.0.0.1:8000/docs"
Write-Host "Demo Logins : admin / Admin@123  (District Senior Officer)"
Write-Host "              officer / Officer@123 (Check Post Officer)"
