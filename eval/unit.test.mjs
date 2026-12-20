// Offline unit tests: node eval/unit.test.mjs
import assert from "node:assert/strict";
import { validatePlan } from "../js/gemini.js";
import { score, aggregate } from "./metrics.mjs";
import { buildEvents } from "../js/calendar.js";

// --- validatePlan drops bad sessions
const tasks = [{ id: "a", title: "HW", course: "M", dueDate: "2026-09-20" }];
const out = validatePlan({
  summary: "s",
  sessions: [
    { date: "2026-09-10", startTime: "18:00", endTime: "19:30", taskId: "a", focus: "ok" },
    { date: "2026-09-20", startTime: "18:00", endTime: "19:00", taskId: "a", focus: "on due date" },
    { date: "2026-09-05", startTime: "18:00", endTime: "19:00", taskId: "a", focus: "before start" },
    { date: "2026-09-11", startTime: "19:00", endTime: "18:00", taskId: "a", focus: "bad times" },
    { date: "2026-09-12", startTime: "18:00", endTime: "19:00", taskId: "zzz", focus: "unknown task" },
  ],
}, tasks, "2026-09-08");
assert.equal(out.sessions.length, 1);
assert.equal(out.sessions[0].focus, "ok");

// --- scoring
const exp = [{ dueDate: "2026-10-01", type: "exam" }, { dueDate: "2026-10-05", type: "quiz" }];
const pred = [{ dueDate: "2026-10-01", type: "exam" }, { dueDate: "2026-10-05", type: "assignment" }, { dueDate: "2026-11-01", type: "other" }];
const s = score(exp, pred);
assert.deepEqual([s.deadlineHits, s.typeHits, s.extra], [2, 1, 1]);
const agg = aggregate([s]);
assert.equal(agg.deadlineAccuracy, 1);
assert.equal(agg.classificationAccuracy, 0.5);

// --- calendar event building
const ev = buildEvents({
  sessions: [{ date: "2026-09-10", startTime: "18:00", endTime: "19:00", taskId: "a", focus: "x" }],
  tasks: [{ ...tasks[0], type: "assignment", notes: "" }],
  includeDeadlines: true,
});
assert.equal(ev.length, 2);
assert.equal(ev[1].end.date, "2026-09-21");

console.log("All tests passed");
