@echo off
rem Removes the project-local Rust, build output and the spike app's saved logins.
echo This deletes .toolchain\, target\ and the spike app's saved account logins.
choice /M "Continue"
if errorlevel 2 exit /b 0
set "RUSTUP_HOME=%~dp0.toolchain\rustup"
set "CARGO_HOME=%~dp0.toolchain\cargo"
if exist "%CARGO_HOME%\bin\rustup.exe" "%CARGO_HOME%\bin\rustup.exe" self uninstall -y
if exist "%~dp0.toolchain" rmdir /s /q "%~dp0.toolchain"
if exist "%~dp0target" rmdir /s /q "%~dp0target"
if exist "%LOCALAPPDATA%\dev.hanazono.rbxhub.spike" rmdir /s /q "%LOCALAPPDATA%\dev.hanazono.rbxhub.spike"
echo Done. You can now delete the project folder.
pause
