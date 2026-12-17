@echo off
cd /d "%~dp0"
docker compose -f docker-compose.local.yml down
pause
