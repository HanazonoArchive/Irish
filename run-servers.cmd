@echo off
rem Lists public servers. Usage: run-servers.cmd 606849621
set "PLACE=%~1"
if "%PLACE%"=="" set /p "PLACE=Place ID: "
call "%~dp0rcargo.cmd" run -p multi-instance -- servers %PLACE%
pause
