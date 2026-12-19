@echo off
rem Runs npm (inside app\) with the Node.js inside .toolchain\.
setlocal
call "%~dp0tools\env.cmd" || exit /b 1
cd /d "%IRISH_ROOT%\app"
call npm %*
