@echo off
echo Starting FocusFlow...

:: Start Backend minimized
start /min cmd /k "cd backend && npm start"

:: Start Frontend minimized
start /min cmd /k "cd frontend && npm run dev"

:: Wait for 5 seconds to let the servers start up
echo Waiting for servers to initialize...
timeout /t 5 /nobreak >nul

:: Open the browser automatically
start http://localhost:5173

echo Application launched!
exit