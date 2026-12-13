@echo off
cd /d "%~dp0"
echo Starting auto-patrol every 15 minutes (Ctrl+C to stop)...
node patrol.mjs --watch 15
pause
