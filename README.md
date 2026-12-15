# CSHC

ClaudeCal을 바탕으로 윈도우 PC와 안드로이드 폰용으로 새로 만든 일정 위젯이에요.
설치는 `설치 방법.txt`를 보세요.

## 구조
- `web/` 화면과 로직 전체 (PC와 폰이 같은 코드를 씀)
  - `core.js` 날짜 계산, 빠른 해석기(⚡), Claude 지시문, 알림 시각 계산
  - `google.js` 구글 캘린더·할 일(Tasks) 연결
  - `claude.js` Claude API 호출 (공식 SDK, `vendor/anthropic-sdk.js`)
  - `platform.js` PC용/폰용 차이 (로그인, 설정 저장)
  - `app.js`, `index.html`, `app.css` 화면
  - `manifest.webmanifest`, `sw.js` 폰 앱(PWA) 설치와 공유 받기
- `cshc.pyw` PC 창 (pywebview), 단축키, 윈도우 알림, 구글 로그인
- `install.bat`, `uninstall.bat` PC 설치/삭제
- `tests/core.test.mjs` 로직 시험 (`node --test tests/core.test.mjs`)

## 남긴 기능
한 줄 입력과 무료 빠른 해석(⚡), 어려운 문장은 Claude가 해석, 말로 일정 고치기·지우기(지울 때는 확인)·완료 표시·물어보기,
반복 일정, 알림, 목록·달력 보기, 구글 할 일 탭, 단축키(Ctrl+Shift+Space), 접으면 작은 달력 버튼, 윈도우 시작 시 자동 실행,
폰에서 공유하기로 넣기와 📋 붙여넣기, 직접 고치는 편집 창.

## 뺀 기능과 이유
- 되돌리기: 지우기 전에 한 번 묻는 것으로 대신했어요. 구글 캘린더에 기록이 남아 복구도 쉬워요.
- 주간 보기: 작은 창과 폰 화면에서는 목록과 달력이면 충분해요.
- 내 컴퓨터에만 저장하는 모드: PC와 폰이 같은 일정을 보려면 구글 캘린더 하나로 모으는 게 나아요.
- Claude Code 연동 엔진: 폰에서는 쓸 수 없어서 API 키 하나로 통일했어요.
- 원래 제작자의 GitHub 페이지와 구글 열쇠: 남의 열쇠는 쓰지 않고, 내 구글 클라우드와 내 GitHub 페이지를 써요.
