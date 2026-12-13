@echo off
cd /d "%~dp0"
echo Starting Freelance Autopilot Control Center (http://127.0.0.1:3888)...
echo Make sure start-patrol-chrome.bat is running on port 9222!
node server.mjs --open
pause
