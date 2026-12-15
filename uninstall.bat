@echo off
chcp 65001 >nul
echo CSHC을 지워요. 먼저 창의 ⚙ 설정 → [프로그램 끄기]로 꺼 두세요.
echo (구글 캘린더에 있는 일정은 그대로 남아요)
pause
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\CSHC.lnk" >nul 2>nul
del "%USERPROFILE%\Desktop\CSHC.lnk" >nul 2>nul
rmdir /s /q "%APPDATA%\CSHC" >nul 2>nul
echo 자동 시작, 바로가기, 저장된 설정(API 키·구글 로그인)을 지웠어요.
echo 이제 이 폴더를 통째로 지우면 끝나요.
pause
