@echo off
rem Removes everything Irish put on this PC, so the folder can be deleted cleanly.
echo This deletes .toolchain\, target\, the UI packages and Irishs saved account logins.
choice /M "Continue"
if errorlevel 2 exit /b 0
set "RUSTUP_HOME=%~dp0.toolchain\rustup"
set "CARGO_HOME=%~dp0.toolchain\cargo"
if exist "%CARGO_HOME%\bin\rustup.exe" "%CARGO_HOME%\bin\rustup.exe" self uninstall -y
for %%D in (".toolchain" "target" "app\node_modules" "app\dist") do if exist "%~dp0%%~D" rmdir /s /q "%~dp0%%~D"
for %%D in ("dev.hanazono.irish" "dev.hanazono.rbxhub.spike") do if exist "%LOCALAPPDATA%\%%~D" rmdir /s /q "%LOCALAPPDATA%\%%~D"
echo Done. You can now delete the project folder.
pause
