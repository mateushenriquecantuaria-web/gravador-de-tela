@echo off
set S=%SystemRoot%\System32
title Baixando o Gravador de Tela - nao feche
cd /d "%~1" || exit /b 1
if exist motor-45.8.2.ok if exist GravadorDeTela.exe goto envio
echo [1 de 2] Baixando o programa (cerca de 160 MB)...
echo.
%S%\curl.exe -L --fail --retry 5 --retry-delay 3 -# -o motor.zip https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-win32-x64.zip
if errorlevel 1 exit /b 2
echo Conferindo o arquivo...
%S%\certutil.exe -hashfile motor.zip SHA256 >soma.txt
%S%\find.exe "995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3" soma.txt >nul
if errorlevel 1 (del motor.zip soma.txt & exit /b 3)
echo Extraindo...
%S%\tar.exe -xf motor.zip
if errorlevel 1 (del motor.zip & exit /b 4)
del motor.zip soma.txt
if exist GravadorDeTela.exe del GravadorDeTela.exe
ren electron.exe GravadorDeTela.exe
if not exist GravadorDeTela.exe exit /b 5
if exist resources\default_app.asar del resources\default_app.asar
echo ok>motor-45.8.2.ok
:envio
if exist envio-9.1.ok if exist resources\ffmpeg.exe exit /b 0
echo.
echo [2 de 2] Baixando o componente das lives (cerca de 120 MB)...
echo.
%S%\curl.exe -L --fail --retry 5 --retry-delay 3 -# -o envio.zip https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip
if errorlevel 1 exit /b 7
echo Conferindo o arquivo...
%S%\certutil.exe -hashfile envio.zip SHA256 >soma.txt
%S%\find.exe "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd" soma.txt >nul
if errorlevel 1 (del envio.zip soma.txt & exit /b 8)
echo Extraindo...
%S%\tar.exe -xf envio.zip ffmpeg-9.1-essentials_build/bin/ffmpeg.exe ffmpeg-9.1-essentials_build/LICENSE
if errorlevel 1 (del envio.zip & exit /b 9)
del envio.zip soma.txt
if not exist resources mkdir resources
move /y ffmpeg-9.1-essentials_build\bin\ffmpeg.exe resources\ffmpeg.exe >nul
move /y ffmpeg-9.1-essentials_build\LICENSE resources\LICENSE-ffmpeg.txt >nul
rmdir /s /q ffmpeg-9.1-essentials_build
if not exist resources\ffmpeg.exe exit /b 10
echo ok>envio-9.1.ok
exit /b 0
