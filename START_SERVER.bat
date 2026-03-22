@echo off
echo --- [NITRO 4.0 INTEGRATED SUITE] ---
echo Starting Frontend (Port 3000) and Backend (Port 5000) in ONE window...

:: Start Vite in the background (within this same CMD)
start /b cmd /c "npm run dev"

:: Start the Backend as the main process
node server.cjs

pause
