@echo off
rem Points this terminal at the build tools. Called by the other .cmd files
rem after setlocal. Works from any folder or drive:
rem  - a folder path with a space goes through a link without one (nospace.ps1);
rem  - the tools come from IRISH_TOOLCHAIN if you set it, else .toolchain\ in
rem    this project, else the Rust and Node.js installed on this PC;
rem  - after the project moved, old build output (which remembers the old
rem    folder) is cleared once.
for %%I in ("%~dp0..") do set "IRISH_ROOT=%%~fI"
if "%IRISH_ROOT%"=="%IRISH_ROOT: =%" goto :root_ok
for /f "usebackq delims=" %%P in (`powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0nospace.ps1" "%IRISH_ROOT%"`) do set "IRISH_ROOT=%%P"
if not "%IRISH_ROOT%"=="%IRISH_ROOT: =%" exit /b 1
:root_ok

if defined IRISH_TOOLCHAIN (set "IRISH_TC=%IRISH_TOOLCHAIN%") else (set "IRISH_TC=%IRISH_ROOT%\.toolchain")
if "%IRISH_TC%"=="%IRISH_TC: =%" goto :tc_ok
if not exist "%IRISH_TC%" goto :tc_ok
for /f "usebackq delims=" %%P in (`powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0nospace.ps1" "%IRISH_TC%"`) do set "IRISH_TC=%%P"
:tc_ok

if exist "%IRISH_TC%\cargo\bin\cargo.exe" goto :local
where cargo >nul 2>&1 || goto :missing
where node >nul 2>&1 || goto :missing
echo Using the Rust and Node.js installed on this PC (no toolchain found in %IRISH_TC%).
set "IRISH_CARGO=cargo"
goto :moved

:missing
echo The build tools aren't set up for this project yet (looked in %IRISH_TC%).
echo Run setup.cmd first. To keep them in another folder, set IRISH_TOOLCHAIN to it.
exit /b 1

:local
if not exist "%IRISH_TC%\node\node.exe" (
  echo Node.js is missing from %IRISH_TC%. Run setup.cmd again.
  exit /b 1
)
set "RUSTUP_HOME=%IRISH_TC%\rustup"
set "CARGO_HOME=%IRISH_TC%\cargo"
set "npm_config_cache=%IRISH_TC%\npm-cache"
set "IRISH_CARGO=%CARGO_HOME%\bin\cargo.exe"
set "PATH=%CARGO_HOME%\bin;%IRISH_TC%\mingw64\bin;%IRISH_TC%\node;%PATH%"
rem Only Irish's own Windows manifest gets linked (see tools\fix-manifest.ps1).
if exist "%IRISH_TC%\mingw64\bin\gcc.exe" if not exist "%IRISH_TC%\mingw64\.irish-no-default-manifest" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0fix-manifest.ps1" || exit /b 1
)

:moved
rem Build scripts store absolute paths in target\, so a moved project can't
rem reuse them. Remember where target\ was built and start fresh if it moved.
set "STAMP=%IRISH_ROOT%\target\.irish-root"
if not exist "%IRISH_ROOT%\target" goto :stamp
set "OLDROOT="
if exist "%STAMP%" set /p OLDROOT=<"%STAMP%"
if /i "%OLDROOT%"=="%IRISH_ROOT%" exit /b 0
echo The project folder changed since the last build, so the old build output
echo (target\) is cleared. The next build starts fresh and takes a few minutes.
rmdir /s /q "%IRISH_ROOT%\target"
:stamp
mkdir "%IRISH_ROOT%\target" 2>nul
>"%STAMP%" echo %IRISH_ROOT%
exit /b 0
