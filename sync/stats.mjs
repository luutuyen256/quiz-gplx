const own = (value, key) => value !== null && typeof value === 'object' && Object.hasOwn(value, key);

const toQuestionMap = (questions) => new Map(
  (Array.isArray(questions) ? questions : [])
    .filter((question) => question && Number.isInteger(Number(question.id)))
    .map((question) => [Number(question.id), question]),
);

const safeAttempts = (doc) => {
  const attempts = doc && typeof doc === 'object' && doc.attempts && typeof doc.attempts === 'object'
    ? doc.attempts
    : {};
  return Object.keys(attempts)
    .filter((id) => own(attempts, id) && attempts[id] && typeof attempts[id] === 'object')
    .map((id, order) => ({ id, attempt: attempts[id], order }));
};

const parseDate = (value) => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
};

const attemptTime = (attempt) => parseDate(attempt?.updatedAt) ?? parseDate(attempt?.startedAt);

const answerEntries = (attempt) => {
  const answers = attempt && typeof attempt.answers === 'object' && attempt.answers ? attempt.answers : {};
  return Object.keys(answers)
    .filter((qid) => own(answers, qid) && Number.isInteger(Number(qid)) && Number.isFinite(Number(answers[qid])))
    .map((qid) => [Number(qid), Number(answers[qid])]);
};

const isRetry = (attempt) => attempt?.retry === true;

export function filterAttempts(doc, filter = 'all') {
  return safeAttempts(doc)
    .filter(({ attempt }) => filter !== 'retry' || isRetry(attempt))
    .filter(({ attempt }) => filter !== 'original' || !isRetry(attempt))
    .map(({ id, attempt }) => ({ id, ...attempt }));
}

export function scoreAttempt(attempt, questions) {
  const questionMap = toQuestionMap(questions);
  const order = Array.isArray(attempt?.order)
    ? attempt.order.map(Number).filter((id) => questionMap.has(id))
    : [...questionMap.keys()];
  const uniqueOrder = [...new Set(order)];
  const entries = answerEntries(attempt);
  const answers = new Map(entries);
  let answered = 0;
  let correct = 0;
  let wrong = 0;
  for (const id of uniqueOrder) {
    if (!answers.has(id)) continue;
    answered += 1;
    const question = questionMap.get(id);
    if (Number(answers.get(id)) === Number(question?.site_correct_option ?? question?.pdf_correct_option)) correct += 1;
    else wrong += 1;
  }
  const total = uniqueOrder.length;
  const blank = Math.max(0, total - answered);
  return {
    total,
    answered,
    correct,
    wrong,
    blank,
    answerAccuracy: answered ? correct / answered : null,
    examScore: total ? correct / total : null,
  };
}

const sortRecords = (records) => records.slice().sort((a, b) => {
  const at = attemptTime(a.attempt);
  const bt = attemptTime(b.attempt);
  if (at === null && bt === null) return a.order - b.order;
  if (at === null) return 1;
  if (bt === null) return -1;
  return bt - at || b.order - a.order;
});

const questionOutcomes = (records, questionMap) => {
  const answeredIds = new Set();
  const wrongEverIds = new Set();
  const latest = new Map();
  const ambiguous = new Set();
  for (const record of records) {
    const answers = new Map(answerEntries(record.attempt));
    const time = attemptTime(record.attempt);
    for (const [qid, answer] of answers) {
      const question = questionMap.get(qid);
      if (!question) continue;
      const correct = Number(answer) === Number(question.site_correct_option ?? question.pdf_correct_option);
      answeredIds.add(qid);
      if (!correct) wrongEverIds.add(qid);
      const previous = latest.get(qid);
      if (!previous) {
        latest.set(qid, { qid, answer, correct, attemptId: record.id, attempt: record.attempt, time, ambiguous: false });
      } else if (time === null && previous.time === null) {
        ambiguous.add(qid);
      } else if (time !== null && (previous.time === null || time > previous.time)) {
        latest.set(qid, { qid, answer, correct, attemptId: record.id, attempt: record.attempt, time, ambiguous: false });
        ambiguous.delete(qid);
      }
    }
  }
  for (const qid of ambiguous) {
    const item = latest.get(qid);
    if (item) item.ambiguous = true;
  }
  const latestWrongIds = new Set([...latest.values()].filter((item) => item.correct === false && !item.ambiguous).map((item) => item.qid));
  return { answeredIds, wrongEverIds, latestWrongIds, latest };
};

const chapterBreakdown = (records, questionMap) => {
  const byChapter = new Map();
  for (const record of records) {
    for (const [qid, answer] of answerEntries(record.attempt)) {
      const question = questionMap.get(qid);
      if (!question) continue;
      const key = String(question.chapter ?? 'Khác');
      const item = byChapter.get(key) || { chapter: key, answered: 0, correct: 0, wrong: 0, accuracy: null };
      item.answered += 1;
      if (Number(answer) === Number(question.site_correct_option ?? question.pdf_correct_option)) item.correct += 1;
      else item.wrong += 1;
      item.accuracy = item.correct / item.answered;
      byChapter.set(key, item);
    }
  }
  return [...byChapter.values()].sort((a, b) => a.chapter.localeCompare(b.chapter, 'vi'));
};

const dayKey = (attempt) => {
  const value = attempt?.updatedAt || attempt?.startedAt;
  const time = parseDate(value);
  if (time === null) return null;
  return new Date(time).toISOString().slice(0, 10);
};

const dayBreakdown = (records) => {
  const byDay = new Map();
  for (const record of records) {
    const day = dayKey(record.attempt);
    if (!day) continue;
    const item = byDay.get(day) || { day, attempts: 0, submitted: 0, inProgress: 0, answered: 0 };
    item.attempts += 1;
    item.submitted += record.attempt.submitted === true ? 1 : 0;
    item.inProgress += record.attempt.submitted === true ? 0 : 1;
    item.answered += answerEntries(record.attempt).length;
    byDay.set(day, item);
  }
  return [...byDay.values()].sort((a, b) => b.day.localeCompare(a.day));
};

const deviceBreakdown = (records) => {
  const byDevice = new Map();
  for (const record of records) {
    const device = String(record.attempt.device || 'Thiết bị chưa đặt tên');
    const item = byDevice.get(device) || { device, attempts: 0, submitted: 0, inProgress: 0, answered: 0 };
    item.attempts += 1;
    item.submitted += record.attempt.submitted === true ? 1 : 0;
    item.inProgress += record.attempt.submitted === true ? 0 : 1;
    item.answered += answerEntries(record.attempt).length;
    byDevice.set(device, item);
  }
  return [...byDevice.values()].sort((a, b) => b.attempts - a.attempts || a.device.localeCompare(b.device, 'vi'));
};

export function buildStats(doc, questions, options = {}) {
  const questionMap = toQuestionMap(questions);
  const includeRetries = options.includeRetries !== false;
  const allRecords = safeAttempts(doc);
  const records = allRecords.filter(({ attempt }) => includeRetries || !isRetry(attempt));
  const outcomes = questionOutcomes(sortRecords(records), questionMap);
  const criticalIds = new Set([...questionMap.values()].filter((question) => question.critical === true).map((question) => Number(question.id)));
  const submitted = records.filter(({ attempt }) => attempt.submitted === true);
  const inProgress = records.filter(({ attempt }) => attempt.submitted !== true);
  const scoreRows = submitted.map(({ id, attempt }) => ({ id, attempt, score: scoreAttempt(attempt, questions) }));
  const allScoreRows = records.map(({ id, attempt }) => ({ id, attempt, score: scoreAttempt(attempt, questions) }));
  const totals = allScoreRows.reduce((sum, row) => {
    sum.total += row.score.total;
    sum.answered += row.score.answered;
    sum.correct += row.score.correct;
    sum.wrong += row.score.wrong;
    return sum;
  }, { total: 0, answered: 0, correct: 0, wrong: 0, blank: 0 });
  const submittedTotals = scoreRows.reduce((sum, row) => {
    sum.total += row.score.total;
    sum.blank += row.score.blank;
    return sum;
  }, { total: 0, blank: 0 });
  const uniqueAnswered = outcomes.answeredIds.size;
  const uniqueWrongEver = outcomes.wrongEverIds.size;
  const uniqueWrongLatest = outcomes.latestWrongIds.size;
  const unseen = [...questionMap.keys()].filter((id) => !outcomes.answeredIds.has(id));
  const critical = [...criticalIds].filter((id) => outcomes.latestWrongIds.has(id));
  return {
    filter: includeRetries ? 'all' : 'original',
    questionCount: questionMap.size,
    attemptCount: records.length,
    submittedCount: submitted.length,
    inProgressCount: inProgress.length,
    retryCount: records.filter(({ attempt }) => isRetry(attempt)).length,
    answered: totals.answered,
    uniqueAnswered,
    uniqueUnseen: unseen.length,
    correct: totals.correct,
    wrong: totals.wrong,
    blank: submittedTotals.blank,
    accuracy: totals.answered ? totals.correct / totals.answered : null,
    examScore: submittedTotals.total ? scoreRows.reduce((sum, row) => sum + row.score.correct, 0) / submittedTotals.total : null,
    wrongEver: uniqueWrongEver,
    wrongLatest: uniqueWrongLatest,
    unseen,
    critical,
    criticalWrong: critical.length,
    chapter: chapterBreakdown(records, questionMap),
    chapters: chapterBreakdown(records, questionMap),
    day: dayBreakdown(records),
    days: dayBreakdown(records),
    device: deviceBreakdown(records),
    devices: deviceBreakdown(records),
    scores: scoreRows,
    latest: [...outcomes.latest.values()],
  };
}

export const calculateStats = buildStats;
export const summarizeDoc = buildStats;
export const computeStats = buildStats;
export const getMetrics = buildStats;

export function getResumeAttempts(doc) {
  return sortRecords(safeAttempts(doc).filter(({ attempt }) => attempt.submitted !== true))
    .map(({ id, attempt }) => ({ id, ...attempt }));
}

export function getStudyIds(doc, questions, mode = 'wrong', options = {}) {
  const stats = buildStats(doc, questions, options);
  if (mode === 'unseen') return stats.unseen;
  if (mode === 'critical') return stats.critical;
  if (mode === 'wrong-ever' || mode === 'ever-wrong') {
    const map = toQuestionMap(questions);
    const records = safeAttempts(doc).filter(({ attempt }) => options.includeRetries === false ? !isRetry(attempt) : true);
    return [...questionOutcomes(sortRecords(records), map).wrongEverIds].sort((a, b) => a - b);
  }
  return stats.latest.filter((item) => item.correct === false && !item.ambiguous).map((item) => item.qid).sort((a, b) => a - b);
}

export function formatPercent(value, fallback = '—') {
  return Number.isFinite(value) ? `${Math.round(value * 100)}%` : fallback;
}

export function formatDate(value, fallback = 'Chưa rõ ngày') {
  const time = parseDate(value);
  if (time === null) return fallback;
  return new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium' }).format(new Date(time));
}

export { parseDate, attemptTime };
