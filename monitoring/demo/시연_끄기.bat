@echo off
chcp 65001 >nul
rem 더블클릭용. down.sh로 시연 컨테이너와 망을 전부 지운다.
set "BASH=%ProgramFiles%\Git\bin\bash.exe"
if not exist "%BASH%" (echo Git Bash가 없다: %BASH% & pause & exit /b 1)
"%BASH%" "%~dp0down.sh"
if errorlevel 1 (echo 덜 지워진 것이 있다. 위 목록을 본다.) else (echo 시연 스택을 모두 껐다.)
pause
