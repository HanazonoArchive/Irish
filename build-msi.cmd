@echo off
rem Builds a Windows .msi installer for Irish into dist\.
setlocal
call "%~dp0tools\env.cmd" || goto :fail
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\build-msi.ps1" %* || goto :fail
exit /b 0
:fail
echo.
echo Installer build failed. Copy the text above and send it over.
exit /b 1
