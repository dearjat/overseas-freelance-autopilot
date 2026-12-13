@echo off
echo Launching dedicated Chrome for Job Patrol (Port 9222)...
echo Note: Log into Reddit and Fiverr once in this Chrome window. Your session will be saved.
start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 --user-data-dir="%LOCALAPPDATA%\FreelancePatrolChrome" "https://www.reddit.com/r/forhire/new/" "https://www.fiverr.com/"
