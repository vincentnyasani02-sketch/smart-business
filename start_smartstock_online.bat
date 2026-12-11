@echo off
title SmartStock POS Online Launcher (Ngrok)
cd /d "%~dp0"

echo Starting SmartStock POS Backend (Django on port 8000)...
start "SmartStock Backend" cmd /k ".venv\Scripts\python.exe backend\manage.py runserver 8000"

echo Starting SmartStock POS Frontend (Vite on port 3000)...
start "SmartStock Frontend" cmd /k "npm start"

timeout /t 4 /nobreak >nul
echo Starting Ngrok public HTTPS tunnel on port 3000...
start "SmartStock Ngrok" cmd /k "ngrok http 3000"

timeout /t 3 /nobreak >nul
start "" "http://localhost:4040"
