const LEGACY_KEYS = Object.freeze([
  "gplx-quiz-v1",
  "gplx-quiz-visual-v1",
  "gplx-selected-ids",
  "gplx-flashcards-v1",
  "gplx-custom-exam-v1",
]);

const UNSAFE_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const ATTEMPT_MODES = new Set(["full", "visual", "custom"]);

export { LEGACY_KEYS };

const has = (value, key) => Object.hasOwn(value, key);
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isSafeKey = (key) => typeof key === "string" && key.length > 0 && !UNSAFE_KEYS.has(key);
const ownObject = () => ({});

function text(value, fallback = "", max = 160) {
  if (typeof value !== "string") return fallback;
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  return clean.length <= max ? clean : clean.slice(0, max);
}

function assertBackup(backup) {
  if (!isObject(backup) || backup.version !== 1 || typeof backup.sourceId !== "string" || !isObject(backup.values)) {
    throw new TypeError("Bản sao dữ liệu cũ không hợp lệ.");
  }
  for (const key of LEGACY_KEYS) {
    if (!has(backup.values, key) && backup.values[key] !== null) {
      throw new TypeError("Bản sao dữ liệu cũ thiếu khóa lưu trữ.");
    }
  }
}

function rawValue(storage, key) {
  if (storage && typeof storage.getItem === "function") return storage.getItem(key);
  if (storage && isObject(storage)) return has(storage, key) ? storage[key] : null;
  throw new TypeError("Không đọc được bộ nhớ cục bộ.");
}

/** Capture only the five legacy keys; no other localStorage data is read. */
export function capture(storage, sourceId, label = "") {
  const source = text(sourceId);
  if (!source) throw new TypeError("Thiếu mã nguồn dữ liệu cũ.");
  const values = ownObject();
  for (const key of LEGACY_KEYS) {
    const value = rawValue(storage, key);
    values[key] = value === null || value === undefined ? null : String(value);
  }
  return { version: 1, sourceId: source, label: text(label), values };
}

function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.keys(value).filter(isSafeKey).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
}

// A small synchronous, deterministic content digest keeps this module browser-safe.
function digest(value) {
  const input = canonical(value);
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, "0");
}

function parseJson(raw, key, errors) {
  if (raw === null || raw === undefined || raw === "") return null;
  try {
    return JSON.parse(raw);
  } catch {
    errors.push(`${key}: JSON không hợp lệ.`);
    return null;
  }
}

function questionIndex(questions, errors) {
  const byId = new Map();
  if (!Array.isArray(questions)) {
    errors.push("Bộ câu hỏi không hợp lệ.");
    return byId;
  }
  for (const question of questions) {
    if (!isObject(question) || !Number.isInteger(question.id) || question.id < 1 || question.id > 600 || !Array.isArray(question.options)) continue;
    const options = new Set(question.options.filter((option) => isObject(option) && Number.isInteger(option.id)).map((option) => option.id));
    if (options.size) byId.set(question.id, options);
  }
  return byId;
}

function questionId(value, byId) {
  return Number.isInteger(value) && value >= 1 && value <= 600 && byId.has(value) ? value : null;
}

function normalizeOrder(raw, byId, key, errors) {
  if (!Array.isArray(raw)) {
    errors.push(`${key}: thiếu thứ tự câu hỏi.`);
    return null;
  }
  const order = [];
  const seen = new Set();
  for (const value of raw) {
    const id = questionId(value, byId);
    if (id === null || seen.has(id)) {
      errors.push(`${key}: bỏ qua câu hỏi không hợp lệ hoặc trùng.`);
      continue;
    }
    seen.add(id);
    order.push(id);
  }
  return order.length ? order : null;
}

function normalizeAnswers(raw, order, byId, key, errors) {
  const answers = ownObject();
  if (raw === undefined || raw === null) return answers;
  if (!isObject(raw)) {
    errors.push(`${key}: đáp án không hợp lệ.`);
    return answers;
  }
  const allowed = new Set(order);
  for (const answerKey of Object.keys(raw)) {
    if (!isSafeKey(answerKey)) {
      errors.push(`${key}: bỏ qua khóa không an toàn.`);
      continue;
    }
    const id = Number(answerKey);
    const option = raw[answerKey];
    if (!Number.isInteger(id) || String(id) !== answerKey || !allowed.has(id) || !Number.isInteger(option) || !byId.get(id)?.has(option)) {
      errors.push(`${key}: bỏ qua đáp án không hợp lệ.`);
      continue;
    }
    answers[answerKey] = option;
  }
  return answers;
}

function isoOrNull(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) return null;
  return value;
}

function normalizeAttempt(raw, mode, legacyKey, sourceId, label, byId, errors) {
  if (!isObject(raw)) {
    errors.push(`${legacyKey}: dữ liệu bài làm không hợp lệ.`);
    return null;
  }
  const order = normalizeOrder(raw.order, byId, legacyKey, errors);
  if (!order) return null;
  const answers = normalizeAnswers(raw.answers, order, byId, legacyKey, errors);
  const idx = Number.isInteger(raw.idx) && raw.idx >= 0 && raw.idx < order.length ? raw.idx : 0;
  if (raw.idx !== undefined && idx !== raw.idx) errors.push(`${legacyKey}: vị trí câu hiện tại không hợp lệ, đã đưa về câu đầu.`);
  const submitted = typeof raw.submitted === "boolean" ? raw.submitted : false;
  if (raw.submitted !== undefined && typeof raw.submitted !== "boolean") errors.push(`${legacyKey}: trạng thái nộp bài không hợp lệ.`);
  const retry = typeof raw.retry === "boolean" ? raw.retry : false;
  const parentId = raw.parentId === null || raw.parentId === undefined ? null : text(raw.parentId);
  const attempt = {
    id: "",
    mode,
    order,
    answers,
    idx,
    submitted,
    retry,
    parentId: parentId || null,
    device: text(label, "legacy"),
    updatedAt: isoOrNull(raw.updatedAt),
    startedAt: isoOrNull(raw.startedAt),
  };
  const lineage = digest({ sourceId, legacyKey, mode, order });
  attempt.id = `legacy-${lineage}`;
  return attempt;
}

function normalizeIds(raw, key, byId, errors) {
  if (!Array.isArray(raw)) {
    errors.push(`${key}: danh sách câu không hợp lệ.`);
    return null;
  }
  const ids = [];
  const seen = new Set();
  for (const value of raw) {
    const id = questionId(value, byId);
    if (id === null || seen.has(id)) {
      errors.push(`${key}: bỏ qua câu hỏi không hợp lệ hoặc trùng.`);
      continue;
    }
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

function normalizeLearned(raw, key, byId, errors) {
  if (!isObject(raw)) {
    errors.push(`${key}: trạng thái đã thuộc không hợp lệ.`);
    return null;
  }
  const ids = [];
  for (const idKey of Object.keys(raw)) {
    if (!isSafeKey(idKey)) {
      errors.push(`${key}: bỏ qua khóa không an toàn.`);
      continue;
    }
    const id = Number(idKey);
    if (String(id) !== idKey || questionId(id, byId) === null) {
      errors.push(`${key}: bỏ qua câu hỏi không hợp lệ.`);
      continue;
    }
    if (raw[idKey]) ids.push(id);
  }
  return ids;
}

function cloneAttempt(raw) {
  if (!isObject(raw) || !ATTEMPT_MODES.has(raw.mode) || typeof raw.id !== "string" || !raw.id || raw.id.length > 160) return null;
  const order = Array.isArray(raw.order) ? raw.order.filter((id) => Number.isInteger(id) && id >= 1 && id <= 600) : [];
  if (!order.length) return null;
  const answers = ownObject();
  if (isObject(raw.answers)) {
    for (const key of Object.keys(raw.answers)) {
      if (isSafeKey(key) && /^\d+$/.test(key) && Number.isInteger(raw.answers[key])) answers[key] = raw.answers[key];
    }
  }
  return {
    id: raw.id,
    mode: raw.mode,
    order: [...order],
    answers,
    idx: Number.isInteger(raw.idx) && raw.idx >= 0 ? raw.idx : 0,
    submitted: raw.submitted === true,
    retry: raw.retry === true,
    parentId: raw.parentId === null || raw.parentId === undefined ? null : text(raw.parentId, "", 160) || null,
    device: text(raw.device),
    updatedAt: isoOrNull(raw.updatedAt),
    startedAt: isoOrNull(raw.startedAt),
  };
}

function cloneDoc(doc) {
  const out = { attempts: ownObject(), marks: { selected: ownObject(), learned: ownObject() }, sets: ownObject(), receipts: ownObject() };
  if (!isObject(doc)) return out;
  if (isObject(doc.attempts)) {
    for (const key of Object.keys(doc.attempts)) {
      if (!isSafeKey(key)) continue;
      const attempt = cloneAttempt(doc.attempts[key]);
      if (attempt) out.attempts[key] = attempt;
    }
  }
  if (isObject(doc.marks)) {
    for (const type of ["selected", "learned"]) {
      if (!isObject(doc.marks[type])) continue;
      for (const key of Object.keys(doc.marks[type])) {
        if (/^\d+$/.test(key) && (doc.marks[type][key] === true || doc.marks[type][key] === false)) out.marks[type][key] = doc.marks[type][key];
      }
    }
  }
  if (isObject(doc.sets)) {
    for (const key of Object.keys(doc.sets)) {
      if (!isSafeKey(key) || !isObject(doc.sets[key]) || !Array.isArray(doc.sets[key].order)) continue;
      const order = doc.sets[key].order.filter((id) => Number.isInteger(id) && id >= 1 && id <= 600);
      if (!order.length) continue;
      out.sets[key] = { id: text(doc.sets[key].id, key, 160) || key, order: [...order], label: text(doc.sets[key].label, "Đề tùy chỉnh", 240) };
    }
  }
  if (isObject(doc.receipts)) {
    for (const key of Object.keys(doc.receipts)) if (isSafeKey(key) && doc.receipts[key] === true) out.receipts[key] = true;
  }
  return out;
}

function sameAttempt(a, b) {
  return canonical({ mode: a.mode, order: a.order, answers: a.answers, idx: a.idx, submitted: a.submitted, retry: a.retry, parentId: a.parentId })
    === canonical({ mode: b.mode, order: b.order, answers: b.answers, idx: b.idx, submitted: b.submitted, retry: b.retry, parentId: b.parentId });
}

function attemptEquivalent(doc, candidate) {
  return Object.values(doc.attempts).find((attempt) => sameAttempt(attempt, candidate)) || null;
}

function setEquivalent(doc, candidate) {
  return Object.values(doc.sets).find((set) => canonical(set.order) === canonical(candidate.order)) || null;
}

function change(key, title, detail, status, choices, candidate) {
  return { key, title, detail, status, choices, candidate };
}

const reviewChoices = Object.freeze([
  { value: "link", label: "Nối với dữ liệu đang có" },
  { value: "split", label: "Giữ thành mục riêng" },
  { value: "skip", label: "Bỏ qua lần này" },
]);

function sourceDigest(backup, legacyKey, content) {
  return digest({ sourceId: text(backup.sourceId), legacyKey, content });
}

function prepare(backup, doc, questions) {
  assertBackup(backup);
  const errors = [];
  const byId = questionIndex(questions, errors);
  const base = cloneDoc(doc);
  const changes = [];
  const candidates = new Map();
  const add = (item) => {
    changes.push(item.public);
    candidates.set(item.public.key, item);
  };

  const attemptEntries = [
    ["gplx-quiz-v1", "full", "Bài quiz thường"],
    ["gplx-quiz-visual-v1", "visual", "Bài quiz câu có hình"],
  ];
  for (const [legacyKey, mode, title] of attemptEntries) {
    const raw = parseJson(backup.values[legacyKey], legacyKey, errors);
    if (raw === null) continue;
    const candidate = normalizeAttempt(raw, mode, legacyKey, backup.sourceId, backup.label, byId, errors);
    if (!candidate) continue;
    const content = { mode: candidate.mode, order: candidate.order, answers: candidate.answers, idx: candidate.idx, submitted: candidate.submitted, retry: candidate.retry, parentId: candidate.parentId };
    const receipt = sourceDigest(backup, legacyKey, content);
    const key = `${legacyKey}:${receipt}`;
    const existingById = base.attempts[candidate.id];
    const equivalent = attemptEquivalent(base, candidate);
    let status = "new";
    let detail = candidate.submitted ? "Bài đã nộp sẽ được thêm vào lịch sử." : "Bài đang làm cần xác nhận trước khi nhập.";
    let choices = [];
    if (has(base.receipts, receipt)) {
      status = "duplicate";
      detail = "Bản sao này đã được nhận trước đó.";
    } else if (existingById && sameAttempt(existingById, candidate)) {
      status = "duplicate";
      detail = "Bài có cùng mã nội dung đã tồn tại.";
    } else if (existingById || equivalent || !candidate.submitted) {
      status = "review";
      choices = reviewChoices;
      detail = existingById ? "Nguồn này có phiên bản khác của cùng bài; chọn nối hoặc giữ riêng." : equivalent ? "Một nguồn khác có bài giống hệt; chọn nối hoặc giữ riêng." : "Bài chưa nộp; chọn nhập hoặc bỏ qua.";
    }
    if (status === 'review' && existingById && (existingById.submitted ||
        canonical(existingById.order) !== canonical(candidate.order) ||
        Object.entries(candidate.answers).some(([id, value]) => has(existingById.answers, id) && existingById.answers[id] !== value))) {
      choices = reviewChoices.filter(choice => choice.value !== 'link');
      detail = 'Bài đã nộp, khác đề hoặc khác đáp án. Chọn giữ riêng để bảo toàn cả hai bản.';
    }
    detail += ` Đã trả lời ${Object.keys(candidate.answers).length}/${candidate.order.length} câu.`;
    const publicChange = change(key, title, detail, status, choices);
    add({ public: publicChange, kind: "attempt", legacyKey, receipt, candidate });
  }

  const markEntries = [
    ["gplx-selected-ids", "selected", "Câu đã chọn"],
    ["gplx-flashcards-v1", "learned", "Câu đã thuộc"],
  ];
  for (const [legacyKey, type, title] of markEntries) {
    const raw = parseJson(backup.values[legacyKey], legacyKey, errors);
    if (raw === null) continue;
    const ids = type === "selected"
      ? normalizeIds(raw, legacyKey, byId, errors)
      : normalizeLearned(isObject(raw) ? raw.learned : null, legacyKey, byId, errors);
    if (!ids) continue;
    const content = { type, ids };
    const receipt = sourceDigest(backup, legacyKey, content);
    const key = `${legacyKey}:${receipt}`;
    const missing = ids.filter((id) => !has(base.marks[type], String(id)));
    let status = "new";
    let detail = missing.length ? `Thêm ${missing.length} câu vào danh sách.` : "Các câu này đã có hoặc đã bị tắt bằng tombstone.";
    if (has(base.receipts, receipt) || !missing.length) {
      status = "duplicate";
      if (has(base.receipts, receipt)) detail = "Bản sao này đã được nhận trước đó.";
    }
    const publicChange = change(key, title, detail, status, []);
    add({ public: publicChange, kind: "mark", legacyKey, receipt, type, ids });
  }

  const rawCustom = parseJson(backup.values["gplx-custom-exam-v1"], "gplx-custom-exam-v1", errors);
  if (rawCustom !== null) {
    const ids = normalizeIds(isObject(rawCustom) ? rawCustom.selectedIds : null, "gplx-custom-exam-v1", byId, errors);
    if (ids && ids.length) {
      const label = `${text(backup.label, "Nguồn cũ", 160)} · Đề tùy chỉnh`;
      const candidate = { id: `legacy-set-${digest({ sourceId: text(backup.sourceId), key: "gplx-custom-exam-v1", order: ids })}`, order: ids, label };
      const content = { order: ids, label };
      const receipt = sourceDigest(backup, "gplx-custom-exam-v1", content);
      const key = `gplx-custom-exam-v1:${receipt}`;
      const existing = base.sets[candidate.id];
      const equivalent = setEquivalent(base, candidate);
      let status = "new";
      let detail = "Đề tùy chỉnh sẽ được giữ nguyên thứ tự câu.";
      let choices = [];
      if (has(base.receipts, receipt) || (existing && canonical(existing.order) === canonical(candidate.order) && existing.label === candidate.label)) {
        status = "duplicate";
        detail = "Bản sao đề tùy chỉnh đã tồn tại.";
      } else if (equivalent) {
        status = "review";
        choices = reviewChoices;
        detail = "Một đề có cùng thứ tự câu đã tồn tại; chọn nối hoặc giữ riêng.";
      }
      const publicChange = change(key, "Đề tùy chỉnh", detail, status, choices);
      add({ public: publicChange, kind: "set", legacyKey: "gplx-custom-exam-v1", receipt, candidate });
    }
  }
  return { base, changes, candidates, errors };
}

function mergeLinked(existing, incoming) {
  const result = cloneAttempt(existing) || cloneAttempt(incoming);
  if (!result) return cloneAttempt(incoming);
  for (const key of Object.keys(incoming.answers)) if (!has(result.answers, key)) result.answers[key] = incoming.answers[key];
  result.submitted = result.submitted || incoming.submitted;
  result.retry = result.retry || incoming.retry;
  if (result.parentId === null && incoming.parentId !== null) result.parentId = incoming.parentId;
  if (!result.device) result.device = incoming.device;
  return result;
}

function splitAttemptId(doc, candidate, receipt) {
  let id = candidate.id;
  if (has(doc.attempts, id)) id = `${candidate.id}-split-${receipt}`;
  if (id.length > 160) id = `legacy-split-${receipt}`;
  return id;
}

function applyItem(doc, item, decision) {
  if (item.public.status === "duplicate" || decision === "skip") return;
  if (item.public.status === "review" && !decision) throw new Error(`Cần chọn cách xử lý cho “${item.public.title}”.`);
  if (item.public.status === "review" && !item.public.choices.some((choice) => choice.value === decision)) throw new Error(`Không thể nối “${item.public.title}”. Hãy giữ riêng hoặc bỏ qua.`);

  if (item.kind === "mark") {
    for (const id of item.ids) {
      const key = String(id);
      if (!has(doc.marks[item.type], key)) doc.marks[item.type][key] = true;
    }
    doc.receipts[item.receipt] = true;
    return;
  }
  if (item.kind === "set") {
    if (item.public.status === "review" && decision === "link") {
      const equivalent = setEquivalent(doc, item.candidate);
      if (equivalent) {
        doc.receipts[item.receipt] = true;
        return;
      }
    }
    let id = item.candidate.id;
    if (has(doc.sets, id)) id = `legacy-set-${item.receipt}`;
    doc.sets[id] = { id, order: [...item.candidate.order], label: item.candidate.label };
    doc.receipts[item.receipt] = true;
    return;
  }
  if (item.kind === "attempt") {
    const candidate = { ...item.candidate, answers: { ...item.candidate.answers }, order: [...item.candidate.order] };
    const existingById = doc.attempts[candidate.id];
    if (item.public.status === "review" && decision === "link") {
      const equivalent = attemptEquivalent(doc, candidate);
      if (equivalent && !existingById) {
        doc.receipts[item.receipt] = true;
        return;
      }
      if (existingById) doc.attempts[candidate.id] = mergeLinked(existingById, candidate);
      else doc.attempts[candidate.id] = candidate;
    } else {
      candidate.id = splitAttemptId(doc, candidate, item.receipt);
      doc.attempts[candidate.id] = candidate;
    }
    doc.receipts[item.receipt] = true;
  }
}

/** Return a side-effect-free preview of a legacy backup. */
export async function preview(backup, doc, questions) {
  const result = prepare(backup, doc, questions);
  return { changes: result.changes, errors: result.errors };
}

/** Apply accepted legacy changes to a fresh document without mutating inputs. */
export async function apply(backup, doc, questions, decisions = {}) {
  const result = prepare(backup, doc, questions);
  const next = result.base;
  for (const item of result.candidates.values()) {
    const decision = isObject(decisions) && has(decisions, item.public.key) ? decisions[item.public.key] : undefined;
    applyItem(next, item, decision);
  }
  return next;
}
