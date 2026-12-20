// Google Calendar integration using Google Identity Services (OAuth token flow).
// Events are only created after the user confirms the list in the UI.

const SCOPE = "https://www.googleapis.com/auth/calendar.events";
const API = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

export function requestAccessToken(clientId) {
  return new Promise((resolve, reject) => {
    if (!window.google?.accounts?.oauth2) return reject(new Error("Google Identity Services failed to load"));
    const client = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (resp) => (resp.error ? reject(new Error(resp.error)) : resolve(resp.access_token)),
      error_callback: (err) => reject(new Error(err.type || "OAuth popup closed")),
    });
    client.requestAccessToken({ prompt: "consent" });
  });
}

function nextDay(isoDate) {
  const d = new Date(isoDate + "T00:00:00");
  d.setDate(d.getDate() + 1);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Convert plan sessions (+ optional deadlines) to Google Calendar event resources. */
export function buildEvents({ sessions, tasks, includeDeadlines }) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const events = sessions.map((s) => {
    const t = byId.get(s.taskId);
    return {
      summary: `📚 Study: ${t?.title ?? "Task"}`,
      description: `${s.focus}\n\nCourse: ${t?.course ?? "-"}\nPlanned by UniPlan AI`,
      start: { dateTime: `${s.date}T${s.startTime}:00`, timeZone: tz },
      end: { dateTime: `${s.date}T${s.endTime}:00`, timeZone: tz },
      reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 15 }] },
    };
  });
  if (includeDeadlines) {
    for (const t of tasks) {
      if (!t.dueDate || t.done) continue;
      events.push({
        summary: `⏰ DEADLINE: ${t.title}`,
        description: `${t.course} · ${t.type}\n${t.notes ?? ""}`,
        start: { date: t.dueDate },
        end: { date: nextDay(t.dueDate) },
        colorId: "11",
      });
    }
  }
  return events;
}

export async function createEvents(events, token, onProgress = () => {}) {
  let created = 0;
  const failed = [];
  for (const ev of events) {
    const res = await fetch(API, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(ev),
    });
    if (res.ok) created++;
    else failed.push({ summary: ev.summary, status: res.status });
    onProgress(created + failed.length, events.length);
  }
  return { created, failed };
}
