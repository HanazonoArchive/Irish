@echo off
rem Builds the UI, then starts Irish.
setlocal
call "%~dp0tools\env.cmd" || goto :fail
cd /d "%IRISH_ROOT%\app"
rem Reinstall UI packages when the package list changed since the last install.
set "STAMP=node_modules\.irish-lock"
if not exist node_modules goto :install
if not exist "%STAMP%" goto :install
fc /b package-lock.json "%STAMP%" >nul 2>&1 || goto :install
goto :build
:install
echo Installing UI packages...
call npm ci || goto :fail
copy /y package-lock.json "%STAMP%" >nul
:build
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
