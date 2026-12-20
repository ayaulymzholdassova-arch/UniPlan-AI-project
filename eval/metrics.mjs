// Pure scoring logic (no network) so it can be unit-tested.

/** Match each expected task to a predicted one by due date (+ type as tiebreak). */
export function score(expected, predicted) {
  const used = new Set();
  let deadlineHits = 0;
  let typeHits = 0;
  let matched = 0;
  for (const e of expected) {
    let idx = predicted.findIndex((p, i) => !used.has(i) && p.dueDate === e.dueDate && p.type === e.type);
    if (idx < 0) idx = predicted.findIndex((p, i) => !used.has(i) && p.dueDate === e.dueDate);
    if (idx < 0) continue;
    used.add(idx);
    matched++;
    deadlineHits++;
    if (predicted[idx].type === e.type) typeHits++;
  }
  return {
    total: expected.length,
    deadlineHits,
    typeHits,
    matched,
    extra: predicted.length - used.size, // hallucinated / unmatched predictions
  };
}

export function aggregate(results) {
  const sum = (k) => results.reduce((a, r) => a + r[k], 0);
  const total = sum("total");
  return {
    deadlineAccuracy: total ? sum("deadlineHits") / total : 0,
    classificationAccuracy: total ? sum("typeHits") / total : 0, // over all expected tasks
    extraPredictions: sum("extra"),
    total,
  };
}
