@echo off
REM Build stealth.node against the Electron 28 Node-API headers.
REM Usage: build_stealth.bat
setlocal
set "ROOT=%~dp0..\.."
set "CMAKEDIR=C:\Program Files\CMake\bin"
if exist "%CMAKEDIR%\cmake.exe" set "PATH=%PATH%;%CMAKEDIR%"
set "ELECTRON_HDR=%USERPROFILE%\.cmake-js\electron-x64\v28.0.0"

cd /d "%~dp0"

cmake -G "Visual Studio 18 2026" -A x64 ^
  -DCMAKE_JS_RUNTIME=electron ^
  -DCMAKE_JS_RUNTIME_VERSION=28.0.0 ^
  -DCMAKE_MODULE_PATH="%ROOT%\native;%ROOT%\node_modules\cmake-js\lib\cmake" ^
  -DCMAKE_JS_INC="%ELECTRON_HDR%\include\node" ^
  -DCMAKE_JS_LIB="%ELECTRON_HDR%\x64\node.lib" ^
  -DCMAKE_BUILD_TYPE=Release ^
  -B build
if errorlevel 1 exit /b 1

cmake --build build --config Release
if errorlevel 1 exit /b 1

copy /Y "build\Release\stealth.node" "%ROOT%\resources\native\stealth.node" >nul
echo Built %ROOT%\resources\native\stealth.node

endlocal
