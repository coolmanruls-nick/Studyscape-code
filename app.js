'use strict';
/* =========================================================
   Studyscape — a study planner that turns your free time
   into a schedule that hits every deadline.
   All data lives in this browser (localStorage).
   ========================================================= */

const STORE = 'studyscape.v1';
const EPOCH = new Date(2020, 0, 1);
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MON_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const TYPES = {
  assignment: { label: 'Assignment', icon: '✎', hours: 3 },
  project: { label: 'Project', icon: '⬢', hours: 8 },
  quiz: { label: 'Quiz', icon: '◆', hours: 2 },
  exam: { label: 'Exam', icon: '★', hours: 6 },
  research: { label: 'Research', icon: '⚗', hours: 0, color: '#e879f9' },
  event: { label: 'Misc event', icon: '✦', hours: 0, color: '#fbbf24' },
  special: { label: 'Special date', icon: '✧', hours: 0, color: '#f472b6' },
};
const isWork = type => type === 'assignment' || type === 'project';   // things you hand in (vs. sit)
const isTest = type => type === 'exam' || type === 'quiz';   // a date you study toward, not something you "finish"
const isTimed = type => type === 'research' || type === 'event' || type === 'special';   // blocks of time, not deadlines
// special dates can span several days (e.g. a trip, a conference)
const multiDay = t => t.type === 'special' && !!t.thru && t.thru > t.due;
const ALLDAY_REMIND_AT = 9 * 60;   // all-day special dates remind relative to 9:00 AM
const isDeadline = t => !isTimed(t.type);
let PPM = 1.1;            // pixels per minute in week view (grows with the text size, so titles still fit)
const MIN_SESSION = 20;   // never schedule a session shorter than this
const NEUTRAL = '#8d92b4';

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };
const dayNum = s => Math.round((parse(s) - EPOCH) / 864e5);
const fromDayNum = n => addDays(EPOCH, n);
const toMin = t => { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const hm = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
// "until midnight" is stored as 24:00 (so it counts as the end of the day); time boxes show it as 12:00 AM
const tv = v => v === '24:00' ? '00:00' : v;
const endOf = (start, end) => end === '00:00' && start !== '00:00' ? '24:00' : end;
const uid = () => Math.random().toString(36).slice(2, 10);
const todayStr = () => ymd(new Date());
// free-time windows can overlap (6–9 PM plus 8–10 PM): count the shared part once
function joinWins(ws) {
  const out = [];
  for (const [a, b] of (ws || []).map(w => [toMin(w.start), toMin(w.end)]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
}
const winTotal = ws => joinWins(ws).reduce((a, [x, y]) => a + y - x, 0);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function fmt(m) {
  m = ((m % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60), mm = m % 60, ap = h >= 12 ? 'pm' : 'am', h12 = ((h + 11) % 12) + 1;
  return mm ? `${h12}:${pad(mm)}${ap}` : `${h12}${ap}`;
}
function dur(m) {
  m = Math.round(m);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
}
const hrs = m => { const h = m / 60; return (Math.round(h * 10) / 10).toString().replace(/\.0$/, '') + 'h'; };
const nowAbs = () => { const n = new Date(); return dayNum(ymd(n)) * 1440 + n.getHours() * 60 + n.getMinutes(); };
// weeks run Sunday → Saturday (weekly goals end at midnight Saturday)
const startOfWeek = d => { const x = addDays(d, 0); return addDays(x, -x.getDay()); };
const prettyDate = s => { const d = parse(s); return `${DOW[d.getDay()]}, ${MON[d.getMonth()]} ${d.getDate()}`; };

/* ---------- state ---------- */
const W = (start, end) => ({ start, end });

function demo() {
  const t = new Date(), d = n => ymd(addDays(t, n));
  const courses = [
    { id: 'c1', name: 'Calculus II', color: '#8b5cf6', icon: '📐' },
    { id: 'c2', name: 'Organic Chem', color: '#10d9a8', icon: '🧪' },
    { id: 'c3', name: 'World History', color: '#ff8a3d', icon: '🏛️' },
    { id: 'c4', name: 'Intro to CS', color: '#38bdf8', icon: '💻' },
  ];
  const tasks = [
    { id: uid(), title: 'Lab 6: Recursion', courseId: 'c4', type: 'assignment', due: d(2), dueTime: '23:59', hours: 2, weight: 4, notes: '' },
    { id: uid(), title: 'Quiz 4: Series', courseId: 'c1', type: 'quiz', due: d(4), dueTime: '10:00', hours: 2.5, weight: 5, notes: 'Ratio + comparison tests' },
    { id: uid(), title: 'Essay: Silk Road Trade', courseId: 'c3', type: 'assignment', due: d(7), dueTime: '23:59', hours: 6, weight: 20, notes: '1500 words, 5 sources' },
    { id: uid(), title: 'Midterm 2', courseId: 'c2', type: 'exam', due: d(10), dueTime: '09:00', hours: 8, weight: 25, notes: 'Ch. 7–11, mechanisms!' },
    { id: uid(), title: 'Project: Text Adventure', courseId: 'c4', type: 'project', due: d(14), dueTime: '23:59', hours: 10, weight: 20, notes: '',
      steps: [{ id: uid(), title: 'Plan the story', due: d(5), hours: 2 }, { id: uid(), title: 'Build it', due: d(10), hours: 5 }, { id: uid(), title: 'Test + submit', due: d(14), hours: 3 }] },
    { id: uid(), title: 'Final Exam', courseId: 'c1', type: 'exam', due: d(20), dueTime: '13:00', hours: 12, weight: 35, notes: 'Cumulative' },
    { id: uid(), title: 'Quiz 3: Integrals', courseId: 'c1', type: 'quiz', due: d(-9), dueTime: '10:00', hours: 0.5, weight: 5, score: 84, done: true, autoDone: true, notes: '' },
    { id: 'r1', title: 'Thesis research', courseId: '', type: 'research', due: d(-7), dueTime: '08:00', start: '08:00', end: '09:30', repeat: [2, 4, 6], until: '', hours: 0, notes: 'Lab group project', ov: {},
      flex: true, mins: 90, winStart: '08:00', winEnd: '22:00' },
    { id: uid(), title: 'Soccer practice', courseId: '', type: 'event', due: d(3), dueTime: '17:30', start: '17:30', end: '19:00', repeat: [], until: '', hours: 0, notes: 'Bring cleats', ov: {} },
  ];
  const meets = demoMeetings();
  courses.forEach(c => { c.meetings = meets[c.id] || []; });
  const weekday = [W('16:00', '18:30'), W('19:30', '22:00')];
  return {
    demo: true,
    courses,
    tasks,
    availability: {
      0: [W('13:00', '17:00')],
      1: weekday.map(w => ({ ...w })), 2: weekday.map(w => ({ ...w })), 3: weekday.map(w => ({ ...w })), 4: weekday.map(w => ({ ...w })),
      5: [W('14:00', '17:00')],
      6: [W('10:00', '13:00'), W('15:00', '18:00')],
    },
    log: [
      { id: uid(), taskId: tasks[0].id, date: d(-1), start: '16:00', end: '17:00' },
      { id: uid(), taskId: tasks[2].id, date: d(-1), start: '19:30', end: '21:00' },
      { id: uid(), taskId: tasks[3].id, date: d(-2), start: '16:00', end: '17:30' },
    ],
    skips: [],
    blocked: [],
    pins: [],
    goals: {
      [ymd(startOfWeek(t))]: {
        text: { c1: 'Master ratio & comparison tests\nRedo quiz 3 mistakes', c2: 'Memorize ch. 9 mechanisms', r1: 'Finish lit review draft\nEmail Dr. Patel about data' },
        done: {},
      },
    },
    goalsDismissed: {},
    exported: {},
    weekStart: 'sun',
    settings: {
      textSize: 100,                      // percent
      theme: 'nebula', autoHoliday: 1, decor: 1,
      hello: 1, goodbye: 1, userName: '',
      dayLimit: 180,                      // most study the planner puts on one day, in minutes (0 = no limit)
      maxSession: 90, breakMin: 10, bufferDays: 1, classBuffer: 10,
      remindSessions: 10, remindClasses: 0,
      remindDefaults: { deadline: [1440], exam: [4320, 1440], event: [15], research: [10], special: [0] },
      longAfter: 120, longBreak: 30,      // a longer break after 2h of back-to-back study
      digestTime: 480,                    // morning summary at 8:00 AM (0 = off)
      wrapTime: 1260,                     // evening wrap-up at 9:00 PM (0 = off)
      showClasses: 1,                     // show class blocks on the calendar
      wakeHours: 16,                      // waking hours per day, for the balance bar
      schoolMax: 10,                      // burnout warning: this many hours of school 3 days in a row
    },
  };
}

const KINDS = ['Lecture', 'Lab', 'Tutorial', 'Seminar', 'Discussion', 'Studio'];
const mkMeet = (kind, days, start, end, place = '') => ({ id: uid(), kind, days, start, end, place });
function demoMeetings() {
  return {
    c1: [mkMeet('Lecture', [1, 3, 5], '09:00', '09:50', 'Hall B 120'), mkMeet('Tutorial', [4], '15:00', '15:50', 'Math 204')],
    c2: [mkMeet('Lecture', [2, 4], '11:00', '12:15', 'Chem 101'), mkMeet('Lab', [3], '14:00', '16:50', 'Chem Lab 3')],
    c3: [mkMeet('Lecture', [2, 4], '13:30', '14:45', 'Arts 210')],
    c4: [mkMeet('Lecture', [1, 3], '10:30', '11:45', 'Eng 1A'), mkMeet('Lab', [5], '13:00', '14:50', 'CS Lab')],
  };
}

function blank() {
  const s = demo();
  return { ...s, demo: false, courses: [], tasks: [], log: [], skips: [], blocked: [], pins: [], life: [], goals: {}, goalsDismissed: {}, exported: {}, limitSeen: true };
}

// bring saved data (or an imported backup) up to date with everything newer versions expect
function migrate(s) {
  const b = blank();
  const st = { ...b, ...s, settings: { ...b.settings, ...(s.settings || {}), remindDefaults: { ...b.settings.remindDefaults, ...(s.settings?.remindDefaults || {}) } } };
  if (s.settings?.dayLimit == null) st.limitSeen = false;   // saved before the daily limit existed: explain it once
  st.overLimit = Object.fromEntries(Object.entries(s.overLimit || {}).filter(([k]) => k >= todayStr()));
  if (s.weekStart !== 'sun') {
    const toSun = obj => Object.fromEntries(Object.entries(obj || {}).map(([k, v]) =>
      [/^\d{4}-\d{2}-\d{2}$/.test(k) && parse(k).getDay() === 1 ? ymd(addDays(parse(k), -1)) : k, v]));
    st.goals = toSun(s.goals); st.goalsDismissed = toSun(s.goalsDismissed);
    st.weekPlanned = toSun(s.weekPlanned); st.burnoutDismissed = toSun(s.burnoutDismissed);
    st.weekStart = 'sun';
  }
  st.courses = st.courses || []; st.tasks = st.tasks || []; st.log = st.log || []; st.pins = st.pins || []; st.skips = st.skips || []; st.blocked = st.blocked || [];
  return st;
}
/* If the saved planner can't be read, loadIssue is set and nothing is written until you pick how to recover,
   so the sample planner can never replace your real one. */
let loadIssue = false;
const GOOD_KEY = STORE + '.good';   // copy of the last save that opened fine
function load() {
  const raw = localStorage.getItem(STORE);
  loadIssue = false;
  try {
    const s = JSON.parse(raw);
    if (s && s.availability) {
      const st = migrate(s);
      st.courses.forEach(c => { c.meetings ||= []; });
      st.created ||= Date.now();
      st.life = (st.life || []).filter(b => b.kind === 'off' || b.date >= ymd(addDays(new Date(), -90)));   // rough days are kept: they pause the streak
      // sample data saved before class times existed: give it some
      if (st.demo && !st.courses.some(c => c.meetings.length)) {
        const m = demoMeetings(); st.courses.forEach(c => { c.meetings = m[c.id] || []; });
      }
      return st;
    }
  } catch { /* fall through */ }
  if (raw == null) return demo();
  loadIssue = true;
  return blank();
}
let state = load();
if (!loadIssue && !state.demo) { try { localStorage.setItem(GOOD_KEY, JSON.stringify({ at: Date.now(), data: state })); } catch { /* storage full: skip the extra copy */ } }
// switch to a different planner on purpose (import, restore, start fresh…)
function adopt(s) {
  if (loadIssue) { try { localStorage.setItem(STORE + '.damaged', localStorage.getItem(STORE)); } catch { } }
  loadIssue = false; state = s;
}
/* Undo: whenever something you did changes the planner, the version before it is kept (until you close the app).
   Changes Studyscape makes by itself, like locking a block that started, don't count as steps. */
const undoStack = [], redoStack = [];
let lastJson = JSON.stringify(state), actId = 0, actAt = -1e9, pushedAct = -1, pushedAt = -1e9, typingIn = null, inAct = false;
for (const ev of ['click', 'change', 'submit', 'pointerup', 'input', 'keydown']) window.addEventListener(ev, e => {
  inAct = true; setTimeout(() => { inAct = false; });   // still true after an "are you sure?", however long that takes
  if (ev === 'keydown' && !['Enter', ' '].includes(e.key)) return;
  if (ev === 'input') { if (typingIn === e.target) { actAt = performance.now(); return; } typingIn = e.target; }   // typing in one box is one step
  else if (ev !== 'change') typingIn = null;
  if (ev === 'click' && performance.now() - actAt < 60) { actAt = performance.now(); return; }   // same press as the pointerup
  actId++; actAt = performance.now();
}, true);
function noteChange(json) {
  if (json === lastJson) return;
  if ((inAct || performance.now() - actAt < 1500) && actId !== pushedAct) {
    undoStack.push(lastJson); if (undoStack.length > 40) undoStack.shift();
    redoStack.length = 0; pushedAct = actId; pushedAt = performance.now();
  }
  lastJson = json;
}
function timeTravel(from, to, word) {
  if (!from.length) return toast(`Nothing to ${word}`);
  to.push(lastJson);
  const keep = { helloDay: state.helloDay, finishDay: state.finishDay, lastBackup: state.lastBackup, exported: state.exported };
  state = Object.assign(migrate(JSON.parse(from.pop())), keep);
  state.courses.forEach(c => { c.meetings ||= []; });
  lastJson = JSON.stringify(state);   // so saving this isn't a new step
  if (!$('#modal').classList.contains('hidden')) $('#modal').classList.add('hidden');
  hidePop(); save(); render(); toast(word === 'undo' ? '↩ Undone' : '↪ Redone', true);
}
const stepBack = () => timeTravel(undoStack, redoStack, 'undo'), stepForward = () => timeTravel(redoStack, undoStack, 'redo');
const save = () => {
  flexCache.clear();
  if (loadIssue) return;
  const json = JSON.stringify(state);
  noteChange(json);
  try { localStorage.setItem(STORE, json); }
  catch { localStorage.removeItem(GOOD_KEY); localStorage.setItem(STORE, json); }   // full: give up the extra copy first
  if (typeof queueSync === 'function') queueSync();   // live phone sync (if connected)
};

const ui = { mode: 'week', anchor: new Date(), scrolled: false, showDone: false };
let plan = { sessions: [], risk: {}, overdue: [], longBreaks: [], late: {}, over: {} };

const course = id => state.courses.find(c => c.id === id) || { id: '', name: 'General', color: NEUTRAL };
const courseName = (c, or = 'General') => `${c.icon ? c.icon + ' ' : ''}${esc(c.name || or)}`;
const iconOf = t => { const c = course(t?.courseId); return c.icon ? c.icon + ' ' : ''; };
const task = id => state.tasks.find(t => t.id === id);
const loggedMin = id => state.log.filter(l => l.taskId === id).reduce((a, l) => a + toMin(l.end) - toMin(l.start), 0);
const taskTotal = t => Math.max(0, Math.round(t.hours * 60) - (isTest(t.type) && t.letGo || 0));
/* Study for a quiz or exam can be let go after a rough day: it's no longer planned, and never counts as studied.
   Assignments still have to be handed in, so their time is only ever spread out. */
const canLetGo = t => isTest(t.type) && !t.done;
function letGo(t, mins) { if (canLetGo(t)) t.letGo = clamp((t.letGo || 0) + mins, 0, Math.round(t.hours * 60)); }
// how much of this to suggest letting go: nothing within 3 days of the test, and a quarter of its study time at most
function suggestLetGo(t, mins) {
  if (!canLetGo(t) || dayNum(t.due) - dayNum(todayStr()) <= 3) return 0;
  const n = Math.min(mins, Math.floor(t.hours * 15) - (t.letGo || 0));
  return n >= 15 ? n : 0;
}
const taskProgress = t => t.done ? 1 : isTest(t.type) && t.letGo && !taskTotal(t) && !loggedMin(t.id) ? 0 : clamp(1 - leftMin(t) / Math.max(1, taskTotal(t)), 0, 1);

/* Milestones: a project or assignment can be split into steps, each with its own date and hours. Logged time
   fills the open steps in date order; ticking a step off remembers how much was logged by then (step.at). */
const stepsOf = t => isWork(t.type) && t.steps?.length ? t.steps : null;
const byDue = (a, b) => a.due < b.due ? -1 : a.due > b.due ? 1 : 0;
const openSteps = t => (stepsOf(t) || []).filter(x => !x.done).sort(byDue);
function stepsLeft(t, extra = 0) {
  let pool = Math.max(0, loggedMin(t.id) - Math.max(0, ...stepsOf(t).filter(x => x.done).map(x => x.at || 0))) + extra;
  return openSteps(t).map(step => {
    const need = Math.round((step.hours || 0) * 60), used = Math.min(pool, need);
    pool -= used;
    return { step, left: need - used };
  });
}
const leftMin = (t, extra = 0) => stepsOf(t) ? stepsLeft(t, extra).reduce((a, x) => a + x.left, 0) : Math.max(0, taskTotal(t) - loggedMin(t.id) - extra);
const stepNo = (t, step) => `${[...stepsOf(t)].sort(byDue).indexOf(step) + 1}/${t.steps.length}`;
function addWork(t, mins) {
  if (!mins) return;
  const h = v => Math.round((v + mins / 60) * 100) / 100, st = openSteps(t)[0];
  if (st) st.hours = h(st.hours || 0);
  t.hours = h(t.hours);
}
// how much an item matters: what you picked, or worked out from its % of the grade
const impFactor = t => t.imp === 'low' ? 0.75 : t.imp === 'high' ? 1.4 : t.imp === 'normal' ? 1
  : t.weight > 0 ? clamp(0.8 + t.weight / 50, 0.8, 1.5) : 1;
const impTag = t => `${t.weight > 0 ? `<span class="tag wt" title="Worth ${t.weight}% of the grade">${t.weight}%</span>` : ''}${t.imp === 'high' ? '<span class="tag hi" title="High importance">★ High</span>' : ''}`;
const notOpenYet = t => !!t.opens && t.opens > todayStr();   // a later copy of a repeating assignment
const dueAbs = t => dayNum(t.due) * 1440 + toMin(t.dueTime || '23:59');

/* ---------- class meetings & free time ---------- */
const meetingActive = (c, key) => (!c.termStart || key >= c.termStart) && (!c.termEnd || key <= c.termEnd);
function meetingsOn(key) {
  const dow = parse(key).getDay(), out = [];
  for (const c of state.courses) {
    if (!meetingActive(c, key)) continue;
    for (const m of c.meetings || []) {
      const s = toMin(m.start), e = toMin(m.end);
      if (m.days.includes(dow) && e > s) out.push({ c, m, start: s, end: e });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
function subtract(ivs, busyList) {
  for (const [bs, be] of busyList) {
    ivs = ivs.flatMap(([a, b]) => (be <= a || bs >= b) ? [[a, b]] : [[a, bs], [be, b]].filter(([x, y]) => y - x > 0));
  }
  return ivs;
}
// does a research block / event naturally happen on this date?
const naturalOn = (t, key) => t.repeat?.length
  ? t.repeat.includes(parse(key).getDay()) && key >= t.due && (!t.until || key <= t.until)
  : multiDay(t) ? key >= t.due && key <= t.thru
  : key === t.due;
const isFlex = t => t.type === 'research' && t.flex;

// the time a repeating block normally runs on a date; "from this day on" changes win for later dates
function baseTime(t, key) {
  let start = t.start, end = t.end;
  for (const c of t.timeFrom || []) if (c.from <= key) { start = c.start; end = c.end; }
  return { start, end };
}

// fixed-time research blocks & misc events on a date (weekly repeats, plus single moved ones)
function fixedOccurrencesOn(key) {
  const out = [];
  for (const t of state.tasks) {
    if (!isTimed(t.type) || t.allDay) continue;
    const ov = t.ov || {};
    if (!isFlex(t) && naturalOn(t, key) && !ov[key]) { const b = baseTime(t, key); out.push({ t, nat: key, start: toMin(b.start), end: toMin(b.end), claim: !!t.claim && !isRepeating(t) }); }
    for (const [nat, o] of Object.entries(ov)) {
      if (!o.skip && o.date === key) out.push({ t, nat, start: toMin(o.start), end: toMin(o.end), moved: true, claim: !!o.claim });
    }
  }
  return out;
}

/* When you drag an event (or set its time by hand) the free-time block it lands in is given to it for
   that day: study sessions and auto-placed research go to other blocks or days. */
function claimedOn(key) {
  const avail = (state.availability[parse(key).getDay()] || []).map(w => [toMin(w.start), toMin(w.end)]).filter(([a, b]) => b > a);
  const out = [];
  for (const o of fixedOccurrencesOn(key)) {
    if (!o.claim) continue;
    out.push([o.start, o.end]);
    for (const [a, b] of avail) if (a < o.end && o.start < b) out.push([a, b]);
  }
  return out;
}

/* Flexible research: "give me 2h on Tue & Thu" — each day it's slotted into the first open gap
   that doesn't clash with classes, events, other research or sessions you've placed/done.
   Free time is tried first; if that's full, any open gap inside the research's time range. */
const flexCache = new Map();
function flexOn(key) {
  if (flexCache.has(key)) return flexCache.get(key);
  const res = { placed: [], unfit: [] };
  flexCache.set(key, res);
  const list = state.tasks.filter(t => isFlex(t) && naturalOn(t, key) && !(t.ov || {})[key]);
  if (!list.length || state.blocked.includes(key)) return res;
  const buf = state.settings.classBuffer || 0;
  const busy = [
    ...meetingsOn(key).map(x => [x.start - buf, x.end + buf]),
    ...fixedOccurrencesOn(key).map(o => [o.start, o.end]),
    ...claimedOn(key),
    ...lifeOn(key),
    ...[...state.log, ...(state.pins || []), ...state.skips].filter(b => b.date === key).map(b => [toMin(b.start), toMin(b.end)]),
  ];
  const avail = joinWins(state.availability[parse(key).getDay()]);
  const firstFit = (ivs, need) => ivs.sort((a, b) => a[0] - b[0]).find(([a, b]) => b - a >= need)?.[0];
  for (const t of list) {
    const need = Math.max(15, t.mins || 60), lo = toMin(t.winStart || '08:00'), hi = toMin(t.winEnd || '22:00');
    const taken = [...busy, ...res.placed.map(o => [o.start, o.end])];
    const inRange = ivs => ivs.map(([a, b]) => [Math.max(a, lo), Math.min(b, hi)]).filter(([a, b]) => b > a);
    let s = firstFit(subtract(inRange(avail), taken), need);
    if (s == null) s = firstFit(subtract([[lo, hi]], taken), need);
    if (s == null) res.unfit.push(t);
    else res.placed.push({ t, nat: key, start: s, end: s + need, flex: true });
  }
  return res;
}

// special dates on a day: all-day ones (heads-up only) and ones with a time slot
function specialsOn(key) {
  const allDay = state.tasks.filter(t => t.type === 'special' && t.allDay && naturalOn(t, key) && !t.ov?.[key]?.skip)
    .map(t => ({ t, allDay: true, start: -1 }));
  const timed = occurrencesOn(key).filter(o => o.t.type === 'special');
  return [...allDay, ...timed];
}
const specialColor = t => t.courseId ? course(t.courseId).color : TYPES.special.color;
function specialChip(o) {
  const t = o.t, when = o.allDay ? 'All day' : `${fmt(o.start)} – ${fmt(o.end)}`;
  return `<div class="chip special ${o.allDay ? 'allday' : ''}" style="--c:${specialColor(t)}" data-task="${t.id}" title="${esc(t.title)} · ${when}${t.notes ? ' · ' + esc(t.notes) : ''}">
    <span class="ic">✧</span>${o.allDay ? '' : `<span class="ctm">${fmt(o.start)}</span>`}${esc(t.title)}</div>`;
}

// everything research/event-like happening on a date
function occurrencesOn(key) {
  return [...fixedOccurrencesOn(key), ...flexOn(key).placed].filter(o => o.end > o.start).sort((a, b) => a.start - b.start);
}
// free-time windows on a date, minus classes (with travel buffer), events/research and any extra busy ranges
// "Right now" life time (gym, work, family…) and "done for today" blocks on a date
const lifeBlocks = key => (state.life || []).filter(b => b.date === key);
const lifeOn = key => lifeBlocks(key).map(b => [toMin(b.start), toMin(b.end)]);
function freeOn(key, extra = []) {
  if (state.blocked.includes(key)) return [];
  const buf = state.settings.classBuffer || 0;
  const ivs = joinWins(state.availability[parse(key).getDay()]);
  return subtract(ivs, [
    ...meetingsOn(key).map(x => [x.start - buf, x.end + buf]),
    ...occurrencesOn(key).map(o => [o.start, o.end]),
    ...claimedOn(key),
    ...lifeOn(key),
    ...extra,
  ]);
}

/* ---------- weekly goals ---------- */
const weekKey = d => ymd(startOfWeek(typeof d === 'string' ? parse(d) : d));
function goalTargets() {
  return [
    ...state.courses.map(c => ({ id: c.id, name: c.name || 'Untitled course', color: c.color })),
    ...state.tasks.filter(t => t.type === 'research').map(t => ({ id: t.id, name: `${TYPES.research.icon} ${t.title}`, color: t.courseId ? course(t.courseId).color : TYPES.research.color })),
    { id: '_', name: 'General', color: '#cbd5e1' },
  ];
}
const goalLines = (wk, id) => (state.goals?.[wk]?.text?.[id] || '').split('\n').map(s => s.trim()).filter(Boolean);
const goalDone = (wk, id, line) => !!state.goals?.[wk]?.done?.[`${id}|${line}`];
// first target (in order) that has goals this week
function goalsFor(dateKey, ids) {
  const wk = weekKey(dateKey);
  for (const id of ids) {
    if (!id) continue;
    const lines = goalLines(wk, id);
    if (lines.length) return { id, wk, lines };
  }
  return null;
}
function goalHtml(g, h) {
  if (!g || h < 70) return '';
  const open = g.lines.filter(l => !goalDone(g.wk, g.id, l));
  return `<div class="b-goal">🎯 ${open.length ? open.map(esc).join(' · ') : 'Week goals done ✓'}</div>`;
}

/* =========================================================
   Scheduler
   Splits each task's remaining hours into focused sessions
   inside your free-time windows. At each opening it picks
   the task with the highest "pressure" =
       minutes still needed / free minutes left before its target
   Target = end of the day before it's due (buffer), so you
   finish early. Sessions of one task are spread across days.
   ========================================================= */
// the most study for one day, plus anything you agreed to add to just that day
const limitFor = key => state.settings.dayLimit ? state.settings.dayLimit + (state.overLimit?.[key] || 0) : Infinity;
const studyOn = (p, key) => state.log.filter(l => l.date === key).reduce((a, l) => a + toMin(l.end) - toMin(l.start), 0)
  + p.sessions.filter(x => x.date === key).reduce((a, x) => a + x.end - x.start, 0);
// less: { taskId: minutes } plans as if that much less were needed (for comparing plans without changing anything)
function schedule(less = {}) {
  // what a plan costs: time that doesn't fit, plus time past your daily limit
  const p = planOnce(less), short = x => Object.values(x.risk).reduce((a, m) => a + m, 0) + Object.values(x.over).reduce((a, o) => a + o.min, 0);
  if (!state.settings.dayLimit || !short(p)) return p;
  // with a daily limit there's less room to mix subjects: if something came up short, try strictly by due date
  const strict = planOnce(less, true);
  return short(strict) < short(p) ? strict : p;
}
function planOnce(less, strict = false, noLimit = false) {
  const S = state.settings;
  const now = nowAbs();
  const start = Math.ceil(now / 15) * 15;
  const today = dayNum(todayStr());

  // sessions you dragged somewhere are "pinned": kept exactly where you put them
  const pins = (state.pins || []).filter(p => {
    const t = task(p.taskId);
    return t && !t.done && isDeadline(t) && dayNum(p.date) * 1440 + toMin(p.end) > now
      && dayNum(p.date) * 1440 + toMin(p.end) <= dueAbs(t);   // study placed after it's due/after the test doesn't count
  });
  const pinnedMin = {};
  for (const p of pins) pinnedMin[p.taskId] = (pinnedMin[p.taskId] || 0) + toMin(p.end) - toMin(p.start);
  const sessions = pins.map(p => ({
    id: 'pin:' + p.id, pinId: p.id, pinned: true, taskId: p.taskId,
    abs: dayNum(p.date) * 1440 + toMin(p.start), date: p.date, start: toMin(p.start), end: toMin(p.end),
  }));

  const overdue = [];
  const jobs = [];
  for (const t of state.tasks) {
    if (t.done || !isDeadline(t)) continue;
    const extra = (pinnedMin[t.id] || 0) + (less[t.id] || 0), rem = leftMin(t, extra);
    const hard = dueAbs(t);
    if (hard <= now) { overdue.push(t.id); continue; }
    if (rem <= 0) continue;
    const soft = Math.min(hard, (dayNum(t.due) - S.bufferDays) * 1440 + 1440);
    const base = { t, hard, soft, opens: t.opens ? dayNum(t.opens) * 1440 : 0, imp: impFactor(t), perDay: {} };
    if (!stepsOf(t)) { jobs.push({ ...base, rem }); continue; }
    // milestones are worked on in order, each aiming to be done by its own date
    let prev = null;
    for (const { step, left } of stepsLeft(t, extra)) {
      if (left <= 0) continue;
      jobs.push(prev = { ...base, step, rem: left, after: prev, aim: Math.min(soft, dayNum(step.due) * 1440 + 1440) });
    }
  }

  // occupied time: completed sessions, pinned sessions + slots you said you can't make
  const busy = {};
  for (const b of [...state.log, ...state.skips, ...pins]) (busy[b.date] ||= []).push([toMin(b.start), toMin(b.end)]);

  // free windows from now until the last deadline
  const lastDay = jobs.length ? Math.floor(Math.max(...jobs.map(j => j.hard)) / 1440) : -1;
  const wins = [];
  for (let dn = today; dn <= lastDay; dn++) {
    const key = ymd(fromDayNum(dn));
    for (const [a, b] of freeOn(key, busy[key] || [])) {
      const s = Math.max(dn * 1440 + a, start), e = dn * 1440 + b;
      if (e - s >= MIN_SESSION) wins.push({ s, e });
    }
  }
  wins.sort((x, y) => x.s - y.s);

  // study already done or fixed on a day counts toward that day's limit
  const used = {};
  for (const b of [...state.log, ...(state.pins || []).filter(p => { const t = task(p.taskId); return t && !t.done; })]) {
    const dn = dayNum(b.date); used[dn] = (used[dn] || 0) + toMin(b.end) - toMin(b.start);
  }
  const lim = {};   // worked out once per day: this is asked for a lot
  const roomOn = dn => Math.max(0, (lim[dn] ??= noLimit ? Infinity : limitFor(ymd(fromDayNum(dn)))) - (used[dn] || 0));

  const cap = (from, to) => {
    let m = 0, day = null, free = 0;
    for (const w of wins) {
      if (w.s >= to) break;
      const add = Math.max(0, Math.min(w.e, to) - Math.max(w.s, from)); if (!add) continue;
      const dn = Math.floor(w.s / 1440);
      if (dn !== day) { if (free) m += Math.min(free, roomOn(day)); day = dn; free = 0; }
      free += add;
    }
    return free ? m + Math.min(free, roomOn(day)) : m;
  };

  // back-to-back study turns into a longer break after S.longAfter minutes (unless you chose to keep going)
  const longBreaks = [], keep = new Set(state.keepGoing || []);
  let runMin = 0, lastEnd = null;
  for (const w of wins) {
    let t = w.s;
    while (w.e - t >= MIN_SESSION) {
      const dn = Math.floor(t / 1440), dayLeft = roomOn(dn);
      if (dayLeft < MIN_SESSION) break;                     // this day has reached your limit
      const cont = lastEnd != null && Math.floor(lastEnd / 1440) === dn && t - lastEnd <= (S.breakMin || 0) + 5;
      if (!cont) runMin = 0;
      if (S.longAfter && cont && runMin >= S.longAfter) {
        const at = lastEnd - dn * 1440, key = `${ymd(fromDayNum(dn))}|${hm(at)}`;
        runMin = 0;
        if (!keep.has(key)) {
          longBreaks.push({ key, date: ymd(fromDayNum(dn)), start: at, end: at + S.longBreak });
          t = Math.max(t, lastEnd + S.longBreak);
          continue;
        }
      }
      let best = null, bestScore = -1;
      for (const j of jobs) {
        if (j.rem <= 0) continue;
        if (t + Math.min(j.rem, MIN_SESSION) > j.hard) continue;
        if (t < j.opens || j.after?.rem > 0) continue;      // not handed out yet / an earlier milestone comes first
        const aim = j.aim ?? j.soft, target = t < aim ? aim : t < j.soft ? j.soft : j.hard;
        let score = j.rem / Math.max(cap(t, target), 1);
        if (t >= j.soft) score += 1;                       // past the buffer: urgent
        else if (t >= aim) score += 0.3;                   // milestone date slipped: catch up
        const today_n = j.perDay[dn] || 0;
        if (!strict && today_n >= 2 && score < 0.9) continue;          // don't grind one subject all night
        if (today_n >= 1 && score < 0.9) score *= 0.35;     // prefer variety
        score *= score < 0.9 ? j.imp : 1 + (j.imp - 1) / 4; // important work goes first, but never at the cost of a close deadline
        if (strict) score = 1e9 - j.hard;                   // soonest due first, nothing else matters
        if (score > bestScore + 1e-9 || (best && Math.abs(score - bestScore) < 1e-9 && j.hard < best.hard)) {
          best = j; bestScore = score;
        }
      }
      if (!best) break;
      const room = Math.min(w.e - t, best.hard - t, dayLeft);
      let len = Math.min(S.maxSession, room);
      const remRounded = Math.max(MIN_SESSION, Math.ceil(best.rem / 5) * 5);
      if (remRounded <= len) len = remRounded;                                   // finish it off
      else if (remRounded - len < MIN_SESSION && remRounded <= room) len = remRounded; // absorb a tiny leftover
      else if (best.rem - len > 0 && best.rem - len < MIN_SESSION && len - MIN_SESSION >= MIN_SESSION) len -= MIN_SESSION; // leave a usable chunk
      const sMin = t - dn * 1440;
      sessions.push({ id: `${best.t.id}@${t}`, taskId: best.t.id, abs: t, date: ymd(fromDayNum(dn)), start: sMin, end: sMin + len, step: best.step?.id });
      best.rem -= len; used[dn] = (used[dn] || 0) + len;
      best.perDay[dn] = (best.perDay[dn] || 0) + 1;
      runMin += len; lastEnd = t + len;
      t += len + S.breakMin;
    }
  }

  /* Deadlines win: an assignment that won't fit under the daily limit goes past it, by only what's missing, on the
     lightest days first. Study for a quiz or exam stays under the limit (it can be let go; an assignment can't). */
  const over = {};
  if (S.dayLimit && !noLimit) {
    // you've already done your limit today: only come back to tonight if no other day works
    const didToday = logMin(state.log.filter(l => l.date === todayStr())) >= limitFor(todayStr());
    const endOfStep = id => Math.max(0, ...sessions.filter(x => x.step === id).map(x => x.abs + x.end - x.start));
    for (const j of jobs.filter(j => j.rem > 0 && isWork(j.t.type)).sort((a, b) => a.hard - b.hard)) {
      while (j.rem > 0 && !(j.after?.rem > 0)) {
        const from = Math.max(j.opens, j.after ? endOfStep(j.after.step.id) : 0), need = Math.max(MIN_SESSION, Math.ceil(j.rem / 5) * 5);
        let gap = null;
        for (const w of wins) {
          if (w.s >= j.hard) break;
          const dn = Math.floor(w.s / 1440), day = dn * 1440, load = (used[dn] || 0) + (dn === today && didToday ? 1e5 : 0);
          if (gap && load >= gap.load) continue;
          const taken = sessions.filter(x => x.abs < w.e && w.s < x.abs + x.end - x.start + S.breakMin).map(x => [x.abs - day - S.breakMin, x.abs - day + x.end - x.start + S.breakMin]);
          const hit = subtract([[Math.max(w.s, from) - day, Math.min(w.e, j.hard) - day]].filter(([a, b]) => b > a), taken).find(([a, b]) => b - a >= MIN_SESSION);
          if (hit) gap = { dn, load, s: hit[0], room: hit[1] - hit[0] };
        }
        if (!gap) break;
        let len = Math.min(need, gap.room, S.maxSession);
        if (need - len > 0 && need - len < MIN_SESSION) len = need <= gap.room ? need : Math.max(MIN_SESSION, len - MIN_SESSION);
        const date = ymd(fromDayNum(gap.dn));
        sessions.push({ id: `${j.t.id}@${gap.dn * 1440 + gap.s}`, taskId: j.t.id, abs: gap.dn * 1440 + gap.s, date, start: gap.s, end: gap.s + len, step: j.step?.id, over: true });
        j.rem -= len; used[gap.dn] = (used[gap.dn] || 0) + len;
        const past = used[gap.dn] - limitFor(date);
        if (past > 0) { const o = over[date] ||= { min: 0, ids: [] }; o.min = past; if (!o.ids.includes(j.t.id)) o.ids.push(j.t.id); }
      }
    }
  }

  // name the sessions so each one has a clear purpose
  sessions.sort((a, b) => a.abs - b.abs);
  const byTask = {}, late = {};
  for (const s of sessions) (byTask[s.taskId] ||= []).push(s);
  for (const [id, list] of Object.entries(byTask)) {
    const tk = task(id), n = list.length;
    list.forEach((s, i) => {
      const last = i === n - 1, part = n > 1 ? ` · ${i + 1}/${n}` : '';
      s.final = last;
      const st = stepsOf(tk) && (tk.steps.find(x => x.id === s.step) || openSteps(tk)[0]);
      if (st) {
        s.label = `Step ${stepNo(tk, st)}: ${st.title}`;
        if (s.step && s.abs + s.end - s.start > dayNum(st.due) * 1440 + 1440) late[id] ||= st.title;
        return;
      }
      if (tk.type === 'exam') s.label = last ? 'Practice test + final review' : (i === n - 2 && n > 2 ? 'Active recall + weak spots' + part : 'Review' + part);
      else if (tk.type === 'quiz') s.label = last ? 'Self-quiz' : 'Quiz prep' + part;
      else s.label = last ? 'Finish + submit' : (i === 0 ? 'Kick-off: outline & plan' + part : 'Work session' + part);
    });
  }

  const risk = {};
  for (const j of jobs) if (j.rem > 0) risk[j.t.id] = (risk[j.t.id] || 0) + j.rem;
  return { sessions, risk, overdue, longBreaks, late, over };
}

/* ---------- "Right now" mode ---------- */
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
function activeLife() {
  const m = nowMin();
  return lifeBlocks(todayStr()).find(b => toMin(b.start) <= m && m < toMin(b.end));
}
function currentMode() {
  const b = activeLife();
  if (b) return { kind: b.kind === 'off' ? 'off' : 'life', block: b };
  if (ui.schoolPick && Date.now() - ui.schoolPick < 2 * 3600e3) return { kind: 'school' };   // you picked School yourself
  const m = nowMin(), inFree = (state.availability[new Date().getDay()] || []).some(w => toMin(w.start) <= m && m < toMin(w.end));
  return { kind: inFree && !state.blocked.includes(todayStr()) ? 'school' : 'life', auto: true };
}
function renderMode() {
  const el = $('#modePill'); if (!el) return;
  const m = currentMode();
  el.className = `ghost modepill m-${m.kind}${m.auto ? ' auto' : ''}`;
  el.innerHTML = m.kind === 'off' ? '🌙 Rough day ▾'
    : m.kind === 'life' && !m.auto ? `🏠 ${esc(m.block.label)} · until ${fmt(toMin(m.block.end))} ▾`
    : m.kind === 'life' ? '🏠 Life ▾' : '🎓 School ▾';
  el.title = m.auto ? (m.kind === 'school' ? 'You\'re in your study hours. Click if you\'re doing something else.' : 'Outside your study hours') : 'Click to change what you\'re doing';
}
function startLife(mins, label, kind = 'life') {
  // resting tonight already: going out doesn't bring the study back
  if (kind === 'life' && activeLife()?.kind === 'off') { hidePop(); return toast('🌙 You\'re already resting tonight, so nothing is in the way.'); }
  ui.schoolPick = 0;
  const key = todayStr(), m = nowMin(), start = Math.floor(m / 5) * 5;
  let end;
  if (kind === 'off') end = 1439;
  else if (mins === 'tonight') {
    const lastFree = Math.max(0, ...(state.availability[new Date().getDay()] || []).map(w => toMin(w.end)));
    end = lastFree > m + 30 ? lastFree : 1439;
  } else end = Math.min(1439, start + Number(mins));
  // in the middle of a study block: count the part you already did
  const live = plan.sessions.find(x => x.date === key && x.start < start && m < x.end);
  const did = live && start - live.start >= 5 ? start - live.start : 0;
  const change = {};   // what this did, so a rough day can be undone
  if (did) { change.log = uid(); state.log.push({ id: change.log, taskId: live.taskId, date: key, start: hm(live.start), end: hm(start) }); }
  const cur = activeLife();
  if (cur) change.cur = { ...cur };
  if (cur) { cur.end = hm(start); if (toMin(cur.end) - toMin(cur.start) < 5) state.life = state.life.filter(b => b !== cur); }
  const had = new Set(state.moved || []);
  const moved = plan.sessions.filter(x => x.date === key && x.start < end && start < x.end && x.abs + (x.end - x.start) > nowAbs()).length;
  for (const x of plan.sessions) if (x.date === key && x.start < end && start < x.end && x.end > m) noteMoved(x.taskId, key, Math.max(x.start, x === live ? start : 0), x.end);
  (state.life ||= []).push({ id: uid(), date: key, start: hm(start), end: hm(end), label: kind === 'off' ? 'Rough day' : label || 'Life', kind });
  change.life = state.life[state.life.length - 1].id;
  const hit = p => p.date === key && toMin(p.start) < end && start < toMin(p.end);
  change.pins = (state.pins || []).filter(hit);
  change.moved = (state.moved || []).filter(x => !had.has(x));
  state.pins = (state.pins || []).filter(p => !hit(p));
  if (kind === 'off') return change;
  save(); hidePop(); render();
  const kept = did ? ` Logged the ${dur(did)} you already did.` : '';
  toast(`🏠 ${label || 'Life'} until ${fmt(end)}.${moved ? ` ${moved} study session${moved > 1 ? 's' : ''} moved out of the way.` : ''} Study reminders are paused.${kept}`);
}

/* ---------- school vs life balance ---------- */
function balanceOf(key) {
  const occ = occurrencesOn(key);
  const school = meetingsOn(key).reduce((a, x) => a + x.end - x.start, 0)
    + plan.sessions.filter(x => x.date === key).reduce((a, x) => a + x.end - x.start, 0)
    + state.log.filter(l => l.date === key).reduce((a, l) => a + toMin(l.end) - toMin(l.start), 0)
    + occ.filter(o => o.t.type === 'research').reduce((a, o) => a + o.end - o.start, 0);
  const life = lifeOn(key).reduce((a, [x, y]) => a + y - x, 0)
    + occ.filter(o => o.t.type !== 'research').reduce((a, o) => a + o.end - o.start, 0);
  return { school, life };
}
function weekBalance(ws) {
  const S = state.settings, waking = (S.wakeHours || 16) * 60, max = (S.schoolMax || 10) * 60;
  const days = [...Array(7)].map((_, i) => { const key = ymd(addDays(ws, i)); return { key, ...balanceOf(key) }; });
  const risk = [];
  let run = [];
  for (const d of [...days, { school: 0 }]) {
    if (d.school >= max) run.push(d.key);
    else { if (run.length >= 3) risk.push(...run); run = []; }
  }
  const school = days.reduce((a, d) => a + d.school, 0), life = days.reduce((a, d) => a + d.life, 0);
  return { days, school, life, waking: waking * 7, risk, max };
}

/* =========================================================
   Rendering
   ========================================================= */
function render() {
  applyTheme(); applyTextSize(); PPM = 1.1 * Math.max(1, textScale());
  flexCache.clear();
  // left open past midnight: if you were looking at the current week/month, stay on the current one
  const today = todayStr();
  if (ui.day && ui.day !== today) {
    const was = parse(ui.day), a = ui.anchor;
    if (ui.mode === 'week' ? weekKey(a) === weekKey(was) : a.getMonth() === was.getMonth() && a.getFullYear() === was.getFullYear()) {
      if (weekKey(was) !== weekKey(new Date())) ui.scrolled = false;
      ui.anchor = new Date();
    }
  }
  ui.day = today;
  if (settleTests()) save();
  plan = schedule();
  if (lockStartedBlocks()) { save(); plan = schedule(); }
  snapBlocks();
  $$('#viewSeg button').forEach(b => b.classList.toggle('on', b.dataset.view === ui.mode));
  renderBanner();
  renderMode();
  renderNext();
  renderToday();
  renderGoals();
  renderDeadlines();
  renderSky(); renderStats(); applySideOrder(); applyFolds();
  if (ui.mode === 'week') renderWeek(); else renderMonth();
  renderCheckin(); renderReplan();
  if (focus) drawFocus();
  watchFinish();
}

/* ---------- themes ----------
   A theme is a handful of colors. Holiday ones also have an emblem on the logo and something drifting in the
   background, and can switch on by themselves around their dates. */
const THEMES = {
  nebula: { name: 'Nebula', sub: 'the original', accent: '#8b5cf6', mid: '#6366f1', accent2: '#22d3ee' },
  ocean: { name: 'Ocean', sub: 'deep blue', bg: '#06101a', accent: '#0ea5e9', mid: '#0284c7', accent2: '#2dd4bf', accent3: '#818cf8', soft: '#bae6fd', glow: ['#075985', '#0f766e', '#1e40af'] },
  forest: { name: 'Forest', sub: 'quiet green', bg: '#08120d', accent: '#22a565', mid: '#15803d', accent2: '#a3e635', accent3: '#2dd4bf', soft: '#bbf7d0', glow: ['#14532d', '#3f6212', '#0f766e'] },
  sunset: { name: 'Sunset', sub: 'warm orange', bg: '#150b10', accent: '#f97316', mid: '#e11d48', accent2: '#fbbf24', accent3: '#f472b6', soft: '#fed7aa', glow: ['#9a3412', '#9d174d', '#92400e'] },
  rose: { name: 'Rose', sub: 'soft pink', bg: '#140a12', accent: '#e85d9a', mid: '#c026d3', accent2: '#fda4af', accent3: '#c084fc', soft: '#fbcfe8', glow: ['#9d174d', '#86198f', '#9f1239'] },
  coffee: { name: 'Coffee', sub: 'cozy brown', bg: '#120d0a', accent: '#b9773f', mid: '#92582a', accent2: '#e7c9a0', accent3: '#d97757', soft: '#f1dcc0', glow: ['#5b3416', '#6b4423', '#7c2d12'] },
  midnight: { name: 'Midnight', sub: 'calm, almost no color', bg: '#07080b', accent: '#64748b', mid: '#475569', accent2: '#cbd5e1', accent3: '#94a3b8', soft: '#e2e8f0', glow: ['#1e293b', '#1f2937', '#111827'] },
  winter: { name: 'Christmas', holiday: true, when: 'Dec 10 – 29', icon: '🎄', fall: '❄❄❅❆', tint: '#e0f2fe', bg: '#07110f', accent: '#1f9d55', mid: '#15803d', accent2: '#ef4444', accent3: '#fbbf24', soft: '#dcfce7', glow: ['#14532d', '#7f1d1d', '#164e63'] },
  newyear: { name: 'New Year', holiday: true, when: 'Dec 30 – Jan 2', icon: '🎆', fall: '✨✦✧⋆', bg: '#0a0a12', accent: '#c9962b', mid: '#a16207', accent2: '#e2e8f0', accent3: '#a78bfa', soft: '#fde68a', glow: ['#713f12', '#312e81', '#854d0e'] },
  valentine: { name: "Valentine's", holiday: true, when: 'Feb 7 – 14', icon: '💘', fall: '♥♡♥❥', bg: '#16080e', accent: '#ec4899', mid: '#db2777', accent2: '#fb7185', accent3: '#f0abfc', soft: '#fbcfe8', glow: ['#9d174d', '#881337', '#86198f'] },
  patrick: { name: "St. Patrick's", holiday: true, when: 'Mar 14 – 17', icon: '☘️', fall: '☘☘🍀', bg: '#06120a', accent: '#16a34a', mid: '#15803d', accent2: '#facc15', accent3: '#fb923c', soft: '#bbf7d0', glow: ['#14532d', '#365314', '#854d0e'] },
  easter: { name: 'Easter', holiday: true, when: 'the week of Easter', icon: '🐣', fall: '🌸🌷🌼', bg: '#0e0c18', accent: '#a78bfa', mid: '#8b5cf6', accent2: '#86efac', accent3: '#f9a8d4', soft: '#e9d5ff', glow: ['#5b21b6', '#166534', '#9d174d'] },
  july4: { name: '4th of July', holiday: true, when: 'Jul 1 – 5', icon: '🎇', fall: '★☆✦', bg: '#070b18', accent: '#3b82f6', mid: '#2563eb', accent2: '#ef4444', accent3: '#f8fafc', soft: '#dbeafe', glow: ['#1e3a8a', '#7f1d1d', '#1e40af'] },
  halloween: { name: 'Halloween', holiday: true, when: 'Oct 15 – 31', icon: '🎃', fall: '🦇👻🍬', bg: '#0f0a12', accent: '#f97316', mid: '#c2410c', accent2: '#a855f7', accent3: '#84cc16', soft: '#fed7aa', glow: ['#7c2d12', '#581c87', '#3f6212'] },
  thanks: { name: 'Thanksgiving', holiday: true, when: 'the week of Thanksgiving', icon: '🦃', fall: '🍂🍁🍂', bg: '#130c07', accent: '#d97706', mid: '#b45309', accent2: '#e0633a', accent3: '#facc15', soft: '#fde68a', glow: ['#78350f', '#7c2d12', '#713f12'] },
  lunar: { name: 'Lunar New Year', holiday: true, icon: '🏮', fall: '🏮✨🌸', bg: '#150707', accent: '#dc2626', mid: '#b91c1c', accent2: '#fbbf24', accent3: '#fb7185', soft: '#fecaca', glow: ['#7f1d1d', '#854d0e', '#991b1b'] },
  diwali: { name: 'Diwali', holiday: true, icon: '🪔', fall: '✨🪔✦', bg: '#120a14', accent: '#e58a0b', mid: '#c2410c', accent2: '#e879f9', accent3: '#facc15', soft: '#fde68a', glow: ['#92400e', '#86198f', '#9a3412'] },
  hanukkah: { name: 'Hanukkah', holiday: true, icon: '🕎', fall: '✡✦✧', bg: '#070c18', accent: '#3b82f6', mid: '#1d4ed8', accent2: '#cbd5e1', accent3: '#fbbf24', soft: '#dbeafe', glow: ['#1e3a8a', '#334155', '#1e40af'] },
};
function easterOf(y) {   // the usual church calendar calculation
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return new Date(y, Math.floor(n / 31) - 1, n % 31 + 1);
}
function currentHoliday(d = new Date()) {
  const y = d.getFullYear(), md = (d.getMonth() + 1) * 100 + d.getDate(), day = dayNum(ymd(d)), within = (x, before, after) => day >= dayNum(ymd(x)) - before && day <= dayNum(ymd(x)) + after;
  if (md >= 1230 || md <= 102) return 'newyear';
  if (md >= 1210) return 'winter';
  if (md >= 207 && md <= 214) return 'valentine';
  if (md >= 314 && md <= 317) return 'patrick';
  if (md >= 701 && md <= 705) return 'july4';
  if (md >= 1015 && md <= 1031) return 'halloween';
  if (within(easterOf(y), 6, 1)) return 'easter';
  const nov1 = new Date(y, 10, 1), turkey = new Date(y, 10, 1 + (4 - nov1.getDay() + 7) % 7 + 21);
  return within(turkey, 4, 1) ? 'thanks' : null;
}
// picking a theme during a holiday wins until that holiday is over
const holidayKey = () => { const h = currentHoliday(), d = new Date(); return h && `${h}-${d.getMonth() ? d.getFullYear() : h === 'newyear' ? d.getFullYear() - 1 : d.getFullYear()}`; };
function shownTheme() {
  const S = state.settings, h = S.autoHoliday && state.holidaySkip !== holidayKey() ? currentHoliday() : null;
  return h || (THEMES[S.theme] ? S.theme : 'nebula');
}
let themeOn = '';
function applyTheme() {
  const id = shownTheme(), t = THEMES[id], key = id + (state.settings.decor ? '+' : ''), root = document.documentElement;
  if (key === themeOn) return;
  themeOn = key;
  const set = (n, v) => v ? root.style.setProperty(n, v) : root.style.removeProperty(n);
  if (id === 'nebula') delete root.dataset.theme; else root.dataset.theme = id;
  const own = id === 'nebula' ? {} : t;
  set('--bg', own.bg); set('--accent', own.accent); set('--accent-mid', own.mid); set('--accent-2', own.accent2); set('--accent-3', own.accent3); set('--accent-soft', own.soft);
  [1, 2, 3].forEach(n => set('--glow-' + n, own.glow?.[n - 1]));
  const logo = $('.logo'); if (t.icon) logo.dataset.emblem = t.icon; else delete logo.dataset.emblem;
  $('.decor')?.remove();
  if (t.fall && state.settings.decor) {
    const el = document.createElement('div'), ch = [...t.fall]; el.className = 'decor'; el.setAttribute('aria-hidden', 'true');
    el.innerHTML = Array.from({ length: 14 }, (_, i) => `<span style="left:${(i * 37 + 5) % 98}%;font-size:${12 + i * 7 % 13}px;--o:${(0.28 + i * 3 % 5 * 0.07).toFixed(2)};color:color-mix(in srgb, ${t.tint || (i % 2 ? t.accent2 : t.soft)} 80%, white);animation-duration:${22 + i * 5 % 17}s;animation-delay:-${i * 11 % 37}s">${ch[i % ch.length]}</span>`).join('');
    $('.aurora').after(el);
  }
}

const applyTextSize = () => document.documentElement.style.setProperty('--ts', textScale());

function renderBanner() {
  const el = $('#banner');
  if (loadIssue) { el.innerHTML = recoverBanner(); return; }
  const riskIds = Object.keys(plan.risk);
  let html = desktopBanner();
  if (!state.limitSeen && !state.demo && state.tasks.length && state.settings.dayLimit) {
    html += `<div class="banner"><span>🌙 Your plan now stops at ${dur(state.settings.dayLimit)} of study a day, so a bad day has somewhere to go.</span><span class="grow"></span>
      <button class="ghost sm" data-act="limitChange">Change</button><button class="primary sm" data-act="limitOk">OK</button></div>`;
  }
  // Saturday (for the coming week) or the start of the week: one screen to plan it
  const pw = planWeekKey();
  if (!state.weekPlanned?.[pw] && !state.goalsDismissed?.[pw] && (state.courses.length || state.tasks.length)) {
    const wl = weekLoad(parse(pw));
    html += `<div class="banner goal"><span>🗓 ${new Date().getDay() === 6 ? 'New week tomorrow' : 'New week'}! Take 2 minutes to plan it: check what's due, confirm your free time and set goals.
      <i class="wkload ld-${wl.lvl}">${LOAD_WORD[wl.lvl]} week</i></span><span class="grow"></span>
      <button class="ghost sm" data-act="dismissGoals">Not now</button><button class="primary sm" data-act="planWeek">Plan my week</button></div>`;
  }
  // backup nudge after 30 days (an online backup through phone sync counts)
  const onlineBackup = sync.opts?.backup && sync.lastSync && Date.now() - sync.lastSync < 3 * 864e5;
  const since = Math.floor((Date.now() - (state.lastBackup || state.created || Date.now())) / 864e5);
  if (!state.demo && state.tasks.length && !onlineBackup && !recentAutoBackup() && since >= 30 && !(state.backupSnooze > Date.now())) {
    html += `<div class="banner"><span>💾 ${state.lastBackup ? `It's been ${since} days since your last backup.` : `You haven't backed up your planner yet.`} Save a copy in case this browser gets cleared.</span><span class="grow"></span>
      <button class="ghost sm" data-act="snoozeBackup">In a week</button><button class="primary sm" data-act="export">⬇ Export backup</button></div>`;
  }
  const wb = weekBalance(startOfWeek(new Date())), upcomingRisk = wb.risk.filter(k => k >= todayStr());
  if (upcomingRisk.length && !state.burnoutDismissed?.[weekKey(new Date())]) {
    html += `<div class="banner warn"><span>🔥 Heads up: ${upcomingRisk.map(k => DOW[parse(k).getDay()]).join(', ')} each have ${state.settings.schoolMax}h+ of school back to back. That's a burnout risk. Consider taking an evening off or moving work to a lighter day.</span><span class="grow"></span>
      <button class="ghost sm" data-act="dismissBurnout">Got it</button><button class="primary sm" data-act="planWeek">Rebalance my week</button></div>`;
  }
  if (!state.demo) html += overBanner();
  if (state.demo) {
    html += `<div class="banner"><span>👋 You're looking at sample data so you can see how it works.</span><span class="grow"></span>
      <button class="ghost sm" data-act="startFresh">Start fresh with my own</button></div>`;
  } else if (riskIds.length) {
    html += shortBanner(riskIds.filter(id => !(plan.risk[id] <= state.shortOk?.[id])));
  }
  el.innerHTML = html;
  // several at once push the calendar down: show the most important one, and the rest behind "+2 more"
  const rank = b => BANNER_ORDER.findIndex(a => b.querySelector(`[data-act=${a}]`)), all = [...el.children].sort((a, b) => rank(a) - rank(b));
  if (all.length < 2) { ui.allBanners = false; return; }
  all.forEach((b, i) => { el.append(b); b.classList.toggle('tucked', i > 0 && !ui.allBanners); });
  all[0].insertAdjacentHTML('beforeend', `<button class="link" data-act="moreBanners">${ui.allBanners ? 'Show less' : `+${all.length - 1} more`}</button>`);
}
const BANNER_ORDER = ['shortLeave', 'avail', 'overOk', 'limitOk', 'dismissBurnout', 'planWeek', 'startFresh', 'autoYes', 'export'];
// an assignment took a day past the limit: say so once, in one line
const overKey = () => Object.entries(plan.over).map(([k, o]) => k + o.ids.join()).join('|');
function overBanner() {
  const list = Object.entries(plan.over).sort(); if (!list.length || replanOpen() || state.overOk === overKey()) return '';
  const names = [...new Set(list.flatMap(([, o]) => o.ids))].map(id => esc(task(id).title)), where = k => dayName(k) === 'today' ? 'today' : `on ${dayName(k)}`;
  return `<div class="banner"><span>${names.slice(0, 2).join(' and ')}${names.length > 2 ? ` and ${names.length - 2} more` : ''} ${names.length > 1 ? 'need' : 'needs'} extra time to get done: ${list.slice(0, 3).map(([k, o], i) => `${dur(o.min)} over${i ? '' : ` your ${dur(limitFor(k))} limit`} ${where(k)}`).join(', ')}${list.length > 3 ? ` and ${list.length - 3} more days` : ''}.</span><span class="grow"></span>
    <button class="ghost sm" data-act="limitChange">Change limit</button><button class="primary sm" data-act="overOk">OK</button></div>`;
}
/* Work that doesn't fit. If your daily limit is the reason, ask about the soonest one: go past it on one day,
   or leave it short. If it wouldn't fit even without the limit, it needs more free time. */
let shortMemo = { key: '' };
function shortFacts() {
  const key = Math.floor(nowAbs() / 15) + JSON.stringify(state);
  if (shortMemo.key !== key) shortMemo = { key, free: state.settings.dayLimit ? planOnce({}, false, true).risk : plan.risk, over: {} };
  return shortMemo;
}
function shortBanner(riskIds) {
  let html = '';
  if (replanOpen() || !riskIds.length) return html;   // one question at a time: the rough day card is asking already
  const facts = shortFacts();
  const ask = riskIds.filter(id => !facts.free[id]).sort((a, b) => dueAbs(task(a)) - dueAbs(task(b)))[0];
  if (ask) {
    const t = task(ask), o = ask in facts.over ? facts.over[ask] : facts.over[ask] = overOption(t);
    html += `<div class="banner"><span>${esc(t.title)} is ${dur(plan.risk[ask])} short before ${t.due === todayStr() ? 'today\'s deadline' : dayName(t.due)}. Your ${dur(state.settings.dayLimit)} limit is holding.</span><span class="grow"></span>
      ${canLetGo(t) ? `<button class="ghost sm" data-act="shortGo" data-task="${ask}">Let it go</button>` : ''}
      <button class="ghost sm" data-act="shortLeave" data-task="${ask}">Leave it short</button>
      ${o ? `<button class="primary sm" data-act="shortOver" data-task="${ask}" data-day="${o.date}" data-min="${o.min}">Go over ${o.date === todayStr() ? 'today' : `on ${dayName(o.date)}`} by ${dur(o.min)}</button>`
        : '<button class="primary sm" data-act="limitChange">Change limit</button>'}</div>`;
  }
  riskIds = riskIds.filter(id => facts.free[id]);
  if (riskIds.length) {
    const short = riskIds.reduce((a, id) => a + plan.risk[id], 0);
    html += `<div class="banner warn"><span>⚠ Not enough free time to fully prepare for ${riskIds.length} deadline${riskIds.length > 1 ? 's' : ''}. You're ${dur(short)} short.</span>
      <span class="grow"></span><button class="ghost sm" data-act="avail">Add free time</button></div>`;
  }
  return html;
}

function renderGoals() {
  const wk = weekKey(new Date());
  const groups = goalTargets().map(g => ({ ...g, lines: goalLines(wk, g.id) })).filter(g => g.lines.length);
  const total = groups.reduce((a, g) => a + g.lines.length, 0);
  const done = groups.reduce((a, g) => a + g.lines.filter(l => goalDone(wk, g.id, l)).length, 0);
  $('#goalsHead').textContent = total ? `${done}/${total} done` : '';
  $('#goalsList').innerHTML = groups.length ? groups.map(g => `<div class="ggroup" style="--c:${g.color}">
      <div class="gname"><i></i>${esc(g.name)}</div>
      ${g.lines.map(l => {
        const d = goalDone(wk, g.id, l);
        return `<div class="gline ${d ? 'done' : ''}" data-act="toggleGoal" data-gid="${g.id}" data-line="${esc(l)}"><span class="ck">${d ? '✓' : ''}</span><span>${esc(l)}</span></div>`;
      }).join('')}</div>`).join('')
    : `<div class="empty">No goals set for this week yet.${leftoverCount(wk) ? ` ${leftoverCount(wk)} from last week ${leftoverCount(wk) > 1 ? "weren't" : "wasn't"} finished; you can repeat them.` : ''}</div><button class="ghost sm" data-act="goals" style="margin-top:6px">🎯 Set goals</button>`;
}

function renderNext() {
  const el = $('#nextCard'), now = nowAbs();
  const s = plan.sessions.find(x => x.abs - x.start + x.end > now);
  const kept = currentMode().kind === 'off' ? roughLeft() : [];
  if (kept.length) {
    const x = kept[0], t = task(x.taskId), more = new Set(kept.map(k => k.taskId)).size - 1, min = kept.filter(k => k.taskId === t.id).reduce((a, k) => a + k.end - Math.max(k.start, k.abs <= now ? nowMin() : 0), 0);
    el.style.setProperty('--c', course(t.courseId).color);
    el.innerHTML = `<div class="eyebrow">🌙 ${roughHead(kept)}</div><h4>${iconOf(t)}${esc(t.title)}</h4>
      <div class="count">${dur(min)}</div><div class="sub sm">${dueText(t)}${more ? `, then ${esc(task(kept.find(k => k.taskId !== t.id).taskId).title)}` : '. Everything else is out of the way.'}</div>
      <div class="row" style="margin-top:12px"><button class="primary" data-act="focusS" data-id="${x.id}">${x.abs <= now ? '▶ Focus' : '▶ Start now'}</button><button class="ghost" data-act="finishS" data-id="${x.id}">🎉 Finished it</button></div>
      ${canUndoRough() ? '<div class="row" style="margin-top:8px"><button class="ghost sm" data-act="undoRough">Undo rough day</button></div>' : ''}`;
    return;
  }
  if (currentMode().kind === 'off') {
    const soon = dueTomorrow()[0];
    el.style.setProperty('--c', '#818cf8');
    el.innerHTML = `<div class="eyebrow">Tonight</div><h4>🌙 Resting tonight</h4>
      <div class="sub">${s ? `Next up: ${esc(task(s.taskId).title)}, ${prettyDate(s.date)} at ${fmt(s.start)}.` : 'Nothing else is planned.'}</div>
      ${soon && soon.id !== s?.taskId ? `<div class="sub">⏳ ${esc(soon.title)} is ${dueText(soon)}.</div>` : ''}
      ${canUndoRough() ? '<div class="row" style="margin-top:12px"><button class="ghost" data-act="undoRough">Undo</button></div>' : ''}`;
    return;
  }
  if (!s) {
    el.style.setProperty('--c', '#34e0a1');
    const anyTasks = state.tasks.some(t => !t.done && isDeadline(t));
    el.innerHTML = `<div class="eyebrow">Up next</div><h4>${anyTasks ? 'Nothing scheduled' : 'All caught up ✨'}</h4>
      <div class="sub">${anyTasks ? 'Add free time so the planner can fit your work in.' : 'Add a deadline and your study plan appears here.'}</div>
      <div class="row" style="margin-top:12px"><button class="primary" data-act="${anyTasks ? 'avail' : 'add'}">${anyTasks ? 'Set free time' : '+ New deadline'}</button></div>`;
    return;
  }
  const tk = task(s.taskId), c = course(tk.courseId);
  const live = s.abs <= now;
  const delta = live ? (s.abs - s.start + s.end) - now : s.abs - now;
  const pct = Math.round(taskProgress(tk) * 100);
  el.style.setProperty('--c', c.color);
  el.innerHTML = `
    <div class="eyebrow">${live ? '● In progress' : 'Up next'} · ${courseName(c)}</div>
    <h4>${esc(tk.title)}</h4>
    <div class="sub">${esc(s.label)}</div>
    <div class="count">${live ? dur(delta) : countdown(delta)}<small>${live ? 'left in session' : ''}</small></div>
    <div class="sub sm">${s.date === todayStr() ? 'Today' : prettyDate(s.date)} · ${fmt(s.start)} – ${fmt(s.end)}</div>
    <div class="bar" title="${pct}% of ${tk.title} done"><i style="width:${pct}%"></i></div>
    <div class="row"><button class="primary" data-act="focusS" data-id="${s.id}" title="A quiet full-screen timer for this block">${live ? '▶ Focus' : '▶ Start now'}</button>
      <button class="ghost" data-act="doneS" data-id="${s.id}">✓ Mark done</button>
      <button class="ghost more" id="nextMore" data-act="nextMore" data-id="${s.id}" title="Push, finished it, can't make it" aria-label="More choices" aria-haspopup="true">⋯</button>
</div>
    ${s.date === todayStr() ? '<button class="ghost roughbtn" data-act="modeOff">🌙 Rough day<small>Clears tonight, except something due tomorrow</small></button>' : ''}`;
}

function countdown(m) {
  if (m < 60) return `in ${m}m`;
  if (m < 1440) return `in ${Math.floor(m / 60)}h ${m % 60}m`;
  const d = Math.floor(m / 1440);
  return `in ${d} day${d > 1 ? 's' : ''}`;
}

function renderToday() {
  const key = todayStr(), d = new Date();
  $('#todayDate').textContent = `${DOW_LONG[d.getDay()]}, ${MON[d.getMonth()]} ${d.getDate()}`;
  $('#wrapBtn').classList.toggle('hidden', d.getHours() < 17);
  const classes = [...(state.settings.showClasses === 0 ? [] : meetingsOn(key)), ...occurrencesOn(key).map(o => ({ occ: o, start: o.start, end: o.end })),
    ...lifeBlocks(key).map(b => ({ life: b, start: toMin(b.start), end: toMin(b.end) }))];
  const items = [
    ...state.log.filter(l => l.date === key).map(l => ({ done: true, id: l.id, taskId: l.taskId, start: toMin(l.start), end: toMin(l.end), label: 'Completed' })),
    ...plan.sessions.filter(s => s.date === key).map(s => ({ done: false, ...s })),
    ...pendingCheckins().filter(p => p.date === key).map(p => ({ ci: true, id: p.id, taskId: p.taskId, start: toMin(p.start), end: toMin(p.end), label: 'Ended · did you finish?' })),
  ];
  const specials = specialsOn(key).filter(o => o.allDay).map(o => `<div class="ti special" style="--c:${specialColor(o.t)}" data-task="${o.t.id}">
    <div class="sw"></div><div class="tt"><b>${esc(o.t.title)}</b><span>Special date · all day${o.t.notes ? ' · ' + esc(o.t.notes) : ''}</span></div>
    <div class="ck cl">✧</div></div>`);
  // what's due (or being sat) today, checked off when finished
  const dues = state.tasks.filter(t => isDeadline(t) && t.due === key).sort((a, b) => dueAbs(a) - dueAbs(b)).map(t => {
    const c = course(t.courseId), dm = toMin(t.dueTime);
    return `<div class="ti ${t.done ? 'done' : ''}" style="--c:${c.color}" data-task="${t.id}">
      <div class="sw"></div><div class="tt"><b>${TYPES[t.type].icon} ${esc(t.title)}</b><span>${isTest(t.type) ? `${TYPES[t.type].label} at` : 'Due'} ${fmt(dm)} · ${esc(c.name)}</span></div>
      <div class="ck">${t.done ? '✓' : ''}</div></div>`;
  });
  for (const { t, step } of stepsOn(key)) dues.push(`<div class="ti ${step.done ? 'done' : ''}" style="--c:${course(t.courseId).color}" data-task="${t.id}">
      <div class="sw"></div><div class="tt"><b>◇ ${esc(step.title)}</b><span>Milestone · ${esc(t.title)}</span></div>
      <div class="ck">${step.done ? '✓' : ''}</div></div>`);
  const dueRows = dues.length ? `<div class="tsec"><div class="tsec-h">⏳ Due today<span>${dues.length}</span></div>${dues.join('')}</div>` : '';
  if (!items.length && !classes.length && !specials.length && !dues.length) {
    $('#todayList').innerHTML = `<div class="empty">${state.blocked.includes(key) ? 'Day off. Rest up 🌙' : 'No classes or study sessions today.'}</div>`;
    return;
  }
  const total = items.reduce((a, i) => a + i.end - i.start, 0), doneM = items.filter(i => i.done).reduce((a, i) => a + i.end - i.start, 0);
  // one small section per kind of thing, each in time order
  const sec = (icon, title, rows, extra = '') => rows.length ? `<div class="tsec"><div class="tsec-h">${icon} ${title}<span>${rows.length}</span></div>${rows.join('')}${extra}</div>` : '';
  const byTime = (a, b) => a.start - b.start;
  // study (assignment, project, quiz & exam work) with the breaks between sessions
  let prevEnd = null;
  const study = items.sort(byTime).map(i => {
    const gap = prevEnd == null ? -1 : i.start - prevEnd; prevEnd = i.end;
    const lb = plan.longBreaks.find(b => b.date === key && b.start === i.start - gap);
    if (lb) return `<div class="ti brkrow long"><span>🧘 Long break · ${gap}m</span><button class="ghost sm" data-act="keepGoing" data-key="${lb.key}">Keep going</button></div>` + todayItem(i);
    if (gap > 0 && gap <= 30) return `<div class="ti brkrow"><span>☕ Break · ${gap}m</span></div>` + todayItem(i);
    return todayItem(i);
  });
  const classRows = classes.filter(x => !x.life && !x.occ).sort(byTime).map(({ c, m, start, end }) => `<div class="ti cls" style="--c:${c.color}" data-cls="${c.id}|${m.id}|${key}">
      <div class="sw"></div><div class="tt"><b>${courseName(c, 'Class')}</b><span>${fmt(start)} – ${fmt(end)} · ${esc(m.kind)}${m.place ? ' · ' + esc(m.place) : ''}</span></div>
      <div class="ck cl">🎓</div></div>`);
  const occRow = o => { const t = o.t, col = t.type === 'special' ? specialColor(t) : t.courseId ? course(t.courseId).color : TYPES[t.type].color;
    return `<div class="ti cls" style="--c:${col}" data-occ="${t.id}|${o.nat}">
      <div class="sw"></div><div class="tt"><b>${esc(t.title)}</b><span>${fmt(o.start)} – ${fmt(o.end)} · ${TYPES[t.type].label}</span></div>
      <div class="ck cl">${TYPES[t.type].icon}</div></div>`; };
  const occs = classes.filter(x => x.occ).map(x => x.occ).sort(byTime);
  const lifeRows = classes.filter(x => x.life).sort(byTime).map(({ life: b, start, end }) => `<div class="ti cls life" style="--c:${b.kind === 'off' ? '#818cf8' : '#5eead4'}" data-life="${b.id}">
      <div class="sw"></div><div class="tt"><b>${esc(b.label)}</b><span>${fmt(start)} – ${fmt(end)} · ${b.kind === 'off' ? 'Rest' : 'Life'}</span></div>
      <div class="ck cl">${b.kind === 'off' ? '🌙' : '🏠'}</div></div>`);
  $('#todayList').innerHTML = dueRows
    + sec('📚', 'Study', study, total ? `<div class="sm muted tsec-f">${dur(doneM)} of ${dur(total)} study done today</div>` : '')
    + sec('🎓', 'Classes', classRows)
    + sec('⚗', 'Research', occs.filter(o => o.t.type === 'research').map(occRow))
    + sec('✦', 'Events', [...specials, ...occs.filter(o => o.t.type !== 'research').map(occRow)])
    + sec('🏠', 'Life', lifeRows);
}

function todayItem(i) {
  const tk = task(i.taskId) || { title: '(deleted)', courseId: '' }, c = course(tk.courseId);
  return `<div class="ti ${i.done ? 'done' : ''} ${i.ci ? 'ci' : ''}" style="--c:${c.color}" ${i.ci ? `data-ci="${i.id}"` : i.done ? `data-log="${i.id}"` : `data-sid="${i.id}"`}>
    <div class="sw"></div><div class="tt"><b>${esc(tk.title)}</b><span>${fmt(i.start)} – ${fmt(i.end)} · ${esc(i.label)}</span></div>
    <div class="ck">${i.done ? '✓' : i.ci ? '?' : ''}</div></div>`;
}

function ring(p, color, label) {
  const r = 16, C = 2 * Math.PI * r;
  return `<div class="ring"><svg width="40" height="40" viewBox="0 0 40 40">
    <circle cx="20" cy="20" r="${r}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="4"/>
    <circle cx="20" cy="20" r="${r}" fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round"
      stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - p)}" style="filter:drop-shadow(0 0 4px ${color});transition:stroke-dashoffset .6s"/></svg>
    <b>${label}</b></div>`;
}

/* How urgent is a deadline? (calendar days until its due date)
   today  → due today or overdue            (red)
   soon   → assignment/quiz/exam due tomorrow,
            project due within 2 days        (orange)
   week   → due within 7 days               (light blue)
   later  → further out                     (green)            */
function urgency(t) {
  if (t.done) return 'done';
  const days = dayNum(t.due) - dayNum(todayStr());
  if (days <= 0) return 'today';
  if (days <= (t.type === 'project' ? 2 : 1)) return 'soon';
  return days <= 7 ? 'week' : 'later';
}
function urgencyLabel(t) {
  const u = urgency(t), days = dayNum(t.due) - dayNum(todayStr()), work = isWork(t.type);
  if (u === 'today') return dueAbs(t) <= nowAbs() ? 'OVERDUE' : work ? 'SUBMIT TODAY' : `${TYPES[t.type].label.toUpperCase()} TODAY`;
  if (u === 'soon') return days === 1 ? (work ? 'DUE TOMORROW' : `${TYPES[t.type].label.toUpperCase()} TOMORROW`) : `DUE IN ${days} DAYS`;
  return '';
}

function renderDeadlines() {
  const now = nowAbs();
  const open = state.tasks.filter(t => !t.done && isDeadline(t)).sort((a, b) => dueAbs(a) - dueAbs(b));
  // later copies of repeating assignments stay folded until the one before them is due
  const active = open.filter(t => !notOpenYet(t)), later = open.filter(notOpenYet);
  const allDone = state.tasks.filter(t => t.done && isDeadline(t));
  // finished more than 2 weeks ago: folded into "archived" so the list stays short
  const cut = ymd(addDays(new Date(), -14));
  const done = allDone.filter(t => t.due >= cut), archived = allDone.filter(t => t.due < cut).sort((a, b) => dueAbs(b) - dueAbs(a));
  if (!open.length && !allDone.length) {
    $('#deadlines').innerHTML = `<div class="empty">No deadlines yet. Add an assignment, quiz or exam.</div>`;
    return;
  }
  const row = t => {
    const c = course(t.courseId), p = taskProgress(t), left = dueAbs(t) - now;
    const days = Math.floor(left / 1440);
    let big, cls = '';
    if (t.done) big = '✓';
    else if (left <= 0) { big = 'Due'; cls = 'hot'; }
    else if (left < 1440) { big = `${Math.max(1, Math.floor(left / 60))}h`; cls = 'hot'; }
    else { big = `${days}d`; cls = days <= 2 ? 'hot' : days <= 5 ? 'warm' : ''; }
    const tag = plan.overdue.includes(t.id) ? `<span class="tag over">overdue</span>`
      : plan.risk[t.id] ? `<span class="tag risk" title="Not enough free time before this is due">${dur(plan.risk[t.id])} short</span>` : '';
    const u = urgency(t), lab = urgencyLabel(t);
    return `<div class="dli u-${u}" data-task="${t.id}">${ring(p, c.color, Math.round(p * 100) + '%')}
      <div class="info">${lab ? `<i class="upill">${lab}</i>` : ''}<b>${TYPES[t.type].icon} ${esc(t.title)}</b><span>${courseName(c)} · ${TYPES[t.type].label}${t.series ? ' ↻' : ''}${tag}${impTag(t)}${isTest(t.type) && t.letGo && !t.done ? `<span class="tag lg">${dur(t.letGo)} let go</span>` : ''}</span>${stepLine(t)}</div>
      <div class="when"><b class="${cls}">${big}</b>${DOW[parse(t.due).getDay()]} ${fmt(toMin(t.dueTime))}</div></div>`;
  };
  $('#deadlines').innerHTML = (active.map(row).join('') || `<div class="empty">Everything's done. Nice work!</div>`)
    + (later.length ? `<div class="donecount" data-act="toggleLater">${ui.showLater ? '▾' : '▸'} ↻ ${later.length} repeating later</div>` : '')
    + (ui.showLater ? later.map(row).join('') : '')
    + (done.length ? `<div class="donecount" data-act="toggleShowDone">${ui.showDone ? '▾' : '▸'} ${done.length} completed</div>` : '')
    + (ui.showDone ? done.map(row).join('') : '')
    + (archived.length ? `<div class="donecount" data-act="toggleArchived">${ui.showArchived ? '▾' : '▸'} 🗄 ${archived.length} archived (done 2+ weeks ago)</div>` : '')
    + (ui.showArchived ? archived.map(row).join('') : '');
}

// Days studied in a row, ending today (or yesterday). Rough days and days off pause it: they don't count and don't break it.
const restDay = k => state.blocked.includes(k) || lifeBlocks(k).some(b => b.kind === 'off');
function streak(from = new Date()) {
  const on = new Set(state.log.map(l => l.date)), first = [...on].sort()[0], today = todayStr(); let n = 0;
  for (let d = addDays(from, 0); first && ymd(d) >= first; d = addDays(d, -1)) {
    const k = ymd(d);
    if (on.has(k)) n++; else if (k !== today && !restDay(k)) break;
  }
  return n;
}
function renderStats() {
  const ws = startOfWeek(new Date()), today = todayStr();
  const days = [...Array(7)].map((_, i) => ymd(addDays(ws, i)));
  const doneBy = {}, planBy = {};
  for (const l of state.log) doneBy[l.date] = (doneBy[l.date] || 0) + toMin(l.end) - toMin(l.start);
  for (const s of plan.sessions) planBy[s.date] = (planBy[s.date] || 0) + s.end - s.start;
  const wkDone = days.reduce((a, d) => a + (doneBy[d] || 0), 0);
  const wkPlan = days.reduce((a, d) => a + (planBy[d] || 0), 0);
  const run = streak(), paused = run && !doneBy[today] && restDay(today);
  const max = Math.max(60, ...days.map(k => (doneBy[k] || 0) + (planBy[k] || 0)));
  $('#stats').innerHTML = `
    <div class="card-h"><h3>This week</h3></div>
    <div class="stat-tiles">
      <div class="tile"><b>${hrs(wkDone)}</b><span>studied</span></div>
      <div class="tile"><b>${hrs(wkPlan)}</b><span>to go</span></div>
      <div class="tile" title="Rough days and days off pause your streak. They never break it."><b>${run}🔥</b><span>${paused ? 'streak, paused' : 'day streak'}</span></div>
    </div>
    <div class="bars">${days.map(k => `<div class="bcol" title="${prettyDate(k)}: ${dur(doneBy[k] || 0)} done, ${dur(planBy[k] || 0)} planned">
      <i class="d" style="height:${(doneBy[k] || 0) / max * 100}%"></i><i class="p" style="height:${(planBy[k] || 0) / max * 100}%"></i></div>`).join('')}</div>
    <div class="blabels">${days.map(k => `<span class="${k === today ? 't' : ''}">${DOW[parse(k).getDay()][0]}</span>`).join('')}</div>
    <div class="legend"><span><i style="background:#34e0a1"></i>Done</span><span><i style="background:linear-gradient(90deg,var(--accent),var(--accent-2))"></i>Planned</span></div>
    ${balanceHtml(ws)}`;
}
function balanceHtml(ws) {
  const b = weekBalance(ws), pct = m => Math.round(m / b.waking * 100);
  const free = Math.max(0, b.waking - b.school - b.life);
  const share = b.school + b.life ? Math.round(b.school / (b.school + b.life) * 100) : 0;
  return `<div class="bal">
    <div class="bal-h"><b>⚖ School vs life</b><span>${share}% school</span></div>
    <div class="balbar" title="Out of ${hrs(b.waking)} waking hours this week"><i class="s" style="width:${pct(b.school)}%"></i><i class="l" style="width:${pct(b.life)}%"></i></div>
    <div class="baldays">${b.days.map(d => `<div class="${b.risk.includes(d.key) ? 'risk' : ''}" title="${prettyDate(d.key)}: ${hrs(d.school)} school, ${hrs(d.life)} life">
      <i class="s" style="height:${Math.min(100, d.school / (state.settings.wakeHours * 60) * 100)}%"></i><i class="l" style="height:${Math.min(100, d.life / (state.settings.wakeHours * 60) * 100)}%"></i></div>`).join('')}</div>
    <div class="legend"><span><i style="background:var(--bal-s)"></i>School ${hrs(b.school)}</span><span><i style="background:var(--bal-l)"></i>Life ${hrs(b.life)}</span><span><i style="background:rgba(255,255,255,0.12)"></i>Open ${hrs(free)}</span></div>
    ${b.risk.length ? `<div class="balwarn">🔥 Burnout risk: ${b.risk.length} days in a row with ${state.settings.schoolMax}h+ of school</div>` : ''}
  </div>`;
}

function hourRange() {
  let lo = 24, hi = 0;
  const all = [...Object.values(state.availability).flat(), ...state.courses.flatMap(c => c.meetings || []), ...state.tasks.filter(t => isTimed(t.type) && !t.allDay)];
  for (const w of all) {
    if (toMin(w.end) <= toMin(w.start)) continue;
    lo = Math.min(lo, Math.floor(toMin(w.start) / 60));
    hi = Math.max(hi, Math.ceil(toMin(w.end) / 60));
  }
  if (lo > hi) { lo = 9; hi = 21; }
  return { H0: Math.max(0, Math.min(lo - 1, 8)), H1: Math.min(24, Math.max(hi + 1, 22)) };
}

/* How full is a day? classes + events + study (planned and done), in minutes */
function loadOf(key) {
  const cls = meetingsOn(key).reduce((a, x) => a + x.end - x.start, 0);
  const ev = occurrencesOn(key).reduce((a, o) => a + o.end - o.start, 0);
  const st = plan.sessions.filter(x => x.date === key).reduce((a, x) => a + x.end - x.start, 0)
    + state.log.filter(l => l.date === key).reduce((a, l) => a + toMin(l.end) - toMin(l.start), 0);
  const due = state.tasks.filter(t => isDeadline(t) && !t.done && t.due === key).length;
  const total = cls + ev + st;
  const lvl = state.blocked.includes(key) && !total ? 'off' : total > 420 || (total > 300 && due >= 2) ? 'heavy' : total >= 180 ? 'normal' : 'light';
  return { cls, ev, st, due, total, lvl };
}
function weekLoad(ws) {
  const days = [...Array(7)].map((_, i) => loadOf(ymd(addDays(ws, i))));
  const total = days.reduce((a, d) => a + d.total, 0), heavyDays = days.filter(d => d.lvl === 'heavy').length;
  return { days, total, heavyDays, lvl: total > 2400 || heavyDays >= 3 ? 'heavy' : total >= 1200 ? 'normal' : 'light' };
}
const LOAD_WORD = { light: 'Light', normal: 'Normal', heavy: 'Heavy', off: 'Day off' };
const loadTip = l => `${LOAD_WORD[l.lvl]} day · ${hrs(l.total)} busy (${hrs(l.cls)} class, ${hrs(l.st)} study, ${hrs(l.ev)} events)${l.due ? ` · ${l.due} due` : ''}`;

function renderWeek() {
  const ws = startOfWeek(ui.anchor), days = [...Array(7)].map((_, i) => addDays(ws, i));
  const { H0, H1 } = hourRange(), height = (H1 - H0) * 60 * PPM;
  const y = m => (clamp(m, H0 * 60, H1 * 60) - H0 * 60) * PPM;
  const tk = todayStr(), now = new Date(), nowM = now.getHours() * 60 + now.getMinutes();
  const e = days[6];
  const wl = weekLoad(ws), nl = weekLoad(addDays(ws, 7)), wkBal = weekBalance(ws);
  $('#rangeLabel').innerHTML = (ws.getMonth() === e.getMonth()
    ? `${MON_LONG[ws.getMonth()]} ${ws.getDate()} – ${e.getDate()}, ${e.getFullYear()}`
    : `${MON[ws.getMonth()]} ${ws.getDate()} – ${MON[e.getMonth()]} ${e.getDate()}, ${e.getFullYear()}`)
    + ` <span class="wkload ld-${wl.lvl}" title="${hrs(wl.total)} busy this week · ${wl.heavyDays} heavy day${wl.heavyDays === 1 ? '' : 's'}">${LOAD_WORD[wl.lvl]} week · ${hrs(wl.total)}</span>`
    + (nl.lvl === 'heavy' ? ` <span class="wkload ld-heavy next" data-act="next" title="${hrs(nl.total)} busy next week">Next week: heavy ⚠</span>` : '');

  const head = days.map(d => {
    const key = ymd(d), blocked = state.blocked.includes(key);
    const free = freeOn(key).reduce((a, [s, e]) => a + e - s, 0);
    const sp = specialsOn(key).length, ld = loadOf(key), burn = wkBal.risk.includes(key);
    return `<div class="dh ld-${ld.lvl} ${key === tk ? 'today' : ''} ${key < tk ? 'past' : ''} ${blocked ? 'blocked' : ''} ${sp ? 'special' : ''}" data-act="toggleDay" data-day="${key}"
      title="${blocked ? 'Day off. Click to make it a study day again' : 'Click to mark as a day off'}">
      <span class="dow">${DOW[d.getDay()]}</span><span class="dnum">${d.getDate()}</span>
      <span class="dmeta">${blocked ? '☾ day off' : free ? hrs(free) + ' free' : 'no free time'}</span>
      <span class="ldtag" title="${loadTip(ld)}${burn ? ` · 🔥 part of a ${state.settings.schoolMax}h+ school streak` : ''}">${ld.lvl === 'off' ? '' : LOAD_WORD[ld.lvl]}${burn ? ' 🔥' : ''}</span></div>`;
  }).join('');

  const allday = days.map(d => {
    const key = ymd(d);
    const unfit = flexOn(key).unfit.map(t => `<div class="chip unfit" style="--c:#ff5d7a" data-task="${t.id}" title="Not enough open time between ${fmt(toMin(t.winStart))} and ${fmt(toMin(t.winEnd))} for ${dur(t.mins)} of ${esc(t.title)}">⚠ No room: ${esc(t.title)}</div>`);
    return `<div class="ad">${specialsOn(key).map(specialChip).join('')}${state.tasks.filter(t => t.due === key && isDeadline(t)).map(t => chip(t)).join('')}${stepChips(key).join('')}${unfit.join('')}</div>`;
  }).join('');

  let times = '';
  for (let h = H0 + 1; h < H1; h++) times += `<span style="top:${(h - H0) * 60 * PPM}px">${fmt(h * 60)}</span>`;
  let lines = '';
  for (let h = H0 + 1; h < H1; h++) lines += `<div class="hline" style="top:${(h - H0) * 60 * PPM}px"></div>`;

  const cols = days.map(d => {
    const key = ymd(d), blocked = state.blocked.includes(key);
    let html = lines;
    if (!blocked) for (const w of state.availability[d.getDay()] || []) {
      const s = toMin(w.start), en = toMin(w.end);
      if (en > s) html += `<div class="band" style="top:${y(s)}px;height:${y(en) - y(s)}px"></div>`;
    }
    // everything that takes up time on this day; overlapping ones get laid out side by side
    const items = [];
    for (const x of state.settings.showClasses === 0 ? [] : meetingsOn(key)) items.push({ s: x.start, e: x.end, r: st => {
      const h = y(x.end) - y(x.start) - 3, fit = blkFit(h);
      return `<div class="blk class ${x.c.icon ? 'hasicon' : ''} ${fit.cls}" ${tip(x.c.name || 'Class', x.m.kind, x.m.place, `${fmt(x.start)} – ${fmt(x.end)}`)} data-cls="${x.c.id}|${x.m.id}|${key}" style="--c:${x.c.color};top:${y(x.start) + 1}px;height:${h}px;${fit.css}${st}">
        <div class="b-title">${courseName(x.c, 'Class')}</div><div class="b-course">${esc(x.m.kind)}${x.m.place ? ' · ' + esc(x.m.place) : ''}</div>
        <div class="b-time">${fmt(x.start)} – ${fmt(x.end)}</div></div>`;
    } });
    for (const o of occurrencesOn(key)) items.push({ s: o.start, e: o.end, grp: 'occ:' + o.t.type, o, r: st => occBlock(o, key, y, st) });
    for (const b of lifeBlocks(key)) {
      const s0 = toMin(b.start), e0 = toMin(b.end);
      items.push({ s: s0, e: e0, r: st => `<div class="blk life ${b.kind === 'off' ? 'off' : ''} ${y(e0) - y(s0) < 46 ? 'compact' : ''}" data-life="${b.id}" style="top:${y(s0) + 1}px;height:${y(e0) - y(s0) - 3}px;${st}">
        <div class="b-title">${b.kind === 'off' ? '🌙' : '🏠'} ${esc(b.label)}</div><div class="b-course">${b.kind === 'off' ? 'Rest' : 'Life'}</div><div class="b-time">${fmt(s0)} – ${fmt(e0)}</div></div>` });
    }
    for (const l of state.log.filter(l => l.date === key)) {
      const t = task(l.taskId); if (!t) continue;
      const s = toMin(l.start), e = toMin(l.end);
      items.push({ s, e, r: st => block({ cls: 'done', attr: `data-log="${l.id}" data-drag="log" data-dur="${e - s}"`, t, start: s, end: e, label: 'Done', goal: goalsFor(key, [t.courseId]) }, y, st) });
    }
    for (const p of pendingCheckins().filter(p => p.date === key)) {
      const t = task(p.taskId), s0 = toMin(p.start), e0 = toMin(p.end);
      items.push({ s: s0, e: e0, r: st => block({ cls: 'checkin', attr: `data-ci="${p.id}"`, t, start: s0, end: e0, label: 'Ended · did you finish?', goal: null }, y, st) });
    }
    for (const s of plan.sessions.filter(s => s.date === key)) {
      const t = task(s.taskId);
      items.push({ s: s.start, e: s.end, r: st => block({ cls: (s.final ? 'final ' : '') + (s.pinned ? 'pinned' : ''), attr: `data-sid="${s.id}" data-drag="sid" data-dur="${s.end - s.start}"`, t, start: s.start, end: s.end, label: s.label, goal: goalsFor(key, [t.courseId]) }, y, st) });
    }
    // "Break" boxes in the gaps between back-to-back study sessions
    const study = [
      ...state.log.filter(l => l.date === key).map(l => [toMin(l.start), toMin(l.end)]),
      ...plan.sessions.filter(s => s.date === key).map(s => [s.start, s.end]),
    ].sort((a, b) => a[0] - b[0]);
    const lbs = plan.longBreaks.filter(b => b.date === key);
    for (const b of lbs) html += `<div class="brk long" style="top:${y(b.start)}px;height:${y(b.end) - y(b.start)}px"><span>🧘 Long break · ${b.end - b.start}m</span>
      <button class="ghost sm" data-act="keepGoing" data-key="${b.key}" title="Skip this break and keep studying">Keep going</button></div>`;
    for (let i = 1; i < study.length; i++) {
      const gap = study[i][0] - study[i - 1][1];
      if (lbs.some(b => b.start === study[i - 1][1])) continue;
      if (gap > 0 && gap <= 30) html += `<div class="brk" style="top:${y(study[i - 1][1])}px;height:${y(study[i][0]) - y(study[i - 1][1])}px"><span>☕ Break · ${gap}m</span></div>`;
    }
    // big DUE / QUIZ / EXAM boxes (finished ones only get a ✓ in the "Due & dates" row at the top)
    for (const t of state.tasks.filter(t => t.due === key && isDeadline(t) && !t.done)) {
      const c = course(t.courseId), dm = toMin(t.dueTime), yy = y(dm), boxH = Math.round(58 * textScale());
      const work = isWork(t.type);
      const word = t.done ? 'DONE ✓' : work ? 'DUE' : TYPES[t.type].label.toUpperCase();
      const left = dueAbs(t) - nowAbs(), soon = !t.done && left > 0 && left < 1440;
      // hand-ins end at the due time; quizzes/exams start at their time
      const top = work ? Math.max(0, yy - boxH) : Math.max(0, Math.min(yy, height - boxH));
      const sMin = H0 * 60 + top / PPM;
      items.push({ s: sMin, e: sMin + boxH / PPM, grp: 'due:' + word, t, word, r: st => `<div class="duebox u-${urgency(t)} ${t.done ? 'done' : ''} ${soon ? 'soon' : ''}" data-task="${t.id}" style="--c:${c.color};top:${top}px;height:${boxH}px;${st}"
        title="${esc(t.title)} · ${TYPES[t.type].label} · ${fmt(dm)}">
        <div class="dtop"><span class="dw">${word}</span><span class="dtm">${work ? 'by' : 'at'} ${fmt(dm)}</span></div><div class="dt">${esc(t.title)}</div></div>` });
      if (!t.done) html += `<div class="dl" style="--c:${c.color};top:${yy}px"></div>`;
    }
    for (const it of layoutLanes(mergeSame(items, y, height))) {
      const st = it.n > 1
        ? `left:calc(4px + (100% - 8px) * ${it.lane} / ${it.n});width:calc((100% - 8px) / ${it.n} - 2px);right:auto`
        : '';
      html += it.r(st);
    }
    if (key === tk && nowM >= H0 * 60 && nowM <= H1 * 60) html += `<div class="now" style="top:${y(nowM)}px"></div>`;
    return `<div class="col ${key === tk ? 'today' : ''} ${blocked ? 'blocked' : ''}" data-day="${key}" style="height:${height}px">${html}</div>`;
  }).join('');
  ui.geom = { H0, H1 };

  const prevScroll = $('.wk-body')?.scrollTop;
  $('#view').innerHTML = `
    <div class="wk-grid wk-head"><div></div>${head}</div>
    <div class="wk-grid wk-allday"><div class="gutter">due<br>&amp; dates</div>${allday}</div>
    <div class="wk-body"><div class="wk-grid"><div class="times" style="height:${height}px">${times}</div>${cols}</div></div>`;
  const body = $('.wk-body');
  if (ui.scrolled && prevScroll != null) body.scrollTop = prevScroll;
  else {
    const first = Math.min(...Object.values(state.availability).flat().map(w => toMin(w.start)),
      ...state.courses.flatMap(c => c.meetings || []).filter(m => m.days.length).map(m => toMin(m.start)), 24 * 60);
    // this week opens at the current time (a third of the way down); other weeks at the first class or free time
    body.scrollTop = Math.max(0, days.some(d => ymd(d) === tk) ? y(nowM) - body.clientHeight / 3 : y(first < 1440 ? first : nowM) - 40);
    ui.scrolled = true;
  }
}

function chip(t) {
  const c = course(t.courseId);
  return `<div class="chip ${t.type} u-${urgency(t)} ${t.done ? 'done' : ''}" style="--c:${c.color}" data-task="${t.id}" title="${esc(t.title)} · ${isTest(t.type) ? 'at' : 'due'} ${fmt(toMin(t.dueTime))}${urgencyLabel(t) ? ' · ' + urgencyLabel(t) : ''}">
    ${isWork(t.type) && !t.done ? '<b class="duetag">DUE</b>' : `<span class="ic">${TYPES[t.type].icon}</span>`}${esc(t.title)}</div>`;
}

/* Same kind of thing at the same time (two misc events, two things DUE at 11:59) → one box listing both,
   instead of squeezing them side by side. */
const URG_ORDER = ['today', 'soon', 'week', 'later', 'done'];
function mergeSame(items, y, height) {
  const out = items.filter(i => !i.grp), byG = {};
  for (const i of items) if (i.grp) (byG[i.grp] ||= []).push(i);
  for (const [g, list] of Object.entries(byG)) {
    list.sort((a, b) => a.s - b.s);
    let cur = null;
    const flush = () => { if (cur) out.push(cur.m.length > 1 ? mergedItem(g, cur, y, height) : cur.m[0]); cur = null; };
    for (const i of list) {
      if (cur && i.s < cur.e) { cur.m.push(i); cur.e = Math.max(cur.e, i.e); }
      else { flush(); cur = { s: i.s, e: i.e, m: [i] }; }
    }
    flush();
  }
  return out;
}
function mergedItem(g, cur, y, height) {
  const n = cur.m.length;
  if (g.startsWith('due:')) {
    const ts = cur.m.map(i => i.t), word = cur.m[0].word, work = isWork(ts[0].type);
    const u = URG_ORDER.find(k => ts.some(t => urgency(t) === k)) || 'later';
    const soon = ts.some(t => !t.done && dueAbs(t) > nowAbs() && dueAbs(t) - nowAbs() < 1440);
    const boxH = Math.max(y(cur.e) - y(cur.s), (30 + n * 30) * textScale());
    const top = Math.max(0, Math.min(y(cur.s), height - boxH));
    const s = cur.s, e = s + boxH / PPM;
    return { s, e, r: st => `<div class="duebox merged u-${u} ${soon ? 'soon' : ''}" style="--c:${course(ts[0].courseId).color};top:${top}px;height:${boxH}px;${st}">
      <div class="dw">${word} <small>×${n}</small></div>
      ${ts.map(t => `<div class="mrow due" data-task="${t.id}" style="--c:${course(t.courseId).color}"><b>${esc(t.title)}</b><span>${work ? 'by' : 'at'} ${fmt(toMin(t.dueTime))}</span></div>`).join('')}</div>` };
  }
  const os = cur.m.map(i => i.o), type = os[0].t.type;
  const colorOf = o => o.t.courseId ? course(o.t.courseId).color : TYPES[o.t.type].color;
  const label = { research: 'research blocks', event: 'misc events', special: 'special dates' }[type] || 'items';
  return { s: cur.s, e: cur.e, r: st => `<div class="blk occ ${type} mblk" style="--c:${colorOf(os[0])};top:${y(cur.s) + 1}px;height:${y(cur.e) - y(cur.s) - 3}px;${st}">
    <div class="b-course">${n} ${label}</div><div class="b-title">${os.map(o => esc(o.t.title)).join(' + ')}</div><div class="b-time">${fmt(cur.s)} – ${fmt(cur.e)}</div>
    ${os.map(o => `<div class="mrow" data-occ="${o.t.id}|${o.nat}" data-drag="occ" data-dur="${o.end - o.start}" data-start="${o.start}" data-top="${y(o.start) + 1}" style="--c:${colorOf(o)}">
      <b>${esc(o.t.title)}</b><span>${fmt(o.start)} – ${fmt(o.end)}</span></div>`).join('')}</div>` };
}

// Overlapping items share the column: each cluster of overlaps is split into lanes
function layoutLanes(items) {
  items.sort((a, b) => a.s - b.s || b.e - a.e);
  let cluster = [], lanes = [], clusterEnd = -Infinity;
  const flush = () => { for (const it of cluster) it.n = lanes.length; cluster = []; lanes = []; };
  for (const it of items) {
    if (it.s >= clusterEnd) { flush(); clusterEnd = -Infinity; }
    let lane = lanes.findIndex(end => end <= it.s);
    if (lane < 0) { lane = lanes.length; lanes.push(it.e); } else lanes[lane] = it.e;
    it.lane = lane;
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.e);
  }
  flush();
  return items;
}

// how much fits in a block this tall: one line, the title and course, or everything. The title gets as many lines as there's room for.
const textScale = () => (state.settings.textSize || 100) / 100;
function blkFit(h) {
  const k = textScale(), size = h < 34 * k ? 'compact' : h < 68 * k ? 'short' : '';
  const used = 10 + (size === 'short' ? (h >= 46 * k ? 14 * k : 0) : 31 * k);
  const lines = clamp(Math.floor((h - used) / (15.7 * k)), 1, 4);
  return { cls: size + (size === 'short' && h < 46 * k ? ' bare' : '') + (lines === 1 ? ' one' : ''), css: `--lines:${lines};` };
}
const tip = (...parts) => `title="${esc(parts.filter(Boolean).join('\n'))}"`;
function block({ cls, attr, t, start, end, label, goal }, y, st = '') {
  const c = course(t.courseId), h = y(end) - y(start) - 3;
  const fit = blkFit(h);
  return `<div class="blk ${cls} ${fit.cls}" ${attr} ${tip(t.title, c.name, `${fmt(start)} – ${fmt(end)}`, label)} style="--c:${c.color};top:${y(start) + 1}px;height:${h}px;${fit.css}${st}">
    <div class="b-title">${iconOf(t)}${esc(t.title)}</div><div class="b-course">${esc(c.name)}</div>
    <div class="b-time">${fmt(start)} – ${fmt(end)} · ${esc(label)}</div>${goalHtml(goal, h)}</div>`;
}

function occBlock(o, key, y, st = '') {
  const t = o.t, h = y(o.end) - y(o.start) - 3;
  const color = t.courseId ? course(t.courseId).color : TYPES[t.type].color;
  const goal = t.type === 'research' ? goalsFor(key, [t.id, t.courseId]) : null;
  const fit = blkFit(h), kind = TYPES[t.type].label + (t.courseId ? ' · ' + course(t.courseId).name : '');
  return `<div class="blk occ ${t.type} ${fit.cls}" ${tip(t.title, kind, `${fmt(o.start)} – ${fmt(o.end)}`, t.notes)} data-occ="${t.id}|${o.nat}" data-drag="occ" data-dur="${o.end - o.start}" data-start="${o.start}"
    style="--c:${color};top:${y(o.start) + 1}px;height:${h}px;${fit.css}${st}">
    <div class="b-title">${esc(t.title)}</div>
    <div class="b-course">${esc(kind)}</div>
    <div class="b-time">${fmt(o.start)} – ${fmt(o.end)}${o.flex ? ' · ✨ auto' : ''}${t.notes && t.type !== 'research' ? ' · ' + esc(t.notes) : ''}</div>${goalHtml(goal, h)}<i class="rsz" title="Drag to change how long it runs"></i></div>`;
}

function renderMonth() {
  const a = ui.anchor, first = new Date(a.getFullYear(), a.getMonth(), 1), start = startOfWeek(first);
  $('#rangeLabel').textContent = `${MON_LONG[a.getMonth()]} ${a.getFullYear()}`;
  const lvlOf = key => loadOf(key);
  const tk = todayStr();
  const doneBy = {}, planBy = {};
  for (const l of state.log) doneBy[l.date] = (doneBy[l.date] || 0) + toMin(l.end) - toMin(l.start);
  for (const s of plan.sessions) planBy[s.date] = (planBy[s.date] || 0) + s.end - s.start;
  const cells = [...Array(42)].map((_, i) => {
    const d = addDays(start, i), key = ymd(d);
    const dm = doneBy[key] || 0, pm = planBy[key] || 0, tot = dm + pm;
    const dues = [
      ...specialsOn(key).map(specialChip),
      ...state.tasks.filter(t => t.due === key && isDeadline(t)).map(chip),
      ...stepChips(key),
      ...occurrencesOn(key).filter(o => o.t.type === 'event').map(o => `<div class="chip" style="--c:${o.t.courseId ? course(o.t.courseId).color : TYPES.event.color}" data-task="${o.t.id}">
        <span class="ic">${TYPES.event.icon}</span>${fmt(o.start)} ${esc(o.t.title)}</div>`),
    ];
    const ld = lvlOf(key);
    return `<div class="mc ld-${ld.lvl} ${d.getMonth() !== a.getMonth() ? 'out' : ''} ${key === tk ? 'today' : ''} ${state.blocked.includes(key) ? 'blocked' : ''}" data-act="gotoWeek" data-day="${key}" title="${loadTip(ld)}">
      <div class="mn"><b>${d.getDate()}</b><span class="mins">${tot ? hrs(tot) : ''}</span></div>
      ${tot ? `<div class="heat"><i style="width:${Math.min(100, dm / 240 * 100)}%;background:#34e0a1"></i><i style="width:${Math.min(100 - Math.min(100, dm / 240 * 100), pm / 240 * 100)}%;background:linear-gradient(90deg,var(--accent),var(--accent-2))"></i></div>` : ''}
      ${dues.slice(0, 3).join('')}${dues.length > 3 ? `<span class="mins">+${dues.length - 3} more</span>` : ''}
    </div>`;
  }).join('');
  $('#view').innerHTML = `<div class="mo-head">${DOW.map(d => `<div>${d}</div>`).join('')}</div><div class="mo">${cells}</div>`;
}

/* =========================================================
   Popover (click a study block)
   ========================================================= */
function showPop(target) {
  const pop = $('#pop');
  let html, color;
  if (target.id === 'menuBtn') {
    color = '#a78bfa';
    const item = (act, icon, name, sub) => `<button class="mm-opt" data-act="${act}">${icon} ${name}<small>${sub}</small></button>`;
    html = item('goals', '🎯', 'Goals', 'What you want done this week') + item('grades', '📊', 'Grades', 'Your scores and what you need next')
      + item('courses', '🎓', 'Courses', 'Classes, times and colors') + item('avail', '🕑', 'Free time', 'When the planner can put study')
      + item('phone', '📲', `Phone${syncDot()}`, 'Send your calendar to your iPhone') + item('recap', '✨', 'Week recap', 'How your week went, on one card');
  } else if (target.id === 'nextMore' && !ui.pushOpen) {
    const s = findSession(target.dataset.id); if (!s) return;
    const t = task(s.taskId);
    color = course(t.courseId).color;
    html = `<button class="mm-opt" data-act="pushOpen" data-id="${s.id}">⏩ Push<small>Something came up? Move it later</small></button>
      ${isTest(t.type) ? '' : `<button class="mm-opt" data-act="finishS" data-id="${s.id}">🎉 Finished it<small>The whole thing is done: clears its other blocks</small></button>`}
      <button class="mm-opt" data-act="skipS" data-id="${s.id}">✕ Can't make it<small>Plans this time somewhere else</small></button>`;
  } else if (target.id === 'modePill') {
    const m = currentMode();
    color = '#5eead4';
    html = `<div class="ph"><i></i>Right now</div><h4>What are you doing?</h4>
      <button class="mm-opt ${m.kind === 'school' ? 'on' : ''}" data-act="modeSchool">🎓 School<small>${m.block ? 'End your life time now and get back to the plan' : 'Study as planned'}</small></button>
      <div class="mm-opt ${m.kind === 'life' && !m.auto ? 'on' : ''}">🏠 Life stuff<small>Study moves out of the way and study reminders pause</small>
        <div class="mm-labels">${['Gym', 'Work', 'Family', 'Errands', 'Social', 'Rest'].map(l => `<button type="button" data-act="mLabel" data-l="${l}">${l}</button>`).join('')}</div>
        <input type="text" id="mmLabel" placeholder="or type what you're doing" value="${m.block && m.kind === 'life' ? esc(m.block.label) : ''}">
        <div class="mm-durs">${[['30', '30 min'], ['60', '1 hour'], ['120', '2 hours'], ['tonight', 'Until tonight']].map(([v, l]) => `<button type="button" class="ghost sm" data-act="modeLife" data-mins="${v}">${l}</button>`).join('')}</div></div>
      <button class="mm-opt ${m.kind === 'off' ? 'on' : ''}" data-act="modeOff">🌙 Rough day<small>Clears tonight, except something due tomorrow</small></button>${canMarkLast() ? `<button class="mm-opt" data-act="lastNight">🌙 Last night was rough<small>Pauses your streak and takes care of what you missed</small></button>` : ''}`;
  } else if (target.dataset.life) {
    const b = (state.life || []).find(x => x.id === target.dataset.life); if (!b) return;
    const live = b === activeLife();
    color = b.kind === 'off' ? '#818cf8' : '#5eead4';
    html = `<div class="ph"><i></i>${b.kind === 'off' ? 'Rest' : 'Life'}${live ? ' · now' : ''}</div><h4>${b.kind === 'off' ? '🌙' : '🏠'} ${esc(b.label)}</h4>
      <p class="muted">${prettyDate(b.date)} · ${fmt(toMin(b.start))} – ${fmt(toMin(b.end))}</p>
      <p>Study sessions stay out of this time${live ? ' and study reminders are paused' : ''}.</p>
      <div class="pa">${live ? `<button class="primary" data-act="lifeEnd" data-id="${b.id}">End now · back to school</button>` : ''}
        <button class="ghost" data-act="lifeRemove" data-id="${b.id}">Remove</button></div>`;
  } else if (target.dataset.cls) {
    const [cid, mid, key] = target.dataset.cls.split('|');
    const c = state.courses.find(c => c.id === cid), m = c?.meetings.find(m => m.id === mid); if (!m) return;
    const nextDue = state.tasks.filter(t => t.courseId === cid && !t.done && dueAbs(t) > nowAbs()).sort((a, b) => dueAbs(a) - dueAbs(b))[0];
    color = c.color;
    html = `<div class="ph"><i></i>Class · ${esc(m.kind)}</div><h4>${courseName(c, 'Class')}</h4>
      <p class="muted">${prettyDate(key)} · ${fmt(toMin(m.start))} – ${fmt(toMin(m.end))}</p>
      ${m.place ? `<p>📍 ${esc(m.place)}</p>` : ''}
      <p class="muted">Every ${m.days.slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map(d => DOW[d]).join(', ')}</p>
      ${nextDue ? `<p style="margin-top:8px">Next up for this course: <b>${esc(nextDue.title)}</b>, ${isTest(nextDue.type) ? 'on' : 'due'} ${prettyDate(nextDue.due)}</p>` : ''}
      <div class="pa"><button class="ghost" data-act="courses">Edit class times</button>
      ${nextDue ? `<button class="ghost" data-act="openTask" data-task="${nextDue.id}">Open ${TYPES[nextDue.type].label.toLowerCase()}</button>` : ''}</div>`;
  } else if (target.dataset.occ) {
    const [tid, nat] = target.dataset.occ.split('|');
    const t = task(tid); if (!t) return;
    const fp = isFlex(t) && !t.ov?.[nat] ? flexOn(nat).placed.find(p => p.t === t) : null;
    const o = t.ov?.[nat] && !t.ov[nat].skip ? t.ov[nat] : fp ? { date: nat, start: hm(fp.start), end: hm(fp.end) } : { date: nat, ...baseTime(t, nat) };
    const rep = t.repeat?.length ? DAY_ORDER.filter(([d]) => t.repeat.includes(d)).map(([d]) => DOW[d]).join(', ') : '';
    const span = multiDay(t) ? `Every day, ${prettyDate(t.due)} – ${prettyDate(t.thru)}${t.ov?.[nat] ? ' · this one was moved' : ''}` : '';
    color = t.courseId ? course(t.courseId).color : TYPES[t.type].color;
    html = `<div class="ph"><i></i>${TYPES[t.type].label}${t.courseId ? ' · ' + esc(course(t.courseId).name) : ''}</div><h4>${esc(t.title)}</h4>
      <p class="muted">${prettyDate(o.date)} · ${fmt(toMin(o.start))} – ${fmt(toMin(o.end))}</p>
      ${rep ? `<p class="muted">${isFlex(t) ? `${dur(t.mins)} every` : 'Every'} ${rep}${t.until ? ` until ${prettyDate(t.until)}` : ''}${t.ov?.[nat] ? ' · this one was moved' : ''}</p>` : ''}
      ${span ? `<p class="muted">${span}</p>` : ''}
      ${(t.ov?.[nat]?.claim || (t.claim && !isRepeating(t))) ? `<p class="muted">🔒 You placed this, so its free-time block is kept clear that day.</p>` : ''}
      ${fp ? `<p class="muted">✨ Auto-placed in an open gap. It shifts if something else takes this time.</p>` : ''}
      ${t.notes ? `<p style="margin-top:8px">📝 ${esc(t.notes)}</p>` : ''}
      ${popGoals(o.date, t.type === 'research' ? [t.id, t.courseId] : [])}
      <div class="occedit" id="occEdit">
        <div class="workrow"><input type="time" id="oeStart" value="${o.start}"><span class="unit">to</span><input type="time" id="oeEnd" value="${tv(o.end)}"></div>
        <div class="pa" style="margin-top:8px"><button class="primary sm" data-act="occTimeSave" data-occ="${t.id}|${nat}" data-scope="day">${rep || span || isFlex(t) ? 'Just this day' : 'Save'}</button>
          ${rep || span || isFlex(t) ? `<button class="ghost sm" data-act="occTimeSave" data-occ="${t.id}|${nat}" data-scope="future">${futureLabel(t, nat)}</button>` : ''}</div>
      </div>
      ${t.type === 'special' && t.allDay ? '' : pushHtml('occ', `${t.id}|${nat}`, o.date, toMin(o.start), toMin(o.end))}
      <div class="pa">${t.type === 'special' && t.allDay ? '' : `<button class="primary" data-act="pushToggle">⏩ Push ahead</button>`}
        <button class="ghost" data-act="openTask" data-task="${t.id}">Edit</button>
        ${rep || span ? `<button class="ghost" data-act="skipOcc" data-occ="${t.id}|${nat}">Skip this one</button>` : ''}
        ${t.claim && !isRepeating(t) ? `<button class="ghost" data-act="unclaim" data-task="${t.id}">Let study use the rest</button>` : ''}
        ${t.ov?.[nat] ? `<button class="ghost" data-act="resetOcc" data-occ="${t.id}|${nat}">${isFlex(t) ? 'Auto-place again' : 'Put back'}</button>` : ''}</div>
      <p class="hint" style="margin-top:8px">Tip: drag the box to move it.</p>`;
  } else if (target.dataset.ci) {
    const p = pinById(target.dataset.ci); if (!p) return;
    color = course(task(p.taskId).courseId).color;
    html = `<div class="ci-body">${checkinHtml(p)}</div>`;
  } else if (target.dataset.sid) {
    const s = plan.sessions.find(x => x.id === target.dataset.sid); if (!s) return;
    const t = task(s.taskId), c = course(t.courseId), left = leftMin(t);
    color = c.color;
    html = `<div class="ph"><i></i>${courseName(c)} · ${TYPES[t.type].label}${s.pinned ? ' · 📌 pinned' : ''}</div><h4>${esc(t.title)}</h4>
      <p>${esc(s.label)}</p>
      <p class="muted">${prettyDate(s.date)} · ${fmt(s.start)} – ${fmt(s.end)} (${dur(s.end - s.start)})</p>
      <p class="muted">${isTest(t.type) ? `${testWhen(t)} · ${dur(left)} of study left` : `Due ${prettyDate(t.due)} at ${fmt(toMin(t.dueTime))} · ${dur(left)} of work left`}</p>
      ${t.notes ? `<p style="margin-top:8px">📝 ${esc(t.notes)}</p>` : ''}
      ${popGoals(s.date, [t.courseId])}
      <div class="occedit"><div class="workrow"><input type="time" id="seStart" value="${hm(s.start)}"><span class="unit">to</span><input type="time" id="seEnd" value="${tv(hm(s.end))}">
        <button class="ghost sm" data-act="sesTimeSave" data-id="${s.id}">Set time</button></div></div>
      ${pushHtml('sid', s.id, s.date, s.start, s.end)}
      ${swapHtml(s)}
      <div class="pa"><button class="primary" data-act="doneS" data-id="${s.id}">✓ Done</button>
        <button class="ghost" data-act="focusS" data-id="${s.id}">▶ Focus</button>
        <button class="ghost" data-act="pushToggle">⏩ Push ahead</button>
        <button class="ghost" data-act="swapToggle">🔄 Switch</button>
        ${openSteps(t).length ? `<button class="ghost" data-act="stepS" data-id="${s.id}" title="Ticks off this milestone and moves on to the next one">◇ Finished “${esc(openSteps(t)[0].title)}”</button>` : ''}
        ${isTest(t.type) ? '' : `<button class="ghost" data-act="finishS" data-id="${s.id}" title="Marks the whole ${TYPES[t.type].label.toLowerCase()} complete and clears its other blocks">🎉 Finished it</button>`}
        <button class="ghost" data-act="skipS" data-id="${s.id}">Can't make it</button>
        ${s.pinned ? `<button class="ghost" data-act="unpin" data-id="${s.id}">Unpin</button>` : ''}
        <button class="ghost" data-act="openTask" data-task="${t.id}">Details</button></div>
      <p class="hint" style="margin-top:8px">${s.pinned ? 'You placed this one. "Unpin" lets the planner choose the time again.' : 'Tip: drag the box to move it. It stays where you drop it.'}</p>`;
  } else {
    const l = state.log.find(x => x.id === target.dataset.log); if (!l) return;
    const t = task(l.taskId), c = course(t?.courseId);
    color = c.color;
    html = `<div class="ph"><i></i>${courseName(c)} · Completed</div><h4>${esc(t?.title || '(deleted)')}</h4>
      <p class="muted">${prettyDate(l.date)} · ${fmt(toMin(l.start))} – ${fmt(toMin(l.end))}</p>
      <p>Nice work. This counts toward your progress. ✓</p>
      <div class="pa"><button class="ghost" data-act="undoLog" data-id="${l.id}">Undo</button>
      ${t ? `<button class="ghost" data-act="openTask" data-task="${t.id}">Details</button>` : ''}</div>`;
  }
  ui.popFor = target.id || '';
  pop.innerHTML = html;
  pop.style.setProperty('--c', color);
  pop.classList.remove('hidden');
  const r = target.getBoundingClientRect(), pw = 300, ph = pop.offsetHeight;
  let x = r.right + 10, yy = r.top;
  if (x + pw > innerWidth - 10) x = r.left - pw - 10;
  if (x < 10) x = clamp(r.left, 10, innerWidth - pw - 10);
  if (target.id === 'modePill' || target.id === 'menuBtn') { x = clamp(r.right - pw, 10, innerWidth - pw - 10); yy = r.bottom + 8; }
  yy = clamp(yy, 10, innerHeight - ph - 10);
  pop.style.left = x + 'px'; pop.style.top = yy + 'px';
}
const hidePop = () => { $('#pop').classList.add('hidden'); ui.pushOpen = null; ui.popFor = ''; };
/* Keep the popup fully on screen: blocks near the end of the day open it higher up, and it moves up again
   whenever it grows (e.g. opening Push ahead or Switch). If it's taller than the window it scrolls. */
function fitPop() {
  const pop = $('#pop'); if (pop.classList.contains('hidden')) return;
  const ph = pop.offsetHeight, top = parseFloat(pop.style.top) || 0;
  if (top + ph > innerHeight - 10) pop.style.top = Math.max(10, innerHeight - ph - 10) + 'px';
}
new ResizeObserver(fitPop).observe($('#pop'));
addEventListener('resize', fitPop);
function popGoals(dateKey, ids) {
  const g = goalsFor(dateKey, ids); if (!g) return '';
  return `<div class="pgoals"><b>🎯 This week's goals</b>${g.lines.map(l => `<div class="${goalDone(g.wk, g.id, l) ? 'done' : ''}">${goalDone(g.wk, g.id, l) ? '✓' : '○'} ${esc(l)}</div>`).join('')}</div>`;
}

/* =========================================================
   Modals
   ========================================================= */
function openModal(html, wide) {
  const card = $('#modalCard');
  card.className = 'modal-card' + (wide ? ' wide' : '');
  card.innerHTML = html;
  $('#modal').classList.remove('hidden');
  hidePop();
  setTimeout(() => card.querySelector('#quickAdd, input[autofocus], input[type=text]')?.focus({ preventScroll: true }), 30);
}
const closeModal = () => { $('#modal').classList.add('hidden'); render(); };

const TYPE_COPY = {
  deadline: { lead: "Tell me what's due and roughly how long it'll take. I'll find the time.", ph: 'e.g. Problem Set 5, Essay draft…' },
  test: { lead: "When is it, and how much studying do you want before it? I'll spread study blocks over the days leading up to it. Each block you do counts toward that total.", ph: 'e.g. Midterm 2, Chapter 3 Quiz…' },
  research: { lead: 'Block out time to work on your research. Pick days to repeat it every week. Study sessions plan around it, and your weekly research goals show up inside these boxes.', ph: 'e.g. Thesis research, Lab hours…' },
  special: { lead: "Mark a special day: a birthday, game day, trip, holiday, career fair. It shows at the top of the day. Give it a time slot too if something is happening at a set time, and study sessions plan around that slot.", ph: "e.g. Mom's birthday, Career fair, Game day…" },
  event: { lead: "Anything else on your plate: a shift, practice, appointment, club meeting. It goes on your calendar, and study sessions plan around it.", ph: 'e.g. Work shift, Dentist, Club meeting…' },
};

function taskModal(id, preset) {
  const ex = id && task(id);
  const type0 = preset || 'assignment';
  const t = ex || {
    title: '', courseId: isTimed(type0) ? '' : state.courses[0]?.id || '', type: type0,
    due: isTimed(type0) ? todayStr() : ymd(addDays(new Date(), 7)), dueTime: '23:59', hours: TYPES[type0].hours || 3, notes: '',
    start: '14:00', end: '16:00', repeat: [], until: '',
  };
  const done = ex ? loggedMin(ex.id) : 0;
  openModal(`
    <h2>${ex ? `Edit ${TYPES[t.type].label.toLowerCase()}` : 'Add to your calendar'}</h2>
    <p class="lead" id="typeLead"></p>
    <form id="taskForm" data-id="${ex ? ex.id : ''}">
      ${ex ? '' : `<label class="qa">⚡ Quick add<input type="text" id="quickAdd" autocomplete="off" placeholder="Bio quiz Friday 10am, 3h study, 5%">
        <span class="hint" id="qaHint">Type it in one line and the form fills itself in. Press Enter to add. Add "every week" to repeat it.</span></label>`}
      <div class="types">${Object.entries(TYPES).map(([k, v]) => `<label><input type="radio" name="type" value="${k}" ${t.type === k ? 'checked' : ''}><span><em>${v.icon}</em>${v.label}</span></label>`).join('')}</div>
      <div style="height:14px"></div>
      <label>What is it?<input type="text" name="title" required autofocus value="${esc(t.title)}"></label>
      <div class="row2">
        <label>Course<select name="courseId">${state.courses.map(c => `<option value="${c.id}" ${c.id === t.courseId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="" ${!t.courseId ? 'selected' : ''}>No course</option></select></label>
        <label>&nbsp;<button type="button" class="ghost" data-act="courses">Manage courses…</button></label>
      </div>
      <div class="row3">
        <label><span id="dateLbl">Due date</span><input type="date" name="due" required value="${t.due}"></label>
        <label class="dlOnly"><span id="dueTimeLbl">Due time</span><input type="time" name="dueTime" value="${t.dueTime || '23:59'}"></label>
        <label class="tmOnly fixedTime">Start<input type="time" name="start" value="${t.start || '14:00'}"></label>
        <label class="tmOnly fixedTime">End<input type="time" name="end" value="${tv(t.end || '16:00')}"></label>
      </div>
      <div class="fld resOnly">Timing
        <div class="seg" id="timingSeg" style="align-self:flex-start"><button type="button" data-timing="flex">✨ Find time for me</button><button type="button" data-timing="fixed">Fixed time</button></div>
        <div class="workrow flexOnly" style="margin-top:8px"><input type="number" name="flexHours" min="0.25" max="12" step="0.25" value="${(t.mins || 120) / 60}">
          <span class="unit">hours each day, somewhere between</span><input type="time" name="winStart" value="${t.winStart || '08:00'}"><span class="unit">and</span><input type="time" name="winEnd" value="${tv(t.winEnd || '22:00')}"></div>
        <span class="hint flexOnly">On the days you pick below, I'll slot it into your free time so it never overlaps classes, events, other research or sessions you've placed. If your free time is full that day, I'll use any open gap in that range. Study sessions then plan around it.</span></div>
      <div class="fld spOnly">When
        <div class="workrow"><div class="seg" id="spSeg"><button type="button" data-sp="allday">☀ All day (reminder for the day)</button><button type="button" data-sp="timed">🕑 Set a time</button></div>
          <span class="unit">lasts until</span><input type="date" name="thru" value="${t.thru || ''}" title="Optional: last day, for things that span several days"></div>
        <span class="hint" id="spHint"></span></div>
      <div class="fld tmOnly repOnly">Repeat every week on
        <div class="workrow"><div class="days" id="repDays" style="--c:${TYPES.research.color}">${DAY_ORDER.map(([d, l]) => `<button type="button" data-rd="${d}" class="${t.repeat?.includes(d) ? 'on' : ''}" title="${DOW_LONG[d]}">${l}</button>`).join('')}</div>
          <span class="unit">until</span><input type="date" name="until" value="${t.until || ''}" title="Optional last day"></div>
        <span class="hint">Leave all days off for a one-time block. "Until" is optional. Dragging a repeating box moves just that one.</span></div>
      <label id="studyFld">Study time needed <span class="hrsout" id="hrsOut">${clamp(t.hours || 0.5, 0.5, 30)}h</span>
        <input type="range" name="hours" min="0.5" max="30" step="0.5" value="${clamp(t.hours || 0.5, 0.5, 30)}">
        <span class="hint">${ex && done ? `You've logged ${dur(done)} so far. ` : ''}Tip: exams usually need 6–12h of spaced review; quizzes 1–3h.</span></label>
      <div class="fld" id="workFld">Work session time
        <div class="workrow"><input type="number" name="workHours" min="0" max="300" step="0.5" value="${t.hours}">
          <span class="unit">hours total</span><span class="grow"></span>
          ${[1, 2, 3, 5, 8, 12].map(h => `<button type="button" class="ghost sm" data-wh="${h}">${h}h</button>`).join('')}</div>
        <span class="hint">${ex && done ? `You've logged ${dur(done)} so far. ` : ''}How long you expect it to take overall. I'll split it into work sessions in your free time. Enter 0 to just track the due date.</span></div>
      <div class="fld" id="stepsFld">Milestones
        <div id="stepRows"></div>
        <div class="workrow"><button type="button" class="ghost sm" data-st="add">+ Add milestone</button><button type="button" class="ghost sm" data-st="suggest">✨ Suggest milestones</button></div>
        <span class="hint">Optional. Split big work into steps with their own dates. The planner does them in order and aims to finish each one by its date.</span></div>
      ${ex && canLetGo(ex) && ex.letGo ? `<div class="lgrow"><span>🌙 ${dur(ex.letGo)} let go, so it isn't planned.</span><button type="button" class="ghost sm" data-act="letGoBack" data-task="${ex.id}">Add it back</button></div>` : ''}
      <div class="fld dlOnly">How much does it matter?
        <div class="workrow"><input type="number" name="weight" min="0" max="100" step="0.5" value="${t.weight ?? ''}" placeholder="–"><span class="unit">% of grade</span>
          <div class="seg" id="impSeg">${[['', 'Auto'], ['low', 'Low'], ['normal', 'Normal'], ['high', 'High']].map(([k, l]) => `<button type="button" data-imp="${k}" class="${(t.imp || '') === k ? 'on' : ''}">${l}</button>`).join('')}</div>
          ${ex ? `<span class="unit">score</span><input type="text" name="score" class="scorein" value="${t.score ?? ''}" placeholder="88 or 42/50">` : ''}</div>
        <span class="hint">More important work gets the earlier spots in your free time. Auto goes by the % of the grade.</span></div>
      ${ex?.series ? `<label class="chk dlOnly"><input type="checkbox" name="applyLater"><span><b>↻ Change the later ones too</b><small>${laterInSeries(ex).length} more of this repeat after it</small></span></label>`
        : `<div class="fld dlOnly">Repeats
        <div class="workrow"><select name="every"><option value="0">Just once</option><option value="1">Every week</option><option value="2">Every 2 weeks</option></select>
          <span class="unit repUntil">until</span><input type="date" name="seriesUntil" class="repUntil"></div>
        <span class="hint repUntil">Each one is planned only after the one before it is due. A number at the end of the title counts up, like Problem Set 5, 6, 7.</span></div>`}
      <div class="fld">Remind me <span class="hint">Tap to pick one or more. Alerts pop up on your laptop and go to your iPhone via Menu → 📲 Phone.</span>
        <div class="days remchips" id="remChips" style="--c:#22d3ee"></div></div>
      <label>Notes<textarea name="notes" placeholder="Chapters, topics, requirements, where to be…">${esc(t.notes || '')}</textarea></label>
      <div class="actions">
        ${ex ? `<button type="button" class="ghost danger" data-act="delTask" data-task="${ex.id}">Delete</button>
                ${ex.series && laterInSeries(ex).length ? `<button type="button" class="ghost danger" data-act="delSeries" data-task="${ex.id}">Delete this + later ones</button>` : ''}
                ${isDeadline(ex) && (!isTest(ex.type) || (ex.done && !ex.autoDone)) ? `<button type="button" class="ghost" data-act="toggleDone" data-task="${ex.id}">${ex.done ? 'Reopen' : '✓ Mark complete'}</button>` : ''}` : ''}
        <span class="grow"></span>
        <button type="button" class="ghost" data-act="close">Cancel</button>
        <button class="primary" id="saveBtn">${ex ? 'Save' : 'Add to plan'}</button>
      </div>
    </form>`);
  const f = $('#taskForm');
  let touched = !!ex;
  // milestones being edited (saved with the form)
  f.steps = (t.steps || []).map(x => ({ ...x }));
  const syncSteps = () => {
    const has = f.steps.length > 0;
    if (has) f.workHours.value = Math.round(f.steps.reduce((a, x) => a + (Number(x.hours) || 0), 0) * 100) / 100;
    f.workHours.readOnly = has;
    $$('[data-wh]', f).forEach(b => { b.disabled = has; });
  };
  const drawSteps = () => {
    $('#stepRows').innerHTML = f.steps.map((x, i) => `<div class="steprow ${x.done ? 'done' : ''}" data-i="${i}">
      <input type="checkbox" data-sk="done" ${x.done ? 'checked' : ''} title="Done">
      <input type="text" data-sk="title" value="${esc(x.title)}" placeholder="e.g. First draft">
      <input type="date" data-sk="due" value="${x.due}"><input type="number" data-sk="hours" min="0" max="100" step="0.5" value="${x.hours}" title="Hours"><span class="unit">h</span>
      <button type="button" class="x" data-st="del" title="Remove">✕</button></div>`).join('');
    syncSteps();
  };
  $('#stepRows').addEventListener('input', e => {
    const x = f.steps[Number(e.target.closest('.steprow')?.dataset.i)], k = e.target.dataset.sk; if (!x || !k) return;
    x[k] = k === 'done' ? e.target.checked : k === 'hours' ? Number(e.target.value) || 0 : e.target.value;
    if (k === 'done') e.target.closest('.steprow').classList.toggle('done', x.done);
    syncSteps();
  });
  const syncRepeat = () => {
    if (!f.every) return;
    const on = f.every.value !== '0';
    $$('.repUntil', f).forEach(el => el.classList.toggle('hidden', !on));
    if (on && !f.seriesUntil.value) {
      const end = course(f.courseId.value).termEnd;
      f.seriesUntil.value = end && end > f.due.value ? end : ymd(addDays(parse(f.due.value || todayStr()), 84));
    }
  };
  f.every?.addEventListener('change', syncRepeat); syncRepeat();
  let rem = new Set(remindOf(t)), remCat = remKey(t.type);
  f.dataset.lastType = t.type;
  let timing = ex && ex.type === 'research' && !ex.flex ? 'fixed' : 'flex';
  let spMode = ex && ex.type === 'special' && !ex.allDay ? 'timed' : 'allday';
  let dateTouched = false;
  f.due.addEventListener('input', () => { dateTouched = true; });
  const drawRem = mode => {
    const opts = mode === 'allday' ? [0, 1440, 2880, 10080] : mode ? [0, 5, 10, 15, 30, 60, 120, 1440] : [0, 60, 180, 720, 1440, 2880, 10080];
    // switching all-day ↔ timed: drop picks that don't exist in the new list
    const kept = [...rem].filter(m => opts.includes(m));
    if (kept.length !== rem.size) rem = new Set(kept.length ? kept : [0]);
    $('#remChips').innerHTML = opts.map(m => `<button type="button" data-rm="${m}" class="${rem.has(m) ? 'on' : ''}">${remLabel(m, mode)}</button>`).join('');
  };
  const syncType = () => {
    const type = f.querySelector('input[name=type]:checked').value;
    const work = isWork(type), timed = isTimed(type);
    const cat = remKey(type);
    if (cat !== remCat) {
      rem = new Set(remDefault(cat)); remCat = cat;
      // new item, date not picked yet: blocks start today, deadlines default to a week out
      if (!ex && !dateTouched && timed !== isTimed(f.dataset.lastType)) f.due.value = timed ? todayStr() : ymd(addDays(new Date(), 7));
    }
    f.dataset.lastType = type;
    const sp = type === 'special', allDay = sp && spMode === 'allday';
    drawRem(allDay ? 'allday' : timed);
    $$('.spOnly', f).forEach(el => el.classList.toggle('hidden', !sp));
    $$('#spSeg button').forEach(b => b.classList.toggle('on', b.dataset.sp === spMode));
    $('#spHint').textContent = allDay
      ? 'Shows at the top of the day as a heads-up. It doesn\'t take any time, so study sessions still use your free time.'
      : 'Shows at the top of the day and gets a time slot in the calendar. Study sessions plan around it.';
    $('#studyFld').classList.toggle('hidden', work || timed);
    $('#workFld').classList.toggle('hidden', !work);
    $('#stepsFld').classList.toggle('hidden', !work);
    const flex = type === 'research' && timing === 'flex';
    $$('.dlOnly', f).forEach(el => el.classList.toggle('hidden', timed));
    $$('.tmOnly', f).forEach(el => el.classList.toggle('hidden', !timed));
    $$('.repOnly', f).forEach(el => el.classList.toggle('hidden', !timed || sp));
    $$('.fixedTime', f).forEach(el => el.classList.toggle('hidden', !timed || flex || allDay));
    $$('.resOnly', f).forEach(el => el.classList.toggle('hidden', type !== 'research'));
    $$('.flexOnly', f).forEach(el => el.classList.toggle('hidden', !flex));
    $$('#timingSeg button').forEach(b => b.classList.toggle('on', b.dataset.timing === timing));
    const copy = TYPE_COPY[timed ? type : isTest(type) ? 'test' : 'deadline'];
    $('#dueTimeLbl').textContent = isTest(type) ? 'Starts at' : 'Due time';
    $('#typeLead').textContent = copy.lead;
    f.title.placeholder = copy.ph;
    $('#dateLbl').textContent = sp ? (f.thru.value ? 'First day' : 'Date') : timed ? 'Date (first day if repeating)' : isTest(type) ? `${TYPES[type].label} date` : 'Due date';
    if (!ex) $('#saveBtn').textContent = timed ? 'Add to calendar' : 'Add to plan';
  };
  syncType(); drawSteps();
  $('#quickAdd')?.addEventListener('input', e => {
    const q = parseQuick(e.target.value);
    $('#qaHint').textContent = q ? q.summary : 'Type it in one line and the form fills itself in. Press Enter to add. Add "every week" to repeat it.';
    if (!q) return;
    f.querySelector(`input[name=type][value=${q.type}]`).checked = true;
    dateTouched = true; touched = true;
    if (q.type === 'research') timing = q.start ? 'fixed' : 'flex';
    if (q.type === 'special') spMode = q.start ? 'timed' : 'allday';
    syncType();
    f.title.value = q.title; f.courseId.value = q.courseId; f.due.value = q.due;
    f.dueTime.value = q.time; f.start.value = q.start || '14:00'; f.end.value = tv(q.end || '15:00');
    f.hours.value = f.workHours.value = q.hours; $('#hrsOut').textContent = f.hours.value + 'h';
    if (q.type === 'research' && q.studied) f.flexHours.value = q.hours;
    f.weight.value = q.weight ?? '';
    $$('#impSeg button').forEach(b => b.classList.toggle('on', b.dataset.imp === q.imp));
    f.every.value = q.repeat ? String(q.every) : '0'; syncRepeat();
    $$('#repDays button').forEach(b => b.classList.toggle('on', q.repeat && Number(b.dataset.rd) === parse(q.due).getDay()));
    syncSteps();
  });
  f.thru.addEventListener('input', syncType);
  f.hours.addEventListener('input', () => { touched = true; $('#hrsOut').textContent = f.hours.value + 'h'; });
  f.workHours.addEventListener('input', () => { touched = true; });
  f.addEventListener('click', e => {
    const b = e.target.closest('[data-wh]');
    if (b && !b.disabled) { f.workHours.value = b.dataset.wh; touched = true; }
    const im = e.target.closest('[data-imp]');
    if (im) $$('#impSeg button').forEach(x => x.classList.toggle('on', x === im));
    const st = e.target.closest('[data-st]');
    if (st) {
      touched = true;
      if (st.dataset.st === 'del') f.steps.splice(Number(st.closest('.steprow').dataset.i), 1);
      else if (st.dataset.st === 'add') f.steps.push({ id: uid(), title: '', due: f.due.value, hours: f.steps.length ? 1 : Number(f.workHours.value) || 1 });
      else {
        if (f.steps.length && !confirm('Replace the milestones you have with suggested ones?')) return;
        f.steps = suggestSteps(f.querySelector('input[name=type]:checked').value, f.title.value, f.due.value, Number(f.workHours.value) || 3);
      }
      drawSteps();
      if (st.dataset.st === 'add') $$('#stepRows [data-sk=title]').pop()?.focus();
    }
    const rd = e.target.closest('[data-rd]');
    if (rd) rd.classList.toggle('on');
    const tm = e.target.closest('[data-timing]');
    if (tm) { timing = tm.dataset.timing; syncType(); }
    const spb = e.target.closest('[data-sp]');
    if (spb) { spMode = spb.dataset.sp; syncType(); }
    const rm = e.target.closest('[data-rm]');
    if (rm) { const m = Number(rm.dataset.rm); rem.has(m) ? rem.delete(m) : rem.add(m); rm.classList.toggle('on'); }
  });
  $$('input[name=type]', f).forEach(r => r.addEventListener('change', () => {
    if (!touched && TYPES[r.value].hours) { f.hours.value = f.workHours.value = TYPES[r.value].hours; $('#hrsOut').textContent = f.hours.value + 'h'; }
    if (!ex && !isWork(r.value) && !isTimed(r.value) && f.dueTime.value === '23:59') f.dueTime.value = '09:00';
    syncType();
  }));
}

const DAY_ORDER = [[0, 'Su'], [1, 'M'], [2, 'T'], [3, 'W'], [4, 'Th'], [5, 'F'], [6, 'Sa']];
const meetRow = (c, m) => `<div class="meet" data-mid="${m.id}">
  <select data-m="kind">${[...new Set([...KINDS, m.kind])].map(k => `<option ${k === m.kind ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>
  <div class="days">${DAY_ORDER.map(([d, l]) => `<button type="button" class="${m.days.includes(d) ? 'on' : ''}" data-act="toggleMeetDay" data-cid="${c.id}" data-mid="${m.id}" data-d="${d}" title="${DOW_LONG[d]}">${l}</button>`).join('')}</div>
  <input type="time" value="${m.start}" data-m="start"><span class="muted">–</span><input type="time" value="${m.end}" data-m="end">
  <input type="text" value="${esc(m.place || '')}" data-m="place" placeholder="Room / building">
  <button class="x" data-act="delMeet" data-cid="${c.id}" data-mid="${m.id}" title="Remove this class time">✕</button></div>`;

const ICONS = ['📐', '🧮', '🧪', '🧬', '⚛️', '🔭', '🌍', '🏛️', '📜', '⚖️', '💻', '🤖', '⚙️', '📖', '✍️', '🗣️', '🎨', '🎵', '🎭', '🎬', '🧠', '🩺', '📊', '💰', '📈', '🏀', '🍳', '🌱', '🏗️', '✨'];
const ICON_HINTS = [[/calc|math|algebra|geometr|trig/i, '📐🧮'], [/stat|data/i, '📊🧮'], [/chem/i, '🧪⚛️'], [/bio|gene|anat/i, '🧬🌱'], [/phys(?!ed)/i, '⚛️🔭'], [/hist/i, '🏛️📜'], [/comput|\bcs\b|program|code/i, '💻🤖'], [/engin/i, '⚙️🏗️'], [/engl|lit|writ/i, '📖✍️'],
  [/span|french|lang|german|chin|japan/i, '🗣️🌍'], [/art|design/i, '🎨✨'], [/music/i, '🎵'], [/psych/i, '🧠'], [/econ|financ|account|business/i, '💰📈'], [/law|gov|polit/i, '⚖️🏛️'], [/health|nurs|med/i, '🩺🧬'], [/geo|earth|environ/i, '🌍🌱']];
// the ones that suit the course's name come first
const iconChoices = name => { const h = ICON_HINTS.filter(([re]) => re.test(name || '')).map(x => x[1]).join(''); return [...ICONS].sort((a, b) => h.includes(b) - h.includes(a)); };
function coursesModal() {
  const prev = $('#modal').classList.contains('hidden') ? 0 : $('#modalCard').scrollTop;
  const rows = state.courses.map(c => `<div class="ccard" data-cid="${c.id}" style="--c:${c.color}">
      <div class="crow"><button type="button" class="iconbtn" data-act="iconPick" data-cid="${c.id}" title="Pick an icon">${c.icon || '＋'}</button><input type="color" value="${c.color}" data-f="color"><input type="text" value="${esc(c.name)}" data-f="name" placeholder="Course name, e.g. Biology 101">
      <button class="ghost sm danger" data-act="delCourse" data-cid="${c.id}">Remove</button></div>
      ${ui.iconFor === c.id ? `<div class="icongrid">${iconChoices(c.name).map(i => `<button type="button" class="${c.icon === i ? 'on' : ''}" data-act="iconSet" data-cid="${c.id}" data-icon="${i}">${i}</button>`).join('')}<button type="button" class="none" data-act="iconSet" data-cid="${c.id}" data-icon="">None</button></div>` : ''}
      <div class="meets">${(c.meetings || []).map(m => meetRow(c, m)).join('') || '<div class="hint" style="padding:4px 0">No class times yet.</div>'}</div>
      <div class="crow2"><button class="ghost sm" data-act="addMeet" data-cid="${c.id}">+ Add class time</button><span class="grow"></span>
        <span class="hint" title="Optional: classes only show between these dates">Term</span>
        <input type="date" value="${c.termStart || ''}" data-f="termStart" title="First day of classes"><span class="muted">→</span>
        <input type="date" value="${c.termEnd || ''}" data-f="termEnd" title="Last day of classes"></div>
    </div>`).join('');
  openModal(`<h2>Courses & class times</h2><p class="lead">Add when each class meets (lectures, labs, tutorials). They show on your calendar, and study sessions are never scheduled during them${state.settings.classBuffer ? ` or within ${state.settings.classBuffer} min of them` : ''}.</p>
    <div id="courseRows">${rows || '<div class="empty">No courses yet.</div>'}</div>
    <div class="actions"><button class="ghost" data-act="addCourse">+ Add course</button><span class="grow"></span><button class="primary" data-act="close">Done</button></div>`, true);
  $('#modalCard').scrollTop = prev;
}

/* Goals left unticked last week: offered as one-tap "↻ repeat" chips under each goal box when you set up
   the new week. Anything you don't repeat simply ends with its week. */
function leftoverGoals(wk, gid) {
  const prev = ymd(addDays(parse(wk), -7)), now = new Set(goalLines(wk, gid));
  return goalLines(prev, gid).filter(l => !goalDone(prev, gid, l) && !now.has(l));
}
const leftoverCount = wk => goalTargets().reduce((a, t) => a + leftoverGoals(wk, t.id).length, 0);
/* Each goal gets its own row, with always one empty row at the end for the next goal.
   Enter jumps to the next row, Backspace in an empty row deletes it. Saved as one goal per line. */
const goalInput = (v, ph) => `<div class="grow-in"><span class="gdot">○</span><input type="text" class="gin" value="${esc(v)}" placeholder="${v ? '' : esc(ph)}" maxlength="140"></div>`;
function goalField(t, wk, ph) {
  const left = leftoverGoals(wk, t.id);
  return `<div class="fld goalfld" style="--c:${t.color}"><span><i></i>${esc(t.name)}</span>
      <div class="glist" data-goal="${t.id}" data-wk="${wk}" data-ph="${esc(ph)}">${[...goalLines(wk, t.id), ''].map(l => goalInput(l, ph)).join('')}</div></div>
    ${left.length ? `<div class="carry"><span class="carry-h">↩ Not finished last week:</span>${left.map(l =>
      `<button type="button" class="ghost sm" data-act="goalRepeat" data-gid="${t.id}" data-line="${esc(l)}" title="Repeat it this week">↻ ${esc(l)}</button>`).join('')}</div>` : ''}`;
}
function carryNote(wk) {
  const n = leftoverCount(wk);
  return n ? `<div class="carrynote">↩ ${n} goal${n > 1 ? 's' : ''} from last week ${n > 1 ? "weren't" : "wasn't"} finished. Tap ↻ to repeat one this week, or just write new ones.
    <button type="button" class="ghost sm" data-act="goalRepeatAll">↻ Repeat all</button></div>` : '';
}

function goalsModal(wk) {
  const g = state.goals?.[wk]?.text || {};
  const isThis = wk === weekKey(new Date());
  openModal(`<h2>🎯 Goals for the week of ${prettyDate(wk)}</h2>
    <p class="lead">What do you want to get done${isThis ? ' this week' : ''}? Add as many goals as you like, one per row (Enter adds the next one). Each course's goals show up inside its study boxes, and research goals inside your research blocks. Tick them off in the sidebar as you go.</p>
    <div class="goalwk"><button class="ghost sm" data-act="goalsPrev" data-wk="${wk}">‹ Previous week</button><span class="grow"></span>
      <button class="ghost sm" data-act="goalsNext" data-wk="${wk}">Next week ›</button></div>
    ${carryNote(wk)}
    ${goalTargets().map(t => goalField(t, wk, t.id === '_' ? 'Add a goal, e.g. Go to the gym 3x' : 'Add a goal, e.g. Finish problem set 6')).join('')}
    <div class="actions"><span class="grow"></span><button class="primary" data-act="close">Done</button></div>`, true);
}

/* ---------- weekly planning ---------- */
// on Saturday you plan the week that starts tomorrow (Sunday); any other day, the current week.
// Goals you set for next week only show once it starts: this week's goals end at midnight Saturday,
// finished or not.
const planWeekKey = () => weekKey(new Date().getDay() === 6 ? addDays(new Date(), 1) : new Date());
function planWeekModal(wk) {
  const ws = parse(wk), days = [...Array(7)].map((_, i) => ymd(addDays(ws, i)));
  const wl = weekLoad(ws), end = ymd(addDays(ws, 13));
  const sc = $('#modal').classList.contains('hidden') ? 0 : $('#modalCard').scrollTop;
  const due = state.tasks.filter(t => isDeadline(t) && !t.done && t.due >= ymd(new Date()) && t.due <= end).sort((a, b) => dueAbs(a) - dueAbs(b));
  const g = state.goals?.[wk]?.text || {};
  openModal(`<h2>🗓 Plan the week of ${prettyDate(wk)}</h2>
    <p class="lead">Three quick checks and you're set: what's coming up, when you're free, and what you want to get done.</p>
    <div class="fld pwh">1 · How heavy is it? <span class="wkload ld-${wl.lvl}">${LOAD_WORD[wl.lvl]} week · ${hrs(wl.total)}</span></div>
    <div class="pwload">${days.map((k, i) => { const l = wl.days[i]; return `<div class="ld-${l.lvl}" title="${loadTip(l)}"><b>${DOW[parse(k).getDay()]}</b><i style="height:${Math.min(100, l.total / 6)}%"></i><span>${l.lvl === 'off' ? 'off' : hrs(l.total)}</span></div>`; }).join('')}</div>
    <div class="fld pwh" style="margin-top:14px">2 · Coming up (next 2 weeks)
      <span class="grow"></span><button class="ghost sm" data-act="syllabus">📋 Paste syllabus</button><button class="ghost sm" data-act="add">+ Add</button></div>
    <div class="pwdue">${due.length ? due.map(t => `<div class="dli u-${urgency(t)}" data-task="${t.id}"><div class="info">${urgencyLabel(t) ? `<i class="upill">${urgencyLabel(t)}</i>` : ''}<b>${TYPES[t.type].icon} ${esc(t.title)}</b>
      <span>${esc(course(t.courseId).name)} · ${prettyDate(t.due)} ${fmt(toMin(t.dueTime))}${plan.risk[t.id] ? ` <span class="tag risk">${dur(plan.risk[t.id])} short</span>` : ''}</span></div></div>`).join('')
      : '<div class="empty">Nothing due in the next two weeks. Add anything that\'s missing.</div>'}</div>
    <div class="fld pwh" style="margin-top:14px">3 · Your free time this week <span class="grow"></span><button class="ghost sm" data-act="avail">Edit weekly free time</button></div>
    <div class="pwfree">${days.map(k => { const off = state.blocked.includes(k), ws2 = state.availability[parse(k).getDay()] || [];
      return `<div class="${off ? 'off' : ''}"><b>${DOW[parse(k).getDay()]} ${parse(k).getDate()}</b><span>${off ? '☾ day off' : ws2.length ? ws2.map(w => `${fmt(toMin(w.start))}–${fmt(toMin(w.end))}`).join(', ') : 'no free time'}</span>
        <button class="ghost sm" data-act="pwDayOff" data-day="${k}" data-wk="${wk}">${off ? 'Make it a study day' : 'Take the day off'}</button></div>`; }).join('')}</div>
    <div class="fld" style="margin-top:14px">4 · Goals for the week</div>
    ${carryNote(wk)}
    ${goalTargets().map(t => goalField(t, wk, t.id === '_' ? 'Add a goal, e.g. Gym 3x' : 'Add a goal, e.g. Finish problem set 6')).join('')}
    <div class="actions"><button class="ghost" data-act="close">Later</button><span class="grow"></span><button class="primary" data-act="pwDone" data-wk="${wk}">✓ I'm set for the week</button></div>`, true);
  $('#modalCard').scrollTop = sc;
}

/* ---------- syllabus quick-add ---------- */
const MON_IDX = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function syllabusModal(cid) {
  ui.syRows = [];
  openModal(`<h2>📋 Add dates from a syllabus</h2>
    <p class="lead">Paste the schedule part of a syllabus: one item per line, with a date on each. I'll guess the type (quiz, exam, project, assignment, or a no-class day) and you can fix anything before adding.</p>
    <form class="syform" onsubmit="return false"><label>Course<select id="syCourse">${state.courses.map(c => `<option value="${c.id}" ${c.id === cid ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="">No course</option></select></label>
    <label>Schedule text<textarea id="syText" rows="7" placeholder="Sep 12 – Problem Set 1&#10;Fri Sep 19: Quiz 1&#10;10/3 Midterm exam&#10;Oct 24 Project proposal due 5pm&#10;Nov 26 – No class (Thanksgiving)"></textarea></label></form>
    <div class="actions" style="margin-top:0"><button class="ghost" data-act="syParse">Find dates</button><span class="hint" id="syInfo"></span></div>
    <div id="syRows"></div>
    <div class="actions"><button class="ghost" data-act="close">Cancel</button><span class="grow"></span><button class="primary" id="syAddBtn" data-act="syAdd" disabled>Add to plan</button></div>`, true);
  let t; $('#syText').addEventListener('input', () => { clearTimeout(t); t = setTimeout(syParse, 500); });
  $('#syCourse').addEventListener('change', syParse);
}
function syParseLine(line, c) {
  const L = line.trim(); if (!L) return null;
  let m, y = null, mo = null, d = null, rest = L;
  const cut = re => { rest = rest.replace(re, ' '); };
  if ((m = L.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/))) { y = +m[1]; mo = +m[2] - 1; d = +m[3]; cut(m[0]); }
  else if ((m = L.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/i))) { mo = MON_IDX[m[1].toLowerCase()]; d = +m[2]; y = m[3] ? +m[3] : null; cut(m[0]); }
  else if ((m = L.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:,?\s+(\d{4}))?\b/i))) { mo = MON_IDX[m[2].toLowerCase()]; d = +m[1]; y = m[3] ? +m[3] : null; cut(m[0]); }
  else if ((m = L.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) { mo = +m[1] - 1; d = +m[2]; y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : null; cut(m[0]); }
  if (mo == null || d < 1 || d > 31 || mo < 0 || mo > 11) return null;
  if (y == null) {
    // no year written: pick the one that fits the course term (or the coming months)
    const ref = c?.termStart ? parse(c.termStart) : addDays(new Date(), -120);
    y = ref.getFullYear();
    if (new Date(y, mo, d) < addDays(ref, -7)) y++;
  }
  const date = ymd(new Date(y, mo, d));
  let time = null;
  if ((m = rest.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i))) { let h = +m[1] % 12; if (m[3].toLowerCase() === 'pm') h += 12; time = `${pad(h)}:${m[2] || '00'}`; cut(m[0]); }
  else if (/\bnoon\b/i.test(rest)) { time = '12:00'; cut(/\bnoon\b/i); }
  else if (/\bmidnight\b/i.test(rest)) { time = '23:59'; cut(/\bmidnight\b/i); }
  cut(/\b(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(day|nesday|rsday|urday|sday)?\b\.?/gi);
  cut(/\bdue\b|\bby\b|\bat\b(?=\s*$)/gi);
  let title = rest.replace(/[()\[\]]/g, m2 => m2 === '(' || m2 === ')' ? m2 : ' ').replace(/^[\s\-–—:|,•*.]+|[\s\-–—:|,•*]+$/g, '').replace(/\s{2,}/g, ' ').replace(/\(\s*\)/g, '').trim();
  const low = L.toLowerCase();
  const type = /no class|no lecture|holiday|recess|reading (day|week)|thanksgiving|spring break|fall break|winter break|campus closed/.test(low) ? 'special'
    : /\b(final|midterm|exam|test)\b/.test(low) ? 'exam' : /\bquiz/.test(low) ? 'quiz'
    : /\b(project|presentation|proposal|portfolio|poster)\b/.test(low) ? 'project' : 'assignment';
  if (!title) title = TYPES[type].label;
  if (!time) {
    if (type === 'quiz' || type === 'exam') {
      const mt = (c?.meetings || []).filter(x => x.days.includes(parse(date).getDay())).sort((a, b) => toMin(a.start) - toMin(b.start))[0];
      time = mt ? mt.start : '09:00';
    } else time = '23:59';
  }
  return { on: true, type, title, date, time };
}
function syParse() {
  const c = state.courses.find(x => x.id === $('#syCourse').value);
  const lines = $('#syText').value.split(/\r?\n/);
  ui.syRows = lines.map(l => syParseLine(l, c)).filter(Boolean);
  const skipped = lines.filter(l => l.trim()).length - ui.syRows.length;
  syDraw();
  $('#syInfo').textContent = ui.syRows.length ? `Found ${ui.syRows.length} date${ui.syRows.length > 1 ? 's' : ''}${skipped ? `; ${skipped} line${skipped > 1 ? 's' : ''} without a date skipped` : ''}.` : (lines.some(l => l.trim()) ? 'No dates found yet. Try formats like "Sep 12", "9/12" or "2026-09-12".' : '');
}
function syDraw() {
  const types = ['assignment', 'project', 'quiz', 'exam', 'special'];
  $('#syRows').innerHTML = ui.syRows.length ? `<div class="syrows">${ui.syRows.map((r, i) => `<div class="syrow ${r.on ? '' : 'off'}" data-i="${i}">
      <input type="checkbox" data-sy="on" ${r.on ? 'checked' : ''} title="Include">
      <select data-sy="type">${types.map(k => `<option value="${k}" ${k === r.type ? 'selected' : ''}>${TYPES[k].icon} ${k === 'special' ? 'No class / special' : TYPES[k].label}</option>`).join('')}</select>
      <input type="text" data-sy="title" value="${esc(r.title)}">
      <input type="date" data-sy="date" value="${r.date}">
      <input type="time" data-sy="time" value="${r.time}" ${r.type === 'special' ? 'disabled title="All day"' : ''}></div>`).join('')}</div>` : '';
  const n = ui.syRows.filter(r => r.on).length, b = $('#syAddBtn');
  b.disabled = !n; b.textContent = n ? `Add ${n} to plan` : 'Add to plan';
}
document.addEventListener('change', e => {
  const k = e.target.dataset?.sy; if (!k) return;
  const r = ui.syRows[Number(e.target.closest('.syrow').dataset.i)];
  r[k] = k === 'on' ? e.target.checked : e.target.value;
  syDraw();
});
function syAdd() {
  const cid = $('#syCourse').value;
  let n = 0, dup = 0;
  for (const r of ui.syRows.filter(r => r.on && r.date)) {
    if (state.tasks.some(t => t.title === r.title && t.due === r.date && t.courseId === cid)) { dup++; continue; }
    if (r.type === 'special') state.tasks.push({ id: uid(), type: 'special', title: r.title, courseId: cid, due: r.date, dueTime: '00:00', start: '09:00', end: '10:00', allDay: true, thru: '', repeat: [], until: '', hours: 0, notes: 'From syllabus', ov: {}, done: false });
    else state.tasks.push({ id: uid(), type: r.type, title: r.title, courseId: cid, due: r.date, dueTime: r.time || '23:59', hours: TYPES[r.type].hours || 0, notes: 'From syllabus', done: false });
    n++;
  }
  save(); closeModal();
  toast(n ? `📋 Added ${n} item${n > 1 ? 's' : ''} from the syllabus${dup ? ` (${dup} already there)` : ''}. Adjust study hours on each one any time.` : 'Those were all already in your plan');
}

/* ---------- end of term ---------- */
function endTermModal() {
  const now = new Date(), season = now.getMonth() >= 7 ? 'Fall' : now.getMonth() >= 4 ? 'Summer' : 'Spring';
  openModal(`<h2>🎓 End the term</h2>
    <p class="lead">Wrap up the term in one step. I'll download a backup file first, then move the courses you pick (with their deadlines, events and study history) into a "past terms" archive. Your free-time template, settings and anything not tied to those courses stay.</p>
    <form onsubmit="return false"><label>Name this term<input type="text" id="etName" value="${season} ${now.getFullYear()}"></label></form>
    <div class="fld">Courses to archive</div>
    ${state.courses.map(c => `<label class="chk"><input type="checkbox" data-et="${c.id}" checked><span><b style="color:${c.color}">${esc(c.name)}</b>
      <small>${state.tasks.filter(t => t.courseId === c.id).length} items${c.termEnd ? ` · term ends ${prettyDate(c.termEnd)}` : ''}</small></span></label>`).join('') || '<div class="empty">No courses.</div>'}
    <p class="hint">Finished deadlines with no course are archived too. You can restore a past term from ⚙ Settings.</p>
    <div class="actions"><button class="ghost" data-act="close">Cancel</button><span class="grow"></span><button class="primary" data-act="doEndTerm">⬇ Back up &amp; end term</button></div>`);
}
function doEndTerm() {
  const ids = new Set($$('[data-et]').filter(x => x.checked).map(x => x.dataset.et));
  const name = $('#etName').value.trim() || 'Past term';
  safetyCopy('term');
  actions.export();
  const tasks = state.tasks.filter(t => ids.has(t.courseId) || (!t.courseId && t.done && isDeadline(t)));
  const tids = new Set(tasks.map(t => t.id));
  (state.archive ||= []).push({
    name, date: todayStr(), courses: state.courses.filter(c => ids.has(c.id)), tasks,
    log: state.log.filter(l => tids.has(l.taskId)),
  });
  state.courses = state.courses.filter(c => !ids.has(c.id));
  state.tasks = state.tasks.filter(t => !tids.has(t.id));
  state.log = state.log.filter(l => !tids.has(l.taskId));
  state.pins = (state.pins || []).filter(p => !tids.has(p.taskId));
  state.skips = state.skips.filter(k => !tids.has(k.taskId));
  save(); closeModal();
  toast(`🎓 ${name} archived: ${ids.size} course${ids.size === 1 ? '' : 's'}, ${tasks.length} item${tasks.length === 1 ? '' : 's'}. Fresh start!`);
}
function restoreTerm(i) {
  const a = state.archive?.[i]; if (!a) return;
  if (!confirm(`Bring back ${a.name} (${a.courses.length} courses, ${a.tasks.length} items)?`)) return;
  state.courses.push(...a.courses.filter(c => !state.courses.some(x => x.id === c.id)));
  state.tasks.push(...a.tasks.filter(t => !state.tasks.some(x => x.id === t.id)));
  state.log.push(...(a.log || []));
  state.archive.splice(i, 1);
  save(); settingsModal(); toast(`${a.name} restored`);
}

const PALETTE = ['#8b5cf6', '#10d9a8', '#ff8a3d', '#38bdf8', '#f472b6', '#facc15', '#a3e635', '#fb7185', '#2dd4bf', '#c084fc'];

function availModal() {
  const order = [0, 1, 2, 3, 4, 5, 6];
  const rows = order.map(d => {
    const ws = state.availability[d] || [];
    return `<div class="avrow" data-dow="${d}"><div class="dn">${DOW[d]}</div><div>
      <div class="tl">${timelineBars(ws)}${classBars(d)}</div>
      <div class="wins">${ws.map((w, i) => `<div class="win"><input type="time" value="${w.start}" data-i="${i}" data-k="start"><span class="muted">–</span>
        <input type="time" value="${tv(w.end)}" data-i="${i}" data-k="end"><button data-act="delWin" data-dow="${d}" data-i="${i}" title="Remove">✕</button></div>`).join('')}
        <button class="ghost sm" data-act="addWin" data-dow="${d}">+ add time</button>
        <span class="avtotal">${hrs(winTotal(ws))}</span></div></div></div>`;
  }).join('');
  const total = Object.values(state.availability).reduce((a, ws) => a + winTotal(ws), 0);
  openModal(`<h2>Your free time</h2>
    <p class="lead">When can you study each week? I'll only schedule sessions inside these windows. Total: <b id="avTot">${hrs(total)}</b> per week.
    Your class times (striped on the bars) are skipped automatically. Need a day off? Click the day's header in Week view.</p>
    ${rows}
    <div class="actions"><button class="ghost" data-act="copyMon">Copy Monday → all weekdays</button><span class="grow"></span><button class="primary" data-act="close">Done</button></div>`, true);
}
function classBars(dow) {
  return state.courses.flatMap(c => (c.meetings || []).filter(m => m.days.includes(Number(dow))).map(m => {
    const s = toMin(m.start), e = toMin(m.end); if (e <= s) return '';
    return `<b title="${esc(c.name)} ${esc(m.kind)} ${fmt(s)}–${fmt(e)}" style="left:${clamp((s - 360) / 1080 * 100, 0, 100)}%;width:${clamp((e - s) / 1080 * 100, 0, 100)}%;--c:${c.color}"></b>`;
  })).join('');
}
function timelineBars(ws) {
  return ws.map(w => {
    const s = toMin(w.start), e = toMin(w.end); if (e <= s) return '';
    const L = (s - 360) / (1080) * 100, Wd = (e - s) / 1080 * 100;
    return `<i style="left:${clamp(L, 0, 100)}%;width:${clamp(Wd, 0, 100)}%"></i>`;
  }).join('');
}

function settingsModal() {
  const S = state.settings, tab = ui.setTab ||= 'plan';
  const opt = (vals, cur, f) => vals.map(v => `<option value="${v}" ${v === cur ? 'selected' : ''}>${f(v)}</option>`).join('');
  // stored as minute lists; "at start" is 0 minutes, shown as 1 here so it differs from "off"
  const rdv = k => { const a = remDefault(k); return !a.length ? 0 : a[0] === 0 && k !== 'deadline' ? 1 : a[0]; };
  const sec = (title, body, hint = '') => `<section class="setsec"><h4>${title}</h4>${body}${hint ? `<p class="hint">${hint}</p>` : ''}</section>`;
  const sel = (label, name, vals, cur, f) => `<label>${label}<select name="${name}">${opt(vals, cur, f)}</select></label>`;
  const tabs = [['plan', '📚 Study plan'], ['remind', '🔔 Reminders'], ['cal', '🗓 Calendar'], ['look', '🎨 Look'], ['balance', '⚖ Balance'], ['data', '💾 Data'], ...(desktop ? [['app', '🖥 App']] : [])];
  let body = '';
  if (tab === 'plan') body =
    sec('Daily limit', `<div class="row3">
      ${sel('Most study in one day', 'dayLimit', [0, ...Array.from({ length: 15 }, (_, i) => 60 + i * 30)], S.dayLimit, v => v ? dur(v) : 'no limit')}</div>`,
      'This leaves room for when a day goes wrong. The planner only goes past it when an assignment wouldn\'t get done in time. Classes and events don\'t count.')
    + sec('Study sessions', `<div class="row3">
      ${sel('Max session', 'maxSession', [30, 45, 60, 90, 120], S.maxSession, v => dur(v))}
      ${sel('Break between', 'breakMin', [0, 5, 10, 15, 20], S.breakMin, v => v ? v + ' min' : 'none')}
      ${sel('Finish early by', 'bufferDays', [0, 1, 2, 3], S.bufferDays, v => v ? `${v} day${v > 1 ? 's' : ''}` : 'no buffer')}</div>`,
      '"Finish early" aims to wrap up work before the due date, so a surprise doesn\'t sink you. If time runs short, it\'ll still use the last days.')
    + sec('Long breaks', `<div class="row3">
      ${sel('Long break after', 'longAfter', [0, 90, 120, 150, 180], S.longAfter ?? 120, v => v ? dur(v) + ' straight' : 'never')}
      ${sel('Long break length', 'longBreak', [15, 20, 30, 45, 60], S.longBreak ?? 30, v => v + ' min')}</div>`,
      'After that much back-to-back study, the planner adds a longer break. Tap "Keep going" on the break if you really want to push on.')
    + sec('Around classes', `<div class="row3">${sel('Gap around classes', 'classBuffer', [0, 5, 10, 15, 30], S.classBuffer, v => v ? v + ' min' : 'none')}</div>`,
      'Keeps time free before and after each class for walking or grabbing food.');
  if (tab === 'remind') body =
    sec('☀ Morning digest', `<div class="row3">${sel('Send it at', 'digestTime', [0, 360, 390, 420, 450, 480, 510, 540, 570, 600], S.digestTime ?? 480, v => v ? fmt(v) : 'off')}</div>`,
      'One summary each morning: today\'s study, what\'s due in the next 3 days and your goals. On the laptop when Studyscape is open, and on your phone with live sync. With this on, you can turn "Before study sessions" off below.')
    + sec('🌙 Evening wrap-up', `<div class="row3">${sel('Send it at', 'wrapTime', [0, 1080, 1140, 1200, 1230, 1260, 1290, 1320, 1350, 1380], S.wrapTime ?? 1260, v => v ? fmt(v) : 'off')}</div>`,
      'A quick look at what got done, what moved and what tomorrow looks like. Open it any time after 5 PM with the 🌙 button on the Today card.')
    + sec('Default reminders for new items', `<div class="row3">
      ${sel('Assignments, projects, quizzes', 'rd-deadline', [0, 60, 180, 720, 1440, 2880, 10080], rdv('deadline'), v => v ? remLabel(v, false) : 'off')}
      <label>Exams<select name="rd-exam">${['4320,1440', '10080,1440', '2880,1440', '1440', ''].map(v => `<option value="${v}" ${v === remDefault('exam').join(',') ? 'selected' : ''}>${v ? v.split(',').map(m => remLabel(Number(m), false)).join(' + ') : 'off'}</option>`).join('')}</select></label>
      ${sel('✧ Special dates', 'rd-special', [0, 1, 1440, 2880, 10080], rdv('special'), v => v === 1 ? 'morning of / at start' : v ? remLabel(v, 'allday') : 'off')}</div>
      <div class="row3">
      ${sel('⚗ Research blocks', 'rd-research', [0, 1, 5, 10, 15, 30, 60], rdv('research'), v => v === 1 ? 'at start' : v ? remLabel(v, true) : 'off')}
      ${sel('✦ Misc events', 'rd-event', [0, 1, 5, 10, 15, 30, 60, 120, 1440], rdv('event'), v => v === 1 ? 'at start' : v ? remLabel(v, true) : 'off')}</div>
      <button type="button" class="ghost sm" data-act="resetDeadlineRem">Apply to all upcoming deadlines</button>`,
      'You can still change the reminder on each item when you add or edit it.')
    + sec('Study & class alerts', `<div class="row3">
      ${sel('Before study sessions', 'remindSessions', [0, 5, 10, 15, 30], S.remindSessions || 0, v => v ? v + ' min' : 'off')}
      ${sel('Before class', 'remindClasses', [0, 5, 10, 15, 30], S.remindClasses || 0, v => v ? v + ' min' : 'off')}</div>`,
      'Study reminders pause automatically while you\'re in 🏠 Life mode.')
    + sec('Laptop pop-ups', `<div class="actions" style="flex-wrap:wrap;margin-top:0">
      <span class="hint" id="notifStatus" style="flex:1;min-width:220px">${notifStatusText()}</span>
      <button type="button" class="ghost" data-act="enableNotif">🔔 Allow pop-ups</button>
      <button type="button" class="ghost" data-act="testRemind">Send a test</button></div>`);
  if (tab === 'cal') body =
    sec('Classes', `<div class="row3">${sel('Show on calendar', 'showClasses', [1, 0], S.showClasses ?? 1, v => v ? 'Show' : 'Hide')}</div>`,
      'Hidden classes still block study time; they just don\'t take up space on the calendar. Class alerts are in 🔔 Reminders.')
    + sec('Your week', `<div class="actions" style="flex-wrap:wrap;margin-top:0">
      <button type="button" class="ghost" data-act="avail">🕑 Free time</button>
      <button type="button" class="ghost" data-act="courses">🎓 Courses & class times</button>
      <button type="button" class="ghost" data-act="planWeek">🗓 Plan my week</button></div>`,
      'Tip: click a day\'s header in Week view to make it a day off.')
    + sec('Phone calendar', `<div class="actions" style="margin-top:0"><button type="button" class="ghost" data-act="phone">📲 Live sync & what goes to your phone</button></div>`);
  if (tab === 'balance') body =
    sec('⚖ School vs life', `<div class="row3">
      ${sel('Waking hours a day', 'wakeHours', [14, 15, 16, 17, 18], S.wakeHours ?? 16, v => v + ' hours')}
      ${sel('Burnout warning at', 'schoolMax', [7, 8, 9, 10, 11, 12], S.schoolMax ?? 10, v => v + 'h of school a day')}</div>
      ${balanceHtml(startOfWeek(new Date()))}`,
      'School = classes, study (done and planned) and research. Life = 🏠 life time, misc events and timed special dates. You get a 🔥 warning when school hits your limit 3 days in a row.')
    + sec('Right now mode', `<p class="hint" style="margin-top:0">Use the <b>${esc($('#modePill')?.textContent.replace(' ▾', '') || 'mode')}</b> button in the top bar to say what you're doing. <b>🏠 Life stuff</b> for 30 min to the rest of the evening moves study out of the way and pauses study reminders. <b>🌙 Rough day</b> clears tonight, except something you have to hand in tomorrow. With nothing chosen it assumes 🎓 School inside your free time and 🏠 Life outside it.</p>`);
  if (tab === 'look') {
    const now = shownTheme(), hol = currentHoliday(), tile = ([k, t]) => `<button type="button" class="theme ${now === k ? 'on' : ''}" data-act="pickTheme" data-theme-id="${k}" aria-pressed="${now === k}">
      <i style="background:linear-gradient(135deg, ${t.accent}, ${t.mid} 50%, ${t.accent2})">${t.icon || ''}</i>${t.name}<small>${t.holiday ? (t.when ? t.when : 'pick any time') : t.sub}</small></button>`;
    const all = Object.entries(THEMES);
    body = sec('Theme', `<div class="themes">${all.filter(([, t]) => !t.holiday).map(tile).join('')}</div>`, 'Your course colors stay the way you picked them.')
    + sec('Holiday themes', `<div class="themes">${all.filter(([, t]) => t.holiday).map(tile).join('')}</div>
      <label class="chk" style="margin-top:12px"><input type="checkbox" data-look="autoHoliday" ${S.autoHoliday ? 'checked' : ''}><span><b>Switch by itself on holidays</b><small>${hol ? `${THEMES[hol].name} is on now. ` : ''}Your own theme comes back afterwards.</small></span></label>
      <label class="chk"><input type="checkbox" data-look="decor" ${S.decor ? 'checked' : ''}><span><b>Floating decorations</b><small>Snow, leaves and so on, drifting behind your planner</small></span></label>`)
    + sec('Hello and goodbye', `<label>What should I call you?<input type="text" data-look="userName" maxlength="30" value="${esc(S.userName || '')}" placeholder="Optional"></label>
      <label class="chk"><input type="checkbox" data-look="hello" ${S.hello ? 'checked' : ''}><span><b>Greet me each day</b><small>A full-screen hello the first time you open Studyscape. It takes the place of the morning digest that day.</small></span></label>
      <label class="chk"><input type="checkbox" data-look="goodbye" ${S.goodbye ? 'checked' : ''}><span><b>Tell me when I'm free</b><small>A quiet goodbye when your last block of the day is done</small></span></label>
      <button type="button" class="ghost sm" data-act="helloTest">Show me the greeting</button>`)
    + sec('Text size', `<div class="tsize"><span class="ts-a">A</span><input type="range" name="textSize" id="textSize" min="80" max="150" step="5" value="${S.textSize || 100}" aria-label="Text size"><span class="ts-b">A</span><b id="textOut">${S.textSize || 100}%</b>
      <button type="button" class="ghost sm" data-act="textReset">Reset</button></div>`, 'Drag the bar and everything behind this window changes as you go.')
    + sec('Sidebar', `<div class="actions" style="margin-top:0"><button type="button" class="ghost" data-act="sideReset">↺ Put the cards back in their usual order</button></div>`, 'Drag any card in the sidebar up or down to arrange it your way. Click its title to fold it.');
  }
  if (tab === 'app') body = appSettings(sec);
  if (tab === 'data') body = autoBackupSettings(sec) +
    sec('Backups', `<div class="actions" style="flex-wrap:wrap;margin-top:0">
      <button type="button" class="ghost" data-act="export">⬇ Export backup</button>
      <label class="ghost" style="margin:0;cursor:pointer;text-transform:none;letter-spacing:0;font-weight:400;color:var(--text);font-size:calc(14px * var(--ts, 1));display:inline-flex">⬆ Import backup<input type="file" accept=".json" id="importFile" hidden></label></div>`,
      `Last backup: ${state.lastBackup ? prettyDate(ymd(new Date(state.lastBackup))) : 'never'}${sync.opts?.backup && sync.gistId ? ' · online backup on (via Menu → 📲 Phone)' : ''}. You'll get a reminder after 30 days without one.`)
    + sec('Terms', `<div class="actions" style="margin-top:0"><button type="button" class="ghost" data-act="endTerm">🎓 End term…</button></div>
      ${(state.archive || []).map((a, i) => `<div class="actions" style="margin-top:6px"><span>🗄 <b>${esc(a.name)}</b> <span class="muted sm">${a.courses.length} course${a.courses.length === 1 ? '' : 's'}, ${a.tasks.length} item${a.tasks.length === 1 ? '' : 's'} · ended ${prettyDate(a.date)}</span></span><span class="grow"></span><button type="button" class="ghost sm" data-act="restoreTerm" data-i="${i}">Restore</button></div>`).join('')}`,
      'Ending a term backs up, then archives the courses you pick. Free time and settings stay.')
    + sec('Start over', `<div class="actions" style="flex-wrap:wrap;margin-top:0">
      <button type="button" class="ghost" data-act="loadDemo">Load sample data</button>
      <button type="button" class="ghost danger" data-act="wipe">Erase everything</button></div>`);
  openModal(`<h2>Settings</h2>
    <div class="settabs">${tabs.map(([k, l]) => `<button type="button" data-act="setTab" data-tab="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div>
    <form id="setForm" onsubmit="return false">${body}</form>
    <div class="actions" style="margin-top:14px"><span class="grow"></span><button type="button" class="primary" data-act="close">Done</button></div>`, true);
  if (desktop) fillDesktopSettings();
  $('#textSize')?.addEventListener('input', e => { state.settings.textSize = Number(e.target.value); $('#textOut').textContent = e.target.value + '%'; applyTextSize(); });
  $('#setForm').addEventListener('change', e => {
    const n = e.target.name, v = Number(e.target.value);
    if (e.target.dataset.look) { state.settings[e.target.dataset.look] = e.target.type === 'text' ? e.target.value.trim() : e.target.checked ? 1 : 0; save(); applyTheme(); return settingsModal(); }
    if (e.target.dataset.dt) return setDesktopPref(e.target.dataset.dt, e.target.checked);
    if (!n) return;   // e.g. the backup file picker
    if (n === 'rd-exam') {
      state.settings.remindDefaults = { ...state.settings.remindDefaults, exam: e.target.value ? e.target.value.split(',').map(Number) : [] };
    } else if (n.startsWith('rd-')) {
      const k = n.slice(3);
      state.settings.remindDefaults = { ...state.settings.remindDefaults, [k]: !v ? [] : [v === 1 && k !== 'deadline' ? 0 : v] };
    } else state.settings[n] = v;
    save();
    if (n === 'textSize') render();
    if (ui.setTab === 'balance') settingsModal();
  });
  $('#importFile')?.addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const s = JSON.parse(await f.text());
      if (!s.availability || !Array.isArray(s.tasks)) throw new Error();
      safetyCopy('import'); adopt(migrate(s)); state.missed = []; save(); closeModal(); render(); toast('Backup restored');
    } catch { toast('That file doesn\'t look like a Studyscape backup'); }
  });
}

/* =========================================================
   Actions
   ========================================================= */
function findSession(id) { return plan.sessions.find(s => s.id === id); }

const actions = {
  add: () => taskModal(),
  courses: () => coursesModal(),
  avail: () => availModal(),
  settings: () => settingsModal(),
  close: () => closeModal(),
  prev: () => shift(-1),
  next: () => shift(1),
  today: () => { ui.anchor = new Date(); ui.scrolled = false; render(); },
  startFresh: () => {
    if (!confirm('Clear the sample deadlines and courses? Your free-time schedule stays so you can tweak it.')) return;
    const av = state.availability; adopt(blank()); state.availability = av; save(); render(); coursesModal();
    toast('Fresh start! Add your courses first.');
  },
  toggleShowDone: () => { ui.showDone = !ui.showDone; renderDeadlines(); },
  goals: () => goalsModal(weekKey(ui.mode === 'week' ? ui.anchor : new Date())),
  dismissGoals: () => { (state.goalsDismissed ||= {})[planWeekKey()] = true; save(); render(); },
  modeMenu: el => ui.popFor === el.id ? hidePop() : showPop(el),
  mainMenu: el => ui.popFor === el.id ? hidePop() : showPop(el),
  nextMore: el => ui.popFor === el.id ? hidePop() : showPop(el),
  fold: el => { const k = el.closest('[data-side]').dataset.side; state.sideFold = { ...state.sideFold, [k]: !state.sideFold?.[k] }; save(); applyFolds(); },
  moreBanners: () => { ui.allBanners = !ui.allBanners; renderBanner(); },
  textReset: () => { state.settings.textSize = 100; save(); render(); const r = $('#textSize'); if (r) { r.value = 100; $('#textOut').textContent = '100%'; } },
  mLabel: el => { $('#mmLabel').value = el.dataset.l; $$('.mm-labels button').forEach(b => b.classList.toggle('on', b === el)); },
  modeLife: el => startLife(el.dataset.mins, $('#mmLabel').value.trim() || 'Life'),
  modeOff: () => roughDay(),
  modeSchool: () => {
    const b = activeLife(); hidePop(); ui.schoolPick = Date.now();
    if (b?.kind === 'off' && canUndoRough()) return undoRough();
    if (!b) { renderMode(); return toast('🎓 School mode: studying as planned'); }
    actions.lifeEnd({ dataset: { id: b.id } });
  },
  lifeEnd: el => {
    const b = state.life.find(x => x.id === el.dataset.id); if (!b) return;
    ui.schoolPick = Date.now();
    if (canUndoRough() && state.roughUndo.life === b.id) { hidePop(); return undoRough(); }
    const m = Math.max(nowMin(), toMin(b.start));
    if (m - toMin(b.start) < 5) state.life = state.life.filter(x => x !== b); else b.end = hm(m);
    save(); hidePop(); render(); toast('🎓 Back to school. Your plan is filled back in.');
  },
  lifeRemove: el => { if (canUndoRough() && state.roughUndo.life === el.dataset.id) { hidePop(); return undoRough(); } state.life = state.life.filter(x => x.id !== el.dataset.id); save(); hidePop(); render(); toast('Removed. That time is open for study again.'); },
  dismissBurnout: () => { (state.burnoutDismissed ||= {})[weekKey(new Date())] = true; save(); render(); },
  setTab: el => { ui.setTab = el.dataset.tab; settingsModal(); },
  snoozeBackup: () => { state.backupSnooze = Date.now() + 7 * 864e5; save(); render(); },
  planWeek: el => planWeekModal(el.dataset.wk || planWeekKey()),
  pwDayOff: el => {
    const k = el.dataset.day;
    state.blocked = state.blocked.includes(k) ? state.blocked.filter(x => x !== k) : [...state.blocked, k];
    save(); planWeekModal(el.dataset.wk);
  },
  pwDone: el => { (state.weekPlanned ||= {})[el.dataset.wk] = true; save(); closeModal(); toast("🗓 Week planned. You've got this!"); },
  keepGoing: el => {
    const S = state.settings;
    if (!confirm(`You'll have been studying for ${dur(S.longAfter)} straight by then. Skip this ${S.longBreak}-minute break and keep going?`)) return;
    (state.keepGoing ||= []).push(el.dataset.key);
    state.keepGoing = state.keepGoing.filter(k => k.slice(0, 10) >= ymd(addDays(new Date(), -7)));
    save(); hidePop(); render(); toast('OK, no long break there. Remember to stretch!');
  },
  resetDeadlineRem: () => {
    let n = 0;
    for (const t of state.tasks) if (isDeadline(t) && !t.done && dueAbs(t) > nowAbs() && t.remind) { delete t.remind; n++; }
    save(); toast(n ? `${n} upcoming deadline${n > 1 ? 's' : ''} now use the defaults` : 'All upcoming deadlines already use the defaults');
  },
  syllabus: el => syllabusModal(el.dataset.cid),
  syParse: () => syParse(),
  syAdd: () => syAdd(),
  toggleArchived: () => { ui.showArchived = !ui.showArchived; renderDeadlines(); },
  endTerm: () => endTermModal(),
  doEndTerm: () => doEndTerm(),
  restoreTerm: el => restoreTerm(Number(el.dataset.i)),
  toggleGoal: el => {
    const wk = weekKey(new Date()), k = `${el.dataset.gid}|${el.dataset.line}`;
    const g = ((state.goals ||= {})[wk] ||= { text: {}, done: {} });
    (g.done ||= {})[k] = !g.done[k];
    save(); render();
    if (g.done[k]) { const r = el.getBoundingClientRect(); burst(r.left + 20, r.top + r.height / 2, '#34e0a1', 24); }
  },
  goalRepeat: el => {
    const list = $(`#modal .glist[data-goal="${el.dataset.gid}"]`); if (!list) return;
    const last = [...$$('.gin', list)].pop();
    last.value = el.dataset.line;
    last.dispatchEvent(new Event('input', { bubbles: true }));
    const box = el.closest('.carry'); el.remove();
    if (box && !box.querySelector('button')) box.remove();
    const left = $$('#modal [data-act=goalRepeat]').length;
    if (!left) $('#modal .carrynote')?.remove();
  },
  goalRepeatAll: () => { $$('#modal [data-act=goalRepeat]').forEach(b => actions.goalRepeat(b)); toast('↻ Repeated last week\'s unfinished goals'); },
  goalsPrev: el => goalsModal(ymd(addDays(parse(el.dataset.wk), -7))),
  goalsNext: el => goalsModal(ymd(addDays(parse(el.dataset.wk), 7))),
  unpin: el => {
    const s = findSession(el.dataset.id); if (!s) return;
    state.pins = state.pins.filter(p => p.id !== s.pinId);
    save(); hidePop(); render(); toast('Unpinned. The planner will pick the time again.');
  },
  sesTimeSave: el => {
    const s = findSession(el.dataset.id); if (!s) return;
    const st = toMin($('#seStart').value), en = toMin(endOf($('#seStart').value, $('#seEnd').value));
    if (!(en > st)) return toast('The end time needs to be after the start time');
    hidePop(); placeSession(s, { date: s.date, start: hm(st), end: hm(en) });
  },
  occTimeEdit: () => { $('#occEdit')?.classList.toggle('hidden'); $('#oeStart')?.focus(); },
  occTimeSave: el => {
    const [tid, nat] = el.dataset.occ.split('|'), t = task(tid); if (!t) return;
    const st = toMin($('#oeStart').value), en = toMin(endOf($('#oeStart').value, $('#oeEnd').value));
    if (!(en > st)) return toast('The end time needs to be after the start time');
    const ov = t.ov?.[nat];
    const when = { date: ov && !ov.skip ? ov.date : nat, start: hm(st), end: hm(en) };
    hidePop();
    if (el.dataset.scope === 'future') return tryFuture(t, nat, when, true);
    const bumped = setOccTime(t, nat, when);
    save(); render();
    if (isRepeating(t)) offerFuture(t, nat, when); else toast(`${t.title} now ${fmt(st)} – ${fmt(en)}. That block is kept free for it${bumped ? `; ${bumped} pinned session${bumped > 1 ? 's' : ''} re-planned` : ''}.`);
  },
  futureNo: () => { $('#futureBar')?.classList.remove('show'); ui.pendingFuture = null; },
  futureYes: () => {
    $('#futureBar')?.classList.remove('show');
    const p = ui.pendingFuture, t = p && task(p.tid); if (!t) return;
    tryFuture(t, p.nat, p.when, false);
  },
  forceFuture: () => {
    const p = ui.pendingFuture, t = p && task(p.tid); if (!t) return closeModal();
    applyFuture(t, p.nat, p.when); ui.pendingFuture = null;
    save(); closeModal(); toast(`Applied to future days. Check the ⚠ warnings in your deadlines.`);
  },
  skipOcc: el => {
    const [tid, nat] = el.dataset.occ.split('|'), t = task(tid);
    (t.ov ||= {})[nat] = { skip: true };
    save(); hidePop(); render(); toast(`Skipped ${t.title} on ${prettyDate(nat)}`);
  },
  unclaim: el => { const t = task(el.dataset.task); if (t) { delete t.claim; save(); hidePop(); render(); toast('The rest of that block is open for study again'); } },
  resetOcc: el => {
    const [tid, nat] = el.dataset.occ.split('|'), t = task(tid);
    delete t.ov[nat];
    save(); hidePop(); render(); toast('Moved back to its usual time');
  },
  swapToggle: el => { el.closest('#pop').querySelector('.swappick').classList.toggle('hidden'); el.closest('#pop').querySelector('.pushpick')?.classList.add('hidden'); },
  swapS: el => {
    const s = findSession(el.dataset.id); if (!s) return;
    const to = task(el.dataset.to || $('#swapTo')?.value), from = task(s.taskId); if (!to) return;
    const when = { date: s.date, start: hm(s.start), end: hm(s.end) };
    const before = JSON.stringify(state.pins);
    // the block now belongs to the new item (it joins any of that item's sessions right next to it)
    if (s.pinned) state.pins = state.pins.filter(p => p.id !== s.pinId);
    hidePop();
    if (!placeSession({ id: s.id, taskId: to.id, pinned: false }, when)) { state.pins = JSON.parse(before); save(); render(); return; }
    toast(`🔄 That block is now ${to.title}. ${from.title} was re-planned into your other free time.`);
  },
  pushToggle: el => { const pp = el.closest('#pop').querySelector('.pushpick'); pp.classList.toggle('hidden'); el.closest('#pop').querySelector('.swappick')?.classList.add('hidden'); ui.pushOpen = pp.classList.contains('hidden') ? null : pp.dataset.ref; },
  pushOpen: el => { const at = el.closest('#pop') && $('#nextMore') || el; ui.pushOpen = el.dataset.id; at.dataset.sid = el.dataset.id; showPop(at); },
  pushGo: el => {
    const w = pushTarget(el); if (!w) return;
    const pp = el.closest('.pushpick'), ref = pp.dataset.ref;
    const why = pushProblem(pp.dataset.kind, ref, w.date, toMin(w.start), toMin(w.end) - toMin(w.start));
    if (why === 'already on then') return toast("It's already on then. Pick another time.");
    if (why) return toast(why.startsWith('after') ? `That's ${why}. Study has to come before it.` : `That's ${why}. Pick an earlier time.`);
    const when = { date: w.date, start: w.start, end: w.end };
    hidePop(); ui.pushOpen = null;
    if (pp.dataset.kind === 'occ') {
      const [tid, nat] = ref.split('|'), t = task(tid); if (!t) return;
      setOccTime(t, nat, when); save(); render();
      toast(`⏩ ${t.title} pushed to ${w.label}`);
    } else {
      const s = findSession(ref); if (!s) return render();
      const t = task(s.taskId);
      if (placeSession(s, when)) toast(`⏩ ${t.title} pushed to ${w.label}. Everything else plans around it.`);
    }
  },
  missedOk: () => { for (const b of state.missed || []) noteMoved(b.taskId, b.date, toMin(b.start), toMin(b.end)); const by = {}; for (const b of state.missed || []) if (task(b.taskId) && !task(b.taskId).done) by[b.taskId] = (by[b.taskId] || 0) + toMin(b.end) - toMin(b.start);
    state.missed = []; save(); render(); offerMissed(Object.entries(by).map(([taskId, min]) => ({ taskId, min }))); },
  missedDid: () => {
    let m = 0;
    for (const b of state.missed || []) { if (!task(b.taskId)) continue; state.log.push({ id: uid(), ...b }); m += toMin(b.end) - toMin(b.start); }
    state.missed = []; save(); render(); toast(`✓ Logged ${dur(m)} of study`);
  },
  ciDone: el => {
    const p = pinById(el.dataset.pin); if (!p) return render();
    const t = task(p.taskId); logPin(p); finishTask(t, el);
  },
  ciMore: el => { ui.ciMore = ui.ciMore === el.dataset.pin ? null : el.dataset.pin; refreshCheckin(el); },
  ciLog: el => {
    const p = pinById(el.dataset.pin); if (!p) return render();
    const t = task(p.taskId), add = +el.dataset.add || 0;
    logPin(p);
    addWork(t, add);
    ui.ciMore = null; save(); hidePop(); render();
    studyToast(t, toMin(p.end) - toMin(p.start), add);
  },
  ciPart: el => {
    const p = pinById(el.dataset.pin); if (!p) return render();
    const t = task(p.taskId), m = +el.dataset.min;
    logPin({ ...p, end: hm(toMin(p.start) + m) });
    state.pins = state.pins.filter(x => x.id !== p.id);
    ui.ciMore = null; save(); hidePop(); render();
    studyToast(t, m, 0);
  },
  ciMiss: el => {
    const p = pinById(el.dataset.pin); if (!p) return render();
    state.pins = state.pins.filter(x => x.id !== p.id);
    noteMoved(p.taskId, p.date, toMin(p.start), toMin(p.end));
    ui.ciMore = null; save(); hidePop(); render();
    offerMissed([{ taskId: p.taskId, min: toMin(p.end) - toMin(p.start) }]);
  },
  ciLater: () => {
    state.ciLater = pendingCheckins().map(p => p.id);
    save(); hidePop(); endFocus(); renderCheckin(); toast('Okay. Tap the ended block on the calendar whenever you\'re ready.');
  },
  finishS: el => { const s = findSession(el.dataset.id); if (!s) return; logSoFar(s); finishTask(task(s.taskId), el); },
  stepS: el => { const s = findSession(el.dataset.id); if (!s) return; logSoFar(s); finishStep(task(s.taskId), el); },
  ciStep: el => { const p = pinById(el.dataset.pin); if (!p) return render(); const t = task(p.taskId); logPin(p); finishStep(t, el); },
  toggleLater: () => { ui.showLater = !ui.showLater; renderDeadlines(); },
  delSeries: el => {
    const t = task(el.dataset.task), all = [t, ...laterInSeries(t)];
    if (!confirm(`Delete "${t.title}" and the ${all.length - 1} later one${all.length > 2 ? 's' : ''}, with any study time logged on them?`)) return;
    const ids = new Set(all.map(x => x.id));
    keepStars(ids); state.tasks = state.tasks.filter(x => !ids.has(x.id)); state.log = state.log.filter(l => !ids.has(l.taskId)); state.pins = (state.pins || []).filter(q => !ids.has(q.taskId));
    save(); closeModal(); toast(`Deleted ${all.length}`);
  },
  doneS: el => {
    const s = findSession(el.dataset.id); if (!s) return;
    state.log.push({ id: uid(), taskId: s.taskId, date: s.date, start: hm(s.start), end: hm(s.end) });
    if (s.pinned) state.pins = state.pins.filter(p => p.id !== s.pinId);
    save(); hidePop();
    const r = el.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 2, course(task(s.taskId).courseId).color);
    const t = task(s.taskId);
    render();
    if (leftMin(t) <= 0) toast(`🎉 ${t.title}: all planned study done!`);
    else toast(`✓ Logged ${dur(s.end - s.start)}. ${dur(leftMin(t))} to go on ${t.title}`);
  },
  skipS: el => {
    const s = findSession(el.dataset.id); if (!s) return;
    state.skips.push({ date: s.date, start: hm(s.start), end: hm(s.end) });
    noteMoved(s.taskId, s.date, s.start, s.end);
    if (s.pinned) state.pins = state.pins.filter(p => p.id !== s.pinId);
    save(); hidePop(); render(); toast('No problem. Rescheduled into your other free time.');
  },
  undoLog: el => { state.log = state.log.filter(l => l.id !== el.dataset.id); save(); hidePop(); render(); toast('Undone'); },
  openTask: el => taskModal(el.dataset.task),
  delTask: el => {
    const t = task(el.dataset.task);
    if (!confirm(isTimed(t.type) ? `Delete "${t.title}"${t.repeat?.length ? ' (every week)' : ''}?` : `Delete "${t.title}" and its logged study time?`)) return;
    state.tasks = state.tasks.filter(x => x.id !== t.id);
    keepStars(new Set([t.id])); state.log = state.log.filter(l => l.taskId !== t.id);
    state.pins = (state.pins || []).filter(p => p.taskId !== t.id);
    save(); closeModal(); toast('Deleted');
  },
  toggleDone: el => {
    const t = task(el.dataset.task); t.done = !t.done; t.doneAt = t.done ? todayStr() : ''; save(); closeModal();
    if (t.done) { burst(innerWidth / 2, innerHeight / 2, course(t.courseId).color, 90); toast(`🎉 ${t.title} complete!`); }
  },
  toggleDay: el => {
    const k = el.dataset.day;
    state.blocked = state.blocked.includes(k) ? state.blocked.filter(x => x !== k) : [...state.blocked, k];
    save(); render(); toast(state.blocked.includes(k) ? `${prettyDate(k)} is a day off. Plan adjusted.` : `${prettyDate(k)} is a study day again`);
  },
  gotoWeek: el => { ui.anchor = parse(el.dataset.day); ui.mode = 'week'; ui.scrolled = false; render(); },
  addCourse: () => {
    state.courses.push({ id: uid(), name: '', color: PALETTE[state.courses.length % PALETTE.length], meetings: [] });
    save(); coursesModal();
    const card = $$('#courseRows .ccard').pop();
    card?.scrollIntoView({ block: 'nearest' });
    setTimeout(() => $('input[data-f=name]', card)?.focus(), 40);
  },
  addMeet: el => {
    const c = state.courses.find(c => c.id === el.dataset.cid); if (!c) return;
    const last = (c.meetings ||= [])[c.meetings.length - 1];
    c.meetings.push(last ? { ...last, id: uid(), kind: last.kind === 'Lecture' ? 'Lab' : 'Lecture', days: [] } : mkMeet('Lecture', [1, 3], '10:00', '11:00'));
    save(); coursesModal();
  },
  delMeet: el => {
    const c = state.courses.find(c => c.id === el.dataset.cid); if (!c) return;
    c.meetings = c.meetings.filter(m => m.id !== el.dataset.mid);
    save(); coursesModal();
  },
  toggleMeetDay: el => {
    const m = state.courses.find(c => c.id === el.dataset.cid)?.meetings.find(m => m.id === el.dataset.mid); if (!m) return;
    const d = Number(el.dataset.d);
    m.days = m.days.includes(d) ? m.days.filter(x => x !== d) : [...m.days, d];
    el.classList.toggle('on'); save();
  },
  delCourse: el => {
    const id = el.dataset.cid, n = state.tasks.filter(t => t.courseId === id).length;
    if (n && !confirm(`${n} deadline(s) use this course. They'll be kept under "General". Remove the course?`)) return;
    state.courses = state.courses.filter(c => c.id !== id);
    state.tasks.forEach(t => { if (t.courseId === id) t.courseId = ''; });
    save(); coursesModal();
  },
  addWin: el => {
    const d = el.dataset.dow, ws = (state.availability[d] ||= []);
    // first open spot after the last window, or earlier in the day if the evening is full
    const taken = joinWins(ws), end = taken.length ? taken[taken.length - 1][1] : 17 * 60;
    let s = end + 60 <= 1410 ? end + 60 : end, room = 1440 - s;
    if (room < 30) {
      const gap = subtract([[480, 1440]], taken).filter(([a, b]) => b - a >= 30).pop();
      if (!gap) return toast('That day is already full. Change one of its times instead.');
      s = Math.max(gap[0], gap[1] - 120); room = gap[1] - s;
    }
    ws.push({ start: hm(s), end: hm(s + Math.min(120, room)) });
    save(); availModal();
  },
  delWin: el => { state.availability[el.dataset.dow].splice(Number(el.dataset.i), 1); save(); availModal(); },
  copyMon: () => {
    for (const d of [2, 3, 4, 5]) state.availability[d] = (state.availability[1] || []).map(w => ({ ...w }));
    save(); availModal(); toast('Copied Monday to Tue–Fri');
  },
  export: () => {
    state.lastBackup = Date.now(); save(); render();
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `studyscape-backup-${todayStr()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  loadDemo: () => { if (confirm('Replace everything with sample data?')) { safetyCopy('sample'); adopt(demo()); save(); closeModal(); } },
  wipe: () => { if (confirm('Erase all deadlines, courses, free time and history? This can\'t be undone (export a backup first).')) { safetyCopy('erase'); adopt(blank()); state.availability = {}; save(); closeModal(); } },
};

function shift(n) {
  const a = ui.anchor;
  ui.anchor = ui.mode === 'week' ? addDays(a, 7 * n) : new Date(a.getFullYear(), a.getMonth() + n, 1);
  render();
}

/* ---------- drag & drop in week view ----------
   Study sessions → pinned where you drop them (the rest of the plan reflows)
   Completed sessions → moved
   Research / misc events → moved (a repeating one moves just that day) */
let drag = null, suppressClick = false;
document.addEventListener('pointerdown', e => {
  if (e.button !== 0 || ui.mode !== 'week') return;
  const el = e.target.closest('.col [data-drag]'); if (!el) return;
  const body = $('.wk-body');
  const row = el.classList.contains('mrow');   // one item inside a merged box
  drag = { el, kind: el.dataset.drag, dur: Number(el.dataset.dur), x0: e.clientX, y0: e.clientY,
    top0: row ? Number(el.dataset.top) : parseFloat(el.style.top), scroll0: body.scrollTop,
    col: el.closest('.col'), started: false, row,
    resize: !!e.target.closest('.rsz'), start: Number(el.dataset.start), h0: el.offsetHeight };
  if (drag.resize) e.preventDefault();
});
document.addEventListener('pointermove', e => {
  if (!drag) return;
  const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
  if (drag.resize) {
    if (!drag.started) { if (Math.abs(dy) < 4) return; drag.started = true; drag.el.classList.add('resizing'); document.body.classList.add('is-resizing'); hidePop(); }
    const { H1 } = ui.geom;
    const raw = drag.start + (drag.h0 + dy) / PPM;
    const end = clamp(Math.round(raw / 15) * 15, drag.start + 15, H1 * 60);
    drag.min = drag.start; drag.dur = end - drag.start;
    drag.el.style.height = drag.dur * PPM - 3 + 'px';
    const tEl = $('.b-time', drag.el);
    if (tEl) tEl.textContent = `${fmt(drag.start)} – ${fmt(end)} · ${dur(drag.dur)}`;
    return;
  }
  if (!drag.started) {
    if (Math.hypot(dx, dy) < 6) return;
    if (drag.row) {
      // lift the item out of its merged box as its own block
      const src = drag.el, [tid] = src.dataset.occ.split('|'), t = task(tid);
      const px = document.createElement('div');
      px.className = `blk occ ${t.type}`;
      px.dataset.occ = src.dataset.occ;
      px.style.cssText = `--c:${src.style.getPropertyValue('--c')};top:${drag.top0}px;height:${drag.dur * PPM - 3}px`;
      px.innerHTML = `<div class="b-title">${esc(t.title)}</div><div class="b-time"></div>`;
      src.classList.add('lifted');
      drag.col.appendChild(px);
      drag.el = px;
    }
    drag.started = true;
    drag.el.classList.add('dragging');
    drag.el.style.left = '4px'; drag.el.style.right = '4px'; drag.el.style.width = 'auto';
    document.body.classList.add('is-dragging');
    hidePop();
  }
  const body = $('.wk-body'), br = body.getBoundingClientRect();
  if (e.clientY < br.top + 30) body.scrollTop -= 12;          // auto-scroll near edges
  else if (e.clientY > br.bottom - 30) body.scrollTop += 12;
  const col = $$('.wk-body .col').find(c => { const r = c.getBoundingClientRect(); return e.clientX >= r.left && e.clientX < r.right; }) || drag.col;
  if (col !== drag.el.parentElement) col.appendChild(drag.el);
  drag.col = col;
  const { H0, H1 } = ui.geom;
  const raw = H0 * 60 + (drag.top0 + dy + body.scrollTop - drag.scroll0) / PPM;
  drag.min = clamp(Math.round(raw / 15) * 15, H0 * 60, H1 * 60 - drag.dur);
  drag.el.style.top = (drag.min - H0 * 60) * PPM + 1 + 'px';
  const tEl = $('.b-time', drag.el);
  if (tEl) tEl.textContent = `${fmt(drag.min)} – ${fmt(drag.min + drag.dur)}`;
});
document.addEventListener('pointerup', () => {
  if (!drag) return;
  const d = drag; drag = null;
  document.body.classList.remove('is-dragging', 'is-resizing');
  if (!d.started || d.min == null) return;
  suppressClick = true; setTimeout(() => { suppressClick = false; }, 60);
  commitDrag(d);
});

/* ---------- drag the sidebar cards into your own order ---------- */
const SIDE = ['next', 'today', 'goals', 'deadlines', 'sky', 'stats'];
let sideDrag = null;
const sideCards = () => $$('.side > [data-side]');
// saved order first; a card it doesn't know about (added in a later version) keeps its usual spot
function sideOrder() {
  const out = [...new Set(state.sideOrder || [])].filter(k => SIDE.includes(k));
  SIDE.forEach((k, i) => { if (!out.includes(k)) out.splice(i, 0, k); });
  return out;
}
function applySideOrder() {
  if (sideDrag) return;
  const want = sideOrder();
  if (sideCards().map(c => c.dataset.side).join() !== want.join()) want.forEach(k => $('.side').append($(`.side > [data-side="${k}"]`)));
}
/* Click a card's title to fold it down to one line */
function foldLine(k) {
  const open = state.tasks.filter(t => !t.done && isDeadline(t) && !notOpenYet(t)).sort((a, b) => dueAbs(a) - dueAbs(b)), now = nowAbs(), key = todayStr();
  if (k === 'next') { const s = plan.sessions.find(x => x.abs - x.start + x.end > now); return currentMode().kind === 'off' ? '🌙 Resting' : s ? `${task(s.taskId).title}, ${s.abs <= now ? 'now' : countdown(s.abs - now)}` : 'Nothing planned'; }
  if (k === 'today') { const n = plan.sessions.filter(s => s.date === key).length, c = meetingsOn(key).length; return [n ? `${n} to study` : '', c ? `${c} class${c > 1 ? 'es' : ''}` : ''].filter(Boolean).join(' · ') || 'Nothing left'; }
  if (k === 'goals') return $('#goalsHead').textContent || 'None yet';
  if (k === 'deadlines') { const n = open.find(t => dueAbs(t) >= now); return open.length ? `${open.length}${n ? `, next ${dayName(n.due)}` : ''}` : 'All done'; }
  if (k === 'sky') return `${starCount()} star${starCount() === 1 ? '' : 's'}`;
  return `${$('#stats .tile b')?.textContent || '0h'} studied`;
}
function applyFolds() {
  for (const card of sideCards()) {
    const k = card.dataset.side, head = $('.card-h h3, .eyebrow', card), on = !!state.sideFold?.[k]; if (!head) continue;
    card.classList.toggle('folded', on);
    head.dataset.act = 'fold'; head.setAttribute('role', 'button'); head.tabIndex = 0; head.setAttribute('aria-expanded', !on); head.title = on ? 'Open' : 'Fold';
    $('.fold-sum', card)?.remove();
    if (on) head.insertAdjacentHTML('afterend', `<span class="fold-sum" data-act="fold">${esc(foldLine(k))}</span>`);
  }
}
function moveSideCard() {
  const { el, y, grab } = sideDrag;
  const next = sideCards().find(c => { if (c === el) return false; const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; }) || null;
  if (next !== el.nextElementSibling) $('.side').insertBefore(el, next);
  el.style.transform = 'none';
  el.style.transform = `translateY(${y - grab - el.getBoundingClientRect().top}px)`;
}
function endSideDrag(keep) {
  const d = sideDrag; if (!d) return;
  sideDrag = null; clearInterval(d.timer);
  if (!d.started) return;
  d.el.classList.remove('side-drag'); d.el.style.transform = ''; document.body.classList.remove('is-dragging');
  suppressClick = true; setTimeout(() => { suppressClick = false; }, 60);
  const now = sideCards().map(c => c.dataset.side);
  if (keep && now.join() !== sideOrder().join()) { state.sideOrder = now; save(); }
  applySideOrder();
}
document.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  const el = e.target.closest('.side > [data-side]'); if (!el || e.target.closest('button, input, select, textarea, a')) return;
  if (e.pointerType === 'touch' && !e.target.closest('.card-h, .eyebrow')) return;   // a finger on the list scrolls it
  sideDrag = { el, x0: e.clientX, y0: e.clientY, y: e.clientY, grab: e.clientY - el.getBoundingClientRect().top, started: false };
});
document.addEventListener('pointermove', e => {
  const d = sideDrag; if (!d) return;
  if (!(e.buttons & 1)) return endSideDrag(true);   // let go outside the window
  d.y = e.clientY;
  if (!d.started) {
    if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 6) return;
    d.started = true; hidePop(); getSelection()?.removeAllRanges();
    d.el.classList.add('side-drag'); document.body.classList.add('is-dragging');
    d.timer = setInterval(() => {   // scroll the sidebar while you hold a card near its top or bottom
      const side = $('.side'), r = side.getBoundingClientRect();
      const by = d.y < Math.max(r.top, 0) + 40 ? -10 : d.y > Math.min(r.bottom, innerHeight) - 40 ? 10 : 0;
      if (!by) return;
      if (getComputedStyle(side).overflowY === 'auto') side.scrollTop += by; else window.scrollBy(0, by);
      moveSideCard();
    }, 16);
  }
  moveSideCard();
});
document.addEventListener('pointerup', () => endSideDrag(true));
document.addEventListener('pointercancel', () => endSideDrag(false));

function commitDrag(d) {
  const key = d.col.dataset.day, start = d.min, end = d.min + d.dur;
  const when = { date: key, start: hm(start), end: hm(end) };
  if (d.kind === 'sid') {
    const s = findSession(d.el.dataset.sid); if (!s) return render();
    placeSession(s, when);
    return;
  } else if (d.kind === 'log') {
    const l = state.log.find(x => x.id === d.el.dataset.log); if (l) Object.assign(l, when);
    toast('Moved');
  } else if (d.kind === 'occ') {
    const [tid, nat] = d.el.dataset.occ.split('|'), t = task(tid); if (!t) return render();
    const bumped = setOccTime(t, nat, when);
    save(); render();
    if (isRepeating(t)) offerFuture(t, nat, when, d.resize);
    else toast(`${d.resize ? `${t.title} is now ${dur(d.dur)}` : `Moved ${t.title}`}. That block is kept free for it${bumped ? `; ${bumped} pinned session${bumped > 1 ? 's were' : ' was'} re-planned` : ''}.`);
    return;
  }
  save(); render();
}

/* Pin a study session at a time. If it touches or overlaps another session for the same item that day,
   they become one continuous block. */
function placeSession(s, when) {
  const st = toMin(when.start), en = toMin(when.end), tk = task(s.taskId);
  if (dayNum(when.date) * 1440 + en <= nowAbs()) { render(); toast('That time has already passed. Use ✓ Done if you did it.'); return false; }
  if (tk && dayNum(when.date) * 1440 + en > dueAbs(tk)) {
    render();
    toast(isTest(tk.type) ? `That's after the ${TYPES[tk.type].label.toLowerCase()} (${prettyDate(tk.due)} ${fmt(toMin(tk.dueTime))}). Study has to come before it.`
      : `That's past when ${tk.title} is due (${prettyDate(tk.due)} ${fmt(toMin(tk.dueTime))}).`);
    return false;
  }
  state.pins ||= [];
  let pin = s.pinned ? state.pins.find(p => p.id === s.pinId) : null;
  if (pin) Object.assign(pin, when); else state.pins.push(pin = { id: uid(), taskId: s.taskId, ...when });
  const gap = Math.max(15, state.settings.breakMin || 0);
  let lo = st, hi = en, merged = 0, grew = true;
  while (grew) {
    grew = false;
    for (const x of plan.sessions) {
      if (x.taskId !== s.taskId || x.date !== when.date || x.id === s.id || (x.pinned && x.pinId === pin.id) || x.mergedInto === pin.id) continue;
      if (x.start <= hi + gap && lo <= x.end + gap) {
        lo = Math.min(lo, x.start); hi = Math.max(hi, x.end); merged++; grew = true;
        x.mergedInto = pin.id;
        if (x.pinned) state.pins = state.pins.filter(p => p.id !== x.pinId);
      }
    }
  }
  Object.assign(pin, { start: hm(lo), end: hm(hi) });
  save(); render();
  toast(merged ? `📌 Joined into one ${dur(hi - lo)} block, ${fmt(lo)} – ${fmt(hi)}` : `📌 Moved to ${prettyDate(when.date)} ${fmt(st)}. Your other sessions plan around it.`);
  return true;
}

/* Exams and quizzes are markers you study toward. They're never "finished" by hand: once the test time
   passes they're over (moved to completed), and if you move one back into the future it's live again. */
function settleTests() {
  const now = nowAbs(); let ch = false;
  for (const t of state.tasks) {
    if (!isTest(t.type)) continue;
    if (!t.done && dueAbs(t) <= now) { t.done = true; t.autoDone = true; ch = true; }
    else if (t.done && t.autoDone && dueAbs(t) > now) { t.done = false; delete t.autoDone; ch = true; }
  }
  return ch;
}
const testWhen = t => `${TYPES[t.type].label} ${prettyDate(t.due)} at ${fmt(toMin(t.dueTime))}`;

/* ---------- push ahead ----------
   Something came up: shove an event or study block later. One tap = 1 hour; other amounts, tomorrow,
   or an exact time are right there. */
const PUSH_MINS = [15, 30, 60, 120, 180];
// pushing something that's already started counts from now, not from when it began
function pushBase(date, st) {
  return date === todayStr() && st < nowMin() ? Math.ceil(nowMin() / 5) * 5 : st;
}
// why a push target won't work ('' = fine)
function pushProblem(kind, ref, date, st, len) {
  if (st + len > 1440) return 'past midnight';
  if (kind === 'sid') {
    const x = findSession(ref), t = x && task(x.taskId);
    if (t && dayNum(date) * 1440 + st + len > dueAbs(t)) return isTest(t.type) ? `after the ${TYPES[t.type].label.toLowerCase()}` : 'past due';
  } else {
    const [tid, nat] = ref.split('|'), t = task(tid);
    if (t && occurrencesOn(date).some(o => o.t === t && o.nat !== nat && o.start < st + len && st < o.end)) return 'already on then';
  }
  return '';
}
function pushHtml(kind, ref, date, st, en) {
  const base = pushBase(date, st), open = ui.pushOpen === ref, len = en - st, tmr = ymd(addDays(parse(date), 1));
  const chip = (by, label, at, d, primary) => {
    const why = pushProblem(kind, ref, d, at, len);
    return `<button class="${primary && !why ? 'primary' : 'ghost'} sm" data-act="pushGo" data-by="${by}" ${why ? `disabled title="Can't: ${why}"` : ''}>${label}<small>${why || fmt(at)}</small></button>`;
  };
  return `<div class="pushpick ${open ? '' : 'hidden'}" data-kind="${kind}" data-ref="${ref}" data-date="${date}" data-st="${st}" data-en="${en}">
    <div class="pp-h">⏩ Push it later by</div>
    <div class="pp-chips">${PUSH_MINS.map(m => chip(m, dur(m), base + m, date, m === 60)).join('')}
      ${chip('tomorrow', 'Tomorrow', st, tmr)}</div>
    <div class="workrow pp-at"><span class="unit">or at</span><input type="time" id="pushAt" value="${hm(Math.min(base + 60, 1440 - (en - st)))}"><button class="ghost sm" data-act="pushGo" data-by="at">Push</button></div>
  </div>`;
}
/* Switch a study block to different work: something else planned that day, or any other open item.
   The block is pinned for the new item; the old item's time is re-planned into other free time. */
function swapHtml(s) {
  const endAbs = s.abs - s.start + s.end;
  const ok = t => t && t.id !== s.taskId && !t.done && isDeadline(t) && dueAbs(t) >= endAbs && !(t.opens > s.date);
  const sameDay = [...new Set(plan.sessions.filter(x => x.date === s.date).map(x => x.taskId))].map(task).filter(ok);
  const others = state.tasks.filter(t => ok(t) && !sameDay.includes(t)).sort((a, b) => dueAbs(a) - dueAbs(b));
  if (!sameDay.length && !others.length) return `<div class="swappick hidden"><span class="hint">Nothing else is open to work on in this block.</span></div>`;
  const chip = t => `<button type="button" class="ghost sm" data-act="swapS" data-id="${s.id}" data-to="${t.id}" style="--c:${course(t.courseId).color}"><i></i>${TYPES[t.type].icon} ${esc(t.title)}</button>`;
  return `<div class="swappick hidden">
    <div class="pp-h">🔄 Use this block for something else</div>
    ${sameDay.length ? `<div class="sw-l">Also planned ${s.date === todayStr() ? 'today' : 'this day'}</div><div class="sw-chips">${sameDay.map(chip).join('')}</div>` : ''}
    ${others.length ? `<div class="sw-l">Other work</div><div class="workrow"><select id="swapTo">${others.map(t => `<option value="${t.id}">${TYPES[t.type].icon} ${esc(t.title)} · ${isTest(t.type) ? '' : 'due '}${prettyDate(t.due)}</option>`).join('')}</select>
      <button type="button" class="ghost sm" data-act="swapS" data-id="${s.id}">Switch</button></div>` : ''}
  </div>`;
}

function pushTarget(el) {
  const d = el.closest('.pushpick').dataset, st = +d.st, en = +d.en, len = en - st;
  let date = d.date, ns;
  if (el.dataset.by === 'tomorrow') { date = ymd(addDays(parse(d.date), 1)); ns = st; }
  else if (el.dataset.by === 'at') {
    const v = $('#pushAt', el.closest('.pushpick')).value; if (!v) { toast('Pick a time first'); return null; }
    ns = toMin(v);
    if (date === todayStr() && ns < nowMin()) { toast('That time has already passed today'); return null; }
  } else ns = pushBase(date, st) + +el.dataset.by;
  if (ns + len > 1440) { toast('That would run past midnight. Try Tomorrow instead.'); return null; }
  return { date, start: hm(ns), end: hm(ns + len), label: `${date !== d.date ? 'tomorrow ' : ''}${fmt(ns)}` };
}

/* ---------- end-of-block check-in ----------
   A study block locks in place once it starts (so it stops sliding later), and when it ends you're asked
   how it went: finished the whole thing (its other blocks disappear), worked on it but not done (log it,
   optionally add time and new blocks appear), or didn't get to it (the time is re-planned). */
const SNAP_KEY = 'studyscape.snap';
function lockStartedBlocks() {
  let snap = null; try { snap = JSON.parse(localStorage.getItem(SNAP_KEY)); } catch { }
  const now = nowAbs(); let changed = false;
  state.pins ||= [];
  // ended blocks nobody answered within 2 days are dropped (their time was already re-planned)
  const n0 = state.pins.length;
  state.pins = state.pins.filter(p => dayNum(p.date) * 1440 + toMin(p.end) > now - 2880);
  if (state.pins.length !== n0) changed = true;
  const found = [];
  for (const b of snap?.list || []) {
    const a = dayNum(b.date) * 1440 + b.start, e = dayNum(b.date) * 1440 + b.end;
    if (!(snap.at <= a && a <= now && e > now - 2880)) continue;
    const t = task(b.taskId);
    if (!t || t.done || !isDeadline(t) || state.blocked.includes(b.date)) continue;
    const hit = r => r.date === b.date && toMin(r.start) < b.end && b.start < toMin(r.end);
    if ([...state.log, ...state.skips, ...state.pins, ...(state.life || [])].some(hit)) continue;
    found.push({ ...b, ended: e <= now });
  }
  // several blocks came and went while the laptop was closed: one summary instead of a pile of check-ins
  const gone = found.filter(b => b.ended);
  if (gone.length >= 2) {
    state.missed ||= [];
    for (const b of gone) if (!state.missed.some(m => m.taskId === b.taskId && m.date === b.date && m.start === hm(b.start)))
      state.missed.push({ taskId: b.taskId, date: b.date, start: hm(b.start), end: hm(b.end) });
  }
  for (const b of found) {
    if (b.ended && gone.length >= 2) continue;
    state.pins.push({ id: uid(), taskId: b.taskId, date: b.date, start: hm(b.start), end: hm(b.end), auto: true });
  }
  if (found.length) changed = true;
  return changed;
}
// remember what was planned, so a block that starts while the laptop sleeps is still caught
function snapBlocks() {
  const now = nowAbs();
  const list = plan.sessions.filter(x => !x.pinned && x.abs < now + 2880).map(x => ({ taskId: x.taskId, date: x.date, start: x.start, end: x.end }));
  localStorage.setItem(SNAP_KEY, JSON.stringify({ at: now, list }));
}
function refreshCheckin(el) {
  if (el.closest('#focus')) return drawFocus();
  if (el.closest('#pop')) { const p = pinById(el.dataset.pin); $('#pop .ci-body').innerHTML = checkinHtml(p); }
  else renderCheckin();
}
function pendingCheckins() {
  const now = nowAbs();
  return (state.pins || []).filter(p => {
    const t = task(p.taskId);
    return t && !t.done && isDeadline(t) && dayNum(p.date) * 1440 + toMin(p.end) <= now;
  }).sort((a, b) => (dayNum(a.date) * 1440 + toMin(a.end)) - (dayNum(b.date) * 1440 + toMin(b.end)));
}
function checkinHtml(p, n = 1) {
  const t = task(p.taskId), c = course(t.courseId), st = toMin(p.start), en = toMin(p.end);
  const left = leftMin(t, en - st);
  const day = p.date === todayStr() ? 'Today' : p.date === ymd(addDays(new Date(), -1)) ? 'Yesterday' : prettyDate(p.date);
  const more = ui.ciMore === p.id;
  if (isTest(t.type)) {
    const len = en - st, parts = [15, 30, 45, 60, 90, 120, 150, 180].filter(m => m < len);
    return `<div class="ci-h"><span>⏱ Study block ended · ${day} ${fmt(st)} – ${fmt(en)}</span>${n > 1 ? `<span class="ci-n">1 of ${n}</span>` : ''}</div>
    <b class="ci-t">${esc(t.title)}</b>
    <span class="ci-s">${courseName(c)} · ${testWhen(t)}</span>
    <div class="ci-q">Did you get this study block done?</div>
    <div class="ci-a">
      <button class="primary" data-act="ciLog" data-pin="${p.id}" data-add="0">✓ Done · counts toward the ${TYPES[t.type].label.toLowerCase()}</button>
      <button class="ghost ${more ? 'on' : ''}" data-act="ciMore" data-pin="${p.id}">Did some of it</button>
      <button class="ghost" data-act="ciMiss" data-pin="${p.id}">Didn't get to it</button>
    </div>
    ${more ? `<div class="ci-more"><span>About how much did you get through? The rest is planned again.</span>
      <div class="ci-chips">${parts.map(m => `<button class="ghost sm" data-act="ciPart" data-pin="${p.id}" data-min="${m}">${dur(m)}</button>`).join('')}</div></div>` : ''}
    <div class="ci-f">${lastLink(p.date)}<button class="link" data-act="ciLater">Ask me later</button></div>`;
  }
  return `<div class="ci-h"><span>⏱ Block ended · ${day} ${fmt(st)} – ${fmt(en)}</span>${n > 1 ? `<span class="ci-n">1 of ${n}</span>` : ''}</div>
    <b class="ci-t">${esc(t.title)}</b>
    <span class="ci-s">${courseName(c)} · ${TYPES[t.type].label} · due ${prettyDate(t.due)}</span>
    <div class="ci-q">${openSteps(t).length > 1 ? 'How did it go?' : 'Did you finish it?'}</div>
    <div class="ci-a">
      ${openSteps(t).length > 1 ? `<button class="primary" data-act="ciStep" data-pin="${p.id}">◇ Finished “${esc(openSteps(t)[0].title)}”</button>
      <button class="ghost" data-act="ciDone" data-pin="${p.id}">🎉 Finished the whole thing</button>` : `<button class="primary" data-act="ciDone" data-pin="${p.id}">🎉 Finished it!</button>`}
      <button class="ghost ${more ? 'on' : ''}" data-act="ciMore" data-pin="${p.id}">Worked on it, not done</button>
      <button class="ghost" data-act="ciMiss" data-pin="${p.id}">Didn't get to it</button>
    </div>
    ${more ? `<div class="ci-more">
      <span>${left ? `The plan has ${dur(left)} more for this. Does that sound right?` : `That was the last planned block. How much more does it need?`}</span>
      <div class="ci-chips">
        ${left ? `<button class="primary sm" data-act="ciLog" data-pin="${p.id}" data-add="0">Sounds right</button>` : ''}
        ${[30, 60, 120, ...(left ? [] : [180])].map(m => `<button class="ghost sm" data-act="ciLog" data-pin="${p.id}" data-add="${m}">+${dur(m)}</button>`).join('')}
      </div></div>` : ''}
    <div class="ci-f">${lastLink(p.date)}<button class="link" data-act="ciLater">Ask me later</button></div>`;
}
function missedHtml() {
  const ms = state.missed.filter(m => task(m.taskId)), mins = ms.reduce((a, m) => a + toMin(m.end) - toMin(m.start), 0);
  return `<div class="ci-h"><span>⏱ While you were away</span></div>
    <b class="ci-t">${ms.length} study blocks passed (${dur(mins)})</b>
    <span class="ci-s">${ms.slice(0, 3).map(m => `${esc(task(m.taskId).title)} · ${m.date === todayStr() ? 'today' : prettyDate(m.date)} ${fmt(toMin(m.start))}`).join('<br>')}${ms.length > 3 ? `<br>+${ms.length - 3} more` : ''}</span>
    <div class="ci-q">They've already been moved into your upcoming free time.</div>
    <div class="ci-a"><button class="primary" data-act="missedOk">👍 Got it</button>
      <button class="ghost" data-act="missedDid">I actually did them (log the time)</button></div>
    ${ms.some(m => m.date === yesterday()) ? `<div class="ci-f">${lastLink(yesterday())}</div>` : ''}`;
}
function renderCheckin() {
  let el = $('#checkin');
  if (!el) { el = document.createElement('div'); el.id = 'checkin'; document.body.appendChild(el); }
  if (focus || replanOpen()) { el.className = ''; el.innerHTML = ''; el.dataset.key = ''; return; }
  state.missed = (state.missed || []).filter(m => { const t = task(m.taskId); return t && !t.done; });
  if (state.missed.length) {
    if (el.dataset.key === 'missed' && el.classList.contains('show')) return;
    el.dataset.key = 'missed'; el.className = 'show'; el.style.setProperty('--c', '#818cf8');
    el.innerHTML = missedHtml();
    return;
  }
  const list = pendingCheckins().filter(p => !state.ciLater?.includes(p.id));
  if (!list.length) { el.className = ''; el.innerHTML = ''; return; }
  const p = list[0], t = task(p.taskId);
  const key = p.id + '|' + (ui.ciMore === p.id);
  if (el.dataset.key === key && el.classList.contains('show')) return;   // don't redraw (keeps the animation calm)
  el.dataset.key = key;
  el.className = 'show';
  el.style.setProperty('--c', course(t.courseId).color);
  el.innerHTML = checkinHtml(p, list.length);
}
const pinById = id => (state.pins || []).find(p => p.id === id);
function logPin(p) {
  state.log.push({ id: uid(), taskId: p.taskId, date: p.date, start: p.start, end: p.end });
  state.pins = state.pins.filter(x => x.id !== p.id);
}
function studyToast(t, m, add) {
  const left = leftMin(t);
  if (isTest(t.type)) toast(left ? `✓ ${dur(m)} toward ${t.title}. ${dur(left)} of study left before the ${TYPES[t.type].label.toLowerCase()}.${nextBlockText(t.id)}`
    : `🎉 All planned study for ${t.title} is done. Good luck!`);
  else toast(`✓ Logged ${dur(m)}${add ? ` and added ${dur(add)}` : ''}. ${dur(left)} to go.${nextBlockText(t.id)}`);
}
function nextBlockText(tid) {
  const n = plan.sessions.filter(x => x.taskId === tid).sort((a, b) => a.abs - b.abs)[0];
  return n ? ` Next block: ${n.date === todayStr() ? 'today' : prettyDate(n.date)} at ${fmt(n.start)}.` : '';
}
// the whole assignment is done: log this work and clear every other block for it
function finishTask(t, el) {
  const cleared = plan.sessions.filter(x => x.taskId === t.id && !(x.abs <= nowAbs())).length;
  t.done = true; t.doneAt = todayStr();
  state.pins = (state.pins || []).filter(x => x.taskId !== t.id);
  save(); hidePop(); ui.ciMore = null;
  const r = el?.getBoundingClientRect();
  burst(r ? r.left + r.width / 2 : innerWidth / 2, r ? r.top + r.height / 2 : innerHeight / 2, course(t.courseId).color, 90);
  render();
  toast(`🎉 ${t.title} complete!${cleared ? ` Cleared ${cleared} upcoming block${cleared > 1 ? 's' : ''}.` : ''}`);
}

/* ---------- changing one day's time, and carrying it to future days ---------- */
const isRepeating = t => !!(t.repeat?.length || isFlex(t) || multiDay(t));
function setOccTime(t, nat, when) {
  if (isRepeating(t)) {
    // claim: this day's free-time block now belongs to it (it keeps its usual spot if put back exactly)
    (t.ov ||= {})[nat] = { ...when, claim: true };
  } else Object.assign(t, { due: when.date, dueTime: when.start, start: when.start, end: when.end, claim: true });
  // study sessions you'd pinned right where it now sits go back to the planner
  const st = toMin(when.start), en = toMin(when.end), before = (state.pins || []).length;
  if (t.type !== 'special' || !t.allDay) state.pins = (state.pins || []).filter(p => !(p.date === when.date && toMin(p.start) < en && st < toMin(p.end)));
  return before - (state.pins || []).length;
}
function futureLabel(t, nat) {
  if (isFlex(t)) return 'Use this length every day';
  if (multiDay(t)) return 'This & the rest of the days';
  const days = t.repeat.map(d => DOW[d]);
  return days.length === 1 ? `Every ${days[0]} from here on` : 'All future ones too';
}
// the change that "from this day on" makes to a task (works on a copy for the safety check)
function applyFuture(t, nat, when) {
  const st = toMin(when.start), en = toMin(when.end);
  if (isFlex(t)) { t.mins = en - st; return; }
  if (nat <= t.due) { t.start = when.start; t.end = when.end; t.timeFrom = (t.timeFrom || []).filter(c => c.from > nat); }
  else t.timeFrom = [...(t.timeFrom || []).filter(c => c.from < nat), { from: nat, start: when.start, end: when.end }];
  // future one-off changes that only moved the time on the same day now follow the new time
  for (const [k, o] of Object.entries(t.ov || {})) if (k >= nat && !o.skip && o.date === k && k !== nat) delete t.ov[k];
  if (when.date === nat && !t.ov?.[nat]?.claim) delete t.ov?.[nat];
}
/* Would this change wreck the plan? Compares the next 8 weeks before vs after:
   deadlines that would no longer fit, clashes with classes, research days that can't be placed. */
function impactOf(tid, mutate) {
  const measure = () => {
    flexCache.clear();
    const p = schedule(), clash = [];
    let unfit = 0;
    for (let i = 0; i < 56; i++) {
      const key = ymd(addDays(new Date(), i));
      unfit += flexOn(key).unfit.length;
      for (const o of occurrencesOn(key)) if (o.t.id === tid)
        for (const m of meetingsOn(key)) if (o.start < m.end && m.start < o.end) clash.push(`${prettyDate(key)}: ${m.c.name || 'Class'} ${m.m.kind}`);
    }
    return { risk: p.risk, unfit, clash };
  };
  const orig = state;
  let before, after;
  try {
    before = measure();
    state = JSON.parse(JSON.stringify(orig));
    mutate(state.tasks.find(x => x.id === tid));
    after = measure();
  } finally { state = orig; flexCache.clear(); }
  const worse = Object.entries(after.risk).filter(([id, m]) => m > (before.risk[id] || 0)).map(([id, m]) => ({ t: task(id), short: m, was: before.risk[id] || 0 })).filter(x => x.t);
  const clash = after.clash.filter(c => !before.clash.includes(c));
  const unfit = Math.max(0, after.unfit - before.unfit);
  return { ok: !worse.length && !clash.length && !unfit, worse, clash, unfit };
}
function tryFuture(t, nat, when, alsoThisDay) {
  const imp = impactOf(t.id, tt => { if (alsoThisDay) setOccTime(tt, nat, when); applyFuture(tt, nat, when); });
  if (imp.ok) {
    if (alsoThisDay) setOccTime(t, nat, when);
    applyFuture(t, nat, when);
    save(); render();
    return toast(isFlex(t) ? `${t.title} is now ${dur(t.mins)} each day` : `✓ ${t.title} is ${fmt(toMin(when.start))} – ${fmt(toMin(when.end))} from ${prettyDate(nat)} on`);
  }
  // it would break things: keep it to this one day and explain why
  if (alsoThisDay) { setOccTime(t, nat, when); save(); render(); }
  ui.pendingFuture = { tid: t.id, nat, when };
  const li = [
    ...imp.worse.map(w => `<li>⏳ <b>${esc(w.t.title)}</b> (due ${prettyDate(w.t.due)}) would be <b>${dur(w.short)} short</b> of the time it needs${w.was ? `, up from ${dur(w.was)}` : ''}.</li>`),
    ...(imp.clash.length ? [`<li>🎓 It would overlap class on ${imp.clash.length} day${imp.clash.length > 1 ? 's' : ''}: ${imp.clash.slice(0, 3).map(esc).join('; ')}${imp.clash.length > 3 ? '…' : ''}</li>`] : []),
    ...(imp.unfit ? [`<li>⚗ Research couldn't be placed on ${imp.unfit} more day${imp.unfit > 1 ? 's' : ''}.</li>`] : []),
  ];
  openModal(`<h2>⚠ That would break your schedule</h2>
    <p class="lead">Changing <b>${esc(t.title)}</b> to ${fmt(toMin(when.start))} – ${fmt(toMin(when.end))} on future days would cause problems over the next 8 weeks:</p>
    <ul class="impact">${li.join('')}</ul>
    <p class="hint">${alsoThisDay ? `I kept the change for ${prettyDate(nat)} only.` : `The change on ${prettyDate(nat)} stays.`} Other days keep their usual time.</p>
    <div class="actions"><button class="ghost danger" data-act="forceFuture">Apply to future days anyway</button><span class="grow"></span>
      <button class="primary" data-act="close">Keep it to just this day</button></div>`);
}
let futureTimer;
function offerFuture(t, nat, when, resized) {
  let bar = $('#futureBar');
  if (!bar) { bar = document.createElement('div'); bar.id = 'futureBar'; document.body.appendChild(bar); }
  const what = isFlex(t) && !resized ? null : `${fmt(toMin(when.start))} – ${fmt(toMin(when.end))}`;
  if (!what) { toast(`Moved just this ${t.title}. Other days are still placed automatically.`); return; }
  bar.innerHTML = `<span>${resized ? 'Changed' : 'Moved'} <b>${esc(t.title)}</b> on ${prettyDate(nat)} to ${what}.</span>
    <button class="ghost sm" data-act="futureNo">Just this day</button>
    <button class="primary sm" data-act="futureYes">${futureLabel(t, nat)}</button>`;
  bar.className = 'show';
  ui.pendingFuture = { tid: t.id, nat, when };
  clearTimeout(futureTimer); futureTimer = setTimeout(() => bar.classList.remove('show'), 12000);
}

document.addEventListener('click', e => {
  if (suppressClick) { suppressClick = false; e.stopPropagation(); return; }
  const inPop = e.target.closest('#pop');
  const act = e.target.closest('[data-act]');
  const tkInside = e.target.closest('[data-task]');
  if (act && tkInside && act !== tkInside && act.contains(tkInside) && !inPop) { taskModal(tkInside.dataset.task); return; }
  if (act) {
    if (act.tagName === 'BUTTON' && act.closest('form') && act.type !== 'submit') e.preventDefault();
    const fn = actions[act.dataset.act];
    if (fn) { fn(act); return; }
  }
  const v = e.target.closest('[data-view]');
  if (v) { ui.mode = v.dataset.view; ui.scrolled = false; render(); return; }
  const blk = e.target.closest('[data-sid],[data-log],[data-cls],[data-occ],[data-life],[data-ci]');
  if (blk && !inPop) { showPop(blk); return; }
  const tk = e.target.closest('[data-task]');
  if (tk && !inPop) { taskModal(tk.dataset.task); return; }
  if (!inPop) hidePop();
  if (e.target.id === 'modal') closeModal();
});

document.addEventListener('submit', e => {
  if (e.target.id !== 'taskForm') return;
  e.preventDefault();
  const f = e.target, data = Object.fromEntries(new FormData(f));
  if (data.end) data.end = endOf(data.start, data.end);
  if (data.winEnd) data.winEnd = endOf(data.winStart, data.winEnd);
  const type = data.type || 'assignment';
  let rec;
  const flex = type === 'research' && $('#timingSeg [data-timing=flex]')?.classList.contains('on');
  if (isTimed(type)) {
    const repeat = $$('#repDays button.on').map(b => Number(b.dataset.rd));
    rec = { title: data.title.trim(), courseId: data.courseId, type, due: data.due, repeat, until: repeat.length ? (data.until || '') : '',
      hours: 0, notes: data.notes.trim(), ov: {}, flex: !!flex };
    if (type === 'special') {
      const allDay = $('#spSeg [data-sp=allday]')?.classList.contains('on');
      Object.assign(rec, { repeat: [], until: '', allDay, thru: data.thru && data.thru > data.due ? data.thru : '' });
      if (allDay) Object.assign(rec, { start: data.start || '09:00', end: data.end || '10:00', dueTime: '00:00' });
      else if (toMin(data.end) <= toMin(data.start)) { toast('The end time needs to be after the start time'); return; }
      else Object.assign(rec, { start: data.start, end: data.end, dueTime: data.start });
      // keep moves/skips that still fall inside the dates
      if (f.dataset.id) rec.ov = Object.fromEntries(Object.entries(task(f.dataset.id).ov || {}).filter(([nat]) => nat >= rec.due && nat <= (rec.thru || rec.due)));
    } else if (flex) {
      const mins = Math.round((Number(data.flexHours) || 0) * 60), lo = toMin(data.winStart), hi = toMin(data.winEnd);
      if (mins < 15) { toast('Give it at least 15 minutes'); return; }
      if (hi - lo < mins) { toast(`The "between" range is shorter than ${dur(mins)}`); return; }
      Object.assign(rec, { mins, winStart: data.winStart, winEnd: data.winEnd, start: data.winStart, end: hm(lo + mins), dueTime: data.winStart });
    } else {
      if (toMin(data.end) <= toMin(data.start)) { toast('The end time needs to be after the start time'); return; }
      Object.assign(rec, { start: data.start, end: data.end, dueTime: data.start });
    }
  } else {
    const hours = Math.max(0, Number(isWork(type) ? data.workHours : data.hours) || 0);
    rec = { title: data.title.trim(), courseId: data.courseId, type, due: data.due, dueTime: data.dueTime || '23:59', hours, notes: data.notes.trim(),
      weight: data.weight === '' || data.weight == null ? null : clamp(Number(data.weight) || 0, 0, 100), imp: $('#impSeg button.on')?.dataset.imp || '', steps: [] };
    if ('score' in data) {
      rec.score = parseScore(data.score);
      if (data.score.trim() && rec.score == null) { toast('Write the score like 88 or 42/50'); return; }
    }
    if (isWork(type) && f.steps.length) {
      if (f.steps.some(x => !x.title.trim() || !x.due)) { toast('Give every milestone a name and a date'); return; }
      if (f.steps.some(x => x.due > rec.due)) { toast('A milestone can\'t be after the due date'); return; }
      const logged = f.dataset.id ? loggedMin(f.dataset.id) : 0;
      rec.steps = f.steps.map(x => ({ id: x.id, title: x.title.trim(), due: x.due, hours: x.hours, ...(x.done ? { done: true, at: x.at ?? logged } : {}) })).sort(byDue);
    }
  }
  if (!rec.title) return;
  { const old = f.dataset.id && task(f.dataset.id); if (old && (old.start !== rec.start || old.end !== rec.end)) rec.timeFrom = []; }
  rec.remind = $$('#remChips button.on').map(b => Number(b.dataset.rm)).sort((a, b) => b - a);
  const id = f.dataset.id;
  const was = id ? { ...task(id) } : null;
  const saved = id ? Object.assign(task(id), rec) : { id: uid(), done: false, ...rec };
  if (saved.letGo) saved.letGo = Math.min(saved.letGo, Math.round((saved.hours || 0) * 60));
  if (!id) state.tasks.push(saved);
  let copies = 0;
  if (!isTimed(type)) {
    if (data.applyLater) copies = applyToLater(saved, was);
    else if (Number(data.every) > 0) copies = makeSeries(saved, Number(data.every), data.seriesUntil);
  }
  save(); closeModal();
  if (isTimed(type)) {
    if (flex) {
      const t = saved;
      const next = [...Array(14)].map((_, i) => ymd(addDays(new Date(), i))).filter(k => naturalOn(t, k));
      const unfit = next.filter(k => flexOn(k).unfit.includes(t));
      toast(unfit.length ? `⚠ Couldn't fit ${t.title} on ${unfit.slice(0, 3).map(prettyDate).join(', ')}${unfit.length > 3 ? '…' : ''}. Try a wider time range or shorter block.`
        : `✨ ${t.title} placed on ${next.length} day${next.length === 1 ? '' : 's'} in the next 2 weeks`);
    } else toast(type === 'special' ? `✧ ${rec.title} added${rec.allDay ? ' to the top of the day' : ''}` : `Added ${rec.title} to your calendar`);
    return;
  }
  if (copies) return toast(data.applyLater ? `↻ Saved, and changed ${copies} later one${copies > 1 ? 's' : ''} too` : `↻ Added ${rec.title} and ${copies} more after it`);
  const sessions = plan.sessions.filter(s => s.taskId === saved.id);
  toast(sessions.length ? `Planned ${sessions.length} session${sessions.length > 1 ? 's' : ''} for ${rec.title}` : `Saved ${rec.title}`);
});

// goal rows: Enter goes to the next row, Backspace in an empty row deletes it
document.addEventListener('keydown', e => {
  if (!e.target.classList?.contains('gin')) return;
  const glist = e.target.closest('.glist'), ins = [...$$('.gin', glist)], i = ins.indexOf(e.target);
  if (e.key === 'Enter') {
    e.preventDefault();
    if (!e.target.value.trim()) return;
    let next = ins[i + 1];
    if (!next) { glist.insertAdjacentHTML('beforeend', goalInput('', glist.dataset.ph)); next = [...$$('.gin', glist)].pop(); }
    next.focus();
  } else if (e.key === 'Backspace' && !e.target.value && i > 0) {
    e.preventDefault();
    const prev = ins[i - 1];
    if (i < ins.length - 1) e.target.closest('.grow-in').remove();
    prev.focus(); prev.setSelectionRange(prev.value.length, prev.value.length);
    prev.dispatchEvent(new Event('input', { bubbles: true }));
  }
});

// live edits inside the courses & free-time modals
document.addEventListener('input', e => {
  const glist = e.target.classList?.contains('gin') && e.target.closest('.glist');
  if (glist) {
    let ins = [...$$('.gin', glist)];
    // typing in the last (empty) row opens a fresh one under it
    if (e.target === ins[ins.length - 1] && e.target.value.trim()) {
      e.target.placeholder = '';
      glist.insertAdjacentHTML('beforeend', goalInput('', glist.dataset.ph));
      ins = [...$$('.gin', glist)];
    }
    const g = ((state.goals ||= {})[glist.dataset.wk] ||= { text: {}, done: {} });
    (g.text ||= {})[glist.dataset.goal] = ins.map(i => i.value.trim()).filter(Boolean).join('\n');
    save(); return;
  }
  const card = e.target.closest('.ccard'); if (!card) return;
  const c = state.courses.find(c => c.id === card.dataset.cid); if (!c) return;
  const meet = e.target.closest('.meet'), k = e.target.dataset.m, f = e.target.dataset.f;
  if (meet && k) {
    const m = c.meetings.find(m => m.id === meet.dataset.mid);
    if (m && (e.target.value || k === 'place')) m[k] = e.target.value;
  } else if (f) {
    c[f] = e.target.value;
    if (f === 'color') card.style.setProperty('--c', e.target.value);
  }
  save();
});
document.addEventListener('change', e => {
  const row = e.target.closest('.avrow');
  if (row && e.target.type === 'time') {
    const d = row.dataset.dow, w = state.availability[d][Number(e.target.dataset.i)];
    if (!w || !e.target.value) return;
    w[e.target.dataset.k] = e.target.value;
    w.end = endOf(w.start, w.end); save();
    const ws = state.availability[d];
    $('.tl', row).innerHTML = timelineBars(ws);
    $('.avtotal', row).textContent = hrs(winTotal(ws));
    $('#avTot').textContent = hrs(Object.values(state.availability).reduce((a, ws) => a + winTotal(ws), 0));
  }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && sideDrag?.started) return endSideDrag(false);
  if (sceneOn) { if (['Escape', 'Enter', ' '].includes(e.key) && !e.target.closest('#scene button')) { e.preventDefault(); endScene(); } else if (e.key === 'Escape') endScene(); return; }
  if ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase())) {   // inside a text box, Ctrl+Z stays the usual one
    if (e.target.closest('input, textarea') || focus) return;
    e.preventDefault(); return e.key.toLowerCase() === 'y' || e.shiftKey ? stepForward() : stepBack();
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset?.act === 'fold') { e.preventDefault(); return actions.fold(e.target); }
  if (focus) { if (e.key === 'Escape') endFocus(true); return; }
  if (e.key === 'Escape') { if (!$('#modal').classList.contains('hidden')) closeModal(); hidePop(); return; }
  if (e.target.closest('input, textarea, select') || !$('#modal').classList.contains('hidden')) return;
  if (e.key === 'ArrowLeft') shift(-1);
  else if (e.key === 'ArrowRight') shift(1);
  else if (e.key.toLowerCase() === 't') actions.today();
  else if (e.key.toLowerCase() === 'g') gradesModal();
  else if (['n', 'q'].includes(e.key.toLowerCase())) { e.preventDefault(); taskModal(); }
  else if (e.key.toLowerCase() === 'w') { ui.mode = 'week'; render(); }
  else if (e.key.toLowerCase() === 'm') { ui.mode = 'month'; render(); }
});

/* ---------- toast & confetti ---------- */
let toastTimer;
function toast(msg, plain) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
  if (!plain) setTimeout(() => {   // if this was something you did, offer to take it back
    if (t.textContent !== msg || performance.now() - pushedAt > 700 || !undoStack.length) return;
    t.insertAdjacentHTML('beforeend', '<button class="link" data-act="undo">Undo</button>');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 5000);
  }, 40);
}

const fx = $('#fx'), ctx = fx.getContext('2d');
let parts = [], running = false;
function burst(x, y, color, n = 46) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const th = THEMES[shownTheme()], cols = [color, th.accent2, th.accent, '#ffffff', '#34e0a1'];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 6;
    parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 3, life: 1, c: cols[i % cols.length], s: 3 + Math.random() * 4, r: Math.random() * 6 });
  }
  if (!running) { running = true; requestAnimationFrame(tick); }
}
function tick() {
  fx.width = innerWidth; fx.height = innerHeight;
  ctx.clearRect(0, 0, fx.width, fx.height);
  parts = parts.filter(p => p.life > 0);
  for (const p of parts) {
    p.x += p.vx; p.y += p.vy; p.vy += 0.18; p.vx *= 0.985; p.life -= 0.016; p.r += 0.2;
    ctx.save(); ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.c;
    ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
  }
  if (parts.length) requestAnimationFrame(tick); else { running = false; ctx.clearRect(0, 0, fx.width, fx.height); }
}

/* =========================================================
   Reminders
   - Laptop: pop-up card + chime (+ system notification if the
     browser allows) while Studyscape is open
   - iPhone: export an .ics file with alarms → Apple Calendar
   ========================================================= */
// which default a type uses: exams get their own (two reminders), other hand-ins share "deadline"
const remKey = type => isTimed(type) ? type : type === 'exam' ? 'exam' : 'deadline';
function remDefault(k) {
  const d = state.settings.remindDefaults || {};
  if (k === 'exam') return d.exam ?? [4320, 1440];
  return d[k] ?? (k === 'special' ? [0] : []);
}
function remindOf(t) {
  if (Array.isArray(t.remind)) return t.remind;
  return remDefault(remKey(t.type));
}
function remLabel(m, timed) {
  if (timed === 'allday') return m === 0 ? 'Morning of (9 AM)' : m === 10080 ? '1 week before' : `${m / 1440} day${m > 1440 ? 's' : ''} before`;
  if (m === 0) return timed ? 'At start' : 'At due time';
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${m / 60} hr`;
  if (m === 10080) return '1 week';
  return `${m / 1440} day${m > 1440 ? 's' : ''}`;
}
const absToDate = a => { const d = fromDayNum(Math.floor(a / 1440)); d.setMinutes(a % 1440); return d; };

const REM_KEY = 'studyscape.remind';
const remState = (() => { try { return JSON.parse(localStorage.getItem(REM_KEY)) || {}; } catch { return {}; } })();
remState.fired ||= {};
const saveRem = () => localStorage.setItem(REM_KEY, JSON.stringify(remState));

// every reminder that should go off in (from, to]
function remindersBetween(from, to) {
  const out = [], S = state.settings, today = dayNum(todayStr());
  const add = (key, at, startAbs, title, sub, color) => { if (at > from && at <= to && !remState.fired[key]) out.push({ key, at, startAbs, title, sub, color }); };
  for (let dn = today - 1; dn <= today + 8; dn++) {
    const key = ymd(fromDayNum(dn));
    for (const o of occurrencesOn(key)) {
      const color = o.t.courseId ? course(o.t.courseId).color : TYPES[o.t.type].color;
      for (const m of remindOf(o.t)) add(`o|${o.t.id}|${key}|${o.start}|${m}`, dn * 1440 + o.start - m, dn * 1440 + o.start, o.t.title, `${TYPES[o.t.type].label} · ${fmt(o.start)} – ${fmt(o.end)}`, color);
    }
    for (const o of specialsOn(key).filter(o => o.allDay)) {
      const at = dn * 1440 + ALLDAY_REMIND_AT;
      for (const m of remindOf(o.t)) add(`a|${o.t.id}|${key}|${m}`, at - m, at, `✧ ${o.t.title}`, `Special date · ${prettyDate(key)}${o.t.notes ? ' · ' + o.t.notes : ''}`, specialColor(o.t));
    }
    if (S.remindClasses) for (const x of meetingsOn(key)) {
      add(`c|${x.m.id}|${key}|${S.remindClasses}`, dn * 1440 + x.start - S.remindClasses, dn * 1440 + x.start, `${x.c.name || 'Class'} ${x.m.kind}`, `${fmt(x.start)} – ${fmt(x.end)}${x.m.place ? ' · ' + x.m.place : ''}`, x.c.color);
    }
  }
  for (const t of state.tasks) {
    if (t.done || !isDeadline(t)) continue;
    const c = course(t.courseId), word = isWork(t.type) ? 'Due' : TYPES[t.type].label;
    for (const m of remindOf(t)) add(`d|${t.id}|${t.due}|${t.dueTime}|${m}`, dueAbs(t) - m, dueAbs(t), `${word}: ${t.title}`, `${c.name} · ${prettyDate(t.due)} at ${fmt(toMin(t.dueTime))}`, c.color);
  }
  if (S.remindSessions) for (const s of plan.sessions) {
    const t = task(s.taskId); if (!t) continue;
    add(`s|${s.taskId}|${s.date}|${s.start}|${S.remindSessions}`, s.abs - S.remindSessions, s.abs, `Study: ${t.title}`, `${s.label} · ${fmt(s.start)} – ${fmt(s.end)}`, course(t.courseId).color);
  }
  return out.sort((a, b) => a.at - b.at);
}

function digestLines(key, plain) {   // plain: weekday names instead of today/tomorrow (for looking at another day)
  const dn = dayNum(key), ses = plan.sessions.filter(x => x.date === key);
  const studyMin = ses.reduce((a, x) => a + x.end - x.start, 0);
  const cls = meetingsOn(key), occ = occurrencesOn(key).filter(o => o.t.type !== 'research'), res = occurrencesOn(key).filter(o => o.t.type === 'research');
  const due = state.tasks.filter(t => isDeadline(t) && !t.done && dayNum(t.due) >= dn && dayNum(t.due) <= dn + 3).sort((a, b) => dueAbs(a) - dueAbs(b));
  const wk = weekKey(parse(key));
  const goals = goalTargets().flatMap(g => goalLines(wk, g.id).filter(l => !goalDone(wk, g.id, l)));
  const sp = specialsOn(key).filter(o => o.allDay);
  const ld = loadOf(key);
  const dayWord = k => plain ? DOW[parse(k).getDay()] : dayNum(k) === dn ? 'today' : dayNum(k) === dn + 1 ? 'tomorrow' : DOW[parse(k).getDay()];
  return [
    ...sp.map(o => `✧ ${o.t.title}`),
    ses.length ? `📚 ${ses.length} study session${ses.length > 1 ? 's' : ''} (${dur(studyMin)}), first at ${fmt(ses[0].start)}` : '📚 No study planned',
    cls.length ? `🎓 ${cls.length} class${cls.length > 1 ? 'es' : ''}, first at ${fmt(cls.sort((a, b) => a.start - b.start)[0].start)}` : null,
    ...occ.map(o => `✦ ${o.t.title} at ${fmt(o.start)}`),
    res.length ? `⚗ Research ${res.map(o => `${fmt(o.start)} – ${fmt(o.end)}`).join(', ')}` : null,
    ...(() => {
      const w = due.filter(t => !isTest(t.type)), x = due.filter(t => isTest(t.type));
      return [
        w.length ? `⏳ Due: ${w.slice(0, 4).map(t => `${t.title} (${dayWord(t.due)} ${fmt(toMin(t.dueTime))})`).join(', ')}${w.length > 4 ? ` +${w.length - 4} more` : ''}` : x.length ? null : '⏳ Nothing due in the next 3 days',
        x.length ? `📝 Coming up: ${x.slice(0, 3).map(t => `${t.title} (${dayWord(t.due)} ${fmt(toMin(t.dueTime))})`).join(', ')}` : null,
      ];
    })(),
    (() => { const st = stepsOn(key).filter(x => !x.step.done); return st.length ? `◇ Milestones: ${st.map(x => `${x.step.title} (${x.t.title})`).join(', ')}` : null; })(),
    goals.length ? `🎯 Goals left: ${goals.slice(0, 3).join(', ')}${goals.length > 3 ? ` +${goals.length - 3} more` : ''}` : null,
    `${ld.lvl === 'heavy' ? '🔥' : ld.lvl === 'light' ? '🌿' : '⚖'} ${LOAD_WORD[ld.lvl]} day`,
  ].filter(Boolean);
}

function checkReminders() {
  const now = nowAbs();
  // a study block just ended: ask how it went
  for (const p of pendingCheckins()) {
    const k = 'ci|' + p.id, endAbs = dayNum(p.date) * 1440 + toMin(p.end);
    if (remState.fired[k] || now - endAbs > 30 || !claimFire(k)) continue;
    remState.fired[k] = now; saveRem();
    const t = task(p.taskId);
    sysNotify(`⏱ ${t.title}: block ended`, 'Did you finish it? Open Studyscape to check in.', k);
    chime(); renderCheckin();
  }
  // morning digest (catches up any time before 10 PM if the laptop was asleep at digest time)
  const dt = state.settings.digestTime, dkey = todayStr(), dk = 'g|' + dkey;
  if (dt && now >= dayNum(dkey) * 1440 + dt && now < dayNum(dkey) * 1440 + 1320 && !remState.fired[dk]) {
    fireReminder({ key: dk, at: now, startAbs: now, digest: true, title: `☀ ${DOW_LONG[new Date().getDay()]}'s plan`, sub: digestLines(dkey).join('\n'), color: '#facc15' });
  }
  // evening wrap-up (any time from then until midnight)
  const wt = state.settings.wrapTime, wk2 = 'w|' + dkey;
  if (wt && now >= dayNum(dkey) * 1440 + wt && !remState.fired[wk2] && (state.tasks.length || state.courses.length) && !loadIssue) {
    fireReminder({ key: wk2, at: now, startAbs: now, wrap: true, title: '🌙 Wrap up the day', sub: wrapLine(), color: '#818cf8' });
  }
  const from = Math.max(remState.last ?? now - 1, now - 15);   // catch up on ones missed while asleep (≤15 min)
  for (const r of remindersBetween(from, now)) fireReminder(r);
  remState.last = now;
  for (const [k, at] of Object.entries(remState.fired)) if (at < now - 4320) delete remState.fired[k];
  saveRem();
}

function whenText(startAbs) {
  const d = startAbs - nowAbs();
  if (d > 0) return d >= 1440 ? `in ${Math.round(d / 1440)} day${d >= 2880 ? 's' : ''}` : `in ${dur(d)}`;
  if (d === 0) return 'now';
  return `started ${dur(-d)} ago`;
}

let titleFlash = null;
function fireReminder(r) {
  if (focus && canWait(r)) { holdReminder(r); return; }
  if (!claimFire(r.key)) return;
  remState.fired[r.key] = r.at; saveRem();
  const when = whenText(r.startAbs);
  // in-page card
  const box = $('#reminders');
  const card = document.createElement('div');
  card.className = 'remcard' + (r.digest ? ' digest' : ''); card.style.setProperty('--c', r.color || '#22d3ee');
  card.innerHTML = `<div class="rh">${r.digest ? '☀ Morning digest' : r.wrap ? '🌙 Evening wrap-up' : `⏰ ${esc(when)}`}</div><b>${esc(r.title)}</b><span>${esc(r.sub)}</span>
    <div class="ra"><button class="ghost sm" data-rem="snooze">Snooze 5 min</button><button class="primary sm" data-rem="ok">${r.wrap ? 'Wrap up' : 'Got it'}</button></div>`;
  card.addEventListener('click', e => {
    const b = e.target.closest('[data-rem]'); if (!b) return;
    card.remove(); stopFlash();
    if (r.wrap && b.dataset.rem === 'ok') wrapModal();
    if (b.dataset.rem === 'snooze') setTimeout(() => fireReminder({ ...r, key: r.key + '|z' + Date.now() }), 5 * 60_000);
  });
  box.prepend(card);
  // system notification (a Windows notification in the desktop app, a browser pop-up otherwise)
  sysNotify(r.wrap || r.digest ? r.title : `⏰ ${r.title}`, r.wrap || r.digest ? r.sub : `${when} · ${r.sub}`, r.key, true);
  chime();
  // flash the tab title so you notice it from another tab
  stopFlash();
  const orig = document.title; let on = false;
  titleFlash = { orig, id: setInterval(() => { document.title = (on = !on) ? `⏰ ${r.title}` : orig; }, 1000) };
}
function stopFlash() { if (titleFlash) { clearInterval(titleFlash.id); document.title = titleFlash.orig; titleFlash = null; } }
window.addEventListener('focus', () => setTimeout(stopFlash, 4000));

let audioCtx;
document.addEventListener('pointerdown', () => { try { audioCtx ||= new AudioContext(); audioCtx.resume(); } catch { } }, { once: true });
function chime() {
  try {
    audioCtx ||= new AudioContext();
    const t0 = audioCtx.currentTime;
    [880, 1318.5, 1760].forEach((f, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t0 + i * 0.14);
      g.gain.linearRampToValueAtTime(0.18, t0 + i * 0.14 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + i * 0.14 + 0.9);
      o.connect(g).connect(audioCtx.destination);
      o.start(t0 + i * 0.14); o.stop(t0 + i * 0.14 + 1);
    });
  } catch { /* sound unavailable */ }
}

/* System notifications. In the Studyscape desktop app they're real Windows notifications (Tauri's
   notification plugin); in a browser they're the browser's own pop-ups. */
const tauriNotify = window.__TAURI__?.notification;
let desktopNotifyOn = false;
if (tauriNotify) (async () => {
  try { desktopNotifyOn = (await tauriNotify.isPermissionGranted()) || (await tauriNotify.requestPermission()) === 'granted'; } catch { }
  const s = $('#notifStatus'); if (s) s.textContent = notifStatusText();
})();
const sysNotifyOn = () => tauriNotify ? desktopNotifyOn : ('Notification' in window && Notification.permission === 'granted');
function sysNotify(title, body, tag, sticky) {
  if (!sysNotifyOn()) return;
  try {
    if (tauriNotify) return tauriNotify.sendNotification({ title, body });
    const n = new Notification(title, { body, tag, requireInteraction: !!sticky });
    n.onclick = () => { window.focus(); n.close(); };
  } catch { /* not allowed here */ }
}

function notifStatusText() {
  if (tauriNotify) return desktopNotifyOn
    ? '✓ Windows notifications are on. Reminders also appear inside Studyscape with a chime. Closing the window is fine while "Keep running when I close the window" is on (Settings → App).'
    : 'Windows notifications are off for Studyscape. Turn them on in Windows Settings → System → Notifications → Studyscape, then click "Allow pop-ups".';
  if (!('Notification' in window)) return 'This browser can\'t show system pop-ups, so reminders appear inside Studyscape with a chime. Keep the tab open (minimized is fine).';
  if (Notification.permission === 'granted') return '✓ System pop-ups are on. Reminders also appear inside Studyscape with a chime. Keep the tab open (minimized is fine).';
  if (Notification.permission === 'denied') return 'Your browser blocked system pop-ups for this page, so reminders appear inside Studyscape with a chime. Keep the tab open (minimized is fine).';
  return 'Reminders appear inside Studyscape with a chime while it\'s open. Click "Allow pop-ups" to also get Windows notifications.';
}

/* ---------- iPhone / Apple Calendar export (.ics) ---------- */
const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const icsEsc = s => String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, m => '\\' + m);
const icsDT = (dateKey, min) => {
  const d = addDays(parse(dateKey), Math.floor(min / 1440)), m = ((min % 1440) + 1440) % 1440;
  return `${ymd(d).replace(/-/g, '')}T${pad(Math.floor(m / 60))}${pad(m % 60)}00`;
};
// wrap long lines (iCalendar rule), never splitting an emoji in half
const fold = line => {
  const ch = Array.from(line), out = [];
  for (let i = 0; i < ch.length; i += 60) out.push((i ? ' ' : '') + ch.slice(i, i + 60).join(''));
  return out.join('\r\n');
};
function alarms(mins, shift = 0) {
  return mins.map(m => {
    const off = m - shift;   // minutes before DTSTART
    const trig = off >= 0 ? `-PT${off}M` : `PT${-off}M`;
    return ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Reminder', `TRIGGER:${trig}`, 'END:VALARM'];
  }).flat();
}
function vevent({ uid, date, start, end, title, desc, loc, rrule, exdates = [], recurId, remind = [], shift = 0, allDay, endDate }) {
  const dOnly = k => k.replace(/-/g, '');
  return [
    'BEGIN:VEVENT', `UID:${uid}`, 'DTSTAMP:__STAMP__',
    recurId ? `RECURRENCE-ID:${recurId}` : null,
    ...(allDay ? [`DTSTART;VALUE=DATE:${dOnly(date)}`, `DTEND;VALUE=DATE:${dOnly(endDate)}`, 'TRANSP:TRANSPARENT']
      : [`DTSTART:${icsDT(date, start)}`, `DTEND:${icsDT(date, end)}`]),
    `SUMMARY:${icsEsc(title)}`,
    desc ? `DESCRIPTION:${icsEsc(desc)}` : null,
    loc ? `LOCATION:${icsEsc(loc)}` : null,
    rrule ? `RRULE:${rrule}` : null,
    ...exdates.map(x => `EXDATE:${x}`),
    ...alarms(remind, shift),
    'END:VEVENT',
  ].filter(Boolean);
}
// first date ≥ fromKey that falls on one of the weekdays
function firstOn(fromKey, days) {
  for (let i = 0; i < 7; i++) { const d = addDays(parse(fromKey), i); if (days.includes(d.getDay())) return ymd(d); }
  return fromKey;
}

function exportItems(opts) {
  const items = [], today = todayStr();
  const push = (group, uid, lines) => items.push({ group, uid, lines, hash: lines.join('|'), title: (lines.find(l => l.startsWith('SUMMARY:')) || '').slice(8).replace(/\\(.)/g, '$1') });
  const want = g => opts[g] ?? opts.timed;   // older saved options used one 'timed' switch for both
  if (opts.deadlines) for (const t of state.tasks) {
    if (t.done || !isDeadline(t) || t.due < today) continue;
    const c = course(t.courseId), dm = toMin(t.dueTime), work = isWork(t.type);
    const len = work ? 15 : 60, start = work && dm + len > 1440 ? dm - len : dm, shift = dm - start;
    const word = work ? 'DUE' : TYPES[t.type].label.toUpperCase();
    push('deadlines', `${t.id}-due@studyscape`, vevent({
      uid: `${t.id}-due@studyscape`, date: t.due, start, end: start + len,
      title: `${word}: ${t.title}${t.courseId ? ` (${c.name})` : ''}`,
      desc: [work ? `Due at ${fmt(dm)}` : '', t.notes].filter(Boolean).join('\n'), remind: remindOf(t), shift,
    }));
  }
  for (const t of state.tasks) {
    if (!isTimed(t.type)) continue;
    const g = t.type === 'research' ? 'research' : t.type === 'special' ? 'special' : 'events';
    if (!want(g)) continue;
    const s = toMin(t.start), e = toMin(t.end), uid = `${t.id}@studyscape`, title = `${TYPES[t.type].icon} ${t.title}`;
    if (isFlex(t)) {
      // auto-placed times vary day to day, so send each day separately (next 4 weeks)
      for (let i = 0; i < 28; i++) {
        const key = ymd(addDays(new Date(), i));
        for (const o of occurrencesOn(key).filter(o => o.t === t)) {
          const u = `${t.id}-${o.nat}@studyscape`;
          push(g, u, vevent({ uid: u, date: key, start: o.start, end: o.end, title, desc: t.notes, remind: remindOf(t) }));
        }
      }
      continue;
    }
    const lines = [];
    if (t.allDay) {
      if ((t.thru || t.due) < today) continue;
      const exdates = Object.entries(t.ov || {}).filter(([, o]) => o.skip).map(([nat]) => `${nat.replace(/-/g, '')}`);
      lines.push(...vevent({ uid, date: t.due, endDate: ymd(addDays(parse(t.thru || t.due), 1)), allDay: true, title, desc: t.notes, remind: remindOf(t), shift: ALLDAY_REMIND_AT }));
      if (exdates.length) lines.splice(lines.indexOf('END:VEVENT'), 0, ...exdates.map(x => `EXDATE;VALUE=DATE:${x}`));
    } else if (t.repeat?.length || multiDay(t)) {
      const last = multiDay(t) ? t.thru : t.until;
      if (last && last < today) continue;
      const ov = t.ov || {};
      // "from this day on" time changes split the series into back-to-back pieces
      const segs = [{ from: t.due, start: t.start, end: t.end }, ...(t.timeFrom || []).filter(c => c.from > t.due)];
      segs.forEach((sg, i) => {
        const nextFrom = segs[i + 1]?.from, segLast = nextFrom ? ymd(addDays(parse(nextFrom), -1)) : last;
        if (segLast && segLast < today) return;
        const first = multiDay(t) ? sg.from : firstOn(sg.from, t.repeat);
        if (segLast && first > segLast) return;
        const ss = toMin(sg.start), se = toMin(sg.end), u2 = i ? `${t.id}-${sg.from}@studyscape` : uid;
        const inSeg = nat => nat >= sg.from && (!nextFrom || nat < nextFrom);
        const vs = vevent({
          uid: u2, date: first, start: ss, end: se, title, desc: t.notes, remind: remindOf(t),
          rrule: multiDay(t) ? `FREQ=DAILY;UNTIL=${segLast.replace(/-/g, '')}T235959`
            : `FREQ=WEEKLY;BYDAY=${t.repeat.map(d => BYDAY[d]).join(',')}${segLast ? `;UNTIL=${segLast.replace(/-/g, '')}T235959` : ''}`,
          exdates: Object.entries(ov).filter(([nat, o]) => o.skip && inSeg(nat)).map(([nat]) => icsDT(nat, ss)),
        });
        lines.push(...vs);
        for (const [nat, o] of Object.entries(ov)) if (!o.skip && inSeg(nat)) {
          lines.push(...vevent({ uid: u2, recurId: icsDT(nat, ss), date: o.date, start: toMin(o.start), end: toMin(o.end), title, desc: t.notes, remind: remindOf(t) }));
        }
      });
    } else {
      if (t.due < today) continue;
      lines.push(...vevent({ uid, date: t.due, start: s, end: e, title, desc: t.notes, remind: remindOf(t) }));
    }
    push(g, uid, lines);
  }
  if (opts.digest && state.settings.digestTime) {
    // a short "today's plan" event each morning, with the summary in its notes (as of the last sync)
    const dt = state.settings.digestTime;
    for (let i = 0; i < 14; i++) {
      const key = ymd(addDays(new Date(), i)), u = `digest-${key}@studyscape`;
      if (dayNum(key) * 1440 + dt + 15 <= nowAbs()) continue;
      const lines = digestLines(key);
      push('digest', u, vevent({ uid: u, date: key, start: dt, end: dt + 15, title: `☀ Today: ${lines.find(l => l.startsWith('📚')).slice(3)}`, desc: lines.join('\n'), remind: [0] }));
    }
  }
  if (opts.sessions) {
    const limit = ymd(addDays(new Date(), 14));
    for (const s of plan.sessions) {
      if (s.date > limit) continue;
      const t = task(s.taskId); if (!t) continue;
      const uid = `${s.taskId}-${s.date}-${s.start}@studyscape`;
      push('sessions', uid, vevent({ uid, date: s.date, start: s.start, end: s.end, title: `📚 ${t.title}`, desc: `${s.label}\n${course(t.courseId).name}`, remind: state.settings.remindSessions ? [state.settings.remindSessions] : [] }));
    }
  }
  if (opts.classes) for (const c of state.courses) for (const m of c.meetings || []) {
    if (!m.days.length || toMin(m.end) <= toMin(m.start) || (c.termEnd && c.termEnd < today)) continue;
    const from = c.termStart && c.termStart > today ? c.termStart : today, uid = `${m.id}@studyscape`;
    push('classes', uid, vevent({
      uid, date: firstOn(from, m.days), start: toMin(m.start), end: toMin(m.end), title: `🎓 ${c.name} ${m.kind}`, loc: m.place,
      rrule: `FREQ=WEEKLY;BYDAY=${m.days.map(d => BYDAY[d]).join(',')}${c.termEnd ? `;UNTIL=${c.termEnd.replace(/-/g, '')}T235959` : ''}`,
      remind: state.settings.remindClasses ? [state.settings.remindClasses] : [],
    }));
  }
  return items;
}

function phoneModal() {
  ui.phoneTab ||= 'live';
  const tabs = `<div class="seg" style="margin-bottom:16px"><button data-act="phoneTab" data-tab="live" class="${ui.phoneTab === 'live' ? 'on' : ''}">🔄 Live sync (auto-updates)</button>
    <button data-act="phoneTab" data-tab="file" class="${ui.phoneTab === 'file' ? 'on' : ''}">⬇ One-time file</button></div>`;
  if (ui.phoneTab === 'live') return liveSyncModal(tabs);
  return fileExportModal(tabs);
}

function fileExportModal(tabs) {
  const o = ui.exportOpts ||= { deadlines: true, research: true, events: true, special: true, sessions: false, classes: false, onlyNew: true };
  const all = exportItems({ deadlines: 1, research: 1, events: 1, special: 1, sessions: 1, classes: 1, digest: 1 });
  const n = g => all.filter(i => i.group === g).length;
  const chosen = exportItems(o), fresh = chosen.filter(i => state.exported?.[i.uid] !== i.hash);
  const cb = (k, label, hint) => `<label class="chk"><input type="checkbox" data-xo="${k}" ${o[k] ? 'checked' : ''}><span><b>${label}</b> <em>(${n(k)})</em>${hint ? `<small>${hint}</small>` : ''}</span></label>`;
  openModal(`<h2>📲 Reminders on your iPhone</h2>${tabs}
    <p class="lead">Download a calendar file with your events <b>and their reminders</b>, then add it to Apple Calendar on your iPhone. It's a one-time copy: changes need a new file. <b>Live sync</b> keeps your phone updated by itself instead.</p>
    <div class="fld">What to include</div>
    ${cb('deadlines', 'Deadlines', 'Assignments, projects, quizzes, exams, with the reminders you picked on each one')}
    ${cb('research', '⚗ Research blocks', 'Weekly ones repeat on your phone too')}
    ${cb('events', '✦ Misc events', 'Weekly ones repeat on your phone too')}
    ${cb('special', '✧ Special dates', 'All-day ones show at the top of the day on your phone too')}
    ${cb('sessions', 'Planned study sessions (next 2 weeks)', 'Heads-up: these shift when your plan changes, so you may need to re-send them')}
    ${cb('classes', 'Class times', 'Skip this if your classes are already in your phone calendar')}
    <div class="fld" style="margin-top:12px">Which ones</div>
    <label class="chk"><input type="radio" name="xnew" data-xo="onlyNew" value="1" ${o.onlyNew ? 'checked' : ''}><span><b>Only new or changed</b> <em>(${fresh.length})</em><small>Avoids doubles of things you've already added</small></span></label>
    <label class="chk"><input type="radio" name="xnew" data-xo="onlyNew" value="0" ${!o.onlyNew ? 'checked' : ''}><span><b>Everything selected</b> <em>(${chosen.length})</em></span></label>
    <div class="actions" style="margin:14px 0 18px"><button class="primary" data-act="doExport" ${(o.onlyNew ? fresh : chosen).length ? '' : 'disabled'}>⬇ Download calendar file</button>
      <span class="hint">${(o.onlyNew ? fresh : chosen).length ? '' : 'Nothing new to send.'}</span></div>
    <ol class="steps">
      <li><b>Get the file to your iPhone.</b> Easiest: email it to yourself, or drop it in your OneDrive folder and open it from the OneDrive app.</li>
      <li><b>Open the file on your iPhone</b>, tap <b>Add All</b>, and pick a calendar. Tip: first make a calendar called "Studyscape" in the Calendar app, so you can clear it out in one go later.</li>
      <li><b>That's it.</b> Reminders come through as normal iPhone notifications.</li>
    </ol>
    <p class="hint">If you change something you already sent (like a new due date), send it again and delete the old copy in Apple Calendar.</p>
    <div class="actions"><span class="grow"></span><button class="ghost" data-act="close">Done</button></div>`, true);
}

function buildICS(list, live) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Studyscape//Study Planner//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Studyscape',
    // ask subscribing apps to re-check often (a hint; the phone decides)
    ...(live ? ['REFRESH-INTERVAL;VALUE=DURATION:PT15M', 'X-PUBLISHED-TTL:PT15M'] : []),
    ...list.flatMap(i => i.lines.map(l => l.replace('__STAMP__', stamp))), 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}

/* =========================================================
   Live sync → iPhone calendar subscription
   Your calendar is published as a file in a private-link
   GitHub "secret gist". Your iPhone subscribes to its web
   address and re-checks it by itself, so changes show up
   without deleting/re-adding. Alarms live on the phone, so
   reminders fire even while this laptop is hibernating.
   The GitHub key is stored only in this browser (never in
   backups you export).
   ========================================================= */
const SYNC_KEY = 'studyscape.sync';
const sync = (() => { try { return JSON.parse(localStorage.getItem(SYNC_KEY)) || {}; } catch { return {}; } })();
sync.opts ||= { deadlines: true, research: true, events: true, sessions: true, classes: true, backup: false };
if ('timed' in sync.opts) { sync.opts.research ??= sync.opts.timed; sync.opts.events ??= sync.opts.timed; delete sync.opts.timed; }
sync.opts.popup ??= true;
sync.opts.special ??= true;
sync.opts.digest ??= true;
const saveSync = () => localStorage.setItem(SYNC_KEY, JSON.stringify(sync));
const SYNC_FILE = 'studyscape.ics', BACKUP_FILE = 'studyscape-backup.json';
const syncUrl = () => sync.owner && sync.gistId ? `https://gist.githubusercontent.com/${sync.owner}/${sync.gistId}/raw/${SYNC_FILE}` : '';
const webcalUrl = () => syncUrl().replace(/^https:/, 'webcal:');
const hashStr = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

async function gh(path, method = 'GET', body) {
  let r;
  try {
    r = await fetch('https://api.github.com' + path, {
      method,
      headers: { Authorization: `Bearer ${sync.token}`, Accept: 'application/vnd.github+json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    const e = new Error(navigator.onLine ? "Couldn't reach GitHub. Will retry shortly." : "You're offline. Will sync when you're back online.");
    e.retry = true; throw e;
  }
  if (r.status === 401) throw new Error('GitHub rejected the key (it may have expired or been deleted). Paste a new one to reconnect.');
  if (r.status === 403 || r.status === 429) { const e = new Error('GitHub says slow down (rate limit). Will retry in a bit.'); e.retry = true; throw e; }
  if (r.status === 404) throw Object.assign(new Error('The online calendar file was deleted on GitHub. Reconnect to make a new one.'), { gone: true });
  if (!r.ok) { const e = new Error(`GitHub error ${r.status}. Will retry.`); e.retry = true; throw e; }
  return { json: method === 'DELETE' ? null : await r.json(), scopes: r.headers.get('x-oauth-scopes') || '' };
}

function syncPayload() {
  const items = exportItems(sync.opts), ics = buildICS(items, true);
  const files = { [SYNC_FILE]: { content: ics } };
  if (sync.opts.backup) files[BACKUP_FILE] = { content: JSON.stringify(state) };
  // hash ignores the timestamp so we only upload real changes
  const hash = hashStr(ics.replace(/DTSTAMP:\S+/g, '') + (sync.opts.backup ? files[BACKUP_FILE].content : ''));
  return { files, hash, items };
}

async function connectSync(token) {
  sync.token = token.trim(); sync.lastError = null;
  const me = await gh('/user');
  if (me.scopes && !me.scopes.split(/,\s*/).includes('gist')) throw new Error('That key doesn\'t have the "gist" permission. Make a new one with only "gist" ticked.');
  sync.owner = me.json.login;
  const { files, hash } = syncPayload();
  // reuse the calendar gist from an earlier install/computer so the iPhone address stays the same
  const old = await findSyncGist();
  const g = old ? await gh(`/gists/${old.id}`, 'PATCH', { files })
                : await gh('/gists', 'POST', { description: SYNC_DESC, public: false, files });
  sync.gistId = g.json.id; sync.lastHash = hash; sync.lastItems = snapItems(syncPayload().items); sync.lastSync = Date.now(); sync.lastError = null;
  saveSync(); syncBadge();
  return !!old;
}
const SYNC_DESC = 'Studyscape calendar (auto-updated)';
// newest of the user's gists that Studyscape made (has studyscape.ics); checks up to 300 gists
async function findSyncGist() {
  let best = null;
  for (let page = 1; page <= 3; page++) {
    const r = await gh(`/gists?per_page=100&page=${page}`);
    const list = Array.isArray(r.json) ? r.json : [];
    for (const g of list) {
      if (!g.files || !g.files[SYNC_FILE]) continue;
      if (best && String(g.updated_at) <= String(best.updated_at)) continue;
      best = g;
    }
    if (list.length < 100) break;
  }
  return best;
}

let syncing = false, syncTimer = null, retryTimer = null;
async function pushSync(force) {
  if (!sync.token || !sync.gistId || syncing) return;
  const { files, hash } = syncPayload();
  if (!force && hash === sync.lastHash) return;
  const { items } = syncPayload();
  if (!navigator.onLine) {
    sync.lastError = "You're offline. Will sync when you're back online."; saveSync(); syncBadge();
    syncPop('err', 'Offline · phone syncs when you reconnect');
    return;
  }
  syncing = true; syncBadge();
  try {
    await gh(`/gists/${sync.gistId}`, 'PATCH', { files });
    sync.lastHash = hash; sync.lastSync = Date.now(); sync.lastError = null; sync.lastItems = snapItems(items);
    syncPop('ok', '✓ Synced with phone');
  } catch (e) {
    sync.lastError = e.message;
    syncPop('err', "⚠ Phone sync failed · tap for details");
    if (e.gone) { sync.gistId = null; }
    if (e.retry) { clearTimeout(retryTimer); retryTimer = setTimeout(() => pushSync(), 2 * 60_000); }
  } finally {
    syncing = false; saveSync(); syncBadge();
    if (!$('#modal').classList.contains('hidden') && $('#liveSync')) liveSyncModal();
  }
}
// called after every change (debounced so rapid edits become one upload)
function queueSync() {
  if (!sync.token || !sync.gistId) return;
  clearTimeout(syncTimer); syncTimer = setTimeout(() => pushSync(), 4000);
  syncBadge(true);
}

// remember what the phone has, so the popup can say what changed
const snapItems = items => Object.fromEntries(items.map(i => [i.uid, [hashStr(i.hash.replace(/DTSTAMP:[^|]+/g, '')), i.title, i.group]]));
function changeSummary(items) {
  const prev = sync.lastItems; if (!prev) return '';
  const now = snapItems(items), out = [];
  for (const [uid, [h, title, g]] of Object.entries(now)) {
    if (!prev[uid]) out.push(['add', title, g]); else if (prev[uid][0] !== h) out.push(['upd', title, g]);
  }
  for (const [uid, [, title, g]] of Object.entries(prev)) if (!now[uid]) out.push(['del', title, g]);
  if (!out.length) return '';
  // study sessions shuffle a lot: list real items first, then summarise sessions as a count
  const main = out.filter(c => c[2] !== 'sessions'), ses = out.filter(c => c[2] === 'sessions');
  const icon = { add: '<i class="sp-add">＋</i>', upd: '<i class="sp-upd">↻</i>', del: '<i class="sp-del">−</i>' };
  const rows = main.slice(0, 4).map(([k, t]) => `<li>${icon[k]}${esc(t)}</li>`);
  if (main.length > 4) rows.push(`<li class="muted">…and ${main.length - 4} more</li>`);
  if (ses.length) rows.push(`<li><i class="sp-upd">↻</i>${ses.length} study session${ses.length > 1 ? 's' : ''} re-planned</li>`);
  return `<ul>${rows.join('')}</ul>`;
}
let syncPopTimer;
function syncPop(kind, title, body = '') {
  if (sync.opts.popup === false) return;
  let el = $('#syncPop');
  if (!el) { el = document.createElement('div'); el.id = 'syncPop'; el.title = 'Open phone sync'; document.body.appendChild(el); el.addEventListener('click', e => { if (e.target.closest('.sp-x')) { el.classList.remove('show'); return; } el.classList.remove('show'); ui.phoneTab = 'live'; phoneModal(); }); }
  el.className = `syncpop mini ${kind} show`;
  el.innerHTML = `<span class="sp-ic">📲</span><b>${title}</b>`;
  clearTimeout(syncPopTimer);
  syncPopTimer = setTimeout(() => el.classList.remove('show'), kind === 'err' ? 7000 : 2500);
}

function syncDot(pending) {
  let dot = '';
  if (sync.gistId) {
    const st = syncing || pending ? 'busy' : sync.lastError ? 'err' : 'ok';
    dot = `<i class="sdot ${st}" title="${st === 'ok' ? 'Live sync: up to date' : st === 'busy' ? 'Live sync: updating…' : 'Live sync: ' + esc(sync.lastError)}"></i>`;
  }
  return dot;
}
function syncBadge(pending) {
  const b = $('#menuBtn'); if (b) b.innerHTML = `☰ Menu${syncDot(pending)}`;
}
const agoText = t => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} hr ago` : `${Math.round(m / 1440)} days ago`; };

function liveSyncModal(tabs) {
  tabs ||= `<div class="seg" style="margin-bottom:16px"><button data-act="phoneTab" data-tab="live" class="on">🔄 Live sync (auto-updates)</button><button data-act="phoneTab" data-tab="file">⬇ One-time file</button></div>`;
  const sc = $('#modal').classList.contains('hidden') ? 0 : $('#modalCard').scrollTop;
  const o = sync.opts;
  const all = exportItems({ deadlines: 1, research: 1, events: 1, special: 1, sessions: 1, classes: 1, digest: 1 });
  const n = g => all.filter(i => i.group === g).length;
  const cb = (k, label, hint, count = true) => `<label class="chk"><input type="checkbox" data-so="${k}" ${o[k] ? 'checked' : ''}><span><b>${label}</b>${count ? ` <em>(${n(k)})</em>` : ''}${hint ? `<small>${hint}</small>` : ''}</span></label>`;
  const what = `<div class="fld" style="margin-top:14px">What your phone gets</div>
    ${cb('deadlines', 'Deadlines', 'With the reminders you picked on each one')}
    ${cb('research', '⚗ Research blocks', 'Auto-placed research shows at its current time')}
    ${cb('events', '✦ Misc events', 'Repeating ones repeat on your phone too')}
    ${cb('special', '✧ Special dates', 'All-day ones show at the top of the day on your phone too')}
    ${cb('sessions', 'Planned study sessions (next 2 weeks)', 'Safe to include here: when your plan shifts, your phone just updates')}
    ${cb('digest', '☀ Morning digest', state.settings.digestTime ? `A short event at ${fmt(state.settings.digestTime)} each day with a summary of the day, as of the last sync` : 'Turn it on in ⚙ Settings first')}
    ${cb('classes', 'Class times', 'Untick if your classes are already in your phone calendar')}
    ${cb('popup', '💬 Show a small "Synced with phone" note each time', 'A quick confirmation in the corner, gone after a couple of seconds', false)}
    ${cb('backup', '☁ Also keep an online backup of all my planner data', 'Saves a full copy next to the calendar file, so a wiped browser can be restored. Anyone with the private link could read it.', false)}`;

  let body;
  if (!sync.gistId) {
    body = `<p class="lead">Your iPhone <b>subscribes</b> to a private web address. The planner keeps the file at that address updated whenever you change something, and your phone checks it by itself, so you never delete or re-add anything. Reminders are stored on the phone, so they still go off while this laptop is hibernating.</p>
      <ol class="steps">
        <li><b>Make a free GitHub account</b> at <a href="https://github.com/signup" target="_blank" rel="noopener">github.com/signup</a>, or sign in if you have one. GitHub only stores the file.</li>
        <li><b>Create an access key</b> on <a href="https://github.com/settings/tokens/new?scopes=gist&description=Studyscape%20calendar" target="_blank" rel="noopener">this page</a>. The link pre-ticks <b>only "gist"</b>, so the key can't touch anything else. For <b>Expiration</b>, pick <b>No expiration</b> (or a long one; when it expires, sync stops until you paste a new key). Click <b>Generate token</b> and copy it (it starts with <code>ghp_</code>).</li>
        <li><b>Paste it here</b> and click Connect. The key is saved only in this browser on this laptop.</li>
      </ol>
      <div class="workrow" style="margin:6px 0 4px"><input type="password" id="ghToken" placeholder="ghp_…" autocomplete="off" style="flex:1;min-width:220px">
        <button class="primary" data-act="syncConnect">Connect</button></div>
      ${sync.lastError ? `<p class="syncerr">⚠ ${esc(sync.lastError)}</p>` : ''}
      ${what}`;
  } else {
    const st = syncing ? '🔄 Updating…' : sync.lastError ? `⚠ ${esc(sync.lastError)}` : `✓ Up to date · last upload ${agoText(sync.lastSync)}`;
    body = `<div class="syncstat ${sync.lastError ? 'err' : 'ok'}"><b>${st}</b>
        <span>Connected to GitHub as <b>${esc(sync.owner)}</b>. Changes upload a few seconds after you make them, and again whenever the laptop wakes up.</span>
        <div class="actions" style="margin-top:8px"><button class="ghost sm" data-act="syncNow">Sync now</button><span class="grow"></span>
          <button class="ghost sm" data-act="syncDisconnect">Disconnect</button><button class="ghost sm danger" data-act="syncDelete">Disconnect & delete online copy</button></div></div>
      <div class="fld" style="margin-top:14px">Your subscription address</div>
      <div class="workrow"><input type="text" readonly value="${esc(webcalUrl())}" id="subUrl" style="flex:1;min-width:240px;font-size:calc(12px * var(--ts, 1))">
        <button class="ghost sm" data-act="copySub">Copy</button>
        <a class="ghost sm" style="text-decoration:none;display:inline-block" href="mailto:?subject=${encodeURIComponent('Studyscape calendar link')}&body=${encodeURIComponent('Subscribe on iPhone: ' + webcalUrl() + '\n\nIf tapping does nothing, copy it into Settings > Calendar > Accounts > Add Account > Other > Add Subscribed Calendar.')}">Email it to me</a></div>
      <p class="hint" style="margin-top:4px">Private link: only someone who has this exact address can see it. Don't post it publicly.</p>
      <div class="fld" style="margin-top:14px">Add it to your iPhone (once)</div>
      <ol class="steps">
        <li>Get the address to your phone: click <b>Email it to me</b> (or copy it into a note or message to yourself).</li>
        <li>On the iPhone, open <b>Settings → Apps → Calendar → Calendar Accounts → Add Account → Other → Add Subscribed Calendar</b> (on older iOS: <b>Settings → Calendar → Accounts</b>). Paste the address, tap <b>Next</b>.</li>
        <li>On the next screen make sure <b>Remove Alerts</b> (sometimes "Remove Alarms") is <b>OFF</b>, otherwise your reminders are stripped. Tap <b>Save</b>.</li>
        <li>Optional: under <b>Settings → … → Calendar Accounts → Fetch New Data</b>, a shorter fetch interval makes changes reach your phone sooner.</li>
      </ol>
      <p class="hint">If you'd added a one-time file before, delete that old copy in Apple Calendar so you don't see everything twice.</p>
      ${what}`;
  }
  openModal(`<h2>📲 Reminders on your iPhone</h2>${tabs}<div id="liveSync">${body}</div>
    <div class="actions" style="margin-top:14px"><span class="grow"></span><button class="ghost" data-act="close">Done</button></div>`, true);
  $('#modalCard').scrollTop = sc;
}

function doExport() {
  const o = ui.exportOpts, chosen = exportItems(o);
  const list = o.onlyNew ? chosen.filter(i => state.exported?.[i.uid] !== i.hash) : chosen;
  if (!list.length) return;
  const body = buildICS(list);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body], { type: 'text/calendar' }));
  a.download = `studyscape-${todayStr()}.ics`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  state.exported ||= {};
  for (const i of list) state.exported[i.uid] = i.hash;
  save();
  toast(`Saved ${list.length} item${list.length > 1 ? 's' : ''} to your Downloads. Now open it on your iPhone.`);
  phoneModal();
}

Object.assign(actions, {
  phone: () => phoneModal(),
  doExport: () => doExport(),
  enableNotif: async () => {
    if (tauriNotify) {
      try { desktopNotifyOn = (await tauriNotify.isPermissionGranted()) || (await tauriNotify.requestPermission()) === 'granted'; } catch { }
      const s = $('#notifStatus'); if (s) s.textContent = notifStatusText();
      if (desktopNotifyOn) tauriNotify.sendNotification({ title: '🔔 Studyscape notifications are on', body: 'Your reminders will show up here.' });
      return toast(desktopNotifyOn ? '🔔 Windows notifications on' : 'Turn on Studyscape in Windows Settings → Notifications');
    }
    if (!('Notification' in window)) return toast('This browser can\'t show system pop-ups. In-app alerts will still work.');
    try { await Notification.requestPermission(); } catch { }
    const s = $('#notifStatus'); if (s) s.textContent = notifStatusText();
    toast(Notification.permission === 'granted' ? '🔔 Pop-ups on' : 'Pop-ups not allowed. In-app alerts will still work.');
  },
  testRemind: () => fireReminder({ key: 'test|' + Date.now(), at: nowAbs(), startAbs: nowAbs() + 10, title: 'Test reminder', sub: 'This is what your reminders look like', color: '#22d3ee' }),
});
Object.assign(actions, {
  phoneTab: el => { ui.phoneTab = el.dataset.tab; phoneModal(); },
  syncConnect: async el => {
    const token = $('#ghToken')?.value || '';
    if (!/^(ghp_|github_pat_|gho_)\w+/.test(token.trim())) return toast('That doesn\'t look like a GitHub key (it should start with ghp_)');
    el.disabled = true; el.textContent = 'Connecting…';
    try { toast(await connectSync(token) ? '🔄 Live sync is back on, same address. Your iPhone keeps working, nothing to change there.' : '🔄 Live sync is on! Now add the address to your iPhone.'); }
    catch (e) { sync.token = null; sync.lastError = e.message; saveSync(); }
    liveSyncModal();
  },
  syncNow: () => { sync.lastError = null; pushSync(true); toast('Uploading…'); },
  copySub: async () => {
    const v = webcalUrl();
    try { await navigator.clipboard.writeText(v); } catch { $('#subUrl').select(); document.execCommand('copy'); }
    toast('Address copied');
  },
  syncDisconnect: () => {
    if (!confirm('Stop live sync from this laptop? Your phone keeps the last version it downloaded, but it won\'t get updates.')) return;
    Object.assign(sync, { token: null, gistId: null, owner: null, lastHash: null, lastError: null }); saveSync(); syncBadge(); liveSyncModal();
  },
  syncDelete: async () => {
    if (!confirm('Delete the online calendar file from GitHub and stop syncing? Your phone\'s subscription will stop working; remove it in iPhone Settings too.')) return;
    try { await gh(`/gists/${sync.gistId}`, 'DELETE'); } catch (e) { if (!e.gone) return toast(e.message); }
    Object.assign(sync, { token: null, gistId: null, owner: null, lastHash: null, lastError: null }); saveSync(); syncBadge(); liveSyncModal();
    toast('Online copy deleted');
  },
});
document.addEventListener('change', e => {
  const k = e.target.dataset?.so; if (!k) return;
  sync.opts[k] = e.target.checked; saveSync(); liveSyncModal(); queueSync();
});

/* Hibernate / sleep / offline handling.
   Everything is saved to this browser the instant you change it, so
   hibernating can't lose edits. On wake we catch up: re-check
   reminders and re-upload the calendar (the study plan may have shifted). */
let lastTick = Date.now();
function onWake(reason) {
  render();
  checkReminders();
  if (sync.gistId) { sync.lastError = null; pushSync(); }
}
setInterval(() => {
  const now = Date.now();
  if (now - lastTick > 3 * 60_000) onWake('resume');   // timers were frozen → we just woke up
  lastTick = now;
}, 30_000);
window.addEventListener('online', () => onWake('online'));
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - (sync.lastSync || 0) > 10 * 60_000) onWake('visible'); });
// the plan reflows over time (missed sessions move), so refresh the phone copy every 30 min while open
setInterval(() => pushSync(), 30 * 60_000);

document.addEventListener('change', e => {
  const k = e.target.dataset?.xo; if (!k) return;
  ui.exportOpts[k] = e.target.type === 'radio' ? e.target.value === '1' : e.target.checked;
  const sc = $('#modalCard').scrollTop; phoneModal(); $('#modalCard').scrollTop = sc;
});

/* Studyscape open in more than one tab/window (e.g. a pinned tab + the desktop shortcut): keep every copy
   in step, so an older copy can never save over newer changes, and reminders fire only once. */
window.addEventListener('storage', e => {
  if (!e.newValue) return;
  try {
    if (e.key === STORE) {
      JSON.parse(e.newValue);   // ignore a value we can't read
      state = load(); flexCache.clear(); lastJson = JSON.stringify(state); undoStack.length = redoStack.length = 0;   // another copy changed it
      if (!drag && $('#modal').classList.contains('hidden') && $('#pop').classList.contains('hidden')) render();
    } else if (e.key === REM_KEY) {
      const n = JSON.parse(e.newValue);
      Object.assign(remState, n, { fired: { ...remState.fired, ...(n.fired || {}) } });
    } else if (e.key === SYNC_KEY) {
      const n = JSON.parse(e.newValue);
      for (const k of Object.keys(sync)) delete sync[k];
      Object.assign(sync, n); syncBadge();
    }
  } catch { /* ignore a half-written value */ }
});
// another tab may already have shown this reminder
function claimFire(key) {
  try {
    const f = JSON.parse(localStorage.getItem(REM_KEY))?.fired?.[key];
    if (f) { remState.fired[key] = f; return false; }
  } catch { }
  return true;
}

/* =========================================================
   Milestones & repeating assignments
   ========================================================= */
const stepsOn = key => state.tasks.flatMap(t => t.done ? [] : (stepsOf(t) || []).filter(x => x.due === key && key !== t.due).map(step => ({ t, step })));
const stepChips = key => stepsOn(key).map(({ t, step }) => `<div class="chip step ${step.done ? 'done' : ''}" style="--c:${course(t.courseId).color}" data-task="${t.id}" title="Milestone for ${esc(t.title)}">
    <span class="ic">◇</span>${esc(step.title)}</div>`);
function stepLine(t) {
  if (t.done || !stepsOf(t)) return '';
  const next = openSteps(t)[0], late = plan.late[t.id];
  if (!next) return `<span class="stepline">◇ All ${t.steps.length} milestones done</span>`;
  return `<span class="stepline">◇ ${stepNo(t, next)} ${esc(next.title)} · by ${prettyDate(next.due)}${next.due < todayStr() || late ? ` <i class="tag risk" title="The planner can't finish this milestone by its date">behind</i>` : ''}</span>`;
}
// sensible steps for this kind of work, spread evenly between now and the due date
function suggestSteps(type, title, due, hours) {
  const parts = /essay|paper|report|thesis|review|writ/i.test(title) ? [['Research + outline', 0.3], ['First draft', 0.45], ['Revise + submit', 0.25]]
    : type === 'project' ? [['Plan it out', 0.2], ['Build the main part', 0.45], ['Finish the rest', 0.2], ['Check + submit', 0.15]]
    : [['Get started', 0.35], ['Finish the bulk', 0.45], ['Check + submit', 0.2]];
  const from = dayNum(todayStr()), span = Math.max(0, dayNum(due) - from);
  let share = 0, used = 0;
  return parts.map(([name, f], i) => {
    share += f;
    const last = i === parts.length - 1, h = last ? Math.max(0.5, Math.round((hours - used) * 2) / 2) : Math.max(0.5, Math.round(hours * f * 2) / 2);
    used += h;
    return { id: uid(), title: name, due: last ? due : ymd(fromDayNum(from + Math.round(span * share))), hours: h };
  });
}
// the part of a block that has actually happened counts as study time
function logSoFar(s) {
  const now = nowAbs(); if (s.abs >= now) return;
  const end = Math.min(s.end, s.start + (now - s.abs));
  if (end - s.start < 5) return;
  state.log.push({ id: uid(), taskId: s.taskId, date: s.date, start: hm(s.start), end: hm(end) });
  if (s.pinned) state.pins = state.pins.filter(p => p.id !== s.pinId);
}
function finishStep(t, el) {
  const step = openSteps(t)[0];
  if (!step || openSteps(t).length === 1) return finishTask(t, el);
  step.done = true; step.at = loggedMin(t.id);
  ui.ciMore = null; save(); hidePop();
  const r = el.getBoundingClientRect(); burst(r.left + r.width / 2, r.top, course(t.courseId).color);
  render();
  const next = openSteps(t)[0];
  toast(`◇ ${step.title} done! Next: ${next.title}, by ${prettyDate(next.due)}.${nextBlockText(t.id)}`);
}

const laterInSeries = t => !t.series ? [] : state.tasks.filter(x => x.series === t.series && x.due > t.due && !x.done).sort(byDue);
// "Problem Set 5" → the next ones are 6, 7, 8…
function titleAt(title, i) {
  const m = title.match(/^(.*?\D)(\d{1,3})$/);
  return m ? `${m[1]}${Number(m[2]) + i}` : title;
}
const moveDay = (key, n) => key && ymd(addDays(parse(key), n));
const copySteps = (steps, n) => (steps || []).map(x => ({ id: uid(), title: x.title, due: moveDay(x.due, n), hours: x.hours }));
function makeSeries(t, every, until) {
  const gap = every * 7; let n = 0;
  if (!until) return 0;
  for (let i = 1; i <= 40; i++) {
    const due = moveDay(t.due, gap * i); if (due > until) break;
    t.series ||= uid();
    state.tasks.push({ ...t, id: uid(), title: titleAt(t.title, i), due, opens: moveDay(t.due, gap * (i - 1) + 1), done: false, doneAt: '', autoDone: false, score: null, letGo: 0, steps: copySteps(t.steps, gap * i) });
    n++;
  }
  return n;
}
function applyToLater(t, was) {
  const shift = dayNum(t.due) - dayNum(was.due);
  const list = state.tasks.filter(x => x.series === t.series && x !== t && x.due > was.due && !x.done).sort(byDue);
  list.forEach((x, i) => {
    const off = dayNum(x.due) - dayNum(was.due);
    Object.assign(x, { title: titleAt(t.title, i + 1), courseId: t.courseId, type: t.type, dueTime: t.dueTime, hours: t.hours, weight: t.weight, imp: t.imp, notes: t.notes, remind: t.remind,
      due: moveDay(x.due, shift), opens: moveDay(x.opens, shift), steps: copySteps(t.steps, off) });
  });
  return list.length;
}

/* =========================================================
   Quick add: "Bio quiz Friday 10am, 3h study, 5%"
   ========================================================= */
const QA_DAYS = { sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, weds: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6 };
function findCourse(words) {
  const skip = new Set(['the', 'and', 'for', 'intro', 'to', 'of', 'in', 'on', 'at', 'lab', 'project', 'class', 'final', 'study', 'test', 'due']);
  let best = null, score = 0;
  for (const c of state.courses) {
    let sc = 0;
    for (const cw of (c.name || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)) for (const w of words) {
      if (skip.has(w)) continue;
      if (w === cw && (w.length > 1 && !/^i+$/.test(w))) sc += 3;
      else if (w.length >= 3 && cw.startsWith(w)) sc += 2;
    }
    if (sc > score) { best = c; score = sc; }
  }
  return best;
}
function parseQuick(text) {
  let L = ` ${text.trim()} `;
  if (!text.trim()) return null;
  const low = L.toLowerCase(), today = new Date(), out = { imp: '', weight: null, repeat: false, every: 1 };
  let m;
  const take = re => { const r = L.match(re); if (r) L = L.slice(0, r.index) + ' ' + L.slice(r.index + r[0].length); return r; };

  // how often, how much it's worth, how important
  if ((m = take(/\b(every (?:other week|2 weeks|two weeks)|biweekly)\b/i))) { out.repeat = true; out.every = 2; }
  else if ((m = take(/\b(every week|weekly|each week)\b/i))) out.repeat = true;
  else if ((m = take(/\b(?:every|each)\s+(?=(?:sun|mon|tue|wed|thu|fri|sat))/i))) out.repeat = true;
  if ((m = take(/(?:\bworth\s+)?\b(\d{1,3}(?:\.\d+)?)\s*%(?:\s+of(?:\s+(?:the|my))?\s+grade)?/i))) out.weight = clamp(+m[1], 0, 100);
  if (take(/\b(?:very )?important\b|!+(?=\s|$)|\bhigh priority\b/i)) out.imp = 'high';
  else if (take(/\blow priority\b/i)) out.imp = 'low';

  // time ranges and clock times
  const clock = (h, mm, ap) => { h = +h; if (ap) h = h % 12 + (ap.toLowerCase()[0] === 'p' ? 12 : 0); return h * 60 + (+mm || 0); };
  let st = null, en = null;
  if ((m = L.match(/\b(?:from\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|to|until)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i)) && +m[1] <= 23 && +m[4] <= 12) {
    take(m[0]); en = clock(m[4], m[5], m[6]); st = clock(m[1], m[2], m[3] || m[6]);
    if (!m[3] && st > en) st -= 720;                   // "11-1pm" starts in the morning
    if (en === 0) en = 1440;
  } else if ((m = take(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i))) st = clock(m[1], m[2], m[3]);
  else if ((m = L.match(/\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/i))) { take(m[0]); st = clock(m[1], m[2]); }
  else if (take(/\b(?:at\s+)?noon\b/i)) st = 720;
  else if (take(/\b(?:at\s+)?midnight\b/i)) st = 1439;
  else if ((m = L.match(/\bat\s+(\d{1,2})\b(?!\s*(?:\/|h|%))/i)) && +m[1] <= 23) { take(m[0]); st = clock(m[1]); if (+m[1] < 8) st += 720; }   // "at 5" = 5 PM

  // study hours: "3h study", "90 min", "1.5 hours"
  let mins = null;
  if ((m = take(/\b(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b(?:\s*(\d{1,2})\s*(?:m|min|mins|minutes)\b)?(?:\s+of)?(?:\s+(?:study(?:ing)?|work|prep))?/i))) mins = Math.round(+m[1] * 60) + (+m[2] || 0);
  else if ((m = take(/\b(\d{1,3})\s*(?:m|min|mins|minutes)\b(?:\s+of)?(?:\s+(?:study(?:ing)?|work|prep))?/i))) mins = +m[1];

  // the date
  let date = null;
  const setMD = (mo, d, y) => { if (mo < 0 || mo > 11 || d < 1 || d > 31) return; date = new Date(y ?? today.getFullYear(), mo, d); if (y == null && date < addDays(today, -1)) date.setFullYear(date.getFullYear() + 1); };
  const MONS = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
  if ((m = take(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/))) setMD(+m[2] - 1, +m[3], +m[1]);
  else if ((m = take(new RegExp(`\\b${MONS}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i')))) setMD(MON_IDX[m[1].toLowerCase()], +m[2]);
  else if ((m = take(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONS}(?=\\s|,|$)`, 'i')))) setMD(MON_IDX[m[2].toLowerCase()], +m[1]);
  else if ((m = take(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) setMD(+m[1] - 1, +m[2], m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : undefined);
  else if ((m = take(/\bin\s+(\d{1,2}|a|one|two|three)\s+(day|week)s?\b/i))) date = addDays(today, (+m[1] || { a: 1, one: 1, two: 2, three: 3 }[m[1].toLowerCase()]) * (m[2].toLowerCase() === 'week' ? 7 : 1));
  else if (take(/\b(tomorrow|tmrw|tmr)\b/i)) date = addDays(today, 1);
  else if (take(/\b(today|tonight)\b/i)) { date = addDays(today, 0); if (st == null && /tonight/.test(low)) st = null; }
  else if ((m = take(/\b(next\s+|this\s+)?(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:s|nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)s?\b\.?/i))) {
    const dow = QA_DAYS[m[2].toLowerCase()];
    let ahead = (dow - today.getDay() + 7) % 7 || 7;
    // "next Friday" = the Friday of next week
    if (/next/i.test(m[1] || '')) { const thisWk = startOfWeek(today); ahead = dayNum(ymd(addDays(thisWk, 7 + dow))) - dayNum(todayStr()); }
    date = addDays(today, ahead);
  } else if (take(/\bnext week\b/i)) date = addDays(today, 7);

  // what kind of thing
  const eventy = /\b(meeting|practice|shift|appointment|appt|dentist|doctor|club|gym|game|party|dinner|lunch|breakfast|brunch|interview|concert|movie|rehearsal|work out|workout|call with|coffee|office hours)\b/;
  const type = /\bquiz(zes)?\b/.test(low) ? 'quiz' : /\b(midterms?|exams?|finals?|test)\b/.test(low) && !/\bfinal (paper|project|essay|draft|report)\b/.test(low) ? 'exam'
    : /\b(birthday|bday|holiday|vacation|trip|anniversary|no class|day off|graduation)\b/.test(low) ? 'special'
    : eventy.test(low) ? 'event' : /\bproject|presentation|portfolio\b/.test(low) ? 'project'
    : /\bresearch\b/.test(low) && !/\b(paper|essay|report)\b/.test(low) ? 'research'
    : en != null ? 'event' : 'assignment';
  const c = findCourse(low.split(/[^a-z0-9]+/).filter(Boolean));

  // whatever is left is the title
  let title = L.replace(/\b(due|by|on|at|for|from|worth|study(?:ing)?)\b(?=\s*(?:[,.;–-]|\s|$)*$)/gi, ' ').replace(/\s+(due|by|on)\s+(?=[,;]|$)/gi, ' ')
    .replace(/\s*[,;]+\s*/g, ' ').replace(/\s{2,}/g, ' ').replace(/^[\s\-–:.]+|[\s\-–:.]+$/g, '').replace(/\s+(due|by|on|at|for)$/i, '').trim();
  title = title ? title[0].toUpperCase() + title.slice(1) : TYPES[type].label;

  const timed = isTimed(type), dl = !timed;
  const due = ymd(date || (timed ? today : addDays(today, 7)));
  if (timed && st != null) { st = Math.min(st, 1435); if (en == null || en <= st) en = Math.min(1440, st + (mins || 60)); }
  // quizzes and exams without a time: use that day's class time
  const cls = isTest(type) && st == null && c ? (c.meetings || []).filter(x => x.days.includes(parse(due).getDay())).sort((a, b) => toMin(a.start) - toMin(b.start))[0] : null;
  Object.assign(out, {
    title, type, courseId: c?.id || '', due, studied: mins != null,
    time: st != null && dl ? hm(st) : cls ? cls.start : isTest(type) ? '09:00' : '23:59',
    start: timed && st != null ? hm(st) : '', end: timed && st != null ? hm(en) : '',
    hours: mins != null ? Math.round(mins / 30) / 2 || 0.5 : TYPES[type].hours || 1,
  });
  const word = `${TYPES[type].icon} ${TYPES[type].label}`;
  out.summary = [word, title, c ? c.name : null, `${date ? '' : 'no date found, so '}${prettyDate(due)}${out.start ? ` ${fmt(toMin(out.start))} – ${fmt(toMin(out.end))}` : dl ? ` ${fmt(toMin(out.time))}` : ''}`,
    dl ? `${out.hours}h ${isTest(type) ? 'of study' : 'of work'}` : null, out.weight != null ? `${out.weight}% of grade` : null, out.imp === 'high' ? 'high importance' : null,
    out.repeat ? (out.every === 2 && dl ? 'every 2 weeks' : 'every week') : null].filter(Boolean).join(' · ');
  return out;
}

/* =========================================================
   Focus mode: a full-screen timer for one study block. When the block ends (or you finish early)
   the check-in question appears right there. Reminders that can wait are held until you're out.
   ========================================================= */
let focus = null;   // { id: pin id }
const canWait = r => r.digest || r.wrap || r.key.startsWith('s|') || r.startAbs - nowAbs() > 120;
function holdReminder(r) {
  remState.held ||= [];
  if (!remState.held.some(x => x.key === r.key)) { remState.held.push(r); saveRem(); }
}
function releaseHeld() {
  const list = remState.held || []; if (!list.length) return;
  remState.held = []; saveRem();
  list.filter(r => !r.key.startsWith('s|') || r.startAbs > nowAbs()).forEach(fireReminder);
}
function startFocus(s) {
  let pin;
  if (s.abs > nowAbs()) {
    // starting early: the block moves to right now
    const m = nowMin(), len = s.end - s.start;
    if (m + len > 1440) return toast('That would run past midnight. Try a shorter block.');
    if (!placeSession(s, { date: todayStr(), start: hm(m), end: hm(m + len) })) return;
    pin = state.pins.find(p => p.taskId === s.taskId && p.date === todayStr() && toMin(p.start) <= m && m < toMin(p.end));
    $('#toast').classList.remove('show');
  } else if (s.pinned) pin = pinById(s.pinId);
  else { pin = { id: uid(), taskId: s.taskId, date: s.date, start: hm(s.start), end: hm(s.end), auto: true }; state.pins.push(pin); save(); }
  if (!pin) return;
  focus = { id: pin.id };
  hidePop(); if (!$('#modal').classList.contains('hidden')) $('#modal').classList.add('hidden');
  render();
}
const focusEnds = p => { const d = parse(p.date); d.setMinutes(toMin(p.end)); return d; };
const focusBegan = p => { const d = parse(p.date); d.setMinutes(toMin(p.start)); return d; };
function drawFocus() {
  const el = $('#focus'), p = pinById(focus.id), t = p && task(p.taskId);
  if (!p || !t || t.done) return endFocus();
  const c = course(t.courseId), ended = focusEnds(p) <= new Date();
  el.style.setProperty('--c', c.color); el.classList.remove('hidden');
  if (ended) {
    const k = 'ci|' + p.id;
    if (!remState.fired[k]) { remState.fired[k] = nowAbs(); saveRem(); chime(); if (document.hidden || !document.hasFocus()) sysNotify(`⏱ ${t.title}: block ended`, 'Nice work. How did it go?', k); }
    el.innerHTML = `<div class="fc-card ci-body">${checkinHtml(p)}</div>`;
    return;
  }
  const goals = goalsFor(p.date, [t.courseId]), step = openSteps(t)[0], R = 130, C = 2 * Math.PI * R;
  el.innerHTML = `<div class="fc-top"><span>Reminders that can wait are on hold</span><span class="grow"></span>
      ${desktop ? '<button class="ghost sm" data-act="miniOn">▣ Mini window</button>' : ''}<button class="ghost sm" data-act="focusFull">⛶ Full screen</button><button class="ghost sm" data-act="focusExit">✕ Leave focus</button></div>
    <div class="fc-main">
      <div class="fc-course">${courseName(c)}</div><h2>${esc(t.title)}</h2>
      <div class="fc-sub">${step ? `◇ ${stepNo(t, step)} ${esc(step.title)}` : esc(plan.sessions.find(x => x.pinId === p.id)?.label || '')}</div>
      <div class="fc-ring"><svg viewBox="0 0 300 300" aria-hidden="true"><circle cx="150" cy="150" r="${R}" class="bg"/><circle cx="150" cy="150" r="${R}" class="fg" id="fcArc" stroke-dasharray="${C}"/></svg>
        <div class="fc-time"><b id="fcTime"></b><span>until ${fmt(toMin(p.end))}</span></div></div>
      ${t.notes ? `<p class="fc-notes">📝 ${esc(t.notes)}</p>` : ''}
      ${goals ? `<div class="fc-goals">${goals.lines.filter(l => !goalDone(goals.wk, goals.id, l)).slice(0, 4).map(l => `<span>🎯 ${esc(l)}</span>`).join('')}</div>` : ''}
      <div class="fc-act"><button class="primary" data-act="focusDone">✓ I'm done early</button><button class="ghost" data-act="focusMore">+15 min</button></div>
    </div>`;
  tickFocus();
}
function tickFocus() {
  if (!focus) return;
  const p = pinById(focus.id); if (!p) return endFocus();
  const now = new Date(), left = focusEnds(p) - now;
  if (left <= 0) { if (!$('#focus .ci-body')) render(); return; }
  const sec = Math.ceil(left / 1000), tEl = $('#fcTime'); if (!tEl) return;
  const h = Math.floor(sec / 3600), mm = Math.floor(sec % 3600 / 60);
  tEl.textContent = h ? `${h}:${pad(mm)}:${pad(sec % 60)}` : `${mm}:${pad(sec % 60)}`;
  $('#fcArc').style.strokeDashoffset = 2 * Math.PI * 130 * (1 - clamp(left / (focusEnds(p) - focusBegan(p)), 0, 1));
}
setInterval(tickFocus, 1000);
function endFocus(byUser) {
  if (!focus) return;
  const running = pinById(focus.id);
  focus = null;
  $('#focus').classList.add('hidden'); $('#focus').innerHTML = '';
  if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
  renderCheckin(); renderReplan(); releaseHeld();
  if (byUser && running && focusEnds(running) > new Date()) toast('Left focus. The block is still running, and I\'ll check in when it ends.');
}

/* =========================================================
   Evening wrap-up
   ========================================================= */
// study blocks that didn't happen as planned (kept for a week)
function noteMoved(taskId, date, start, end) {
  if (!(end > start)) return;
  const cut = ymd(addDays(new Date(), -7));
  state.moved = [...(state.moved || []).filter(m => m.date >= cut), { taskId, date, start: hm(start), end: hm(end), on: todayStr() }];
}
function wrapLine() {
  const key = todayStr(), m = state.log.filter(l => l.date === key).reduce((a, l) => a + toMin(l.end) - toMin(l.start), 0), q = pendingCheckins().length;
  return `${m ? `You studied ${dur(m)} today.` : 'See how today went.'}${q ? ` ${q} block${q > 1 ? 's' : ''} to check in on.` : ''} Take a minute to look at tomorrow.`;
}
function wrapModal() {
  const key = todayStr(), tmr = ymd(addDays(new Date(), 1)), sc = $('#modal').classList.contains('hidden') ? 0 : $('#modalCard').scrollTop;
  const by = {}; for (const l of state.log.filter(l => l.date === key)) by[l.taskId] = (by[l.taskId] || 0) + toMin(l.end) - toMin(l.start);
  const total = Object.values(by).reduce((a, m) => a + m, 0), fin = state.tasks.filter(t => t.done && t.doneAt === key);
  const asks = pendingCheckins(), moved = {};
  for (const m of (state.moved || []).filter(m => m.on === key && task(m.taskId) && !task(m.taskId).done)) moved[m.taskId] = (moved[m.taskId] || 0) + toMin(m.end) - toMin(m.start);
  const wk = weekKey(new Date()), goals = goalTargets().flatMap(g => goalLines(wk, g.id).filter(l => !goalDone(wk, g.id, l)).map(l => ({ g, l })));
  const off = state.blocked.includes(tmr);
  const row = (t, text) => `<div class="wr-row" style="--c:${course(t.courseId).color}"><i></i><b>${esc(t.title)}</b><span>${text}</span></div>`;
  openModal(`<h2>🌙 Wrap up ${DOW_LONG[new Date().getDay()]}</h2>
    <p class="lead">${total ? `You studied ${dur(total)} today${fin.length ? ` and finished ${fin.length} thing${fin.length > 1 ? 's' : ''}` : ''}. Nice work.` : 'No study logged today, and that\'s okay. Here\'s where things stand.'}</p>
    ${asks.length ? `<section class="setsec"><h4>⏱ Did these happen?</h4>${asks.map(p => `<div class="wr-row" style="--c:${course(task(p.taskId).courseId).color}"><i></i><b>${esc(task(p.taskId).title)}</b><span>${p.date === key ? '' : prettyDate(p.date) + ' '}${fmt(toMin(p.start))} – ${fmt(toMin(p.end))}</span>
      <button class="primary sm" data-act="wrapCi" data-pin="${p.id}" data-did="1">✓ Did it</button><button class="ghost sm" data-act="wrapCi" data-pin="${p.id}">Didn't</button></div>`).join('')}</section>` : ''}
    <section class="setsec"><h4>✓ Got done</h4>${[...fin.map(t => row(t, '🎉 finished')), ...Object.entries(by).filter(([id]) => task(id) && !fin.includes(task(id))).map(([id, m]) => row(task(id), `${dur(m)} · ${dur(leftMin(task(id)))} to go`))].join('') || '<div class="empty">Nothing logged yet.</div>'}</section>
    ${Object.keys(moved).length ? `<section class="setsec"><h4>↪ Moved</h4>${Object.entries(moved).map(([id, m]) => row(task(id), `${dur(m)} re-planned.${nextBlockText(id)}`)).join('')}</section>` : ''}
    ${goals.length ? `<section class="setsec"><h4>🎯 Goals left this week</h4>${goals.map(({ g, l }) => `<div class="gline" data-act="wrapGoal" data-gid="${g.id}" data-line="${esc(l)}"><span class="ck"></span><span>${esc(l)} <em class="muted sm">${esc(g.name)}</em></span></div>`).join('')}</section>` : ''}
    <section class="setsec"><h4>☀ Tomorrow, ${prettyDate(tmr)}</h4>${off ? '<div class="empty">☾ Day off. Rest up.</div>' : digestLines(tmr, true).filter(l => !l.startsWith('🎯')).map(l => `<div class="wr-line">${esc(l)}</div>`).join('')}</section>
    <div class="actions"><button class="ghost" data-act="wrapDayOff">${off ? 'Make tomorrow a study day' : 'Take tomorrow off'}</button><span class="grow"></span><button class="primary" data-act="wrapDone">🌙 Good night</button></div>`, true);
  $('#modalCard').scrollTop = sc;
}

/* =========================================================
   Grades
   ========================================================= */
// "88", "88%" or "42/50" → a percentage
function parseScore(v) {
  const x = String(v ?? '').trim(); if (!x) return null;
  const f = x.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  const n = f ? (+f[2] ? +f[1] / +f[2] * 100 : NaN) : /^\d+(?:\.\d+)?\s*%?$/.test(x) ? parseFloat(x) : NaN;
  return Number.isFinite(n) && n <= 200 ? Math.round(n * 10) / 10 : null;
}
const pct = n => `${Math.round(n * 10) / 10}%`;
const gradeTasks = c => state.tasks.filter(t => t.courseId === c.id && isDeadline(t)).sort((a, b) => dueAbs(a) - dueAbs(b));
function gradeOf(c) {
  const items = [...gradeTasks(c), ...(c.gradeItems || [])].filter(x => x.weight > 0);
  const graded = items.filter(x => x.score != null), open = items.filter(x => x.score == null);
  const W = graded.reduce((a, x) => a + x.weight, 0), P = graded.reduce((a, x) => a + x.weight * x.score, 0);
  const listed = items.reduce((a, x) => a + x.weight, 0), whole = Math.max(100, listed), rest = whole - W;
  const target = c.target ?? 90, cur = W ? P / W : null;
  const need = rest > 0.01 ? (target * whole - P) / rest : null;
  const best = (P + rest * 100) / whole;
  // what the biggest thing left needs, if everything else goes like it has so far
  const big = open.filter(x => isTest(x.type) || !x.type).sort((a, b) => b.weight - a.weight)[0] || open.sort((a, b) => b.weight - a.weight)[0];
  const bigNeed = big && cur != null && rest - big.weight > 0.01 ? (target * whole - P - cur * (rest - big.weight)) / big.weight : null;
  return { W, cur, listed, rest, target, need, best, big, bigNeed, final: P / whole };
}
function gradeSummary(c) {
  const g = gradeOf(c), word = n => n <= 0 ? 'already covered' : n > 100 ? `${pct(n)}, more than 100` : pct(n);
  let line;
  if (!g.listed) line = 'Add the % of grade for each item to see where you stand.';
  else if (g.need == null) line = `All graded. Final grade: <b>${pct(g.final)}</b>.`;
  else if (g.need <= 0) line = `You've already locked in ${g.target}%. 🎉`;
  else if (g.need > 100) line = `${g.target}% is out of reach without extra credit. The best you can still get is <b>${pct(g.best)}</b>.`;
  else line = `You need an average of <b>${pct(g.need)}</b> on the remaining ${pct(g.rest)} of the grade to get ${g.target}%.`;
  if (g.need > 0 && g.need <= 100 && g.big && g.bigNeed != null) line += ` If the rest goes like it has so far, that means <b>${word(g.bigNeed)}</b> on ${esc(g.big.title)}.`;
  return `<div class="gr-now"><b>${g.cur == null ? '–' : pct(g.cur)}</b><span>${g.cur == null ? 'no scores yet' : `so far, on ${pct(g.W)} of the grade`}</span></div>
    <p>${line}${g.listed && Math.abs(g.listed - 100) > 0.5 ? ` <span class="muted">The items here add up to ${pct(g.listed)}${g.listed < 100 ? '; the rest counts as still to come' : ', so I\'m scaling to that'}.</span>` : ''}</p>`;
}
function gradesModal() {
  const sc = $('#modal').classList.contains('hidden') ? 0 : $('#modalCard').scrollTop;
  const row = (x, kind, c) => `<div class="gr-row" data-kind="${kind}" data-id="${x.id}" data-cid="${c.id}">
      ${kind === 'task' ? `<span class="gr-t" title="${esc(x.title)}">${TYPES[x.type].icon} ${esc(x.title)}</span><span class="muted sm">${prettyDate(x.due)}</span>` : `<input type="text" data-gr="title" value="${esc(x.title)}" placeholder="e.g. Participation"><span class="muted sm">extra</span>`}
      <input type="number" data-gr="weight" min="0" max="100" step="0.5" value="${x.weight ?? ''}" placeholder="–" aria-label="Percent of grade"><span class="unit">%</span>
      <input type="text" data-gr="score" value="${x.score ?? ''}" placeholder="${x.done ? 'score?' : '–'}" aria-label="Score">
      ${kind === 'task' ? '<span></span>' : '<button class="x" data-act="grDel" title="Remove">✕</button>'}</div>`;
  openModal(`<h2>📊 Grades</h2>
    <p class="lead">Put in what each thing is worth and your score (88 or 42/50). I'll work out where you stand and what you need on what's left.</p>
    ${state.courses.map(c => `<section class="setsec gr" data-cid="${c.id}" style="--c:${c.color}">
      <div class="gr-h"><i></i><h4>${courseName(c, 'Untitled course')}</h4><span class="grow"></span><span class="unit">Aiming for</span><input type="number" data-gr="target" min="0" max="110" value="${c.target ?? 90}" aria-label="Target grade"><span class="unit">%</span></div>
      <div class="gr-sum">${gradeSummary(c)}</div>
      ${gradeTasks(c).length + (c.gradeItems || []).length ? '<div class="gr-row gr-head"><span>Item</span><span></span><span>Worth</span><span></span><span>Score</span><span></span></div>' : ''}
      ${gradeTasks(c).map(t => row(t, 'task', c)).join('')}${(c.gradeItems || []).map(x => row(x, 'extra', c)).join('')}
      <button class="ghost sm" data-act="grAdd" data-cid="${c.id}">+ Add something not in the planner</button></section>`).join('') || '<div class="empty">Add a course first, then its grades show up here.</div>'}
    <div class="actions"><span class="grow"></span><button class="primary" data-act="close">Done</button></div>`, true);
  $('#modalCard').scrollTop = sc;
}
document.addEventListener('change', e => {
  const k = e.target.dataset?.gr; if (!k) return;
  const c = state.courses.find(x => x.id === e.target.closest('[data-cid]').dataset.cid); if (!c) return;
  if (k === 'target') c.target = e.target.value === '' ? 90 : clamp(Number(e.target.value) || 0, 0, 110);
  else {
    const r = e.target.closest('.gr-row'), x = r.dataset.kind === 'task' ? task(r.dataset.id) : c.gradeItems.find(i => i.id === r.dataset.id); if (!x) return;
    if (k === 'title') x.title = e.target.value.trim();
    else if (k === 'weight') { x.weight = e.target.value === '' ? null : clamp(Number(e.target.value) || 0, 0, 100); e.target.value = x.weight ?? ''; }
    else {
      const v = parseScore(e.target.value);
      if (e.target.value.trim() && v == null) { toast('Write the score like 88 or 42/50'); e.target.value = x.score ?? ''; return; }
      x.score = v; e.target.value = v ?? '';
    }
  }
  save();
  $(`.gr[data-cid="${c.id}"] .gr-sum`).innerHTML = gradeSummary(c);
});

/* =========================================================
   Desktop app: tray, start with Windows, automatic backups
   ========================================================= */
const tauriInvoke = window.__TAURI__?.core?.invoke;
const desktop = !!tauriInvoke;
$('#miniBtn')?.classList.toggle('hidden', !desktop);   // the mini window needs the desktop app
const AUTO_KEY = 'studyscape.autobackup', DT_KEY = 'studyscape.desktop';
const dtPrefs = (() => { try { return JSON.parse(localStorage.getItem(DT_KEY)) || {}; } catch { return {}; } })();
const saveDt = () => localStorage.setItem(DT_KEY, JSON.stringify(dtPrefs));
let autoErr = '';
const lastAuto = () => Number(localStorage.getItem(AUTO_KEY)) || 0;
const recentAutoBackup = () => desktop && !autoErr && Date.now() - lastAuto() < 3 * 864e5;
const worthKeeping = () => !loadIssue && !state.demo && (state.tasks.length || state.courses.length);
// one file per day, refreshed every few hours while the app is open; the app keeps the newest 14
async function autoBackup() {
  if (!desktop || !worthKeeping()) return;
  const last = lastAuto();
  if (ymd(new Date(last)) === todayStr() && Date.now() - last < 3 * 3600e3) return;
  try {
    await tauriInvoke('save_backup', { name: `studyscape-${todayStr()}.json`, contents: JSON.stringify(state) });
    localStorage.setItem(AUTO_KEY, String(Date.now())); autoErr = '';
  } catch (e) { autoErr = String(e?.message || e); }
}
// an extra copy right before something replaces the whole planner
function safetyCopy(why) {
  if (!desktop || !worthKeeping()) return;
  const d = new Date();
  tauriInvoke('save_backup', { name: `studyscape-${todayStr()}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-before-${why}.json`, contents: JSON.stringify(state) })
    .catch(e => { autoErr = String(e?.message || e); });
}
const goodCopy = () => { try { const g = JSON.parse(localStorage.getItem(GOOD_KEY)); return g?.data?.availability ? g : null; } catch { return null; } };
function recoverBanner() {
  const g = goodCopy();
  return `<div class="banner warn"><span>⚠ Your saved planner couldn't be read. Nothing has been overwritten. Choose how to get it back. Changes you make before that aren't saved.</span><span class="grow"></span>
    ${g ? `<button class="primary sm" data-act="recoverGood">Restore copy from ${prettyDate(ymd(new Date(g.at)))}</button>` : ''}
    <button class="${g ? 'ghost' : 'primary'} sm" data-act="recoverBackup">Use a backup</button>
    <button class="ghost sm" data-act="saveDamaged">Download the damaged file</button><button class="ghost sm" data-act="recoverFresh">Start over</button></div>`;
}
function desktopBanner() {
  if (!desktop || state.demo || dtPrefs.asked || dtPrefs.auto !== false) return '';
  return `<div class="banner"><span>🔔 Start Studyscape when you turn on your computer? It waits quietly by the clock, so reminders always reach you.</span><span class="grow"></span>
    <button class="ghost sm" data-act="autoNo">No thanks</button><button class="primary sm" data-act="autoYes">Turn on</button></div>`;
}
const chk = (key, on, title, sub) => `<label class="chk"><input type="checkbox" data-dt="${key}" ${on ? 'checked' : ''}><span><b>${title}</b><small>${sub}</small></span></label>`;
/* Updates never pop up. When there's a newer version, a button appears in the top bar; it opens the patch notes. */
let newVersion = null, appVersion = '', updating = null;   // updating: percent downloaded, while installing
async function checkUpdate(byUser) {
  if (!desktop || updating != null) return;
  try {
    newVersion = await tauriInvoke('check_update');
    if (byUser && !newVersion) toast(`✓ You have the newest version (${appVersion})`);
  } catch (e) { if (byUser) toast('Couldn\'t check for updates. Are you online?'); }
  const b = $('#updateBtn');
  b.classList.toggle('hidden', !newVersion);
  if (newVersion) { b.textContent = '⬆ Update'; b.title = `Studyscape ${newVersion.version} is ready. See what's new`; }
  if (byUser && newVersion) updateModal();
}
// "**Group**" lines and "- " bullets from CHANGELOG.md, without the install instructions under the ---
function notesHtml(text) {
  const bold = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  let html = '', list = false;
  for (const raw of String(text || '').split(/\r?\n---/)[0].split(/\r?\n/)) {
    const line = raw.trim(), head = line.match(/^(?:\*\*(.+)\*\*|#+\s+(.+))$/), item = line.match(/^[-*]\s+(.+)$/);
    if (!line) continue;
    if (item) { html += `${list ? '' : '<ul>'}<li>${bold(item[1])}</li>`; list = true; continue; }
    if (list) { html += '</ul>'; list = false; }
    if (head && html) html += '</section>';
    html += head ? `<section><h4>${esc(head[1] || head[2])}</h4>` : `<p>${bold(line)}</p>`;
  }
  return html + (list ? '</ul>' : '') || '<p>Small fixes and improvements.</p>';
}
function updateModal() {
  const u = newVersion; if (!u) return;
  openModal(`<div class="up-h"><div class="up-logo" aria-hidden="true">⬆</div><div><h2>Studyscape ${esc(u.version)}</h2><p>You have ${esc(u.current)}. Your planner stays exactly as it is.</p></div></div>
    <div class="notes">${notesHtml(u.notes)}</div>
    <div class="up-prog hidden" id="upProg"><div class="bar"><i></i></div><span></span></div>
    <div class="actions" id="upAct"><span class="muted sm">Studyscape closes for a moment and opens again.</span><span class="grow"></span><button class="ghost" data-act="close">Later</button><button class="primary" data-act="installUpdate">Update now</button></div>`);
  drawUpdating();
}
function drawUpdating() {
  const el = $('#upProg'); if (!el || updating == null) return;
  el.classList.remove('hidden'); $('#upAct').classList.add('hidden');
  $('i', el).style.width = updating + '%';
  $('span', el).textContent = updating >= 100 ? 'Installing. Studyscape will open again in a moment…' : `Downloading… ${updating}%`;
}
const appSettings = sec => sec('Version', `<div class="actions" style="margin-top:0"><span>Studyscape ${esc(appVersion)}${newVersion ? ` · ${esc(newVersion.version)} is ready` : ''}</span><span class="grow"></span>
    ${newVersion ? '<button type="button" class="primary" data-act="updateModal">See what\'s new</button>' : '<button type="button" class="ghost" data-act="checkUpdate">Check for updates</button>'}</div>`,
  'When there\'s a new version, an ⬆ Update button appears in the top bar. Nothing installs until you click it.')
  + sec('Running in the background',
  chk('tray', dtPrefs.tray !== false, 'Keep running when I close the window', 'Studyscape waits by the clock so reminders keep coming. Click its icon to open it. Right-click the icon and choose Quit to close it fully.')
  + chk('auto', !!dtPrefs.auto, 'Start when I turn on my computer', 'It starts quietly by the clock, without opening a window.'));
const autoBackupSettings = sec => desktop ? sec('Automatic backups', `<div id="autoList" class="hint">Looking for backups…</div>
    <div class="actions" style="margin-top:8px"><button type="button" class="ghost" data-act="openBackups">📂 Open backup folder</button></div>`,
  'A dated copy is saved every day you use the app, and the newest 14 are kept.') : '';
async function fillDesktopSettings() {
  const el = $('#autoList'); if (!el) return;
  try {
    const list = await tauriInvoke('list_backups');
    el.innerHTML = (autoErr ? `<div class="tag risk">Last backup failed: ${esc(autoErr)}</div>` : '') + (list.length ? list.slice(0, 20).map(n => {
      const m = n.match(/^studyscape-(\d{4}-\d{2}-\d{2})(?:-(\d{2})(\d{2})\d{2}-before-(\w+))?\.json$/); if (!m) return '';
      const why = { import: 'before an import', erase: 'before erasing', sample: 'before loading sample data', term: 'before ending a term', restore: 'before a restore', update: 'before an update' }[m[4]];
      return `<div class="actions" style="margin-top:4px"><span>💾 ${prettyDate(m[1])}${m[2] ? ` ${fmt(+m[2] * 60 + +m[3])}, ${why || 'extra copy'}` : ''}</span><span class="grow"></span><button type="button" class="ghost sm" data-act="restoreAuto" data-name="${esc(n)}">Restore</button></div>`;
    }).join('') : 'No backups yet. The first one is saved once you have your own courses or deadlines.');
  } catch (e) { el.textContent = `Couldn't read the backup folder: ${e?.message || e}`; }
}
async function setDesktopPref(k, on) {
  try {
    if (k === 'tray') { await tauriInvoke('set_tray', { on }); dtPrefs.tray = on; }
    else { dtPrefs.auto = await tauriInvoke('set_autostart', { on }); dtPrefs.asked = true; }
    saveDt();
  } catch (e) { toast(`Couldn't change that: ${e?.message || e}`); }
}
async function startDesktop() {
  if (!desktop) return;
  try {
    await tauriInvoke('set_tray', { on: dtPrefs.tray !== false });
    dtPrefs.auto = await tauriInvoke('get_autostart'); saveDt(); renderBanner();
  } catch { }
  // the first time the window closes to the tray, say where it went
  window.__TAURI__.event?.listen('to-tray', () => {
    if (dtPrefs.told) return;
    dtPrefs.told = true; saveDt(); sysNotify('Studyscape is still running', 'It\'s by the clock so your reminders keep coming. Right-click the icon there to quit.', 'tray');
  });
  autoBackup(); setInterval(autoBackup, 10 * 60_000);
  window.__TAURI__.event?.listen('update-progress', e => { updating = Number(e.payload) || 0; drawUpdating(); });
  try { appVersion = await tauriInvoke('app_version'); } catch { }
  checkUpdate(); setInterval(checkUpdate, 3 * 3600e3);
}

Object.assign(actions, {
  updateModal: () => updateModal(),
  checkUpdate: () => checkUpdate(true),
  installUpdate: async () => {
    if (updating != null) return;
    updating = 0; drawUpdating(); safetyCopy('update');
    try { await tauriInvoke('install_update'); }
    catch (e) { updating = null; updateModal(); toast(`The update didn't work: ${e?.message || e}. Nothing was changed.`); }
  },
  focusS: el => { const s = findSession(el.dataset.id); if (s) startFocus(s); },
  focusExit: () => endFocus(true),
  focusFull: () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => toast('Full screen isn\'t available here')); },
  focusMore: () => {
    const p = pinById(focus?.id); if (!p) return;
    const en = toMin(p.end) + 15, t = task(p.taskId);
    if (en > 1440) return toast('That would run past midnight');
    if (dayNum(p.date) * 1440 + en > dueAbs(t)) return toast(`That's past ${isTest(t.type) ? 'when it starts' : 'when it\'s due'}`);
    p.end = hm(en); save(); render();
  },
  focusDone: () => {
    const p = pinById(focus?.id); if (!p) return;
    const m = p.date === todayStr() ? nowMin() : toMin(p.end);
    if (m - toMin(p.start) < 5) { state.pins = state.pins.filter(x => x !== p); save(); endFocus(); render(); return toast('Less than 5 minutes, so nothing was logged. The block is planned again.'); }
    p.end = hm(m); remState.fired['ci|' + p.id] = nowAbs(); saveRem(); save(); render();
  },
  wrapUp: () => wrapModal(),
  wrapCi: el => {
    const p = pinById(el.dataset.pin); if (!p) return wrapModal();
    if (el.dataset.did) logPin(p); else { state.pins = state.pins.filter(x => x.id !== p.id); noteMoved(p.taskId, p.date, toMin(p.start), toMin(p.end)); }
    save(); render(); wrapModal();
  },
  wrapGoal: el => { actions.toggleGoal(el); wrapModal(); },
  wrapDayOff: () => { actions.toggleDay({ dataset: { day: ymd(addDays(new Date(), 1)) } }); wrapModal(); },
  wrapDone: () => { remState.fired['w|' + todayStr()] = nowAbs(); saveRem(); closeModal(); toast('🌙 Good night. Tomorrow\'s plan is ready.'); },
  grades: () => gradesModal(),
  grAdd: el => { const c = state.courses.find(x => x.id === el.dataset.cid); (c.gradeItems ||= []).push({ id: uid(), title: '', weight: null, score: null }); save(); gradesModal(); $$(`.gr[data-cid="${c.id}"] [data-gr=title]`).pop()?.focus(); },
  grDel: el => { const r = el.closest('.gr-row'), c = state.courses.find(x => x.id === r.dataset.cid); c.gradeItems = c.gradeItems.filter(x => x.id !== r.dataset.id); save(); gradesModal(); },
  autoYes: async () => { await setDesktopPref('auto', true); renderBanner(); if (dtPrefs.auto) toast('🔔 Studyscape will start with your computer'); },
  autoNo: () => { dtPrefs.asked = true; saveDt(); renderBanner(); },
  openBackups: () => tauriInvoke('open_backups').catch(e => toast(`Couldn't open the folder: ${e?.message || e}`)),
  restoreAuto: async el => {
    if (!confirm('Replace your planner with this backup? A copy of what you have now is saved first.')) return;
    try {
      const s = JSON.parse(await tauriInvoke('read_backup', { name: el.dataset.name }));
      if (!s.availability || !Array.isArray(s.tasks)) throw new Error('not a Studyscape backup');
      safetyCopy('restore'); adopt(migrate(s)); state.missed = []; save(); closeModal(); toast('Backup restored');
    } catch (e) { toast(`Couldn't restore that one: ${e?.message || e}`); }
  },
  recoverGood: () => { const g = goodCopy(); if (!g) return; adopt(migrate(g.data)); save(); render(); toast('Your planner is back'); },
  recoverBackup: () => { ui.setTab = 'data'; settingsModal(); },
  recoverFresh: () => { if (confirm('Start with an empty planner? The damaged file stays stored separately on this computer.')) { adopt(blank()); state.availability = demo().availability; save(); render(); } },
  saveDamaged: () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([localStorage.getItem(STORE) || ''], { type: 'application/json' }));
    a.download = 'studyscape-damaged.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
});

/* =========================================================
   Rough day: clears tonight in one tap. The time still owed spreads out by itself, because the planner
   never goes past the daily limit, and study for a test that's a while away can be let go.
   state.replan is the card asking about it; state.roughUndo is what to put back.
   ========================================================= */
const dayName = k => { const n = dayNum(k) - dayNum(todayStr()); return n === 0 ? 'today' : n < 7 ? DOW[parse(k).getDay()] : `${MON[parse(k).getMonth()]} ${parse(k).getDate()}`; };
const replanOpen = () => !!state.replan && state.replan.date === todayStr();
const canUndoRough = () => state.roughUndo?.date === todayStr() && (state.life || []).some(b => b.id === state.roughUndo.life);
// one row per thing to do: what can be let go, and what's left to spread (pending: already up for letting go on the open card)
const pendingOf = (taskId, act) => !replanOpen() ? 0 : state.replan.items.filter(x => x.taskId === taskId && (!act || x.act === act)).reduce((a, x) => a + x.min, 0);
const splitItems = items => items.flatMap(({ taskId, min }) => {
  const wait = pendingOf(taskId, 'letgo'), n = suggestLetGo(task(taskId), min + wait) - wait, go = n >= 15 ? n : 0;
  return [...(go ? [{ taskId, min: go, act: 'letgo' }] : []), ...(min - go > 0 ? [{ taskId, min: min - go, act: 'spread' }] : [])];
});
// never list more than is still needed (a block can be left over from work that's nearly done)
const stillOwed = items => items.map(x => {
  const pinned = (state.pins || []).filter(p => p.taskId === x.taskId && dayNum(p.date) * 1440 + toMin(p.end) > nowAbs()).reduce((a, p) => a + toMin(p.end) - toMin(p.start), 0);
  return { ...x, min: Math.min(x.min, leftMin(task(x.taskId), pinned)) };
}).filter(x => x.min >= 5);
// a card that's already open keeps its rows, and the new ones join it
function openReplan(kind, items, brief = false) {
  const r = replanOpen() ? state.replan : null;
  if (r) {
    for (const x of items) { const same = r.items.find(y => y.taskId === x.taskId && y.act === x.act); if (same) same.min += x.min; else r.items.push(x); }
    if (kind === 'rough') r.kind = 'rough';
    r.brief = false;
  } else { state.replan = { kind, date: todayStr(), items, brief }; ui.rpEdit = false; }
  save(); render();
}
const dueTomorrow = () => { const end = ymd(addDays(new Date(), 1)); return state.tasks.filter(t => isWork(t.type) && !t.done && t.due <= end && dueAbs(t) > nowAbs() && leftMin(t) > 0); };
// what's still to do tonight on a rough day
const roughLeft = () => plan.sessions.filter(x => x.date === todayStr() && x.end > nowMin() && (state.pins || []).some(p => p.id === x.pinId && p.rough));
const roughHead = left => { const n = new Set(left.map(x => x.taskId)).size; return n ? `${n === 1 ? 'One thing' : `${n} things`} left tonight` : ''; };
const dueText = t => `due ${dayName(t.due) === 'today' ? 'today' : dayNum(t.due) - dayNum(todayStr()) === 1 ? 'tomorrow' : dayName(t.due)} ${fmt(toMin(t.dueTime))}`;
function roughDay() {
  if (activeLife()?.kind === 'off') { hidePop(); return toast('🌙 Already resting. Nothing is planned tonight.'); }
  const key = todayStr(), m = Math.floor(nowMin() / 5) * 5, by = {};
  // something to hand in by the end of tomorrow has to get done, so its blocks stay. Everything else gets out of the way.
  const must = new Set(dueTomorrow().map(t => t.id)), stay = [];
  for (const x of plan.sessions) if (x.date === key && x.end > nowMin()) {
    if (must.has(x.taskId) && x.end - Math.max(x.start, m) >= 5) stay.push({ id: uid(), taskId: x.taskId, date: key, start: hm(Math.max(x.start, m)), end: hm(x.end), rough: true });
    else by[x.taskId] = (by[x.taskId] || 0) + x.end - Math.max(x.start, m);
  }
  const did = startLife(0, '', 'off'), moved = new Set(did.moved);
  state.moved = (state.moved || []).filter(x => !(moved.has(x) && stay.some(p => p.taskId === x.taskId)));
  state.pins = [...state.pins, ...stay];
  state.roughUndo = { date: key, let: {}, kept: stay.map(p => p.id), ...did };
  const items = stillOwed(Object.entries(by).map(([taskId, min]) => ({ taskId, min })));
  hidePop();
  if (items.length) return openReplan('rough', splitItems(items));
  save(); render(); toast(stay.length ? `🌙 Rough day. Just ${task(stay[0].taskId).title}${new Set(stay.map(p => p.taskId)).size > 1 ? ' and what else is due tomorrow' : ''} tonight.` : '🌙 Rough day. Nothing else was planned. Rest up.');
}
// puts back exactly what the rough day changed; anything you did since stays
function undoRough() {
  if (!canUndoRough()) return;
  const u = state.roughUndo;
  state.life = state.life.filter(b => b.id !== u.life);
  if (u.cur) { const c = state.life.find(b => b.id === u.cur.id); if (c) c.end = u.cur.end; else state.life.push(u.cur); }
  state.pins = (state.pins || []).filter(p => !(u.kept || []).includes(p.id));
  const have = new Set(state.pins.map(p => p.id)), done = p => state.log.some(l => l.id !== u.log && l.taskId === p.taskId && l.date === p.date && toMin(l.start) < toMin(p.end) && toMin(p.start) < toMin(l.end));
  state.pins = [...(state.pins || []), ...u.pins.filter(p => task(p.taskId) && !have.has(p.id) && !done(p))];
  if (u.log) state.log = state.log.filter(l => l.id !== u.log);
  const gone = new Set((u.moved || []).map(x => JSON.stringify(x)));
  state.moved = (state.moved || []).filter(x => !gone.has(JSON.stringify(x)));
  for (const [id, min] of Object.entries(u.let)) { const t = task(id); if (t) t.letGo = Math.max(0, (t.letGo || 0) - min); }
  state.roughUndo = null; if (state.replan?.kind === 'rough') state.replan = null;
  save(); render(); toast('Tonight\'s plan is back.');
}
/* "Last night was rough": for a bad night when you weren't at your laptop. Offered the next day if blocks from
   last night are still unanswered, or if not studying is about to end your streak. */
const yesterday = () => ymd(addDays(new Date(), -1));
const lastLeft = () => { const y = yesterday(); return [...(state.missed || []), ...pendingCheckins()].filter(b => b.date === y && task(b.taskId) && !task(b.taskId).done); };
function canMarkLast() {
  const y = yesterday(); if (restDay(y)) return false;
  return lastLeft().length > 0 || (!state.log.some(l => l.date === y) && streak(addDays(new Date(), -2)) > 0);
}
function lastNight() {
  if (!canMarkLast()) return;
  const y = yesterday(), left = lastLeft(), by = {};
  for (const b of left) { const a = toMin(b.start), e = toMin(b.end); by[b.taskId] = (by[b.taskId] || 0) + e - a; noteMoved(b.taskId, y, a, e); }
  const from = Math.max(left.length ? Math.min(...left.map(b => toMin(b.start))) : 1200, ...state.log.filter(l => l.date === y).map(l => toMin(l.end)));
  (state.life ||= []).push({ id: uid(), date: y, start: hm(Math.min(from, 1434)), end: '23:59', label: 'Rough day', kind: 'off' });
  state.missed = (state.missed || []).filter(b => b.date !== y); state.pins = (state.pins || []).filter(p => !left.includes(p));
  endScene(); hidePop();
  const split = splitItems(stillOwed(Object.entries(by).map(([taskId, min]) => ({ taskId, min }))));
  if (split.some(x => x.act === 'letgo')) return openReplan('last', split);
  save(); render(); toast(`🌙 Marked. Your streak is paused${split.length ? ', and what you missed is spread out' : ''}.`);
}
const lastLink = date => date === yesterday() ? '<button class="link" data-act="lastNight">🌙 Last night was rough</button>' : '';
// where the time ends up: the plan with it compared to the plan without it
function whereTo(item, less = {}) {
  const tally = p => { const o = {}; for (const x of p.sessions) if (x.taskId === item.taskId) o[x.date] = (o[x.date] || 0) + x.end - x.start; return o; };
  const a = tally(schedule(less)), b = tally(schedule({ ...less, [item.taskId]: (less[item.taskId] || 0) + item.min })), out = [];
  let left = item.min;
  for (const date of Object.keys(a).sort()) {
    const min = Math.min(left, a[date] - (b[date] || 0)); if (min < 5) continue;
    out.push({ date, min }); left -= min; if (left < 5) break;
  }
  return out;
}
const whereText = list => list.map(x => `${dur(x.min)} ${dayName(x.date)}`).join(', ');
const lessOf = items => items.filter(x => x.act === 'letgo').reduce((o, x) => ({ ...o, [x.taskId]: (o[x.taskId] || 0) + x.min }), {});
const limitLine = () => state.settings.dayLimit ? `No day goes over your ${dur(state.settings.dayLimit)} limit${Object.keys(state.overLimit || {}).some(k => k >= todayStr()) ? ', apart from days you chose' : ''}${Object.keys(plan.over).length ? ', except to finish what\'s due' : ''}.` : '';
// after "didn't get to it": say where the time went, and offer to let it go when that's sensible
function offerMissed(items) {
  // the time in this block may already have been handled by today's rough day: don't count it twice
  const handled = id => (state.roughUndo?.date === todayStr() ? state.roughUndo.let[id] || 0 : 0) + pendingOf(id);
  items = stillOwed(items.map(x => ({ ...x, min: x.min - handled(x.taskId) })));
  if (!items.length) return toast('No problem. Your plan already accounts for it.');
  const split = splitItems(items);
  if (split.some(x => x.act === 'letgo')) return openReplan('missed', split, items.length === 1);
  const where = items.length === 1 ? whereTo(items[0]) : [];
  toast(items.length > 1 ? `Okay. They're spread out over your next days. ${limitLine()}`
    : where.length ? `No problem. Moved to ${where.map(x => `${dayName(x.date)}, ${dur(x.min)}`).join(' and ')}. ${limitLine()}` : 'No problem. Your plan is updated.');
}
function renderReplan() {
  let el = $('#replan');
  if (!el) { el = document.createElement('div'); el.id = 'replan'; document.body.appendChild(el); }
  if (state.replan && (!replanOpen() || state.replan.items.some(x => !task(x.taskId) || task(x.taskId).done))) {
    state.replan.items = state.replan.items.filter(x => task(x.taskId) && !task(x.taskId).done);
    if (!replanOpen() || !state.replan.items.length) state.replan = null;
  }
  const r = state.replan;
  if (r) for (const x of r.items) if (x.act === 'letgo' && !canLetGo(task(x.taskId))) { x.act = 'spread'; r.brief = false; }
  if (!r || focus) { el.className = ''; el.innerHTML = ''; return; }
  const less = lessOf(r.items), spread = r.items.filter(x => x.act === 'spread'), go = r.items.filter(x => x.act === 'letgo');
  const planned = t => `${dur(leftMin(t, less[t.id] || 0))} of study still planned`, kept = r.kind === 'rough' ? roughLeft() : [];
  el.className = 'show';
  if (r.brief) {
    const x = go[0], t = task(x.taskId), w = whereTo({ taskId: x.taskId, min: r.items.reduce((a, i) => a + i.min, 0) });
    el.innerHTML = `<div class="ci-h"><span>No problem</span></div><b class="ci-t">${esc(t.title)}</b>
      <span class="ci-s">${w.length ? `Moved to ${w.map(d => `${dayName(d.date)}, ${dur(d.min)}`).join(' and ')}.` : 'Your plan is updated.'} ${limitLine()}</span>
      <div class="ci-a"><button class="primary" data-act="rpKeep">OK</button><button class="ghost" data-act="rpGo">Let it go${x.min < r.items.reduce((a, i) => a + i.min, 0) ? ` (${dur(x.min)})` : ''}<small>${planned(t)}</small></button></div>`;
    return;
  }
  const row = x => {
    const t = task(x.taskId), i = r.items.indexOf(x), w = x.act === 'spread' ? whereText(whereTo(x, less)) || 'no room before it\'s due yet' : planned(t);
    const body = `<b>${esc(t.title)}</b><span class="rp-m">${dur(x.min)}</span><span class="rp-w">${w}</span>`;
    return ui.rpEdit && canLetGo(t) ? `<button class="rp-row" data-act="rpFlip" data-i="${i}" style="--c:${course(t.courseId).color}">${body}<em>${x.act === 'spread' ? 'Let it go instead' : 'Spread it out instead'}</em></button>`
      : `<div class="rp-row" style="--c:${course(t.courseId).color}">${body}</div>`;
  };
  el.innerHTML = `<div class="ci-h"><span>${r.kind === 'rough' ? '🌙 Rough day' : r.kind === 'last' ? '🌙 Last night' : '⏱ While you were away'}</span><button class="x" data-act="rpKeep" title="Close. Nothing is let go." aria-label="Close">✕</button></div>
    <b class="ci-t">${r.kind === 'rough' ? roughHead(kept) ? roughHead(kept) + '.' : 'Tonight is cleared.' : r.kind === 'last' ? 'Marked. Your streak is paused.' : 'Here\'s where that time goes.'}</b>
    ${kept.map(x => `<div class="rp-row" style="--c:${course(task(x.taskId).courseId).color}"><b>${esc(task(x.taskId).title)}</b><span class="rp-m">${dur(x.end - x.start)}</span><span class="rp-w">${dueText(task(x.taskId))}</span></div>`).join('')}
    ${spread.length ? `<div class="rp-h">Spread out gently</div>${spread.map(row).join('')}` : ''}
    ${go.length ? `<div class="rp-h">Let go</div>${go.map(row).join('')}` : ''}
    ${limitLine() ? `<p class="rp-l">${limitLine()}</p>` : ''}
    <div class="ci-a"><button class="primary" data-act="rpOk">Sounds good</button></div>
    ${r.items.some(x => canLetGo(task(x.taskId))) ? `<div class="rp-f"><button class="ghost sm" data-act="rpKeep">Keep it all</button>${ui.rpEdit ? '' : '<button class="ghost sm" data-act="rpEdit">Change</button>'}</div>` : ''}`;
}
function applyReplan(keepAll) {
  const r = state.replan; if (!r) return;
  if (!keepAll) for (const x of r.items.filter(x => x.act === 'letgo')) {
    const t = task(x.taskId); if (!t) continue;
    const was = t.letGo || 0; letGo(t, x.min);
    if (r.kind === 'rough' && state.roughUndo) state.roughUndo.let[t.id] = (state.roughUndo.let[t.id] || 0) + (t.letGo || 0) - was;
  }
  state.replan = null; ui.rpEdit = false; save(); render();
  if (r.kind === 'rough') toast('🌙 Rest up. Your week is set.');
}
// the lightest day where going past the limit once would make this fit. Never more than 2 extra hours: that's a rough day in the making.
const MAX_OVER = 120;
function overOption(t) {
  const short = plan.risk[t.id], min = Math.ceil(short / 15) * 15;
  if (!short || !state.settings.dayLimit || min > MAX_OVER) return null;
  const total = p => Object.values(p.risk).reduce((a, m) => a + m, 0), was = total(plan), keep = state.overLimit, tries = [];
  for (let dn = Math.max(dayNum(todayStr()), dayNum(t.due) - 20); dn <= dayNum(t.due); dn++) {
    const date = ymd(fromDayNum(dn)), now = dn === dayNum(todayStr()) ? nowMin() : 0, end = dn === dayNum(t.due) ? toMin(t.dueTime) : 1440;
    const busy = [...state.log, ...(state.skips || [])].filter(b => b.date === date).map(b => [toMin(b.start), toMin(b.end)]);
    const free = freeOn(date, [...busy, ...plan.sessions.filter(x => x.date === date).map(x => [x.start, x.end])]).reduce((a, [x, y]) => a + Math.max(0, Math.min(y, end) - Math.max(x, now)), 0);
    if (free >= min) tries.push({ date, load: studyOn(plan, date) });
  }
  let best = null;
  for (const { date } of tries.sort((a, b) => a.load - b.load).slice(0, 5)) {
    state.overLimit = { ...keep, [date]: (keep?.[date] || 0) + min };
    const p = schedule();
    if (!p.risk[t.id] && total(p) < was) { best = { date, min }; break; }
  }
  state.overLimit = keep;
  return best;
}

Object.assign(actions, {
  undoRough: () => undoRough(),
  lastNight: () => lastNight(),
  overOk: () => { state.overOk = overKey(); save(); renderBanner(); },
  pickTheme: el => {
    const k = el.dataset.themeId, sc = $('#modalCard').scrollTop;
    state.settings.theme = k;
    state.holidaySkip = currentHoliday() && k !== currentHoliday() ? holidayKey() : null;
    save(); applyTheme(); settingsModal(); $('#modalCard').scrollTop = sc;
  },
  sideReset: () => { delete state.sideOrder; save(); applySideOrder(); toast('Sidebar is back in its usual order'); },
  rpOk: () => applyReplan(false),
  rpGo: () => applyReplan(false),
  rpKeep: () => applyReplan(true),
  rpEdit: () => { ui.rpEdit = true; renderReplan(); },
  rpFlip: el => { const x = state.replan.items[+el.dataset.i]; x.act = x.act === 'spread' ? 'letgo' : 'spread'; save(); renderReplan(); },
  limitOk: () => { state.limitSeen = true; save(); renderBanner(); },
  limitChange: () => { state.limitSeen = true; save(); renderBanner(); ui.setTab = 'plan'; settingsModal(); },
  letGoBack: el => { const t = task(el.dataset.task); if (!t) return; letGo(t, -(t.letGo || 0)); save(); el.closest('.lgrow').remove(); render(); toast('Added back to your plan'); },
  shortOver: el => { const k = el.dataset.day; state.overLimit = { ...state.overLimit, [k]: (state.overLimit?.[k] || 0) + +el.dataset.min }; save(); render(); toast(`Okay, just ${dayName(k) === 'today' ? 'today' : `on ${dayName(k)}`}. Every other day keeps your limit.`); },
  shortLeave: el => { (state.shortOk ||= {})[el.dataset.task] = plan.risk[el.dataset.task]; save(); renderBanner(); },
  shortGo: el => { const t = task(el.dataset.task); letGo(t, Math.ceil(plan.risk[t.id] / 5) * 5); save(); render(); toast(`${dur(t.letGo)} let go. ${dur(leftMin(t))} of study still planned.`); },
});

/* =========================================================
   Night sky: every 30 minutes you really study lights a star, and every 10 stars finish a constellation.
   It only ever fills in. Rough days, new terms and deleted items never take a star away.
   ========================================================= */
const SKY = [   // points on a 100 × 60 grid, and how they join up
  ['The Kite', [[50, 3], [70, 18], [50, 36], [30, 18], [54, 41], [47, 45], [54, 49], [48, 53], [56, 56], [64, 58]], '0-1-2-3-0,2-4-5-6-7-8-9'],
  ['The Fox', [[18, 8], [34, 20], [50, 22], [66, 20], [82, 8], [80, 32], [50, 54], [20, 32], [38, 34], [62, 34]], '0-1-2-3-4-5-6-7-0,8-6-9'],
  ['The Teacup', [[20, 16], [70, 16], [66, 42], [54, 52], [36, 52], [24, 42], [84, 22], [82, 34], [40, 6], [52, 4]], '0-1-2-3-4-5-0,1-6-7-2,8-9'],
  ['The Whale', [[6, 34], [18, 20], [40, 14], [62, 20], [76, 32], [88, 22], [96, 12], [92, 30], [70, 46], [30, 48]], '0-1-2-3-4-5-6-7-8-9-0'],
  ['The Rocket', [[50, 3], [62, 18], [62, 38], [76, 52], [58, 48], [50, 57], [42, 48], [24, 52], [38, 38], [38, 18]], '0-1-2-3-4-5-6-7-8-9-0,2-8'],
  ['The Owl', [[30, 6], [50, 14], [70, 6], [74, 30], [62, 52], [38, 52], [26, 30], [40, 24], [60, 24], [50, 34]], '0-1-2-3-4-5-6-0,7-9-8'],
  ['The Key', [[14, 30], [22, 18], [34, 18], [42, 30], [34, 42], [22, 42], [66, 30], [88, 30], [88, 42], [66, 42]], '0-1-2-3-4-5-0,3-6-7-8,6-9'],
  ['The Swan', [[8, 30], [20, 16], [30, 20], [32, 36], [50, 28], [72, 20], [92, 14], [80, 38], [58, 50], [38, 48]], '0-1-2-3-4-5-6-7-8-9-3'],
  ['The Mountain', [[4, 54], [24, 24], [34, 34], [52, 6], [66, 28], [76, 20], [96, 54], [44, 20], [60, 20], [78, 6]], '0-1-2-3-4-5-6-0,7-8'],
  ['The Lighthouse', [[42, 56], [46, 24], [42, 20], [50, 6], [58, 20], [54, 24], [58, 56], [84, 10], [86, 28], [16, 14]], '0-1-2-3-4-5-6-0,4-7,4-8,2-9'],
  ['The Cat', [[30, 8], [38, 18], [52, 18], [60, 8], [62, 28], [46, 36], [66, 54], [28, 54], [28, 28], [84, 40]], '0-1-2-3-4-5-8-0,8-7-6-4,6-9'],
  ['The Crown', [[10, 45], [8, 18], [24, 30], [35, 10], [50, 28], [65, 10], [76, 30], [92, 18], [90, 45], [50, 50]], '0-1-2-3-4-5-6-7-8-9-0'],
];
const logMin = list => (list || []).reduce((a, l) => a + Math.max(0, toMin(l.end) - toMin(l.start)), 0);
const skyMin = () => (state.skyKept || 0) + logMin(state.log) + (state.archive || []).reduce((a, t) => a + logMin(t.log), 0);
const starCount = () => Math.floor(skyMin() / 30);
// before study time is deleted along with its item: the stars it lit stay
const keepStars = ids => { state.skyKept = (state.skyKept || 0) + logMin(state.log.filter(l => ids.has(l.taskId))); };
function skySvg(w, h, big) {
  const n = starCount(), done = Math.floor(n / 10), lit = n % 10, [name, pts, joins] = SKY[done % SKY.length];
  const k = Math.min(w * (big ? 0.5 : 0.84) / 100, h * (big ? 0.42 : 0.84) / 60), ox = (w - 100 * k) / 2, oy = big ? h * 0.07 : (h - 60 * k) / 2, P = pts.map(([x, y]) => [ox + x * k, oy + y * k]);
  let s = '';
  for (let i = 0; i < Math.min(done * 10, big ? 260 : 90); i++) s += `<circle cx="${((i * 137.51 + 29) % w).toFixed(1)}" cy="${((i * 89.17 + i * i * 0.37 + 11) % h).toFixed(1)}" r="${(0.7 + i * 7 % 5 * 0.22) * (big ? 1.5 : 1)}" class="old" style="opacity:${(0.25 + i * 3 % 5 * 0.11).toFixed(2)}"/>`;
  for (const chain of joins.split(',')) { const c = chain.split('-').map(Number); for (let i = 1; i < c.length; i++) s += `<line x1="${P[c[i - 1]][0]}" y1="${P[c[i - 1]][1]}" x2="${P[c[i]][0]}" y2="${P[c[i]][1]}" class="${c[i - 1] < lit && c[i] < lit ? 'on' : ''}"/>`; }
  P.forEach(([x, y], i) => { s += `<circle cx="${x}" cy="${y}" r="${(i < lit ? 2.6 : 1.5) * (big ? 1.7 : 1)}" class="${i < lit ? 'lit' : 'dim'}${i === lit - 1 ? ' newest' : ''}"/>`; });
  return { svg: `<svg class="skysvg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${s}</svg>`, n, done, lit, name };
}
function renderSky() {
  const k = skySvg(280, 130);
  $('#sky').innerHTML = `<div class="card-h"><h3>Your sky</h3><span class="muted sm">${k.n} star${k.n === 1 ? '' : 's'}</span></div>${k.svg}
    <div class="skycap" title="30 minutes of study lights one star">${k.lit ? `<b>${k.name}</b> · ${10 - k.lit} more star${k.lit === 9 ? '' : 's'}` : k.done ? `✨ <b>${SKY[(k.done - 1) % SKY.length][0]}</b> is complete. Next: ${k.name}` : 'Study 30 minutes to light your first star'}</div>`;
}

/* =========================================================
   Hello and goodbye: a full-screen greeting the first time you open Studyscape each day,
   and a quiet "you're free" when the last block of the day is done.
   ========================================================= */
let sceneOn = null, sceneTimer = 0, lastAct = performance.now();
for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, () => { lastAct = performance.now(); }, true);
const busyScreen = () => !!sceneOn || !!focus || miniOn || !$('#modal').classList.contains('hidden');
function showScene(kind, body, secs) {
  let el = $('#scene');
  if (!el) { el = document.createElement('div'); el.id = 'scene'; document.body.appendChild(el); }
  hidePop(); sceneOn = kind;
  el.className = 'show ' + kind; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', kind === 'hello' ? 'Good day' : 'Day finished');
  el.innerHTML = `${skySvg(1200, 700, true).svg}<div class="sc-in">${body}</div>`;
  clearTimeout(sceneTimer); if (secs) sceneTimer = setTimeout(endScene, secs * 1000);
  $('.primary', el)?.focus();
}
function endScene() {
  if (!sceneOn) return;
  sceneOn = null; clearTimeout(sceneTimer);
  const el = $('#scene'); el.classList.add('leaving');
  setTimeout(() => { if (!sceneOn) { el.className = ''; el.innerHTML = ''; } }, 450);
}
function helloLines() {
  const key = todayStr(), now = nowAbs(), ses = plan.sessions.filter(s => s.date === key && s.abs - s.start + s.end > now), out = [];
  const yday = ymd(addDays(new Date(), -1));
  if (lifeBlocks(yday).some(b => b.kind === 'off')) out.push('Yesterday was a rough one. Today is a fresh start, and nothing piled up.');
  if (state.blocked.includes(key)) out.push('It\'s your day off. Rest up.');
  else if (ses.length) out.push(`${ses.length} study block${ses.length > 1 ? 's' : ''} today, done by ${fmt(Math.max(...ses.map(s => s.end)))}.`);
  else out.push(new Date().getHours() < 18 ? 'No study planned today. Enjoy it.' : 'Nothing left to study tonight.');
  const n = state.tasks.filter(t => isDeadline(t) && !t.done && dueAbs(t) > now).sort((a, b) => dueAbs(a) - dueAbs(b))[0];
  if (n) { const d = dayNum(n.due) - dayNum(key); out.push(`${n.title} ${isTest(n.type) ? 'is' : 'is due'} ${d === 0 ? 'today' : d === 1 ? 'tomorrow' : d < 7 ? DOW_LONG[parse(n.due).getDay()] : 'on ' + prettyDate(n.due)}.`); }
  return out;
}
function hello() {
  const h = new Date().getHours(), name = (state.settings.userName || '').trim(), key = todayStr();
  state.helloDay = key; save();
  // the greeting already says what the morning digest would
  remState.fired['g|' + key] = nowAbs(); saveRem(); $$('.remcard.digest').forEach(c => c.remove());
  const study = plan.sessions.some(s => s.date === key && s.abs - s.start + s.end > nowAbs()), sunday = new Date().getDay() === 0 && logMin(weekLogs(addDays(startOfWeek(new Date()), -7)));
  showScene('hello', `<p class="sc-date">${DOW_LONG[new Date().getDay()]}, ${MON_LONG[new Date().getMonth()]} ${new Date().getDate()}</p>
    <h1>Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}${name ? `, ${esc(name)}` : ''}</h1>
    ${helloLines().map(l => `<p>${esc(l)}</p>`).join('')}
    <div class="sc-act"><button class="primary" data-act="sceneEnd">${h < 12 ? 'Start my day' : 'Let\'s go'}</button>${sunday ? '<button class="ghost" data-act="helloRecap">✨ See how last week went</button>' : ''}</div>
    ${canMarkLast() ? '<button class="link" data-act="lastNight">🌙 Last night was rough</button>' : ''} ${study ? '<button class="link" data-act="helloRough">Not today? Make it a rough day</button>' : ''}`);
}
function maybeHello() {
  if (state.settings.hello && !state.demo && !loadIssue && (state.tasks.length || state.courses.length) && state.helloDay !== todayStr() && new Date().getHours() >= 4 && document.hasFocus() && !busyScreen()) hello();
}
window.addEventListener('focus', () => setTimeout(maybeHello, 150));
setInterval(() => { if (performance.now() - lastAct > 10 * 60_000) maybeHello(); }, 30_000);   // left open overnight

// "you're free": only right after you finish something, and only once a day
let doneToday = null, finishing = false;
function watchFinish() {
  const key = todayStr(), n = state.log.filter(l => l.date === key).length, was = doneToday;
  doneToday = { key, n };
  if (was && was.key === key && n > was.n) finishing = true;
  if (was && n < was.n) finishing = false;
  if (!finishing || !state.settings.goodbye || state.finishDay === key) return;
  const more = plan.sessions.some(s => s.date === key && s.abs - s.start + s.end > nowAbs()), asks = pendingCheckins().some(p => p.date === key);
  if (more || (currentMode().kind === 'off' && !state.roughUndo?.kept?.length)) { finishing = false; return; }
  if (asks || busyScreen() || replanOpen()) return;   // wait until the screen is clear
  finishing = false; state.finishDay = key; save();
  setTimeout(() => { if (!busyScreen()) goodbye(); }, 1100);
}
function goodbye() {
  const m = logMin(state.log.filter(l => l.date === todayStr())), stars = Math.floor(skyMin() / 30) - Math.floor((skyMin() - m) / 30);
  showScene('goodbye', `<h1>That's it for today.</h1><p class="sc-free">You're free.</p>
    <p>${dur(m)} studied${stars ? `, ${stars} new star${stars > 1 ? 's' : ''} in your sky` : ''}.</p>`, 8);
}
document.addEventListener('click', e => { if (sceneOn === 'goodbye' && e.target.closest('#scene')) endScene(); });

/* ---------- week recap ---------- */
const weekLogs = ws => { const a = ymd(ws), b = ymd(addDays(ws, 6)); return state.log.filter(l => l.date >= a && l.date <= b); };
function recapModal(wsKey) {
  const ws = wsKey ? parse(wsKey) : startOfWeek(addDays(new Date(), new Date().getDay() === 0 ? -1 : 0)), wk = ymd(ws), end = ymd(addDays(ws, 6)), now = end >= todayStr();
  const logs = weekLogs(ws), m = logMin(logs), days = [...Array(7)].map((_, i) => { const k = ymd(addDays(ws, i)); return { k, m: logMin(logs.filter(l => l.date === k)) }; });
  const best = days.reduce((a, d) => d.m > a.m ? d : a), top = Math.max(60, best.m), by = {};
  for (const l of logs) { const c = task(l.taskId)?.courseId || ''; by[c] = (by[c] || 0) + toMin(l.end) - toMin(l.start); }
  const fin = state.tasks.filter(t => t.done && !t.autoDone && t.doneAt >= wk && t.doneAt <= end), sat = state.tasks.filter(t => isTest(t.type) && t.due >= wk && t.due <= end && dueAbs(t) <= nowAbs());
  const goals = goalTargets().flatMap(g => goalLines(wk, g.id).map(l => goalDone(wk, g.id, l))), gd = goals.filter(Boolean).length;
  const list = [...fin.map(t => t.title), ...sat.map(t => `sat ${t.title}`)];
  openModal(`<div class="recap"><div class="rc-nav"><button class="icon" data-act="recapGo" data-wk="${ymd(addDays(ws, -7))}" title="Week before">‹</button><span>${MON[ws.getMonth()]} ${ws.getDate()} – ${MON[parse(end).getMonth()]} ${parse(end).getDate()}</span><button class="icon" data-act="recapGo" data-wk="${ymd(addDays(ws, 7))}" title="Week after" ${now ? 'disabled' : ''}>›</button></div>
    <div class="rc-big"><b>${m ? dur(m) : 'A quiet week'}</b><span>${m ? `studied ${now ? 'so far' : 'this week'}` : 'No study logged. Those happen, and they\'re allowed.'}</span></div>
    ${m ? `<div class="rc-bars">${days.map(d => `<div class="${d === best ? 'best' : ''}"><i style="height:${Math.round(d.m / top * 100)}%"></i><span>${DOW[parse(d.k).getDay()][0]}</span></div>`).join('')}</div>
    <div class="rc-tiles"><div><b>${DOW_LONG[parse(best.k).getDay()]}</b><span>best day, ${dur(best.m)}</span></div>
      <div><b>⭐ ${Math.floor(m / 30)}</b><span>star${Math.floor(m / 30) === 1 ? '' : 's'} lit</span></div>
      <div><b>${goals.length ? `${gd}/${goals.length}` : '–'}</b><span>goals</span></div></div>
    <div class="rc-courses">${Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, x]) => `<span style="--c:${course(id).color}">${courseName(course(id))} <b>${dur(x)}</b></span>`).join('')}</div>` : ''}
    ${list.length ? `<p class="rc-fin">🎉 Finished: ${esc(list.slice(0, 6).join(', '))}${list.length > 6 ? ` and ${list.length - 6} more` : ''}</p>` : ''}</div>
    <div class="actions"><span class="grow"></span><button class="primary" data-act="close">Done</button></div>`);
}

/* =========================================================
   Mini window (desktop app): the whole window shrinks to a small timer that stays on top of everything.
   ========================================================= */
let miniOn = false;
async function setMini(on) {
  if (!desktop || on === miniOn) return;
  try { await tauriInvoke('set_mini', { on }); } catch (e) { return toast(`Couldn't change the window: ${e?.message || e}`); }
  miniOn = on; document.body.classList.toggle('mini', on);
  hidePop(); if (on) $('#modal').classList.add('hidden');
  render(); drawMini();
}
function drawMini() {
  let el = $('#mini');
  if (!miniOn) { if (el) el.innerHTML = ''; return; }
  if (!el) { el = document.createElement('div'); el.id = 'mini'; document.body.appendChild(el); }
  const now = new Date(), ask = pendingCheckins().filter(p => !state.ciLater?.includes(p.id))[0], abs = nowAbs(), s = plan.sessions.find(x => x.abs - x.start + x.end > abs), t = ask ? task(ask.taskId) : s && task(s.taskId), live = !ask && s && s.abs <= abs;
  let big = '🌙', small = 'Nothing planned', w = 0;
  if (ask) { big = 'Done?'; small = 'Block ended. How did it go?'; w = 100; }
  else if (live) {
    const end = parse(s.date), st = parse(s.date); end.setMinutes(s.end); st.setMinutes(s.start);
    const sec = Math.max(0, Math.ceil((end - now) / 1000)), h = Math.floor(sec / 3600);
    big = `${h ? h + ':' + pad(Math.floor(sec % 3600 / 60)) : Math.floor(sec / 60)}:${pad(sec % 60)}`; small = `until ${fmt(s.end)}`; w = clamp((now - st) / (end - st) * 100, 0, 100);
  } else if (currentMode().kind === 'off') small = 'Resting tonight';
  else if (s) { big = countdown(s.abs - abs).replace(/^in /, ''); small = `until your next block, ${dayName(s.date) === 'today' ? '' : dayName(s.date) + ' '}${fmt(s.start)}`; }
  const key = [ask?.id, s?.id, live, currentMode().kind].join();
  if (el.dataset.key !== key || !el.innerHTML) {
    el.dataset.key = key; el.style.setProperty('--c', t ? course(t.courseId).color : 'var(--accent)');
    el.innerHTML = `<div class="mn-top"><b>${t ? `${course(t.courseId).icon || ''} ${esc(t.title)}` : 'Studyscape'}</b>
        ${live ? `<button data-act="miniDone" title="Mark this block done">✓</button>` : ''}<button data-act="miniOff" title="Back to the full window">⤢</button></div>
      <div class="mn-mid"><span class="mn-big"></span><span class="mn-small"></span>${ask ? '<button class="primary sm" data-act="miniOff">Check in</button>' : ''}</div><div class="mn-bar"><i></i></div><div class="mn-grip" title="Drag to resize" aria-hidden="true"></div>`;
  }
  $('.mn-big', el).textContent = big; $('.mn-small', el).textContent = small; $('.mn-bar i', el).style.width = w + '%';
}
setInterval(() => { if (miniOn) drawMini(); }, 1000);
// Grab it anywhere except its buttons to move it (to any screen); pull the corner, or any edge, to resize it.
// The drag only starts once the mouse has moved: Windows can get stuck after a plain click and ignore every drag after it.
let miniGrab = null;
document.addEventListener('mousedown', e => {
  miniGrab = null;
  if (!miniOn || e.button !== 0 || !e.target.closest('#mini') || e.target.closest('button')) return;
  e.preventDefault();
  miniGrab = { x: e.screenX, y: e.screenY, size: !!e.target.closest('.mn-grip') };
});
document.addEventListener('mousemove', e => {
  if (!miniGrab) return;
  if (!(e.buttons & 1)) { miniGrab = null; return; }
  if (Math.hypot(e.screenX - miniGrab.x, e.screenY - miniGrab.y) < 4) return;
  const { size } = miniGrab; miniGrab = null;
  tauriInvoke('drag_mini', { resize: size }).catch(err => console.error(err));
});
document.addEventListener('mouseup', () => { miniGrab = null; });

Object.assign(actions, {
  undo: () => stepBack(), redo: () => stepForward(),
  sceneEnd: () => endScene(),
  helloRough: () => { endScene(); roughDay(); },
  helloRecap: () => { endScene(); recapModal(); },
  recap: () => recapModal(),
  recapGo: el => recapModal(el.dataset.wk),
  helloTest: () => { closeModal(); hello(); },
  miniOn: () => setMini(true), miniOff: () => setMini(false),
  miniDone: el => { if (focus) { setMini(false); return actions.focusDone(); } const s = plan.sessions.find(x => x.abs <= nowAbs() && x.abs - x.start + x.end > nowAbs()); if (s) actions.doneS({ dataset: { id: s.id }, getBoundingClientRect: () => el.getBoundingClientRect() }); drawMini(); },
  iconPick: el => { ui.iconFor = ui.iconFor === el.dataset.cid ? null : el.dataset.cid; coursesModal(); },
  iconSet: el => { const c = state.courses.find(x => x.id === el.dataset.cid); if (el.dataset.icon) c.icon = el.dataset.icon; else delete c.icon; ui.iconFor = null; save(); coursesModal(); },
});

/* ---------- go ---------- */
render();
releaseHeld();
checkReminders();
startDesktop();
setTimeout(maybeHello, 400);
syncBadge();
if (sync.gistId) setTimeout(() => pushSync(), 3000);   // catch up on open (e.g. after a restart)
setInterval(() => { if ($('#pop').classList.contains('hidden') && $('#modal').classList.contains('hidden') && !drag) render(); }, 60_000);
setInterval(checkReminders, 20_000);
