import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword,
  signInWithEmailAndPassword, signOut, updateProfile,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, addDoc, getDocs, deleteDoc, doc, setDoc, getDoc, updateDoc, writeBatch,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { firebaseConfig, GEMINI_API_KEY, GEMINI_MODEL, GOOGLE_CLIENT_ID } from "./firebase-config.js";
import { extractTasks, generatePlan } from "./gemini.js";
import { readFileForAI } from "./files.js";
import { requestAccessToken, buildEvents, createEvents } from "./calendar.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const DAYS = [["mon", "Mon", 2], ["tue", "Tue", 2], ["wed", "Wed", 2], ["thu", "Thu", 2], ["fri", "Fri", 2], ["sat", "Sat", 3], ["sun", "Sun", 1]];

let user = null;
let tasks = [];
let plan = null;
let registerMode = false;

/* ---------- helpers ---------- */
function toast(msg, kind = "") {
  const t = $("toast");
  t.textContent = msg; t.className = `toast ${kind}`; t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), 3500);
}
const col = (name) => collection(db, "users", user.uid, name);
const configured = () => !GEMINI_API_KEY.startsWith("YOUR_") && !firebaseConfig.apiKey.startsWith("YOUR_");

/* ---------- auth ---------- */
function setAuthMode(reg) {
  registerMode = reg;
  $("nameRow").hidden = !reg;
  $("authSubmit").textContent = reg ? "Create account" : "Log in";
  $("authSwitchText").textContent = reg ? "Already registered?" : "No account yet?";
  $("authSwitch").textContent = reg ? "Log in" : "Register";
  $("passInput").autocomplete = reg ? "new-password" : "current-password";
  $("authError").hidden = true;
}
$("authSwitch").addEventListener("click", (e) => { e.preventDefault(); setAuthMode(!registerMode); });

$("authForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("emailInput").value.trim();
  const pass = $("passInput").value;
  $("authError").hidden = true;
  try {
    if (registerMode) {
      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      const name = $("nameInput").value.trim();
      if (name) await updateProfile(cred.user, { displayName: name });
    } else {
      await signInWithEmailAndPassword(auth, email, pass);
    }
  } catch (err) {
    $("authError").textContent = friendlyAuthError(err);
    $("authError").hidden = false;
  }
});

function friendlyAuthError(err) {
  const map = {
    "auth/invalid-credential": "Wrong email or password.",
    "auth/email-already-in-use": "This email is already registered.",
    "auth/weak-password": "Password must be at least 6 characters.",
    "auth/invalid-email": "Invalid email address.",
  };
  return map[err.code] ?? err.message;
}

$("logoutBtn").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, async (u) => {
  user = u;
  $("authView").hidden = !!u;
  $("appView").hidden = !u;
  if (!u) { tasks = []; plan = null; return; }
  $("userName").textContent = u.displayName || u.email;
  await loadAll();
});

/* ---------- tabs ---------- */
document.querySelectorAll(".tab").forEach((b) =>
  b.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === b));
    document.querySelectorAll(".tabpane").forEach((p) => (p.hidden = p.id !== b.dataset.tab));
  })
);

/* ---------- data ---------- */
async function loadAll() {
  const snap = await getDocs(col("tasks"));
  tasks = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const p = await getDoc(doc(db, "users", user.uid, "plans", "current"));
  plan = p.exists() ? p.data() : null;
  renderTasks();
  renderPlan();
}

/* ---------- tasks ---------- */
function renderTasks() {
  const sorted = [...tasks].sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999"));
  $("taskEmpty").hidden = tasks.length > 0;
  $("taskBody").innerHTML = sorted.map((t) => `
    <tr class="${t.done ? "done" : ""}" data-id="${t.id}">
      <td><input type="checkbox" data-act="done" ${t.done ? "checked" : ""} /></td>
      <td><strong>${esc(t.title)}</strong><br><span class="muted">${esc(t.notes)}</span></td>
      <td>${esc(t.course)}</td>
      <td><span class="badge">${esc(t.type)}</span></td>
      <td><input type="date" data-act="due" value="${esc(t.dueDate)}" /></td>
      <td><input type="number" min="0.5" step="0.5" data-act="hours" value="${t.estimatedHours}" /></td>
      <td><span class="badge ${esc(t.priority)}">${esc(t.priority)}</span></td>
      <td><button class="icon-btn" data-act="del" title="Delete">🗑️</button></td>
    </tr>`).join("");
  const done = tasks.filter((t) => t.done).length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  $("progressBar").style.backgroundSize = `${pct}% 100%`;
  $("progressText").textContent = tasks.length ? `${done}/${tasks.length} done (${pct}%)` : "";
}

$("taskBody").addEventListener("change", async (e) => {
  const tr = e.target.closest("tr"); if (!tr) return;
  const t = tasks.find((x) => x.id === tr.dataset.id);
  const act = e.target.dataset.act;
  if (act === "due") {
    // Typing a year digit by digit fires "change" with years like 0002 or 0202: ignore those.
    const year = Number(e.target.value.slice(0, 4));
    if (e.target.value && (year < 2000 || year > 2100)) return;
  }
  const patch = act === "done" ? { done: e.target.checked }
    : act === "due" ? { dueDate: e.target.value }
    : act === "hours" ? { estimatedHours: Math.max(0.5, Number(e.target.value) || 1) } : null;
  if (!patch) return;
  Object.assign(t, patch);
  await updateDoc(doc(db, "users", user.uid, "tasks", t.id), patch);
  // Re-render only for the checkbox: re-rendering while a date is being typed resets the field.
  if (act === "done") renderTasks();
});
$("taskBody").addEventListener("click", async (e) => {
  if (e.target.dataset.act !== "del") return;
  const id = e.target.closest("tr").dataset.id;
  await deleteDoc(doc(db, "users", user.uid, "tasks", id));
  tasks = tasks.filter((t) => t.id !== id);
  renderTasks();
});

$("extractBtn").addEventListener("click", async () => {
  const files = [...$("fileInput").files];
  if (!files.length) return toast("Choose at least one file first.", "error");
  if (!configured()) return toast("Add your keys to js/firebase-config.js first.", "error");
  const btn = $("extractBtn"); btn.disabled = true;
  const today = iso(new Date());
  let added = 0;
  try {
    for (const [i, f] of files.entries()) {
      $("extractStatus").textContent = `Analysing ${f.name} (${i + 1}/${files.length})…`;
      const content = await readFileForAI(f);
      const found = await extractTasks({
        apiKey: GEMINI_API_KEY, model: GEMINI_MODEL, content, today,
        defaultCourse: $("courseInput").value.trim(),
      });
      for (const t of found) {
        if (!t.title) continue;
        const dup = tasks.some((x) => x.title.toLowerCase() === t.title.toLowerCase() && x.dueDate === t.dueDate);
        if (dup) continue;
        const data = { ...t, done: false, source: f.name };
        const ref = await addDoc(col("tasks"), data);
        tasks.push({ id: ref.id, ...data });
        added++;
      }
    }
    $("extractStatus").textContent = `Done: ${added} new task(s) found.`;
    toast(`${added} task(s) added`, "ok");
    $("fileInput").value = "";
    renderTasks();
  } catch (err) {
    console.error(err);
    $("extractStatus").textContent = "";
    toast(err.message.slice(0, 140), "error");
  } finally { btn.disabled = false; }
});

/* ---------- plan ---------- */
$("availability").innerHTML = DAYS.map(([k, label, h]) =>
  `<label>${label}<input type="number" id="av_${k}" min="0" max="12" step="0.5" value="${h}" style="width:70px" /></label>`).join("");
$("startDate").value = iso(new Date());

$("planBtn").addEventListener("click", async () => {
  const open = tasks.filter((t) => !t.done);
  if (!open.length) return toast("No open tasks. Add or un-check some tasks first.", "error");
  if (!configured()) return toast("Add your keys to js/firebase-config.js first.", "error");
  const btn = $("planBtn"); btn.disabled = true;
  $("planStatus").textContent = "AI is building your plan…";
  try {
    const availability = Object.fromEntries(DAYS.map(([k]) => [k, Number($(`av_${k}`).value) || 0]));
    const slim = open.map(({ id, title, course, dueDate, type, estimatedHours, priority }) =>
      ({ id, title, course, dueDate, type, estimatedHours, priority }));
    const startDate = $("startDate").value || iso(new Date());
    const result = await generatePlan({
      apiKey: GEMINI_API_KEY, model: GEMINI_MODEL, tasks: slim, startDate,
      weeks: Number($("weeksInput").value) || 1, availability, preferredStart: $("startTime").value || "18:00",
    });
    plan = { ...result, startDate, createdAt: new Date().toISOString() };
    await setDoc(doc(db, "users", user.uid, "plans", "current"), plan);
    renderPlan();
    $("planStatus").textContent = `${result.sessions.length} study sessions scheduled.`;
  } catch (err) {
    console.error(err);
    $("planStatus").textContent = "";
    toast(err.message.slice(0, 140), "error");
  } finally { btn.disabled = false; }
});

function renderPlan() {
  $("planCard").hidden = !plan || !plan.sessions?.length;
  if ($("planCard").hidden) return;
  $("planSummary").textContent = plan.summary;
  const byDate = {};
  for (const s of plan.sessions) (byDate[s.date] ??= []).push(s);
  const title = (id) => tasks.find((t) => t.id === id)?.title ?? "(deleted task)";
  $("planGrid").innerHTML = Object.keys(byDate).sort().map((d) => {
    const label = new Date(d + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
    return `<div class="day"><h4>${esc(label)}</h4>${byDate[d].map((s) => `
      <div class="session"><div class="time">${esc(s.startTime)}–${esc(s.endTime)}</div>
      <strong>${esc(title(s.taskId))}</strong><div>${esc(s.focus)}</div></div>`).join("")}</div>`;
  }).join("");
}

/* ---------- calendar ---------- */
function previewEvents() {
  const events = buildEvents({ sessions: plan.sessions, tasks, includeDeadlines: $("includeDeadlines").checked });
  $("calList").innerHTML = events.map((e) =>
    `<li>${esc(e.summary)} — ${esc((e.start.dateTime ?? e.start.date).replace("T", " ").slice(0, 16))}</li>`).join("");
  return events;
}
$("includeDeadlines").addEventListener("change", previewEvents);

$("calendarBtn").addEventListener("click", () => {
  if (GOOGLE_CLIENT_ID.startsWith("YOUR_")) return toast("Set GOOGLE_CLIENT_ID in js/firebase-config.js", "error");
  previewEvents();
  $("calDialog").showModal();
});

$("calDialog").addEventListener("close", async () => {
  if ($("calDialog").returnValue !== "ok") return;
  const events = previewEvents();
  try {
    toast("Waiting for Google permission…");
    const token = await requestAccessToken(GOOGLE_CLIENT_ID);
    const res = await createEvents(events, token, (n, total) => toast(`Adding events… ${n}/${total}`));
    toast(res.failed.length ? `${res.created} added, ${res.failed.length} failed` : `${res.created} events added to Google Calendar ✔`,
      res.failed.length ? "error" : "ok");
  } catch (err) {
    toast(`Calendar error: ${err.message}`, "error");
  }
});

setAuthMode(false);
