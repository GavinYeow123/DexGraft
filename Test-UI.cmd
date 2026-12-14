@echo off
if /i "%~1"=="legacy" goto legacy
if "%~1"=="" goto default
call "%~dp0Test.cmd" ui %*
exit /b %ERRORLEVEL%
:default
call "%~dp0Test.cmd"
exit /b %ERRORLEVEL%
:legacy
call "%~dp0src\entry.cmd" browser
exit /b %ERRORLEVEL%
