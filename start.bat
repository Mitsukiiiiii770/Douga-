@echo off
rem Keep this file ASCII only: cmd misreads Japanese text in UTF-8 batch files.
rem Japanese messages are in backend\setup\*.txt.
chcp 65001 >nul
title gifmaker
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" goto run

where uv >nul 2>nul
if errorlevel 1 goto no_uv
type backend\setup\first_run.txt
uv sync
if errorlevel 1 goto sync_failed

:run
".venv\Scripts\python.exe" -X utf8 -m backend.launch
if errorlevel 1 pause
exit /b

:no_uv
type backend\setup\no_uv.txt
pause
exit /b 1

:sync_failed
type backend\setup\sync_failed.txt
pause
exit /b 1
