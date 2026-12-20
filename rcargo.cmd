@echo off
rem Runs cargo with the project's Rust (see tools\env.cmd).
setlocal
call "%~dp0tools\env.cmd" || exit /b 1
cd /d "%IRISH_ROOT%"
"%IRISH_CARGO%" %*
