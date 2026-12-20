// Gemini API helpers. Environment-agnostic: works in the browser and in Node 18+ (used by eval/evaluate.mjs).

export const TASK_TYPES = ["assignment", "exam", "quiz", "project", "reading", "lab", "other"];

const ENDPOINT = (model) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

const taskSchema = {
  type: "OBJECT",
  properties: {
    tasks: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING" },
          course: { type: "STRING" },
          dueDate: { type: "STRING", description: "YYYY-MM-DD, or empty string if no explicit date" },
          type: { type: "STRING", enum: TASK_TYPES },
          estimatedHours: { type: "NUMBER" },
          priority: { type: "STRING", enum: ["high", "medium", "low"] },
          notes: { type: "STRING" },
        },
        required: ["title", "dueDate", "type", "estimatedHours", "priority"],
      },
    },
  },
  required: ["tasks"],
};

const planSchema = {
  type: "OBJECT",
  properties: {
    summary: { type: "STRING" },
    sessions: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          date: { type: "STRING", description: "YYYY-MM-DD" },
          startTime: { type: "STRING", description: "HH:MM 24h" },
          endTime: { type: "STRING", description: "HH:MM 24h" },
          taskId: { type: "STRING" },
          focus: { type: "STRING", description: "What to do in this session" },
        },
        required: ["date", "startTime", "endTime", "taskId", "focus"],
      },
    },
  },
  required: ["summary", "sessions"],
};

async function generate({ apiKey, model, parts, schema, temperature = 0.2 }) {
  const res = await fetch(ENDPOINT(model), {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: schema,
        temperature,
      },
    }),
  });
  if (!res.ok) throw new Error(`Gemini API ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const text = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
  if (!text) throw new Error("Gemini returned an empty response");
  return JSON.parse(text);
}

/**
 * Extract deadlines and tasks from a syllabus / assignment description.
 * content: { text } or { inlineData: { mimeType, data(base64) } }
 */
export async function extractTasks({ apiKey, model, content, today, defaultCourse = "" }) {
  const instruction = `You are an academic assistant. Read the course document and extract every task a student must do.
Today's date is ${today}.
Rules:
- Include assignments, exams, quizzes, projects, labs and graded readings.
- dueDate must be an explicit date from the document in YYYY-MM-DD format. If the year is missing, use the nearest future date relative to today. If no date is stated, return an empty string. Never invent dates.
- type must be one of: ${TASK_TYPES.join(", ")}.
- estimatedHours: realistic study/work hours needed (exams: preparation hours).
- priority: high for exams and heavily weighted work (>=20% of grade) or near deadlines, otherwise medium/low.
- course: course name or code if present${defaultCourse ? `, otherwise "${defaultCourse}"` : ""}.
- notes: weight, format or requirements in one short sentence.
Return JSON only.`;
  const parts = [{ text: instruction }];
  if (content.text) parts.push({ text: `DOCUMENT:\n${content.text.slice(0, 60000)}` });
  if (content.inlineData) parts.push({ inlineData: content.inlineData });
  const out = await generate({ apiKey, model, parts, schema: taskSchema });
  return (out.tasks ?? []).map(normalizeTask);
}

function normalizeTask(t) {
  const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(t.dueDate ?? "") ? t.dueDate : "";
  return {
    title: String(t.title ?? "").trim(),
    course: String(t.course ?? "").trim(),
    dueDate,
    type: TASK_TYPES.includes(t.type) ? t.type : "other",
    estimatedHours: Math.max(0.5, Number(t.estimatedHours) || 2),
    priority: ["high", "medium", "low"].includes(t.priority) ? t.priority : "medium",
    notes: String(t.notes ?? "").trim(),
  };
}

/**
 * Generate a personalised study plan.
 * tasks: [{id,title,course,dueDate,type,estimatedHours,priority}]
 * availability: { mon:2, tue:3, ... } hours per weekday
 */
export async function generatePlan({ apiKey, model, tasks, startDate, weeks, availability, preferredStart }) {
  const prompt = `You are a study planner for a university student.
Create a study schedule starting ${startDate} covering ${weeks} week(s).
Available study hours per weekday: ${JSON.stringify(availability)}. Sessions should start around ${preferredStart} on each day (sessions may be earlier/later if needed but stay inside the day's total hours).
Tasks (use taskId exactly as given): ${JSON.stringify(tasks)}
Rules:
- Never schedule more hours on a day than the student's availability. Days with 0 hours get no sessions.
- Every session must finish BEFORE the task's dueDate (sessions on the due date are not allowed for that task).
- Prioritise by nearest deadline first, then priority (high > medium > low). Spread large tasks across several days instead of one long block.
- Each session is 45-120 minutes, with focus text describing the concrete action (e.g. "Read chapters 3-4 and summarise").
- Total scheduled time per task should approximate estimatedHours (as far as the window allows).
- summary: 2 sentences explaining the plan.
Return JSON only.`;
  const out = await generate({ apiKey, model, parts: [{ text: prompt }], schema: planSchema, temperature: 0.3 });
  return validatePlan(out, tasks, startDate);
}

/** Drop invalid sessions (unknown task, bad time, after due date). Exported for testing. */
export function validatePlan(plan, tasks, startDate) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const timeOk = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  const sessions = (plan.sessions ?? []).filter((s) => {
    const t = byId.get(s.taskId);
    if (!t) return false;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date) || s.date < startDate) return false;
    if (!timeOk(s.startTime) || !timeOk(s.endTime) || s.endTime <= s.startTime) return false;
    if (t.dueDate && s.date >= t.dueDate) return false;
    return true;
  });
  sessions.sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
  return { summary: plan.summary ?? "", sessions };
}
