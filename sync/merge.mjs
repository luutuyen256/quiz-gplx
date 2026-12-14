const MAX_ATTEMPTS = 5000;
const MAX_SETS = 1000;
const MAX_RECEIPTS = 10000;
const MAX_ORDER = 600;
const MAX_ANSWERS = 600;
const MAX_ID = 160;
const MAX_DEVICE = 200;
const MAX_DOC_BYTES = 8 * 1024 * 1024;
const SAFE_ID = /^[A-Za-z0-9_-]{1,160}$/;
const UNSAFE_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const ATTEMPT_KEYS = new Set([
  "id", "mode", "order", "answers", "idx", "submitted", "retry", "parentId",
  "device", "updatedAt", "startedAt",
]);
const SET_KEYS = new Set(["id", "order", "label"]);
const DOC_KEYS = new Set(["attempts", "marks", "sets", "receipts"]);

const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isSafeKey = (key) => typeof key === "string" && !UNSAFE_KEYS.has(key) && SAFE_ID.test(key);
const ownKeys = (value) => Object.keys(value);
const clone = (value) => JSON.parse(JSON.stringify(value));

function fail(path, message) {
  throw new TypeError(`${path}: ${message}`);
}

function assertRecord(value, path) {
  if (!isRecord(value)) fail(path, "phải là object");
  for (const key of ownKeys(value)) {
    if (UNSAFE_KEYS.has(key)) fail(`${path}.${key}`, "khóa không an toàn");
  }
}

function assertOnlyKeys(value, allowed, path) {
  for (const key of ownKeys(value)) {
    if (!allowed.has(key)) fail(`${path}.${key}`, "trường không được hỗ trợ");
  }
}

function assertSafeMap(value, path, maxEntries) {
  assertRecord(value, path);
  const keys = ownKeys(value);
  if (keys.length > maxEntries) fail(path, "quá nhiều phần tử");
  for (const key of keys) {
    if (!isSafeKey(key)) fail(`${path}.${key}`, "ID không hợp lệ");
  }
  return keys;
}

function questionIndex(questions) {
  if (questions === undefined) return null;
  if (!Array.isArray(questions)) fail("questions", "phải là array");
  if (questions.length > 600) fail("questions", "quá nhiều câu hỏi");
  const index = new Map();
  for (const question of questions) {
    assertRecord(question, "questions[]");
    if (!Number.isInteger(question.id) || question.id < 1 || question.id > 600) {
      fail("questions[].id", "ID câu hỏi phải là số nguyên 1..600");
    }
    if (index.has(question.id)) fail("questions", "ID câu hỏi bị lặp");
    if (!Array.isArray(question.options) || question.options.length === 0 || question.options.length > 100) {
      fail(`questions[${question.id}].options`, "danh sách lựa chọn không hợp lệ");
    }
    const options = new Set();
    for (const option of question.options) {
      assertRecord(option, `questions[${question.id}].options[]`);
      if (!Number.isInteger(option.id) || option.id < 1 || option.id > 100) {
        fail(`questions[${question.id}].options[].id`, "ID lựa chọn không hợp lệ");
      }
      if (options.has(option.id)) fail(`questions[${question.id}].options`, "ID lựa chọn bị lặp");
      options.add(option.id);
    }
    index.set(question.id, options);
  }
  return index;
}

function questionIdFromKey(key, path) {
  if (!/^([1-9]|[1-9][0-9]{1,2})$/.test(key)) fail(path, "khóa câu hỏi không hợp lệ");
  const id = Number(key);
  if (id < 1 || id > 600) fail(path, "ID câu hỏi phải trong 1..600");
  return id;
}

function assertQuestionId(id, path, questions) {
  if (!Number.isInteger(id) || id < 1 || id > 600) fail(path, "ID câu hỏi phải là số nguyên 1..600");
  if (questions && !questions.has(id)) fail(path, "câu hỏi không có trong ngân hàng");
}

function assertDate(value, path) {
  if (value === null) return;
  if (typeof value !== "string" || value.length > 80 || Number.isNaN(Date.parse(value))) {
    fail(path, "phải là ISO date hoặc null");
  }
}

function validateAttempt(attempt, path, questions) {
  assertRecord(attempt, path);
  assertOnlyKeys(attempt, ATTEMPT_KEYS, path);
  for (const key of ATTEMPT_KEYS) {
    if (!has(attempt, key)) fail(path, `thiếu trường ${key}`);
  }
  if (typeof attempt.id !== "string" || !SAFE_ID.test(attempt.id)) fail(`${path}.id`, "ID không hợp lệ");
  if (!new Set(["full", "visual", "custom"]).has(attempt.mode)) fail(`${path}.mode`, "mode không hợp lệ");
  if (!Array.isArray(attempt.order) || attempt.order.length > MAX_ORDER) {
    fail(`${path}.order`, "thứ tự câu hỏi không hợp lệ");
  }
  const orderIds = new Set();
  for (const id of attempt.order) {
    assertQuestionId(id, `${path}.order[]`, questions);
    if (orderIds.has(id)) fail(`${path}.order`, "không được lặp câu hỏi");
    orderIds.add(id);
  }
  assertRecord(attempt.answers, `${path}.answers`);
  const answerKeys = assertSafeMap(attempt.answers, `${path}.answers`, MAX_ANSWERS);
  for (const key of answerKeys) {
    const questionId = questionIdFromKey(key, `${path}.answers.${key}`);
    assertQuestionId(questionId, `${path}.answers.${key}`, questions);
    if (!Number.isInteger(attempt.answers[key]) || attempt.answers[key] < 1 || attempt.answers[key] > 100) {
      fail(`${path}.answers.${key}`, "lựa chọn phải là số nguyên 1..100");
    }
    const allowed = questions?.get(questionId);
    if (allowed && !allowed.has(attempt.answers[key])) fail(`${path}.answers.${key}`, "lựa chọn không có trong câu hỏi");
  }
  if (!Number.isInteger(attempt.idx) || attempt.idx < 0 || attempt.idx > attempt.order.length) {
    fail(`${path}.idx`, "vị trí không hợp lệ");
  }
  for (const field of ["submitted", "retry"]) {
    if (typeof attempt[field] !== "boolean") fail(`${path}.${field}`, "phải là boolean");
  }
  if (attempt.parentId !== null && (typeof attempt.parentId !== "string" || !SAFE_ID.test(attempt.parentId))) {
    fail(`${path}.parentId`, "ID bài cha không hợp lệ");
  }
  if (typeof attempt.device !== "string" || attempt.device.length > MAX_DEVICE) fail(`${path}.device`, "thiết bị không hợp lệ");
  assertDate(attempt.updatedAt, `${path}.updatedAt`);
  assertDate(attempt.startedAt, `${path}.startedAt`);
}

function validateMarks(marks, questions) {
  assertRecord(marks, "doc.marks");
  assertOnlyKeys(marks, new Set(["selected", "learned"]), "doc.marks");
  for (const kind of ["selected", "learned"]) {
    if (!has(marks, kind)) fail("doc.marks", `thiếu ${kind}`);
    const keys = assertSafeMap(marks[kind], `doc.marks.${kind}`, 600);
    for (const key of keys) {
      const id = questionIdFromKey(key, `doc.marks.${kind}.${key}`);
      assertQuestionId(id, `doc.marks.${kind}.${key}`, questions);
      if (typeof marks[kind][key] !== "boolean") fail(`doc.marks.${kind}.${key}`, "phải là boolean");
    }
  }
}

function validateSets(sets, questions) {
  const keys = assertSafeMap(sets, "doc.sets", MAX_SETS);
  for (const key of keys) {
    const set = sets[key];
    validateSet(set, `doc.sets.${key}`, questions);
    if (set.id !== key) fail(`doc.sets.${key}.id`, "phải trùng khóa");
  }
}

function validateSet(set, path, questions) {
  assertRecord(set, path);
  assertOnlyKeys(set, SET_KEYS, path);
  if (typeof set.id !== "string" || !SAFE_ID.test(set.id)) fail(`${path}.id`, "ID đề không hợp lệ");
  if (!Array.isArray(set.order) || set.order.length > MAX_ORDER) fail(`${path}.order`, "thứ tự đề không hợp lệ");
  const seen = new Set();
  for (const id of set.order) {
    assertQuestionId(id, `${path}.order[]`, questions);
    if (seen.has(id)) fail(`${path}.order`, "không được lặp câu hỏi");
    seen.add(id);
  }
  if (typeof set.label !== "string" || set.label.length > 300) fail(`${path}.label`, "nhãn không hợp lệ");
}

function validateReceipts(receipts) {
  const keys = assertSafeMap(receipts, "doc.receipts", MAX_RECEIPTS);
  for (const key of keys) if (receipts[key] !== true) fail(`doc.receipts.${key}`, "biên nhận phải là true");
}

export function emptyDoc() {
  return {
    attempts: {},
    marks: { selected: {}, learned: {} },
    sets: {},
    receipts: {},
  };
}

export function validateDoc(doc, questions) {
  assertRecord(doc, "doc");
  assertOnlyKeys(doc, DOC_KEYS, "doc");
  for (const key of DOC_KEYS) if (!has(doc, key)) fail("doc", `thiếu trường ${key}`);
  const index = questionIndex(questions);
  const attemptKeys = assertSafeMap(doc.attempts, "doc.attempts", MAX_ATTEMPTS);
  for (const key of attemptKeys) {
    validateAttempt(doc.attempts[key], `doc.attempts.${key}`, index);
    if (doc.attempts[key].id !== key) fail(`doc.attempts.${key}.id`, "phải trùng khóa");
  }
  validateMarks(doc.marks, index);
  validateSets(doc.sets, index);
  validateReceipts(doc.receipts);
  let bytes;
  try { bytes = JSON.stringify(doc).length; } catch { fail("doc", "không thể mã hóa"); }
  if (bytes > MAX_DOC_BYTES) fail("doc", "tài liệu quá lớn");
  return doc;
}

function equal(a, b) {
  if (a === undefined || b === undefined) return a === b;
  return stableStringify(a) === stableStringify(b);
}

function stableStringify(value) {
  if (value === undefined) return "undefined";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
}

function pickThreeWay(base, local, remote) {
  if (equal(local, remote)) return { value: local, changed: false };
  if (equal(local, base)) return { value: remote, changed: false };
  if (equal(remote, base)) return { value: local, changed: false };
  return { conflict: true };
}

function mergedMapKeys(...maps) {
  const keys = new Set();
  for (const map of maps) for (const key of Object.keys(map || {})) keys.add(key);
  return [...keys].sort();
}

function mergeMarks(base, local, remote) {
  const result = {};
  for (const key of mergedMapKeys(base, local, remote)) {
    const b = has(base, key) ? base[key] : undefined;
    const l = has(local, key) ? local[key] : undefined;
    const r = has(remote, key) ? remote[key] : undefined;
    let value;
    if (equal(l, r)) value = l;
    else if (equal(l, b)) value = r;
    else if (equal(r, b)) value = l;
    else if (l === false || r === false) value = false;
    else value = l === true || r === true ? true : undefined;
    if (value !== undefined) result[key] = value;
  }
  return result;
}

function timestampMax(a, b) {
  if (a === null) return b;
  if (b === null) return a;
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

function timestampMin(a, b) {
  if (a === null) return b;
  if (b === null) return a;
  return Date.parse(a) <= Date.parse(b) ? a : b;
}

function attemptSubstantiveChanged(base, attempt) {
  if (!base || !attempt) return true;
  return !equal(base.answers, attempt.answers)
    || !equal(base.order, attempt.order)
    || base.idx !== attempt.idx
    || base.mode !== attempt.mode
    || base.retry !== attempt.retry
    || base.parentId !== attempt.parentId;
}

function forkId(id, used) {
  const base = `${id}-local`;
  let candidate = base.slice(0, MAX_ID);
  let n = 2;
  while (used.has(candidate) || !SAFE_ID.test(candidate)) {
    const suffix = `-${n++}`;
    candidate = `${base.slice(0, MAX_ID - suffix.length)}${suffix}`;
  }
  return candidate;
}

function makeConflict(id, title, detail, kind, key, local, remote) {
  return { conflict: { id, title, detail }, kind, key, local, remote };
}

function mergeAttempt(base, local, remote, key) {
  const answerConflicts = [];
  const answers = {};
  for (const questionKey of mergedMapKeys(base?.answers || {}, local.answers, remote.answers)) {
    const b = has(base?.answers || {}, questionKey) ? base.answers[questionKey] : undefined;
    const l = has(local.answers, questionKey) ? local.answers[questionKey] : undefined;
    const r = has(remote.answers, questionKey) ? remote.answers[questionKey] : undefined;
    const picked = pickThreeWay(b, l, r);
    if (picked.conflict) answerConflicts.push(questionKey);
    else if (picked.value !== undefined) answers[questionKey] = picked.value;
  }

  const fieldConflicts = [];
  for (const field of ["mode", "order", "retry", "parentId"]) {
    const picked = pickThreeWay(base?.[field], local[field], remote[field]);
    if (picked.conflict) fieldConflicts.push(field);
  }

  const localChanged = attemptSubstantiveChanged(base, local);
  const remoteChanged = attemptSubstantiveChanged(base, remote);
  const remoteSubmitted = remote.submitted === true;
  const submittedConflict = (
    (remoteSubmitted && localChanged) || (local.submitted === true && remoteChanged)
  ) && !equal(local, remote);
  const submitted = submittedConflict
    ? remote.submitted
    : pickThreeWay(base?.submitted, local.submitted, remote.submitted);
  if (submitted.conflict && !fieldConflicts.includes("submitted")) fieldConflicts.push("submitted");

  if (answerConflicts.length || fieldConflicts.length || submittedConflict) {
    const parts = [];
    if (answerConflicts.length) parts.push(`câu ${answerConflicts.join(", ")}`);
    if (fieldConflicts.length) parts.push(`trường ${fieldConflicts.join(", ")}`);
    if (submittedConflict) parts.push("một bản đã nộp nhưng bản kia còn thay đổi");
    return makeConflict(
      `attempt:${key}`,
      `Bài làm ${key}`,
      `Có khác biệt cần chọn: ${parts.join("; ")}.`,
      "attempt",
      key,
      local,
      remote,
    );
  }

  const firstUnanswered = local.order.findIndex(id => !has(answers, id));
  const fallbackIdx = firstUnanswered === -1 ? Math.max(local.idx, remote.idx) : firstUnanswered;
  const result = {
    id: key,
    mode: pickThreeWay(base?.mode, local.mode, remote.mode).value,
    order: clone(pickThreeWay(base?.order, local.order, remote.order).value),
    answers,
    idx: pickThreeWay(base?.idx, local.idx, remote.idx).value ?? fallbackIdx,
    submitted: submitted.value,
    retry: pickThreeWay(base?.retry, local.retry, remote.retry).value,
    parentId: pickThreeWay(base?.parentId, local.parentId, remote.parentId).value,
    device: [local.device, remote.device].sort().at(-1),
    updatedAt: timestampMax(local.updatedAt, remote.updatedAt),
    startedAt: timestampMin(local.startedAt, remote.startedAt),
  };
  return { value: result };
}

function mergeAttempts(base, local, remote, decisions, conflicts, result) {
  const keys = mergedMapKeys(base, local, remote);
  for (const key of keys) {
    const b = has(base, key) ? base[key] : undefined;
    const l = has(local, key) ? local[key] : undefined;
    const r = has(remote, key) ? remote[key] : undefined;
    if (l === undefined && r === undefined) continue;
    if (l === undefined || r === undefined) {
      result[key] = clone(l ?? r);
      continue;
    }
    if (equal(l, r)) {
      result[key] = clone(l);
      continue;
    }
    if (b !== undefined && equal(l, b)) {
      result[key] = clone(r);
      continue;
    }
    if (b !== undefined && equal(r, b)) {
      result[key] = clone(l);
      continue;
    }
    const merged = mergeAttempt(b, l, r, key);
    if (!merged.conflict) {
      result[key] = merged.value;
      continue;
    }
    const { conflict } = merged;
    const decision = decisions?.[conflict.id];
    if (!decision) {
      conflicts.push({ id: conflict.id, title: conflict.title, detail: conflict.detail });
      result[key] = clone(r);
    } else if (decision === "remote") {
      result[key] = clone(r);
    } else if (decision === "local") {
      if (r.submitted === true) {
        result[key] = clone(r);
        const id = forkId(key, new Set([...Object.keys(result), ...Object.keys(local), ...Object.keys(remote)]));
        result[id] = { ...clone(l), id };
      } else {
        result[key] = clone(l);
      }
    } else if (decision === "both") {
      result[key] = clone(r);
      const id = forkId(key, new Set([...Object.keys(result), ...Object.keys(local), ...Object.keys(remote)]));
      result[id] = { ...clone(l), id };
    } else {
      throw new TypeError(`decisions.${conflict.id}: phải là local, remote hoặc both`);
    }
  }
}

function mergeSets(base, local, remote, decisions, conflicts, result) {
  for (const key of mergedMapKeys(base, local, remote)) {
    const b = has(base, key) ? base[key] : undefined;
    const l = has(local, key) ? local[key] : undefined;
    const r = has(remote, key) ? remote[key] : undefined;
    if (l === undefined || r === undefined) {
      result[key] = clone(l ?? r);
      continue;
    }
    const picked = pickThreeWay(b, l, r);
    if (!picked.conflict) {
      result[key] = clone(picked.value);
      continue;
    }
    const id = `set:${key}`;
    const conflict = { id, title: `Đề tùy chỉnh ${key}`, detail: "Thứ tự hoặc nhãn đề khác nhau ở hai bản." };
    const decision = decisions?.[id];
    if (!decision) {
      conflicts.push(conflict);
      result[key] = clone(r);
    } else if (decision === "remote") {
      result[key] = clone(r);
    } else if (decision === "local") {
      result[key] = clone(l);
    } else if (decision === "both") {
      result[key] = clone(r);
      const id2 = forkId(key, new Set([...Object.keys(result), ...Object.keys(local), ...Object.keys(remote)]));
      result[id2] = { ...clone(l), id: id2 };
    } else {
      throw new TypeError(`decisions.${id}: phải là local, remote hoặc both`);
    }
  }
}

function mergeInternal(base, local, remote, decisions) {
  const conflicts = [];
  const doc = emptyDoc();
  mergeAttempts(base.attempts, local.attempts, remote.attempts, decisions, conflicts, doc.attempts);
  doc.marks.selected = mergeMarks(base.marks.selected, local.marks.selected, remote.marks.selected);
  doc.marks.learned = mergeMarks(base.marks.learned, local.marks.learned, remote.marks.learned);
  mergeSets(base.sets, local.sets, remote.sets, decisions, conflicts, doc.sets);
  for (const key of mergedMapKeys(base.receipts, local.receipts, remote.receipts)) doc.receipts[key] = true;
  return { doc, conflicts };
}

function validateForMerge(doc, questions) {
  validateDoc(doc, questions);
  return doc;
}

export function merge(base, local, remote, questions) {
  validateForMerge(base, questions);
  validateForMerge(local, questions);
  validateForMerge(remote, questions);
  const result = mergeInternal(clone(base), clone(local), clone(remote));
  validateDoc(result.doc, questions);
  return result;
}

export function resolve(base, local, remote, decisions = {}, questions) {
  validateForMerge(base, questions);
  validateForMerge(local, questions);
  validateForMerge(remote, questions);
  if (!isRecord(decisions)) throw new TypeError("decisions: phải là object");
  const result = mergeInternal(clone(base), clone(local), clone(remote), decisions);
  validateDoc(result.doc, questions);
  return result;
}
