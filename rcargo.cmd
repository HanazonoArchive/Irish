@echo off
rem Runs cargo with the Rust that lives in .toolchain\ (nothing system-wide).
setlocal
set "HERE=%~dp0"
if not "%HERE%"=="%HERE: =%" (
  echo This project is in a folder whose path has a space:
  echo   %HERE%
  echo The portable GCC cannot link from there. Move the project to a path with no spaces,
  echo for example C:\dev\rbx-hub, delete the target folder, and run this again.
  exit /b 1
)
set "RUSTUP_HOME=%~dp0.toolchain\rustup"
set "CARGO_HOME=%~dp0.toolchain\cargo"
if not exist "%CARGO_HOME%\bin\cargo.exe" (
  echo Rust is not set up for this project yet. Run setup.cmd first.
  exit /b 1
)
set "PATH=%CARGO_HOME%\bin;%~dp0.toolchain\mingw64\bin;%PATH%"
cd /d "%~dp0"
"%CARGO_HOME%\bin\cargo.exe" %*
