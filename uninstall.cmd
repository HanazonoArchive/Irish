@echo off
rem Removes the build tools and files Irish put in this folder, so it can be
rem deleted cleanly. Rust was set up with --no-modify-path, so deleting
rem .toolchain\ removes it completely; nothing outside this folder changed.
echo This deletes .toolchain\, target\, dist\ and the UI packages in this folder.
choice /M "Continue"
if errorlevel 2 exit /b 0
for %%D in (".toolchain" "target" "dist" "app\node_modules" "app\dist") do if exist "%~dp0%%~D" rmdir /s /q "%~dp0%%~D"
echo.
echo Irish's saved account logins are shared with an installed copy of Irish (the .msi).
echo Delete them only if you don't use Irish anymore.
choice /M "Also delete saved account logins"
if errorlevel 2 goto :done
for %%D in ("dev.hanazono.irish" "dev.hanazono.rbxhub.spike") do if exist "%LOCALAPPDATA%\%%~D" rmdir /s /q "%LOCALAPPDATA%\%%~D"
echo Saved logins deleted.
:done
echo Done. You can now delete the project folder.
pause
