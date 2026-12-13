$ErrorActionPreference = "SilentlyContinue"
$autopilotDir = Split-Path -Parent $MyInvocation.MyCommand.Path

# 1. Check Chrome remote debugging port 9222
$chromeOk = $false
try {
    Invoke-RestMethod -Uri "http://127.0.0.1:9222/json/version" -TimeoutSec 2 | Out-Null
    $chromeOk = $true
} catch {}

if (-not $chromeOk) {
    $chromeExe = "C:\Program Files\Google\Chrome\Application\chrome.exe"
    $profileDir = Join-Path $env:LOCALAPPDATA "FreelancePatrolChrome"
    Start-Process -FilePath $chromeExe -ArgumentList "--remote-debugging-port=9222", "--user-data-dir=`"$profileDir`"", "https://www.reddit.com/r/forhire/new/", "https://www.fiverr.com/"
    Start-Sleep -Seconds 3
}

# 2. Check Autopilot Control Center port 3888
$serverOk = $false
try {
    Invoke-RestMethod -Uri "http://127.0.0.1:3888/api/state" -TimeoutSec 2 | Out-Null
    $serverOk = $true
} catch {}

if (-not $serverOk) {
    Start-Process -FilePath "cmd.exe" -ArgumentList "/k", "cd /d `"$autopilotDir`" && node server.mjs --open"
} else {
    Start-Process "http://127.0.0.1:3888"
}
