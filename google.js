// 구글 캘린더 + 구글 할 일 (REST를 브라우저에서 바로 부른다)
// 토큰은 밖에서 받는다: PC는 파이썬이, 폰은 auth-web.js가 준다.
import { TZ, addDays, googleRrule, normalizeSpec, mergeChanges, daysBetween } from "./core.js";

const CAL = "https://www.googleapis.com/calendar/v3/calendars/primary";
const TASKS = "https://tasks.googleapis.com/tasks/v1/lists/@default/tasks";
export const DONE_KEY = "hanjulDone";
export const SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/tasks",
];

export class NeedLogin extends Error {
  constructor() { super("구글에 로그인해 주세요."); this.needLogin = true; }
}

const seoulParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
function toSeoul(dateTime) {
  const p = Object.fromEntries(seoulParts.formatToParts(new Date(dateTime)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

export function fromGoogle(ev) {
  const s = ev.start || {}, e = ev.end || {};
  const out = {
    id: ev.id, seriesId: ev.recurringEventId || null, title: ev.summary || "(제목 없음)",
    location: ev.location || "", note: ev.description || "", link: ev.htmlLink || "",
    recurring: !!(ev.recurringEventId || ev.recurrence), rrule: null,
    done: ((ev.extendedProperties || {}).private || {})[DONE_KEY] === "1",
    time: null, endTime: null,
  };
  if (ev.recurrence) {
    const r = ev.recurrence.find((x) => x.startsWith("RRULE:"));
    if (r) out.rrule = r.slice(6).replace(/UNTIL=(\d{8})T\d{6}Z/, "UNTIL=$1");
  }
  if (s.dateTime) {
    const a = toSeoul(s.dateTime), b = toSeoul(e.dateTime || s.dateTime);
    Object.assign(out, { date: a.date, time: a.time, endDate: b.date, endTime: b.time });
  } else {
    const ed = e.date ? addDays(e.date, -1) : s.date; // 구글 종일 일정의 끝 날짜는 다음 날
    Object.assign(out, { date: s.date, endDate: ed < s.date ? s.date : ed });
  }
  const rem = ev.reminders || {};
  if (rem.useDefault !== false) out.remind = null;
  else {
    const mins = (rem.overrides || []).filter((o) => o.method === "popup").map((o) => o.minutes);
    out.remind = mins.length ? Math.min(...mins) : -1;
  }
  return out;
}

// spec → 구글 이벤트. defaultRemind: 기본 알림(분). patch면 비운 칸은 null로 보내 지운다.
export function toGoogle(spec, defaultRemind, { patch = false, recurrence = true } = {}) {
  const body = { summary: spec.title };
  body.location = spec.location || (patch ? null : undefined);
  body.description = spec.note || (patch ? null : undefined);
  if (spec.time) {
    body.start = { dateTime: `${spec.date}T${spec.time}:00`, timeZone: TZ };
    body.end = { dateTime: `${spec.endDate}T${spec.endTime}:00`, timeZone: TZ };
    if (patch) body.start.date = body.end.date = null;
  } else {
    body.start = { date: spec.date };
    body.end = { date: addDays(spec.endDate || spec.date, 1) };
    if (patch) for (const x of [body.start, body.end]) { x.dateTime = null; x.timeZone = null; }
  }
  const r = spec.remind == null ? defaultRemind : spec.remind;
  body.reminders = r == null || r < 0
    ? { useDefault: false, overrides: [] }
    : { useDefault: false, overrides: [{ method: "popup", minutes: r }] };
  if (recurrence && spec.rrule) body.recurrence = [googleRrule(spec.rrule, !!spec.time)];
  for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k];
  return body;
}

export class GoogleStore {
  // getToken(force) → 접근 토큰 문자열. 로그인이 필요하면 NeedLogin을 던진다.
  constructor(getToken, settings) {
    this.getToken = getToken;
    this.settings = settings; // { remind: 10 }
  }

  async req(method, url, body, retry = true) {
    const token = await this.getToken(false);
    const res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && retry) {
      await this.getToken(true);
      return this.req(method, url, body, false);
    }
    if (res.status === 401) throw new NeedLogin();
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (res.status === 403 && /insufficient|scope/i.test(JSON.stringify(data))) {
      const e = new Error("구글 권한이 모자라요. 설정에서 구글을 다시 연결해 주세요.");
      e.needLogin = true;
      throw e;
    }
    if (!res.ok) {
      const msg = (data.error && data.error.message) || res.statusText;
      if (res.status === 410 || res.status === 404) throw new Error("그 일정은 이미 없어요. 새로고침해 볼게요.");
      throw new Error(`구글 오류(${res.status}): ${msg}`.slice(0, 160));
    }
    return data;
  }

  get remind() {
    const r = this.settings.remind;
    return Number.isInteger(r) ? r : 10;
  }

  // from~to(포함) 사이 일정. 반복은 하루치씩 펼쳐서
  async listRange(from, to) {
    const out = [];
    let pageToken = "";
    do {
      const q = new URLSearchParams({
        timeMin: `${from}T00:00:00+09:00`, timeMax: `${addDays(to, 1)}T00:00:00+09:00`,
        singleEvents: "true", orderBy: "startTime", maxResults: "2500", timeZone: TZ,
      });
      if (pageToken) q.set("pageToken", pageToken);
      const data = await this.req("GET", `${CAL}/events?${q}`);
      for (const ev of data.items || []) if (ev.status !== "cancelled") out.push(fromGoogle(ev));
      pageToken = data.nextPageToken || "";
    } while (pageToken);
    return out;
  }

  async get(id) {
    return this.req("GET", `${CAL}/events/${encodeURIComponent(id)}`);
  }

  async add(spec) {
    const ev = await this.req("POST", `${CAL}/events`, toGoogle(normalizeSpec(spec), this.remind));
    return fromGoogle(ev);
  }

  // ev: 화면의 일정(펼쳐진 하루치). scope "all"이면 반복 전체를 바꾼다.
  async update(ev, changes, scope = "one") {
    if (scope === "all" && ev.seriesId) {
      const master = fromGoogle(await this.get(ev.seriesId));
      // 하루치에서 옮긴 만큼 반복 첫날도 옮긴다
      const ch = { ...changes };
      if (ch.date) ch.date = addDays(master.date, daysBetween(ev.date, ch.date));
      if (ch.endDate) ch.endDate = addDays(master.endDate, daysBetween(ev.endDate, ch.endDate));
      const next = mergeChanges(master, ch);
      const body = toGoogle(next, this.remind, { patch: true });
      return fromGoogle(await this.req("PATCH", `${CAL}/events/${encodeURIComponent(ev.seriesId)}`, body));
    }
    const next = mergeChanges(ev, changes);
    const body = toGoogle(next, this.remind, { patch: true, recurrence: !ev.seriesId });
    return fromGoogle(await this.req("PATCH", `${CAL}/events/${encodeURIComponent(ev.id)}`, body));
  }

  async remove(ev, scope = "one") {
    const id = scope === "all" && ev.seriesId ? ev.seriesId : ev.id;
    await this.req("DELETE", `${CAL}/events/${encodeURIComponent(id)}`);
  }

  async setDone(ev, done) {
    const body = { extendedProperties: { private: { [DONE_KEY]: done ? "1" : "0" } } };
    return fromGoogle(await this.req("PATCH", `${CAL}/events/${encodeURIComponent(ev.id)}`, body));
  }

  // ----- 할 일 (구글 할 일 기본 목록) -----
  async listTasks() {
    const q = new URLSearchParams({ showCompleted: "true", showHidden: "true", maxResults: "100" });
    const data = await this.req("GET", `${TASKS}?${q}`);
    const weekAgo = Date.now() - 7 * 86400000;
    return (data.items || [])
      .filter((t) => t.title && (t.status !== "completed" || Date.parse(t.completed || 0) > weekAgo))
      .map((t) => ({ id: t.id, title: t.title, notes: t.notes || "", done: t.status === "completed", pos: t.position || "", due: t.due ? t.due.slice(0, 10) : "" }))
      .sort((a, b) => (a.done - b.done) || a.pos.localeCompare(b.pos));
  }
  async addTask(title) {
    return this.req("POST", TASKS, { title });
  }
  async setTaskDone(id, done) {
    return this.req("PATCH", `${TASKS}/${encodeURIComponent(id)}`, done ? { status: "completed" } : { status: "needsAction", completed: null });
  }
  async editTask(id, title, notes) {
    return this.req("PATCH", `${TASKS}/${encodeURIComponent(id)}`, { title, notes });
  }
  async removeTask(id) {
    return this.req("DELETE", `${TASKS}/${encodeURIComponent(id)}`);
  }
}

// 화면 시험용 가짜 저장소 (?demo=1). 구글에 아무것도 보내지 않는다.
export class DemoStore {
  constructor(settings, today) {
    this.settings = settings;
    let n = 0;
    const id = () => "d" + ++n;
    const mk = (date, time, title, extra = {}) => ({ id: id(), seriesId: null, title, date, time, endDate: date,
      endTime: time ? `${String(+time.slice(0, 2) + 1).padStart(2, "0")}${time.slice(2)}` : null,
      location: "", note: "", recurring: false, rrule: null, done: false, remind: null, ...extra });
    this.events = [
      mk(today, "15:00", "도T 반 수업", { location: "302호" }),
      mk(addDays(today, 1), "10:30", "치과"),
      mk(addDays(today, 3), null, "에세이 마감"),
      mk(addDays(today, 5), "19:00", "동기 모임", { location: "강남" }),
    ];
    this.tasks = [{ id: "t1", title: "학급 앨범 사진 고르기", notes: "", done: false, pos: "1", due: "" }];
    this._id = id;
  }
  async listRange(from, to) {
    return this.events.filter((e) => e.date <= to && (e.endDate || e.date) >= from)
      .sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || ""))).map((e) => ({ ...e }));
  }
  async add(spec) {
    const s = normalizeSpec(spec);
    const ev = { id: this._id(), seriesId: null, recurring: !!s.rrule, done: false, ...s };
    this.events.push(ev);
    return { ...ev };
  }
  async update(ev, changes) {
    const i = this.events.findIndex((e) => e.id === ev.id);
    const next = { ...this.events[i], ...mergeChanges(this.events[i], changes) };
    this.events[i] = next;
    return { ...next };
  }
  async remove(ev) { this.events = this.events.filter((e) => e.id !== ev.id); }
  async setDone(ev, done) {
    const e = this.events.find((x) => x.id === ev.id);
    e.done = done;
    return { ...e };
  }
  async listTasks() { return this.tasks.map((t) => ({ ...t })); }
  async addTask(title) { this.tasks.push({ id: this._id(), title, notes: "", done: false, pos: String(Date.now()), due: "" }); }
  async setTaskDone(id, done) { this.tasks.find((t) => t.id === id).done = done; }
  async editTask(id, title, notes) { Object.assign(this.tasks.find((t) => t.id === id), { title, notes }); }
  async removeTask(id) { this.tasks = this.tasks.filter((t) => t.id !== id); }
}
