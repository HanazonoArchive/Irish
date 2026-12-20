@echo off
rem Runs npm (inside app\) with the project's Node.js (see tools\env.cmd).
setlocal
call "%~dp0tools\env.cmd" || exit /b 1
cd /d "%IRISH_ROOT%\app"
call npm %*
