@echo off
title Maiyam Desk Website (LAN)
cd /d "%~dp0"
if not exist node_modules (
  echo Installing packages for the first time...
  call npm install --omit=dev
)
set HOST=0.0.0.0
set PORT=3000
echo.
echo  Maiyam Desk website is starting (open to this LAN)...
echo  This PC:  http://localhost:3000
echo  Other PCs: use an address shown below.
echo  If Windows asks about the firewall, allow "Private networks" only.
echo  Keep this window open. Close it to stop the website.
echo.
start "" http://localhost:3000
node server\index.js
pause
