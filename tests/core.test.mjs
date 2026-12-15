// 실행: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../web/core.js";

const TODAY = "2026-12-14"; // 월요일

const qp = (s) => C.quickParse(s, TODAY);

test("날짜 계산", () => {
  assert.equal(C.weekday(TODAY), 0);
  assert.equal(C.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(C.addDays("2028-03-01", -1), "2028-02-29");
  assert.equal(C.daysBetween("2026-12-14", "2027-01-03"), 20);
  assert.equal(C.isoOf(2026, 2, 30), null);
  assert.equal(C.dlabel("2026-12-18"), "12/18(금)");
  assert.deepEqual(C.addMinutes("2026-12-14", "23:30", 60), { date: "2026-12-15", time: "00:30" });
  assert.deepEqual(C.nowSeoul(Date.parse("2026-12-14T15:30:00Z")), { date: "2026-12-15", time: "00:30" });
});

test("빠른 해석: 바로 등록되는 것", () => {
  let r = qp("12/18 금 3시 조합론 시험");
  assert.equal(r.date, "2026-12-18"); assert.equal(r.time, "15:00"); assert.equal(r.title, "조합론 시험");
  r = qp("내일 3시 치과");
  assert.equal(r.date, "2026-12-15"); assert.equal(r.time, "15:00"); assert.equal(r.title, "치과");
  r = qp("모레 오전 10시 반 은행");
  assert.equal(r.date, "2026-12-16"); assert.equal(r.time, "10:30"); assert.equal(r.title, "은행");
  r = qp("다음주 화 에세이 마감");
  assert.equal(r.date, "2026-12-22"); assert.equal(r.time, null); assert.equal(r.title, "에세이 마감");
  r = qp("12월 24일 저녁 7시 가족 저녁");
  assert.equal(r.date, "2026-12-24"); assert.equal(r.time, "19:00");
  r = qp("1/5 2~4시 학부모 상담");
  assert.equal(r.date, "2027-01-05"); assert.equal(r.time, "14:00"); assert.equal(r.endTime, "16:00");
  r = qp("오늘 15:20 택배");
  assert.equal(r.time, "15:20"); assert.equal(r.date, TODAY);
  r = qp("금요일 보충수업");
  assert.equal(r.date, "2026-12-18"); assert.equal(r.title, "보충수업");
  r = qp("2027-02-03 개학");
  assert.equal(r.date, "2027-02-03");
});

test("빠른 해석: 애매하면 Claude에게 (null)", () => {
  for (const s of [
    "내일 9시 회의",            // 오전/저녁 애매
    "월요일 수업",              // 오늘과 같은 요일
    "매주 화목 3시 수업",        // 반복
    "시험 4시반으로 미뤄줘",      // 수정
    "이번주 일정 뭐 있어?",      // 조회
    "12/18 목 3시 시험",         // 날짜와 요일 불일치
    "내일 3시 강남에서 모임",     // 장소
    "내일 모레 3시 치과",        // 날짜 둘
    "치과",                    // 날짜 없음
    "할 일: 우유 사기",
  ]) assert.equal(qp(s), null, s);
});

test("일정 정리: 끝 시간 기본 1시간, 자정 넘김", () => {
  const s = C.normalizeSpec({ title: "a", date: "2026-12-14", time: "23:30" });
  assert.equal(s.endDate, "2026-12-15"); assert.equal(s.endTime, "00:30");
  const t = C.normalizeSpec({ title: "b", date: "2026-12-14" });
  assert.equal(t.time, null); assert.equal(t.endDate, "2026-12-14");
  assert.throws(() => C.normalizeSpec({ title: "", date: "2026-12-14" }));
  assert.throws(() => C.normalizeSpec({ title: "x", date: "2026-02-30" }));
});

test("수정 합치기: 시간 옮기면 길이 유지, 날짜 옮기면 끝 날짜도", () => {
  const old = { title: "시험", date: "2026-12-18", time: "15:00", endDate: "2026-12-18", endTime: "17:00", location: "", note: "", rrule: null, remind: null };
  let n = C.mergeChanges(old, { time: "16:30" });
  assert.equal(n.time, "16:30"); assert.equal(n.endTime, "18:30");
  n = C.mergeChanges(old, { date: "2026-12-21" });
  assert.equal(n.date, "2026-12-21"); assert.equal(n.endDate, "2026-12-21"); assert.equal(n.time, "15:00");
  n = C.mergeChanges(old, { allDay: true });
  assert.equal(n.time, null);
  n = C.mergeChanges(old, { remind: 30 });
  assert.equal(n.remind, 30);
});

test("반복 규칙", () => {
  assert.equal(C.normRrule("RRULE:freq=weekly;byday=TU,TH"), "FREQ=WEEKLY;BYDAY=TU,TH");
  assert.equal(C.normRrule("FREQ=HOURLY"), null);
  assert.equal(C.googleRrule("FREQ=WEEKLY;BYDAY=TU;UNTIL=20261231", true), "RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20261231T145959Z");
  assert.equal(C.googleRrule("FREQ=WEEKLY;BYDAY=TU;UNTIL=20261231", false), "RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20261231");
  assert.equal(C.describeRrule("FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20261231"), "매주 화·목 (12/31까지)");
  assert.equal(C.describeRrule("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO"), "격주 월");
  assert.equal(C.describeRrule("FREQ=MONTHLY;BYMONTHDAY=25"), "매달 25일");
  assert.equal(C.simpleRrule("weekly", "2026-12-17"), "FREQ=WEEKLY;BYDAY=TH");
});

test("Claude 답 → 작업", () => {
  const ev = { id: "g1", title: "시험", date: "2026-12-18", time: "15:00", endDate: "2026-12-18", endTime: "16:00", recurring: false };
  const { list, map } = C.briefEvents([ev]);
  assert.equal(list[0].sid, "e0");
  const data = {
    reply: "됐어요",
    actions: [
      { op: "add", sid: null, scope: null, title: "수업", date: "2026-12-15", time: "15:00", end_date: null, end_time: null, location: null, note: null, rrule: "FREQ=WEEKLY;BYDAY=TU,FR", remind: null, all_day: null, from: null, to: null },
      { op: "update", sid: "e0", scope: null, title: null, date: null, time: "16:30", end_date: null, end_time: null, location: null, note: null, rrule: null, remind: null, all_day: null, from: null, to: null },
      { op: "delete", sid: "e9", scope: null, title: null, date: null, time: null, end_date: null, end_time: null, location: null, note: null, rrule: null, remind: null, all_day: null, from: null, to: null },
      { op: "query", sid: null, scope: null, title: null, date: null, time: null, end_date: null, end_time: null, location: null, note: null, rrule: null, remind: null, all_day: null, from: "2026-12-20", to: "2026-12-14" },
      { op: "todo", sid: null, scope: null, title: "우유 사기", date: null, time: null, end_date: null, end_time: null, location: null, note: null, rrule: null, remind: null, all_day: null, from: null, to: null },
    ],
  };
  const { plan, problems } = C.planFromClaude(data, map);
  assert.deepEqual(plan.map((p) => p.op), ["add", "update", "query", "todo"]);
  assert.equal(plan[0].spec.rrule, "FREQ=WEEKLY;BYDAY=TU,FR");
  assert.equal(plan[0].spec.endTime, "16:00");
  assert.equal(plan[2].from, "2026-12-14");
  assert.equal(problems.length, 1);
});

test("지시문에 날짜표가 들어간다", () => {
  const p = C.buildUserPrompt("내일 3시", [], { date: TODAY, time: "09:00" });
  assert.match(p, /현재: 2026-12-14 \(월\)/);
  assert.match(p, /2026-12-15\(화\)=내일/);
  assert.match(p, /이번주 12\/14\(월\)~12\/20\(일\)/);
});

test("스키마: 모든 칸이 required (구조화 출력 조건)", () => {
  const item = C.CLAUDE_SCHEMA.properties.actions.items;
  assert.deepEqual(Object.keys(item.properties).sort(), [...item.required].sort());
  assert.equal(item.additionalProperties, false);
});

test("알림 계산", () => {
  const ev = { id: "a", date: "2026-12-14", time: "15:00", remind: null, done: false };
  const at = (t) => C.seoulMs("2026-12-14", t);
  const seen = new Set();
  assert.equal(C.dueReminders([ev], at("14:49"), 10, seen).length, 0);
  const due = C.dueReminders([ev], at("14:50"), 10, seen);
  assert.equal(due.length, 1);
  seen.add(due[0].key);
  assert.equal(C.dueReminders([ev], at("14:51"), 10, seen).length, 0);
  assert.equal(C.dueReminders([{ ...ev, done: true }], at("14:55"), 10, new Set()).length, 0);
  assert.equal(C.dueReminders([{ ...ev, remind: -1 }], at("14:55"), 10, new Set()).length, 0);
  assert.equal(C.dueReminders([ev], at("15:06"), 10, new Set()).length, 0);
});
