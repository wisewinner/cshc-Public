// CSHC — 화면
import * as C from "./core.js";
import { GoogleStore, DemoStore } from "./google.js";
import { askClaude, testKey, MODELS, DEFAULT_MODEL } from "./claude.js";
import { makePlatform, DEMO } from "./platform.js";

const VERSION = "1.0.0";
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = () => C.nowSeoul().date;

let P, store, S;
const st = {
  view: "list", month: null, selDay: null, query: null,
  near: [], monthEvents: [], tasks: [], loggedOut: false,
  history: [], histPos: -1, notified: new Set(), busy: false,
};

// ---------- 상태 줄 ----------
let statusTimer;
function status(msg, kind = "", ms) {
  const el = $("#status");
  clearTimeout(statusTimer);
  el.textContent = msg || "";
  el.className = kind;
  if (msg && kind !== "busy") statusTimer = setTimeout(() => { el.textContent = ""; el.className = ""; }, ms || (kind === "err" || kind === "warn" ? 8000 : 4000));
}

function handleErr(e) {
  if (e && e.needLogin) { st.loggedOut = true; showLoginBanner(); status(e.message, "warn"); return; }
  console.error(e);
  status((e && e.message) || String(e), "err");
}

// ---------- 불러오기 ----------
async function refresh() {
  if (!store) return;
  try {
    const t = today();
    st.near = await store.listRange(C.addDays(t, -7), C.addDays(t, 75));
    if (st.view === "month") await loadMonth();
    if (st.view === "tasks") st.tasks = await store.listTasks();
    st.loggedOut = false;
    $("#banner").hidden = true;
    render();
    updateMini();
  } catch (e) { handleErr(e); render(); }
}

function monthRange() {
  const first = st.month + "-01";
  const start = C.addDays(first, -C.weekday(first));
  return { first, start, end: C.addDays(start, 41) };
}
async function loadMonth() {
  const { start, end } = monthRange();
  st.monthEvents = await store.listRange(start, end);
}

function showLoginBanner() {
  const b = $("#banner");
  b.hidden = false;
  P.googleStatus().then((g) => {
    if (P.kind === "web" && !g.hasClient) {
      b.innerHTML = `구글 연결 준비가 아직 안 됐어요. ⚙ 설정에 구글 클라이언트 ID를 넣어 주세요.<br><button id="bnSet">설정 열기</button>`;
      $("#bnSet").onclick = openSettings;
    } else {
      b.innerHTML = `구글 캘린더에 연결하면 일정이 PC와 폰에 같이 보여요.<br><button id="bnLogin">구글로 로그인</button>`;
      $("#bnLogin").onclick = doLogin;
    }
  });
}
async function doLogin() {
  try {
    status("브라우저에서 구글 로그인을 마쳐 주세요…", "busy");
    await P.login();
    status("구글에 연결했어요.", "ok");
    await refresh();
  } catch (e) { handleErr(e); }
}

// ---------- 그리기 ----------
function render() {
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.view === st.view));
  $("#input").placeholder = st.view === "tasks" ? "할 일 적고 Enter (날짜 있으면 일정으로)" : "예: 내일 3시 치과";
  if (st.view === "list") renderList();
  else if (st.view === "month") renderMonth();
  else renderTasks();
}

function evRow(ev, t, nowT) {
  const past = ev.date < t || (ev.date === t && ev.time && (ev.endTime || ev.time) < nowT);
  const tm = ev.time ? ev.time : "종일";
  const meta = [];
  if (ev.endDate && ev.endDate !== ev.date) meta.push("~ " + C.dlabel(ev.endDate));
  if (ev.location) meta.push("📍 " + ev.location);
  if (ev.recurring) meta.push("↻ 반복");
  return `<div class="ev${ev.done ? " done" : ""}${past ? " past" : ""}" data-id="${esc(ev.id)}">
    <input type="checkbox" class="chk" ${ev.done ? "checked" : ""} title="완료 표시">
    <span class="tm">${tm}</span>
    <div class="body"><div class="ttl">${esc(ev.title)}</div>${meta.length ? `<div class="meta">${esc(meta.join(" · "))}</div>` : ""}</div>
  </div>`;
}

function groupByDay(events, from, to) {
  const days = new Map();
  for (const ev of events) {
    let d = ev.date < from ? from : ev.date; // 이미 시작한 며칠짜리 일정은 첫 칸에
    if (d > to || (ev.endDate || ev.date) < from) continue;
    if (!days.has(d)) days.set(d, []);
    days.get(d).push(ev);
  }
  return [...days.entries()].sort(([a], [b]) => a.localeCompare(b));
}

function renderList() {
  const t = today(), nowT = C.nowSeoul().time;
  let html = "", from = t, to = C.addDays(t, 75), src = st.near;
  if (st.query) {
    ({ from, to } = st.query);
    html += `<div class="qhead">${C.dlabel(from)}${to !== from ? " ~ " + C.dlabel(to) : ""} 일정 <button class="chip" id="qClose">닫기 ✕</button></div>`;
    src = st.queryEvents || [];
  }
  const groups = groupByDay(src, from, to);
  if (!groups.length) html += `<div class="empty">${st.loggedOut ? "" : st.query ? "그 기간엔 일정이 없어요." : "앞으로 일정이 없어요.<br>아래에 \"내일 3시 치과\"처럼 적어 보세요."}</div>`;
  for (const [d, evs] of groups) {
    const rel = C.relLabel(d, t);
    html += `<section class="day${d === t ? " today" : ""}"><h3>${C.dlabel(d)}${rel ? ` <span class="rel">${rel}</span>` : ""}</h3>
      ${evs.map((ev) => evRow(ev, t, nowT)).join("")}</section>`;
  }
  $("#main").innerHTML = html;
  if (st.query) $("#qClose").onclick = () => { st.query = null; render(); };
  bindEvRows(src);
}

function bindEvRows(src) {
  $("#main").querySelectorAll(".ev").forEach((row) => {
    const ev = src.find((e) => e.id === row.dataset.id);
    if (!ev) return;
    row.querySelector(".chk").addEventListener("click", (e) => { e.stopPropagation(); toggleDone(ev, e.target.checked); });
    row.addEventListener("click", () => openEditor(ev));
    row.addEventListener("contextmenu", (e) => { e.preventDefault(); openEditor(ev); });
  });
}

function renderMonth() {
  const t = today();
  if (!st.month) st.month = t.slice(0, 7);
  const { first, start } = monthRange();
  const [y, m] = st.month.split("-").map(Number);
  let html = `<div class="mhead"><button id="mPrev" title="←">‹</button><span>${y}년 ${m}월</span><button id="mNext" title="→">›</button>
    <button class="chip" id="mToday">오늘</button></div><div class="grid">`;
  html += [..."월화수목금토일"].map((d) => `<div class="wd">${d}</div>`).join("");
  const byDay = new Map();
  for (const ev of st.monthEvents) {
    for (let d = ev.date; d <= (ev.endDate || ev.date); d = C.addDays(d, 1)) {
      if (!byDay.has(d)) byDay.set(d, []);
      byDay.get(d).push(ev);
      if (C.daysBetween(ev.date, d) > 40) break;
    }
  }
  for (let i = 0; i < 42; i++) {
    const d = C.addDays(start, i);
    const evs = byDay.get(d) || [];
    const cls = ["cell", d.slice(0, 7) !== st.month && "other", d === t && "today", d === st.selDay && "sel",
      C.weekday(d) === 5 && "sat", C.weekday(d) === 6 && "sun"].filter(Boolean).join(" ");
    html += `<div class="${cls}" data-d="${d}"><div class="n">${+d.slice(8)}</div>
      ${evs.slice(0, 3).map((e) => `<div class="it${e.done ? " done" : ""}">${e.time ? e.time.replace(/^0/, "") + " " : ""}${esc(e.title)}</div>`).join("")}
      ${evs.length > 3 ? `<div class="more">+${evs.length - 3}</div>` : ""}</div>`;
  }
  html += `</div>`;
  if (st.selDay) {
    const evs = byDay.get(st.selDay) || [];
    html += `<section class="day"><h3>${C.dlabel(st.selDay)} <button class="chip" id="mAdd">＋ 이 날 새 일정</button></h3>
      ${evs.length ? evs.map((ev) => evRow(ev, t, C.nowSeoul().time)).join("") : `<div class="hint">일정이 없어요.</div>`}</section>`;
  }
  $("#main").innerHTML = html;
  $("#mPrev").onclick = () => moveMonth(-1);
  $("#mNext").onclick = () => moveMonth(1);
  $("#mToday").onclick = () => { st.month = t.slice(0, 7); st.selDay = t; loadMonth().then(render).catch(handleErr); };
  $("#main").querySelectorAll(".cell").forEach((c) => c.addEventListener("click", () => { st.selDay = c.dataset.d; render(); }));
  if (st.selDay) $("#mAdd").onclick = () => openEditor(null, st.selDay);
  bindEvRows(st.monthEvents);
  void first;
}
function moveMonth(n) {
  let [y, m] = st.month.split("-").map(Number);
  m += n;
  if (m < 1) { m = 12; y--; } else if (m > 12) { m = 1; y++; }
  st.month = `${y}-${String(m).padStart(2, "0")}`;
  st.selDay = null;
  loadMonth().then(render).catch(handleErr);
}

function renderTasks() {
  const tasks = st.tasks;
  let html = tasks.length ? "" : `<div class="empty">${st.loggedOut ? "" : "할 일이 없어요.<br>아래에 적고 Enter."}</div>`;
  html += tasks.map((tk) => `<div class="task${tk.done ? " done" : ""}" data-id="${esc(tk.id)}">
    <input type="checkbox" class="chk" ${tk.done ? "checked" : ""}><span class="ttl">${esc(tk.title)}</span>
    <button class="x" title="지우기">✕</button></div>`).join("");
  html += `<div class="hint">구글 할 일 목록과 같아서 폰의 구글 캘린더·Tasks 앱에도 보여요.</div>`;
  $("#main").innerHTML = html;
  $("#main").querySelectorAll(".task").forEach((row) => {
    const tk = tasks.find((x) => x.id === row.dataset.id);
    row.querySelector(".chk").onclick = (e) => taskAct(() => store.setTaskDone(tk.id, e.target.checked));
    row.querySelector(".ttl").onclick = () => openTaskEditor(tk);
    row.querySelector(".x").onclick = async () => {
      if (await confirmBox(`"${tk.title}" 할 일을 지울까요?`)) taskAct(() => store.removeTask(tk.id), "지웠어요.");
    };
  });
}
async function taskAct(fn, msg) {
  try {
    await fn();
    st.tasks = await store.listTasks();
    render();
    if (msg) status(msg, "ok");
  } catch (e) { handleErr(e); }
}

// ---------- 일정 바꾸기 ----------
async function toggleDone(ev, done) {
  try {
    await store.setDone(ev, done);
    status(done ? `"${ev.title}" 완료로 표시했어요.` : "완료 표시를 풀었어요.", "ok");
    await refresh();
  } catch (e) { handleErr(e); refresh(); }
}

function remindOptions(sel) {
  const opts = [["", `기본 (${S.remind < 0 ? "없음" : S.remind + "분 전"})`], ["-1", "알림 없음"], ["0", "시작할 때"], ["5", "5분 전"],
    ["10", "10분 전"], ["15", "15분 전"], ["30", "30분 전"], ["60", "1시간 전"], ["120", "2시간 전"], ["1440", "하루 전"]];
  const cur = sel == null ? "" : String(sel);
  if (!opts.some(([v]) => v === cur)) opts.push([cur, `${cur}분 전`]);
  return opts.map(([v, l]) => `<option value="${v}" ${v === cur ? "selected" : ""}>${l}</option>`).join("");
}

function openEditor(ev, date) {
  const isNew = !ev;
  const e = ev || { title: "", date: date || today(), time: null, endDate: null, endTime: null, location: "", note: "", remind: null, recurring: false };
  const dlg = $("#dlg");
  dlg.innerHTML = `<form class="dl" method="dialog">
    <h2>${isNew ? "새 일정" : "일정"}</h2>
    <label>이름</label><input type="text" name="title" value="${esc(e.title)}" required>
    <div class="row"><div><label>날짜</label><input type="date" name="date" value="${e.date}"></div>
      <div><label>끝 날짜</label><input type="date" name="endDate" value="${e.endDate || e.date}"></div></div>
    <label class="check"><input type="checkbox" name="allDay" ${e.time ? "" : "checked"}> 종일</label>
    <div class="row times"><div><label>시작</label><input type="time" name="time" value="${e.time || "15:00"}"></div>
      <div><label>끝</label><input type="time" name="endTime" value="${e.endTime || ""}"></div></div>
    <label>장소</label><input type="text" name="location" value="${esc(e.location)}">
    <label>메모</label><textarea name="note">${esc(e.note)}</textarea>
    <label>알림</label><select name="remind">${remindOptions(e.remind)}</select>
    ${isNew ? `<label>반복</label><select name="repeat"><option value="">반복 안 함</option><option value="daily">매일</option>
      <option value="weekly">매주 (같은 요일)</option><option value="monthly">매달 (같은 날)</option><option value="yearly">매년</option></select>
      <div class="note">요일 여러 개나 끝나는 날은 아래 입력칸에 "매주 화목 3시 수업 2월까지"처럼 적으면 돼요.</div>` : ""}
    ${e.recurring ? `<div class="rr">↻ 반복 일정이에요. 저장하거나 지울 때 범위를 골라 주세요.
      <label class="check"><input type="radio" name="scope" value="one" checked> 이 날만</label>
      <label class="check"><input type="radio" name="scope" value="all"> 반복 전체</label></div>` : ""}
    <div class="acts">
      ${isNew ? "" : `<button type="button" class="btn danger" id="eDel">삭제</button>`}
      ${!isNew && e.link ? `<button type="button" class="btn plain" id="eOpen">구글에서 열기</button>` : ""}
      <span class="sp"></span>
      <button type="button" class="btn plain" id="eClose">닫기</button>
      <button type="submit" class="btn" id="eSave">저장</button>
    </div></form>`;
  const f = $("form", dlg);
  const syncAllDay = () => { $(".times", f).hidden = f.allDay.checked; };
  f.allDay.onchange = syncAllDay; syncAllDay();
  f.date.onchange = () => { if (!f.endDate.value || f.endDate.value < f.date.value) f.endDate.value = f.date.value; };
  $("#eClose", f).onclick = () => dlg.close();
  if ($("#eOpen", f)) $("#eOpen", f).onclick = () => P.openUrl(e.link);
  if ($("#eDel", f)) $("#eDel", f).onclick = async () => {
    const scope = f.scope && f.scope.value === "all" ? "all" : "one";
    dlg.close();
    await deleteEvent(e, scope);
  };
  f.onsubmit = async (evt) => {
    evt.preventDefault();
    const allDay = f.allDay.checked;
    const remind = f.remind.value === "" ? null : Number(f.remind.value);
    const spec = {
      title: f.title.value, date: f.date.value, endDate: f.endDate.value || null,
      time: allDay ? null : f.time.value || null, endTime: allDay ? null : f.endTime.value || null,
      location: f.location.value, note: f.note.value, remind,
    };
    try {
      if (isNew) {
        spec.rrule = C.simpleRrule(f.repeat.value, spec.date);
        const made = await store.add(spec);
        status(`${C.describe(made)} 넣었어요.`, "ok");
      } else {
        const scope = f.scope && f.scope.value === "all" ? "all" : "one";
        const changes = { ...spec, allDay };
        if (spec.endDate === spec.date && !allDay && !spec.endTime) delete changes.endDate;
        // 지운 칸(장소·메모)은 빈 값으로 저장되게
        const merged = { ...e, location: spec.location, note: spec.note };
        await store.update(merged, changes, scope);
        status("저장했어요.", "ok");
      }
      dlg.close();
      await refresh();
    } catch (err) { handleErr(err); }
  };
  dlg.showModal();
  if (isNew) f.title.focus();
}

async function deleteEvent(ev, scope) {
  const what = scope === "all" ? `반복 일정 "${ev.title}" 전체를` : `"${C.describe(ev)}" 일정을`;
  if (!(await confirmBox(`${what} 지울까요?`, "지우기"))) return false;
  try {
    await store.remove(ev, scope);
    status("지웠어요.", "ok");
    await refresh();
    return true;
  } catch (e) { handleErr(e); return false; }
}

function openTaskEditor(tk) {
  const dlg = $("#dlg");
  dlg.innerHTML = `<form class="dl" method="dialog"><h2>할 일</h2>
    <label>이름</label><input type="text" name="title" value="${esc(tk.title)}" required>
    <label>메모</label><textarea name="notes">${esc(tk.notes)}</textarea>
    <div class="acts"><button type="button" class="btn danger" id="tDel">삭제</button><span class="sp"></span>
      <button type="button" class="btn plain" id="tClose">닫기</button><button type="submit" class="btn">저장</button></div></form>`;
  const f = $("form", dlg);
  $("#tClose", f).onclick = () => dlg.close();
  $("#tDel", f).onclick = async () => {
    dlg.close();
    if (await confirmBox(`"${tk.title}" 할 일을 지울까요?`)) taskAct(() => store.removeTask(tk.id), "지웠어요.");
  };
  f.onsubmit = (e) => { e.preventDefault(); dlg.close(); taskAct(() => store.editTask(tk.id, f.title.value.trim() || tk.title, f.notes.value), "저장했어요."); };
  dlg.showModal();
}

function confirmBox(msg, yes = "확인") {
  return new Promise((resolve) => {
    const dlg = $("#dlg");
    dlg.innerHTML = `<form class="dl" method="dialog"><p>${esc(msg)}</p><div class="acts"><span class="sp"></span>
      <button value="no" class="btn plain">아니요</button><button value="yes" class="btn danger">${esc(yes)}</button></div></form>`;
    dlg.onclose = () => { dlg.onclose = null; resolve(dlg.returnValue === "yes"); };
    dlg.returnValue = "";
    dlg.showModal();
  });
}

// ---------- 한 줄 입력 ----------
async function submit(text) {
  text = text.trim();
  if (!text || st.busy) return;
  st.history = [text, ...st.history.filter((h) => h !== text)].slice(0, 30);
  st.histPos = -1;
  st.busy = true;
  $("#btnSend").disabled = true;
  try {
    const t = today();
    if (st.view === "tasks" && !C.quickParse(text, t) && !/\d|오늘|내일|모레|요일|다음주|이번주/.test(text)) {
      await store.addTask(text.replace(/^할\s*일\s*[:：]?\s*/, ""));
      $("#input").value = "";
      await taskAct(async () => {}, "할 일에 넣었어요.");
      return;
    }
    const quick = C.quickParse(text, t);
    if (quick) {
      const made = await store.add(quick);
      $("#input").value = "";
      status(`⚡ ${C.describe(made)} 넣었어요.`, "ok");
      await refresh();
      return;
    }
    status("Claude가 읽는 중…", "busy");
    const now = C.nowSeoul();
    const pool = st.near.filter((e) => e.date >= C.addDays(t, -7));
    const { list, map } = C.briefEvents(pool);
    const data = await askClaude({ apiKey: S.apiKey, model: S.model, text, brief: list, now });
    const { plan, problems, reply } = C.planFromClaude(data, map);
    const done = await runPlan(plan);
    $("#input").value = "";
    const msg = [reply || done.join(" "), ...problems].filter(Boolean).join(" ");
    status(msg || "할 게 없었어요.", problems.length ? "warn" : plan.length ? "ok" : "", 9000);
    await refresh();
  } catch (e) { handleErr(e); }
  finally { st.busy = false; $("#btnSend").disabled = false; autoGrow(); }
}

async function runPlan(plan) {
  const said = [];
  for (const p of plan) {
    if (p.op === "add") { const ev = await store.add(p.spec); said.push(`${C.describe(ev)} 넣었어요.`); }
    else if (p.op === "update") { const ev = await store.update(p.ev, p.changes, p.scope); said.push(`${C.describe(ev)}(으)로 바꿨어요.`); }
    else if (p.op === "delete") { if (await deleteEvent(p.ev, p.scope)) said.push("지웠어요."); else said.push("지우지 않았어요."); }
    else if (p.op === "done") { await store.setDone(p.ev, true); said.push(`"${p.ev.title}" 완료로 표시했어요.`); }
    else if (p.op === "todo") { await store.addTask(p.title); said.push(`할 일 "${p.title}" 넣었어요.`); }
    else if (p.op === "query") {
      st.query = { from: p.from, to: p.to };
      st.queryEvents = await store.listRange(p.from, p.to);
      st.view = "list";
    }
  }
  return said;
}

function autoGrow() {
  const el = $("#input");
  el.style.height = "auto";
  el.style.height = Math.min(el.scrollHeight, 120) + "px";
}

// ---------- 설정 ----------
async function openSettings() {
  const g = await P.googleStatus().catch(() => ({}));
  const dlg = $("#dlg");
  const isWeb = P.kind === "web";
  dlg.innerHTML = `<form class="dl" method="dialog"><h2>설정</h2>
    <label>Claude API 키 (애매한 문장과 수정·삭제·조회에 씀)</label>
    <div class="row"><input type="password" name="apiKey" value="${esc(S.apiKey || "")}" placeholder="sk-ant-…"><button type="button" class="btn plain" id="sTest" style="flex:none;margin:0">확인</button></div>
    <div class="note" id="sKeyNote">키는 이 ${P.kind === "pc" ? "PC" : "기기"}에만 저장돼요. 단순한 등록(⚡)은 키 없이 돼요.</div>
    <label>Claude 모델</label><select name="model">${Object.entries(MODELS).map(([k, v]) => `<option value="${k}" ${S.model === k ? "selected" : ""}>${v.label}</option>`).join("")}</select>
    <label>기본 알림</label><select name="remind">${[[-1, "알림 없음"], [0, "시작할 때"], [5, "5분 전"], [10, "10분 전"], [15, "15분 전"], [30, "30분 전"], [60, "1시간 전"]]
      .map(([v, l]) => `<option value="${v}" ${S.remind === v ? "selected" : ""}>${l}</option>`).join("")}</select>
    <div class="note">${P.kind === "pc" ? "PC는 윈도우 알림으로, 폰은 구글 캘린더 앱 알림으로 와요." : "폰 알림은 구글 캘린더 앱이 보내요."}</div>
    <hr><label>구글 캘린더</label>
    <div>${g.loggedIn ? "연결됨 ✓" : "연결 안 됨"}</div>
    ${isWeb ? `<label>구글 클라이언트 ID (웹 애플리케이션)</label><input type="text" name="webClientId" value="${esc(S.webClientId || "")}" placeholder="config.js에 넣었으면 비워 두세요">
      <div class="note">구글 클라우드에 등록할 리디렉션 URI: ${esc(g.redirectUri || "")}</div>` : ""}
    ${P.kind === "pc" && !g.hasClient ? `<div class="note">구글 열쇠 파일(client_secret_….json)이 아직 없어요. 설치 방법의 2단계를 봐 주세요.</div>` : ""}
    <div class="acts" style="margin-top:6px">
      ${g.loggedIn ? `<button type="button" class="btn plain" id="sLogout">연결 끊기</button>` : `<button type="button" class="btn" id="sLogin">구글 연결</button>`}
      ${isWeb ? `<button type="button" class="btn plain" id="sInstall" hidden>홈 화면에 추가</button>` : ""}
    </div>
    <div class="acts"><span class="note">CSHC ${VERSION}${DEMO ? " · 시험 모드" : ""}</span><span class="sp"></span>
      ${P.kind === "pc" ? `<button type="button" class="btn plain" id="sQuit">프로그램 끄기</button>` : ""}
      <button type="button" class="btn plain" id="sClose">닫기</button><button type="submit" class="btn">저장</button></div>
  </form>`;
  const f = $("form", dlg);
  const collect = () => {
    S.apiKey = f.apiKey.value.trim();
    S.model = f.model.value;
    S.remind = Number(f.remind.value);
    if (f.webClientId) S.webClientId = f.webClientId.value.trim();
  };
  $("#sClose", f).onclick = () => dlg.close();
  $("#sTest", f).onclick = async () => {
    $("#sKeyNote", f).textContent = "확인하는 중…";
    const err = await testKey(f.apiKey.value.trim(), f.model.value);
    $("#sKeyNote", f).textContent = err || "키가 맞아요 ✓";
  };
  if ($("#sLogin", f)) $("#sLogin", f).onclick = async () => { collect(); await P.save(); dlg.close(); doLogin(); };
  if ($("#sLogout", f)) $("#sLogout", f).onclick = async () => { await P.logout(); dlg.close(); st.near = []; st.tasks = []; st.loggedOut = true; render(); showLoginBanner(); };
  if ($("#sQuit", f)) $("#sQuit", f).onclick = () => P.quit();
  if ($("#sInstall", f) && installPrompt) {
    $("#sInstall", f).hidden = false;
    $("#sInstall", f).onclick = () => { installPrompt.prompt(); installPrompt = null; };
  }
  f.onsubmit = async (e) => {
    e.preventDefault();
    collect();
    await P.save();
    dlg.close();
    status("설정을 저장했어요.", "ok");
    refresh();
  };
  dlg.showModal();
}

// ---------- PC: 작은 버튼, 알림 ----------
function setMini(on) {
  document.body.classList.toggle("mini", on);
  if (!on) $("#mini").classList.remove("alert");
  P.mini(on);
  if (!on) setTimeout(() => $("#input").focus(), 50);
}
function updateMini() {
  if (P.kind !== "pc") return;
  const t = today(), now = C.nowSeoul().time;
  const next = st.near.find((e) => e.date === t && e.time && e.time >= now && !e.done);
  const [, mm, dd] = t.split("-");
  $("#miniMon").textContent = `${Number(mm)}월`;
  $("#miniDay").textContent = String(Number(dd));
  $("#miniNext").textContent = next ? next.time : "";
  const soon = next && C.seoulMs(t, next.time) - Date.now() < 3600000;
  $("#mini").classList.toggle("soon", !!soon);
  $("#mini").title = next ? `다음: ${next.time} ${next.title}` : "펼치기 (Ctrl+Shift+Space)";
}
function checkReminders() {
  if (P.kind !== "pc") return;
  const due = C.dueReminders(st.near, Date.now(), S.remind, st.notified);
  for (const { ev, key, mins } of due) {
    st.notified.add(key);
    const left = Math.round((C.seoulMs(ev.date, ev.time) - Date.now()) / 60000);
    P.toast(`${ev.time} ${ev.title}`, (left > 0 ? `${left}분 뒤 시작` : "지금 시작") + (ev.location ? ` · ${ev.location}` : ""));
    if (document.body.classList.contains("mini")) $("#mini").classList.add("alert");
    void mins;
  }
  updateMini();
}

// 파이썬(단축키, 두 번째 실행)이 부르는 함수
window.hanjul = {
  toggle() { setMini(!document.body.classList.contains("mini")); },
  expand() { setMini(false); },
};

// ---------- 시작 ----------
let installPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; });

function setView(v) {
  st.view = v;
  if (v !== "list") st.query = null;
  if (v === "month" && !st.month) { st.month = today().slice(0, 7); st.selDay = today(); }
  render();
  refresh();
}

async function boot() {
  P = await makePlatform();
  await P.init();
  S = P.settings;
  if (!Number.isInteger(S.remind)) S.remind = 10;
  if (!MODELS[S.model]) S.model = DEFAULT_MODEL;
  document.body.classList.add("p-" + (P.kind === "demo" ? "web" : P.kind));
  P.beforeRedirect = () => {
    const t = $("#input").value.trim();
    if (t) sessionStorage.setItem("cshc.pending", JSON.stringify({ t, at: Date.now() }));
  };
  store = DEMO ? new DemoStore(S, today()) : new GoogleStore((f) => P.token(f), S);

  document.querySelectorAll("#tabs button").forEach((b) => (b.onclick = () => setView(b.dataset.view)));
  $("#btnNew").onclick = () => openEditor(null, st.view === "month" ? st.selDay || today() : today());
  $("#btnRefresh").onclick = () => { status("새로 불러오는 중…", "busy"); refresh().then(() => status("")); };
  $("#btnSettings").onclick = openSettings;
  $("#btnMini").onclick = () => setMini(true);
  $("#mini").onclick = () => setMini(false);
  $("#bar").onsubmit = (e) => { e.preventDefault(); submit($("#input").value); };
  const input = $("#input");
  input.addEventListener("input", autoGrow);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(input.value); }
    else if (e.key === "ArrowUp" && !input.value.includes("\n") && st.history.length) {
      st.histPos = Math.min(st.histPos + 1, st.history.length - 1); input.value = st.history[st.histPos]; e.preventDefault();
    } else if (e.key === "ArrowDown" && st.histPos >= 0) {
      st.histPos--; input.value = st.histPos >= 0 ? st.history[st.histPos] : ""; e.preventDefault();
    }
  });
  $("#btnPaste").onclick = async () => {
    try {
      const txt = (await navigator.clipboard.readText()).trim();
      if (!txt) return status("복사한 글이 없어요.", "warn");
      input.value = txt.slice(0, 500); autoGrow(); submit(input.value);
    } catch { status("붙여넣기를 허락해 주세요. 입력칸을 길게 눌러 붙여넣어도 돼요.", "warn"); }
  };
  document.addEventListener("keydown", (e) => {
    const dlgOpen = $("#dlg").open;
    if (e.ctrlKey && ["1", "2", "3"].includes(e.key)) { e.preventDefault(); setView(["list", "month", "tasks"][+e.key - 1]); }
    else if (e.ctrlKey && (e.key === "n" || e.key === "N")) { e.preventDefault(); openEditor(null, today()); }
    else if (e.key === "Escape" && !dlgOpen && P.kind === "pc") setMini(true);
    else if (st.view === "month" && !dlgOpen && document.activeElement !== input && (e.key === "ArrowLeft" || e.key === "ArrowRight")) moveMonth(e.key === "ArrowLeft" ? -1 : 1);
  });

  if (P.startMini) setMini(true);
  render();

  // 웹: 처음 열 때 토큰이 끝났으면 미리 조용히 받아 온다
  if (P.kind === "web") {
    const g = await P.googleStatus();
    if (!g.loggedIn || !g.hasClient) { st.loggedOut = true; showLoginBanner(); }
  }
  if (!st.loggedOut) await refresh(); else render();

  // 구글 로그인 때문에 잠깐 넘어갔다 오기 전에 적던 글 / 다른 앱에서 공유한 글
  const params = new URLSearchParams(location.search);
  const shared = [params.get("title"), params.get("text"), params.get("url")].filter(Boolean).join(" ").trim();
  const pending = JSON.parse(sessionStorage.getItem("cshc.pending") || "null");
  sessionStorage.removeItem("cshc.pending");
  if (shared) {
    history.replaceState(null, "", location.pathname);
    input.value = shared.slice(0, 500); autoGrow();
    if (!st.loggedOut) submit(input.value);
  } else if (pending && Date.now() - pending.at < 3 * 60000) {
    input.value = pending.t; autoGrow();
    if (!st.loggedOut) submit(input.value);
  }

  setInterval(refresh, 5 * 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  if (P.kind === "pc") { setInterval(checkReminders, 30000); setTimeout(checkReminders, 3000); setInterval(updateMini, 60000); }
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
}

boot().catch((e) => { console.error(e); status("시작하지 못했어요: " + e.message, "err", 30000); });
