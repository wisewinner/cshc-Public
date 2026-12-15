"""CSHC (PC) — web/ 화면을 창으로 띄우고, 구글 로그인·윈도우 알림·단축키·작은 달력 버튼만 맡는다.

실행: pythonw cshc.pyw          (창으로 시작)
      pythonw cshc.pyw --mini   (오른쪽 아래 작은 달력 버튼으로 시작 — 윈도우 켤 때)
"""
import glob
import json
import os
import shutil
import socket
import sys
import tempfile
import threading
import time
import traceback
import webbrowser

APP = "CSHC"
ROOT = os.path.dirname(os.path.abspath(__file__))
WEB_INDEX = os.path.join(ROOT, "web", "index.html")
ICON_PNG = os.path.join(ROOT, "web", "icons", "icon-256.png")
ICON_ICO = os.path.join(ROOT, "web", "icons", "app.ico")  # 윈도우 창 아이콘은 .ico만 받는다
DATA = os.path.join(os.environ.get("APPDATA") or os.path.expanduser("~"), APP)
SETTINGS = os.path.join(DATA, "settings.json")
TOKEN = os.path.join(DATA, "google_token.json")
CLIENT = os.path.join(DATA, "client_secret.json")
ERROR_LOG = os.path.join(tempfile.gettempdir(), "CSHC_오류.txt")
SCOPES = ["https://www.googleapis.com/auth/calendar.events", "https://www.googleapis.com/auth/tasks"]
SINGLE_PORT = 47815      # 이미 켜져 있는지 확인하는 신호용
HTTP_PORT = 47816        # 화면 파일을 내주는 주소 (127.0.0.1에서만)
SIZE = (430, 680)
MINI = 64
IS_WIN = sys.platform.startswith("win")

os.makedirs(DATA, exist_ok=True)


def log_error(where):
    with open(ERROR_LOG, "a", encoding="utf-8") as f:
        f.write(f"\n[{time.strftime('%Y-%m-%d %H:%M:%S')}] {where}\n{traceback.format_exc()}")


def message_box(text):
    if IS_WIN:
        import ctypes
        ctypes.windll.user32.MessageBoxW(None, text, "CSHC", 0x40)
    else:
        print(text)


# ---------------- 화면 크기 ----------------
def work_area():
    """작업 표시줄을 뺀 화면 영역 (논리 픽셀: pywebview 좌표와 같은 단위)"""
    if not IS_WIN:
        return 0, 0, 1280, 800
    import ctypes
    from ctypes import wintypes
    r = wintypes.RECT()
    ctypes.windll.user32.SystemParametersInfoW(0x30, 0, ctypes.byref(r), 0)  # SPI_GETWORKAREA
    try:
        scale = ctypes.windll.user32.GetDpiForSystem() / 96.0
    except Exception:
        scale = 1.0
    return int(r.left / scale), int(r.top / scale), int(r.right / scale), int(r.bottom / scale)


# ---------------- 구글 ----------------
def find_client_secret():
    """구글 클라우드에서 받은 데스크톱 앱 열쇠 파일을 찾아 %APPDATA%\\CSHC로 옮겨 둔다"""
    if os.path.exists(CLIENT):
        return CLIENT
    cands = glob.glob(os.path.join(ROOT, "client_secret*.json"))
    home = os.path.expanduser("~")
    for d in (os.path.join(home, "Downloads"), os.path.join(home, "다운로드")):
        cands += glob.glob(os.path.join(d, "client_secret*.json"))
    good = []
    for p in cands:
        try:
            with open(p, encoding="utf-8") as f:
                if "installed" in json.load(f):   # '데스크톱 앱' 유형만
                    good.append(p)
        except Exception:
            pass
    if not good:
        return None
    newest = max(good, key=os.path.getmtime)
    shutil.copyfile(newest, CLIENT)
    return CLIENT


def load_creds():
    from google.oauth2.credentials import Credentials
    if not os.path.exists(TOKEN):
        return None
    try:
        return Credentials.from_authorized_user_file(TOKEN, SCOPES)
    except Exception:
        return None


def save_creds(creds):
    with open(TOKEN, "w", encoding="utf-8") as f:
        f.write(creds.to_json())


# ---------------- 화면에서 부르는 기능 ----------------
class Api:
    def __init__(self, start_mini):
        self._start_mini = start_mini
        self._lock = threading.Lock()
        self.window = None
        self.mini = False

    # 설정 (Claude 키, 모델, 기본 알림)
    def get_settings(self):
        try:
            with open(SETTINGS, encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return {}

    def save_settings(self, data):
        tmp = SETTINGS + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
        os.replace(tmp, SETTINGS)
        return True

    def start_mini(self):
        return self._start_mini

    # 구글
    def google_status(self):
        return {"hasClient": bool(find_client_secret()), "loggedIn": os.path.exists(TOKEN)}

    def google_token(self, force=False):
        with self._lock:
            from google.auth.transport.requests import Request
            from google.auth.exceptions import RefreshError
            creds = load_creds()
            if not creds:
                return {"error": "need_login"}
            if force or not creds.valid:
                if not creds.refresh_token:
                    return {"error": "need_login"}
                try:
                    creds.refresh(Request())
                except RefreshError:
                    return {"error": "need_login"}
                save_creds(creds)
            return {"token": creds.token}

    def google_login(self):
        path = find_client_secret()
        if not path:
            return {"error": "구글 열쇠 파일(client_secret_….json)을 못 찾았어요. 다운로드 폴더나 이 프로그램 폴더에 두고 다시 눌러 주세요."}
        try:
            from google_auth_oauthlib.flow import InstalledAppFlow
            flow = InstalledAppFlow.from_client_secrets_file(path, SCOPES)
            creds = flow.run_local_server(
                port=0, open_browser=True, prompt="consent", timeout_seconds=300,
                success_message="CSHC에 구글 캘린더를 연결했어요. 이 창은 닫아도 돼요.")
            save_creds(creds)
            return {"ok": True}
        except Exception as e:
            log_error("google_login")
            return {"error": f"구글 로그인을 마치지 못했어요: {e}"[:200]}

    def google_logout(self):
        if os.path.exists(TOKEN):
            os.remove(TOKEN)
        return True

    # 윈도우 알림
    def toast(self, title, body):
        try:
            from winotify import Notification
            Notification(app_id="CSHC", title=title, msg=body, icon=ICON_PNG, duration="long").show()
        except Exception:
            log_error("toast")
        return True

    # 작은 달력 버튼 ↔ 창
    def set_mini(self, on):
        w = self.window
        if not w:
            return False
        left, top, right, bottom = work_area()
        self.mini = bool(on)
        if on:
            w.resize(MINI, MINI)
            w.move(right - MINI - 16, bottom - MINI - 16)
        else:
            w.resize(*SIZE)
            w.move(right - SIZE[0] - 12, bottom - SIZE[1] - 12)
            w.show()
        return True

    def quit(self):
        if self.window:
            self.window.destroy()
        return True

    def open_url(self, url):
        if isinstance(url, str) and url.startswith("https://"):
            webbrowser.open(url)
        return True


# ---------------- 단축키 (Ctrl+Shift+Space) ----------------
def hotkey_loop(api):
    import ctypes
    from ctypes import wintypes
    user32 = ctypes.windll.user32
    MOD_CONTROL, MOD_SHIFT, MOD_NOREPEAT, VK_SPACE, WM_HOTKEY = 0x2, 0x4, 0x4000, 0x20, 0x0312
    if not user32.RegisterHotKey(None, 1, MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT, VK_SPACE):
        return  # 다른 프로그램이 쓰는 중이면 단축키 없이
    msg = wintypes.MSG()
    while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) != 0:
        if msg.message == WM_HOTKEY and api.window:
            try:
                api.window.evaluate_js("window.hanjul && window.hanjul.toggle()")
            except Exception:
                log_error("hotkey")


# ---------------- 한 번만 켜지게 ----------------
def already_running():
    """이미 켜져 있으면 그 창을 펼치라고 알리고 True"""
    try:
        with socket.create_connection(("127.0.0.1", SINGLE_PORT), timeout=1) as s:
            s.sendall(b"show")
        return True
    except OSError:
        return False


def listen_single(api):
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.bind(("127.0.0.1", SINGLE_PORT))
    srv.listen(2)
    while True:
        conn, _ = srv.accept()
        with conn:
            if conn.recv(16) == b"show" and api.window:
                try:
                    api.window.evaluate_js("window.hanjul && window.hanjul.expand()")
                except Exception:
                    log_error("single")


def port_free(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind(("127.0.0.1", port))
            return True
        except OSError:
            return False


def main():
    start_mini = "--mini" in sys.argv
    if already_running():
        return
    try:
        import webview
    except ImportError:
        message_box("필요한 부품이 없어요. 이 폴더의 install.bat을 먼저 실행해 주세요.")
        return
    api = Api(start_mini)
    threading.Thread(target=listen_single, args=(api,), daemon=True).start()
    left, top, right, bottom = work_area()
    w, h = (MINI, MINI) if start_mini else SIZE
    window = webview.create_window(
        "CSHC", WEB_INDEX, js_api=api, width=w, height=h,
        x=right - w - 16, y=bottom - h - 16, frameless=True, easy_drag=False, on_top=True,
        resizable=False, background_color="#2554C8", text_select=True, min_size=(MINI, MINI),
        http_port=HTTP_PORT if port_free(HTTP_PORT) else None,
    )
    api.window = window
    api.mini = start_mini
    if IS_WIN:
        threading.Thread(target=hotkey_loop, args=(api,), daemon=True).start()
    webview.start(private_mode=False, storage_path=os.path.join(DATA, "webview"), icon=ICON_ICO if IS_WIN else ICON_PNG)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        log_error("main")
        message_box(f"CSHC을 켜지 못했어요. 오류 내용: {ERROR_LOG}")
