@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo First start: installing the app, please wait...
  call npm install
)
if not exist .env copy .env.example .env >nul
start "" http://localhost:3000
node server.js
pause
