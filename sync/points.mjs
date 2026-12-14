const rewards = [400, 200, 100, 50];

export function answerPoints(attempt, question, attempts) {
  const choice = attempt.answers[question.id];
  if (choice == null) return 0;
  if (choice !== question.pdf_correct_option) return 1;
  let prior = 0;
  const seen = new Set([attempt.id]);
  while (attempt.retry && attempt.parentId && prior < rewards.length - 1) {
    const parent = attempts[attempt.parentId];
    if (!parent || seen.has(parent.id)) break;
    seen.add(parent.id);
    if (parent.answers[question.id] != null) prior++;
    attempt = parent;
  }
  return rewards[prior];
}

export function questionPoints(questions, attempts) {
  const byId = new Map(questions.map(question => [question.id, question]));
  const points = new Map(questions.map(question => [question.id, 0]));
  for (const attempt of Object.values(attempts)) {
    for (const key of Object.keys(attempt.answers)) {
      const question = byId.get(Number(key));
      if (question) points.set(question.id, points.get(question.id) + answerPoints(attempt, question, attempts));
    }
  }
  return points;
}

export function lowestFirst(pool, attempts, count, random = Math.random) {
  const points = questionPoints(pool, attempts);
  const ids = [...points.keys()];
  for (let end = ids.length - 1; end > 0; end--) {
    const index = Math.floor(random() * (end + 1));
    [ids[end], ids[index]] = [ids[index], ids[end]];
  }
  ids.sort((left, right) => points.get(left) - points.get(right));
  return count ? ids.slice(0, count) : ids;
}
