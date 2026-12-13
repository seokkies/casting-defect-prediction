@echo off
chcp 65001 >nul
rem 더블클릭용. 날짜를 물어 up.sh를 돌리고 대시보드를 연다.
set "BASH=%ProgramFiles%\Git\bin\bash.exe"
if not exist "%BASH%" (echo Git Bash가 없다: %BASH% & pause & exit /b 1)
echo 고를 수 있는 날짜: 2021-08-04 ~ 2021-10-11
set "DAY="
set /p "DAY=날짜(YYYY-MM-DD, 그냥 Enter면 2021-09-28): "
if "%DAY%"=="" set "DAY=2021-09-28"
set "SPEED="
set /p "SPEED=배속(그냥 Enter면 600): "
if "%SPEED%"=="" set "SPEED=600"
"%BASH%" "%~dp0up.sh" "%DAY%" "%SPEED%"
if errorlevel 1 (echo. & echo 실패했다. 위 메시지를 본다. & pause & exit /b 1)
start "" "http://127.0.0.1:3900/d/casting-live/?orgId=1&from=now-15m&to=now&refresh=5s"
echo. & echo 끌 때는 시연_끄기.bat 을 더블클릭한다.
pause
