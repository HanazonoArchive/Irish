@echo off
rem Spike 1: hold the Roblox lock and count clients. Close all Roblox clients first.
call "%~dp0rcargo.cmd" run -p multi-instance -- hold
pause
