// Usage: GEMINI_API_KEY=... node eval/evaluate.mjs [dataset.json]
// Measures deadline-extraction accuracy (target 90%) and task-classification accuracy (target 85%).
import { readFile } from "node:fs/promises";
import { extractTasks } from "../js/gemini.js";
import { score, aggregate } from "./metrics.mjs";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) { console.error("Set GEMINI_API_KEY"); process.exit(1); }
const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const path = process.argv[2] || new URL("./dataset.json", import.meta.url);
const dataset = JSON.parse(await readFile(path, "utf8"));

const results = [];
for (const item of dataset) {
  const predicted = await extractTasks({ apiKey, model, content: { text: item.text }, today: item.today });
  const s = score(item.expected, predicted);
  results.push(s);
  console.log(`${item.name}: deadlines ${s.deadlineHits}/${s.total}, types ${s.typeHits}/${s.total}, extra ${s.extra}`);
}
const agg = aggregate(results);
const pct = (x) => (x * 100).toFixed(1) + "%";
console.log("\n=== RESULTS ===");
console.log(`Deadline extraction accuracy : ${pct(agg.deadlineAccuracy)} (target 90%) ${agg.deadlineAccuracy >= 0.9 ? "PASS" : "FAIL"}`);
console.log(`Task classification accuracy : ${pct(agg.classificationAccuracy)} (target 85%) ${agg.classificationAccuracy >= 0.85 ? "PASS" : "FAIL"}`);
console.log(`Unmatched extra predictions  : ${agg.extraPredictions}`);
