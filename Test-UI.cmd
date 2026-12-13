@echo off
if /i "%~1"=="legacy" goto legacy
if "%~1"=="" "%~dp0Test.cmd"
"%~dp0Test.cmd" ui %*
exit /b %ERRORLEVEL%
:legacy
call "%~dp0src\entry.cmd" browser
exit /b %ERRORLEVEL%
