@echo off
rem Runs cargo with the Rust that lives in .toolchain\ (nothing system-wide).
setlocal
set "RUSTUP_HOME=%~dp0.toolchain\rustup"
set "CARGO_HOME=%~dp0.toolchain\cargo"
if not exist "%CARGO_HOME%\bin\cargo.exe" (
  echo Rust is not set up for this project yet. Run setup.cmd first.
  exit /b 1
)
set "PATH=%CARGO_HOME%\bin;%~dp0.toolchain\mingw64\bin;%PATH%"
cd /d "%~dp0"
"%CARGO_HOME%\bin\cargo.exe" %*
