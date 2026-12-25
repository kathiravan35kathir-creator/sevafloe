@echo off
title Maiyam Desk Website (this PC only)
cd /d "%~dp0"
if not exist node_modules call npm install --omit=dev
start "" http://localhost:3000
node server\index.js
pause
