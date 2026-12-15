@echo off
chcp 65001 >nul
set "DIR=%~dp0"
cd /d "%DIR%"

where python >nul 2>nul
if errorlevel 1 (
  echo [!] Python이 없어요. python.org 에서 설치할 때 "Add python.exe to PATH" 를 꼭 체크해 주세요.
  pause
  exit /b 1
)

echo 필요한 부품을 설치하는 중이에요... (1~2분)
python -m pip install --upgrade -q -r "%DIR%requirements.txt"
if errorlevel 1 (
  echo [!] 부품 설치에 실패했어요. 인터넷 연결을 확인하고 다시 실행해 주세요.
  pause
  exit /b 1
)

echo 윈도우를 켤 때 자동으로 시작하게 등록하는 중이에요...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup')+'\CSHC.lnk'); $s.TargetPath=(Get-Command pythonw).Source; $s.Arguments='\"%DIR%cshc.pyw\" --mini'; $s.WorkingDirectory='%DIR%'; $s.IconLocation='%DIR%web\icons\app.ico'; $s.Save()"

echo 바탕화면 바로가기를 만드는 중이에요...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\CSHC.lnk'); $s.TargetPath=(Get-Command pythonw).Source; $s.Arguments='\"%DIR%cshc.pyw\"'; $s.WorkingDirectory='%DIR%'; $s.IconLocation='%DIR%web\icons\app.ico'; $s.Save()"

echo 실행합니다. 화면 오른쪽 아래에 창이 떠요. (접기/펼치기: Ctrl+Shift+Space)
start "" pythonw "%DIR%cshc.pyw"
timeout /t 3 >nul
