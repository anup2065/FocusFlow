@echo off
setlocal
set "PROJECT_ROOT=%~dp0"

echo Starting FocusFlow...

:: 1. Install backend dependencies on first run
if not exist "%PROJECT_ROOT%backend\node_modules" (
  echo Preparing the backend for first use...
  pushd "%PROJECT_ROOT%backend"
  call npm ci
  if errorlevel 1 (
    echo Backend setup failed. Please check that Node.js and npm are installed.
    popd
    pause
    exit /b 1
  )
  popd
)

:: 2. Install frontend dependencies on first run
if not exist "%PROJECT_ROOT%frontend\node_modules" (
  echo Preparing the dashboard for first use...
  pushd "%PROJECT_ROOT%frontend"
  call npm ci
  if errorlevel 1 (
    echo Dashboard setup failed. Please check your internet connection and try again.
    popd
    pause
    exit /b 1
  )
  popd
)

:: 3. SMART AUTO-BUILD CHECK
:: Checks if 'dist' is missing OR if any code file in 'src' is newer than 'dist'
set "NEED_BUILD=0"
if not exist "%PROJECT_ROOT%frontend\dist\index.html" set "NEED_BUILD=1"

if "%NEED_BUILD%"=="0" (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$srcMax = (Get-ChildItem -Path '%PROJECT_ROOT%frontend\src', '%PROJECT_ROOT%frontend\index.html' -Recurse | Measure-Object -Property LastWriteTime -Maximum).Maximum; $distTime = (Get-Item '%PROJECT_ROOT%frontend\dist\index.html').LastWriteTime; if ($srcMax -gt $distTime) { exit 1 } else { exit 0 }" >nul 2>&1
  if errorlevel 1 set "NEED_BUILD=1"
)

if "%NEED_BUILD%"=="1" (
  echo Code changes detected! Automatically updating production build...
  pushd "%PROJECT_ROOT%frontend"
  call npm run build
  if errorlevel 1 (
    echo Build failed. Please check your frontend code for errors.
    popd
    pause
    exit /b 1
  )
  popd
) else (
  echo App is up to date!
)

:: Force close any old background Node processes holding port 5000 or 5173
for /f "tokens=5" %%a in ('netstat -aon 2^>nul ^| findstr ":5000 " ^| findstr "LISTENING"') do taskkill /f /pid %%a >nul 2>&1
for /f "tokens=5" %%a in ('netstat -aon 2^>nul ^| findstr ":5173 " ^| findstr "LISTENING"') do taskkill /f /pid %%a >nul 2>&1

:: 4. Start Backend minimized
start "FocusFlow Backend" /min cmd /k "cd /d ""%PROJECT_ROOT%backend"" && npm start"

:: 5. Start Optimized Frontend minimized (Production mode on port 5173)
start "FocusFlow Dashboard" /min cmd /k "cd /d ""%PROJECT_ROOT%frontend"" && npm run preview -- --port 5173 --host localhost"

:: Wait briefly to let the servers start up
echo Launching dashboard...
timeout /t 3 /nobreak >nul

:: Open the browser automatically
start http://localhost:5173

echo FocusFlow running in optimized mode!
endlocal
exit /b 0