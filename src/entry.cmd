@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0.." || exit /b 2
set "PT_NODE="
for %%N in (node.exe) do set "PT_NODE=%%~$PATH:N"
if not defined PT_NODE set "PT_NODE=%ProgramFiles%\nodejs\node.exe"
if not exist "%PT_NODE%" (
  echo 需要 PATH 或 Program Files 下的 Node.js 22.15 或更高版本。Node.js 22.15+ on PATH or in Program Files is required.
  set "RESULT=2"
  goto done
)
set "NODE_OPTIONS="
set "NODE_PATH="
set "NODE_USE_ENV_PROXY=0"
if /i "%~1"=="test" goto test
if /i "%~1"=="browser" goto browser
"%PT_NODE%" src\runner.mjs %*
set "RESULT=%ERRORLEVEL%"
goto done
:test
set "RESULT=0"
"%PT_NODE%" --test --test-reporter=spec tests\core.test.mjs tests\settings.test.mjs tests\telemetry.test.mjs tests\sidebar.test.mjs tests\model-cache.test.mjs tests\overview.test.mjs tests\price-feed.test.mjs tests\cost.test.mjs
if errorlevel 1 set "RESULT=1"
"%PT_NODE%" src\runner.mjs inspect
if errorlevel 1 set "RESULT=1"
goto done
:browser
"%PT_NODE%" tests\browser.mjs
set "RESULT=%ERRORLEVEL%"
:done
popd
if not defined PT_NO_PAUSE pause
exit /b %RESULT%
