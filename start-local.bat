@echo off
cd /d "%~dp0"
echo Starting TaskFlow locally (first run can take a few minutes)...
docker compose -f docker-compose.local.yml up -d --build
if errorlevel 1 (echo. & echo Something went wrong - see the messages above. & pause & exit /b 1)
echo.
echo TaskFlow is starting at http://localhost:8080
timeout /t 8 >nul
start http://localhost:8080
docker compose -f docker-compose.local.yml ps
pause
