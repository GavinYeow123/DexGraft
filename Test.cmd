@echo off
setlocal
if /i "%~1"=="legacy" goto legacy
chcp 65001 >nul
set "PT_NODE="
for %%N in (node.exe) do set "PT_NODE=%%~$PATH:N"
if not defined PT_NODE set "PT_NODE=%ProgramFiles%\nodejs\node.exe"
if not exist "%PT_NODE%" (
  echo Node.js 22.15+ on PATH or in Program Files is required. See README.md.
  exit /b 2
)
set "NODE_OPTIONS="
set "NODE_PATH="
set "NODE_USE_ENV_PROXY=0"
"%PT_NODE%" "%~dp0tests\run.mjs" %*
set "RESULT=%ERRORLEVEL%"
if "%~1"=="" if not defined PT_NO_PAUSE pause
exit /b %RESULT%
:legacy
call "%~dp0src\entry.cmd" test
exit /b %ERRORLEVEL%
