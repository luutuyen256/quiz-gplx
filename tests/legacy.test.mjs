import test from "node:test";
import assert from "node:assert/strict";
import { LEGACY_KEYS, apply, capture, preview } from "../sync/legacy.mjs";

const questions = [1, 2, 3, 4, 5].map((id) => ({
  id,
  options: [{ id: 1, text: "A" }, { id: 2, text: "B" }, { id: 3, text: "C" }],
}));

const emptyDoc = () => ({
  attempts: {},
  marks: { selected: {}, learned: {} },
  sets: {},
  receipts: {},
});

const storageFrom = (values, reads = []) => ({
  getItem(key) {
    reads.push(key);
    return Object.hasOwn(values, key) ? values[key] : null;
  },
});

const backupFor = (sourceId, label, values) => capture(storageFrom(values), sourceId, label);

function values(overrides = {}) {
  return {
    "gplx-quiz-v1": null,
    "gplx-quiz-visual-v1": null,
    "gplx-selected-ids": null,
    "gplx-flashcards-v1": null,
    "gplx-custom-exam-v1": null,
    ...overrides,
  };
}

test("capture reads exactly the five legacy keys and preserves raw strings", () => {
  const reads = [];
  const storage = storageFrom({
    "gplx-quiz-v1": '{"order":[1]}',
    "gplx-quiz-visual-v1": "not-json",
    "gplx-selected-ids": "[1,2]",
    "gplx-flashcards-v1": "{\"learned\":{\"2\":1}}",
    "gplx-custom-exam-v1": "{\"selectedIds\":[3,1]}",
    unrelated: "must not be read",
  }, reads);

  const backup = capture(storage, "device-a", "Laptop A");
  assert.deepEqual(reads, LEGACY_KEYS);
  assert.deepEqual(backup, {
    version: 1,
    sourceId: "device-a",
    label: "Laptop A",
    values: {
      "gplx-quiz-v1": '{"order":[1]}',
      "gplx-quiz-visual-v1": "not-json",
      "gplx-selected-ids": "[1,2]",
      "gplx-flashcards-v1": "{\"learned\":{\"2\":1}}",
      "gplx-custom-exam-v1": "{\"selectedIds\":[3,1]}",
    },
  });
});

test("preview excludes malformed data and reports invalid IDs without throwing", async () => {
  const backup = backupFor("bad-source", "Máy lỗi", values({
    "gplx-quiz-v1": JSON.stringify({ order: [1, 999, 1], answers: { 1: 2, 999: 3, __proto__: 1 }, idx: 0, submitted: true }),
    "gplx-selected-ids": "{broken",
    "gplx-flashcards-v1": JSON.stringify({ learned: { 2: 1, 999: 1, __proto__: 1 } }),
    "gplx-custom-exam-v1": JSON.stringify({ selectedIds: [3, 4] }),
  }));
  const result = await preview(backup, emptyDoc(), questions);
  assert.ok(result.errors.some((error) => error.includes("JSON không hợp lệ")));
  assert.ok(result.errors.some((error) => error.includes("không hợp lệ hoặc trùng")));
  assert.equal(result.changes.filter((change) => change.title === "Bài quiz thường").length, 1);
  assert.equal(result.changes.filter((change) => change.title === "Đề tùy chỉnh").length, 1);
  assert.ok(!Object.prototype.polluted);
});

test("new submitted data, marks, and ordered custom set apply without mutating the source", async () => {
  const backup = backupFor("source-a", "Điện thoại", values({
    "gplx-quiz-v1": JSON.stringify({ order: [3, 1], answers: { 3: 2 }, idx: 1, submitted: true }),
    "gplx-selected-ids": JSON.stringify([2, 1]),
    "gplx-flashcards-v1": JSON.stringify({ learned: { 3: 1 } }),
    "gplx-custom-exam-v1": JSON.stringify({ selectedIds: [3, 1, 2] }),
  }));
  const original = emptyDoc();
  const before = structuredClone(original);
  const result = await preview(backup, original, questions);
  assert.deepEqual(original, before);
  assert.ok(result.changes.some((change) => change.status === "new"));

  const doc = await apply(backup, original, questions);
  assert.deepEqual(original, before);
  assert.equal(Object.keys(doc.attempts).length, 1);
  const attempt = Object.values(doc.attempts)[0];
  assert.deepEqual(attempt.order, [3, 1]);
  assert.deepEqual(attempt.answers, { 3: 2 });
  assert.equal(attempt.submitted, true);
  assert.deepEqual(doc.marks.selected, { 1: true, 2: true });
  assert.deepEqual(doc.marks.learned, { 3: true });
  assert.deepEqual(Object.values(doc.sets)[0].order, [3, 1, 2]);
  assert.equal(Object.keys(doc.receipts).length, 4);
});

test("replaying the same source is duplicate and does not create more data", async () => {
  const backup = backupFor("source-replay", "Nguồn", values({
    "gplx-quiz-v1": JSON.stringify({ order: [1, 2], answers: { 1: 1 }, idx: 0, submitted: true }),
    "gplx-selected-ids": JSON.stringify([1]),
  }));
  const first = await apply(backup, emptyDoc(), questions);
  const previewAgain = await preview(backup, first, questions);
  assert.ok(previewAgain.changes.every((change) => change.status === "duplicate"));
  const second = await apply(backup, first, questions);
  assert.deepEqual(second, first);
});

test("mark imports respect false tombstones and never turn them back on", async () => {
  const backup = backupFor("source-tombstone", "Nguồn", values({
    "gplx-selected-ids": JSON.stringify([1, 2]),
    "gplx-flashcards-v1": JSON.stringify({ learned: { 1: 1, 2: 1 } }),
  }));
  const base = emptyDoc();
  base.marks.selected[1] = false;
  base.marks.learned[2] = false;
  const doc = await apply(backup, base, questions);
  assert.equal(doc.marks.selected[1], false);
  assert.equal(doc.marks.selected[2], true);
  assert.equal(doc.marks.learned[1], true);
  assert.equal(doc.marks.learned[2], false);
});

test("partial attempts require a decision; link merges and split preserves a fork", async () => {
  const backup = backupFor("source-partial", "Máy A", values({
    "gplx-quiz-v1": JSON.stringify({ order: [1, 2], answers: { 1: 2 }, idx: 1, submitted: false }),
  }));
  const previewResult = await preview(backup, emptyDoc(), questions);
  const change = previewResult.changes.find((item) => item.title === "Bài quiz thường");
  assert.equal(change.status, "review");
  assert.deepEqual(change.choices.map((choice) => choice.value), ["link", "split", "skip"]);
  await assert.rejects(() => apply(backup, emptyDoc(), questions), /Cần chọn cách xử lý/);

  const linked = await apply(backup, emptyDoc(), questions, { [change.key]: "link" });
  assert.equal(Object.keys(linked.attempts).length, 1);
  assert.equal(Object.values(linked.attempts)[0].submitted, false);

  const splitBase = emptyDoc();
  const candidate = await apply(backup, splitBase, questions, { [change.key]: "split" });
  assert.equal(Object.keys(candidate.attempts).length, 1);
});

test("same content from another source is reviewable as link or split", async () => {
  const firstBackup = backupFor("source-one", "A", values({
    "gplx-quiz-v1": JSON.stringify({ order: [1, 2], answers: { 1: 1 }, idx: 0, submitted: true }),
  }));
  const secondBackup = backupFor("source-two", "B", values({
    "gplx-quiz-v1": JSON.stringify({ order: [1, 2], answers: { 1: 1 }, idx: 0, submitted: true }),
  }));
  const first = await apply(firstBackup, emptyDoc(), questions);
  const secondPreview = await preview(secondBackup, first, questions);
  const change = secondPreview.changes.find((item) => item.title === "Bài quiz thường");
  assert.equal(change.status, "review");
  const linked = await apply(secondBackup, first, questions, { [change.key]: "link" });
  assert.equal(Object.keys(linked.attempts).length, 1);
  const split = await apply(secondBackup, first, questions, { [change.key]: "split" });
  assert.equal(Object.keys(split.attempts).length, 2);
});

test("same ordered custom set from another source is reviewable without reordering it", async () => {
  const firstBackup = backupFor("set-source-one", "A", values({
    "gplx-custom-exam-v1": JSON.stringify({ selectedIds: [3, 1, 2] }),
  }));
  const secondBackup = backupFor("set-source-two", "B", values({
    "gplx-custom-exam-v1": JSON.stringify({ selectedIds: [3, 1, 2] }),
  }));
  const first = await apply(firstBackup, emptyDoc(), questions);
  const previewResult = await preview(secondBackup, first, questions);
  const change = previewResult.changes.find((item) => item.title === "Đề tùy chỉnh");
  assert.equal(change.status, "review");
  const linked = await apply(secondBackup, first, questions, { [change.key]: "link" });
  assert.equal(Object.keys(linked.sets).length, 1);
  assert.deepEqual(Object.values(linked.sets)[0].order, [3, 1, 2]);
  const split = await apply(secondBackup, first, questions, { [change.key]: "split" });
  assert.equal(Object.keys(split.sets).length, 2);
  assert.deepEqual(Object.values(split.sets).map((set) => set.order), [[3, 1, 2], [3, 1, 2]]);
});

test("same source keeps deterministic attempt identity while content changes require review", async () => {
  const firstBackup = backupFor("stable-source", "A", values({
    "gplx-quiz-v1": JSON.stringify({ order: [1, 2], answers: { 1: 1 }, idx: 0, submitted: true }),
  }));
  const first = await apply(firstBackup, emptyDoc(), questions);
  const secondBackup = backupFor("stable-source", "Different label", values({
    "gplx-quiz-v1": JSON.stringify({ order: [1, 2], answers: { 1: 2 }, idx: 1, submitted: true }),
  }));
  const result = await preview(secondBackup, first, questions);
  const change = result.changes.find((item) => item.title === "Bài quiz thường");
  assert.equal(change.status, "review");
  assert.ok(!change.choices.some(choice => choice.value === 'link'), 'conflicting submitted answers must not be silently discarded');
  await assert.rejects(() => apply(secondBackup, first, questions, { [change.key]: 'link' }), /giữ riêng/i);
  assert.deepEqual(Object.values(first.attempts)[0].answers, { 1: 1 });
  const split = await apply(secondBackup, first, questions, { [change.key]: "split" });
  assert.equal(Object.keys(split.attempts).length, 2);
});
