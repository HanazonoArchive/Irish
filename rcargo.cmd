@echo off
rem Runs cargo with the Rust inside .toolchain\.
setlocal
call "%~dp0tools\env.cmd" || exit /b 1
cd /d "%IRISH_ROOT%"
"%CARGO_HOME%\bin\cargo.exe" %*
