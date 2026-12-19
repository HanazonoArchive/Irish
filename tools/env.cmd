@echo off
rem Points this terminal at the tools inside .toolchain\ (nothing system-wide).
rem Called by the other .cmd files after setlocal.
for %%I in ("%~dp0..") do set "IRISH_ROOT=%%~fI"
if not "%IRISH_ROOT%"=="%IRISH_ROOT: =%" (
  echo This project is in a folder whose path has a space:
  echo   %IRISH_ROOT%
  echo The portable GCC cannot link from there. Move the project to a path with no spaces,
  echo for example C:\dev\rbx-hub, delete the target folder, and run this again.
  exit /b 1
)
set "RUSTUP_HOME=%IRISH_ROOT%\.toolchain\rustup"
set "CARGO_HOME=%IRISH_ROOT%\.toolchain\cargo"
set "npm_config_cache=%IRISH_ROOT%\.toolchain\npm-cache"
if not exist "%CARGO_HOME%\bin\cargo.exe" (
  echo Rust is not set up for this project yet. Run setup.cmd first.
  exit /b 1
)
if not exist "%IRISH_ROOT%\.toolchain\node\node.exe" (
  echo Node.js is missing. Run setup.cmd again: Irish now needs it for the UI.
  exit /b 1
)
set "PATH=%CARGO_HOME%\bin;%IRISH_ROOT%\.toolchain\mingw64\bin;%IRISH_ROOT%\.toolchain\node;%PATH%"
rem Only Irish's own Windows manifest gets linked (see tools\fix-manifest.ps1).
if not exist "%IRISH_ROOT%\.toolchain\mingw64\.irish-no-default-manifest" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0fix-manifest.ps1" || exit /b 1
)
exit /b 0
