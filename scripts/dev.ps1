$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

Write-Host "Iniciando CardPulse (Backend Go + Frontend React)..." -ForegroundColor Cyan

$backendJob = Start-Job -ScriptBlock {
    param($dir)
    Set-Location $dir
    go run ./cmd/server
} -ArgumentList (Join-Path $Root "backend")

Write-Host "Backend Go iniciando em http://localhost:8080" -ForegroundColor Green
Write-Host "Frontend Vite iniciando em http://localhost:5173" -ForegroundColor Green
Write-Host "Pressione Ctrl+C para encerrar ambos." -ForegroundColor DarkGray

try {
    Set-Location (Join-Path $Root "frontend")
    npm run dev
} finally {
    Write-Host "`nEncerrando backend Go..." -ForegroundColor Yellow
    Stop-Job $backendJob -ErrorAction SilentlyContinue
    Remove-Job $backendJob -ErrorAction SilentlyContinue
}
