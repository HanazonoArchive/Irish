@echo off
rem Builds the UI, then starts Irish.
setlocal
call "%~dp0tools\env.cmd" || goto :fail
cd /d "%IRISH_ROOT%\app"
if not exist node_modules (
  echo Installing UI packages, first run only...
  call npm ci || goto :fail
)
echo Building the UI...
call npm run build || goto :fail
cd /d "%IRISH_ROOT%"
"%CARGO_HOME%\bin\cargo.exe" run -p irish || goto :fail
exit /b 0
:fail
echo.
echo Something failed. Copy the text above and send it over.
pause
exit /b 1
