import test from "node:test";
import assert from "node:assert/strict";
import { emptyDoc, merge, resolve, validateDoc } from "../sync/merge.mjs";

const questions = [
  { id: 1, options: [{ id: 1 }, { id: 2 }, { id: 3 }] },
  { id: 2, options: [{ id: 1 }, { id: 2 }, { id: 3 }] },
  { id: 3, options: [{ id: 1 }, { id: 2 }] },
];

function attempt(overrides = {}) {
  return {
    id: "attempt-1",
    mode: "full",
    order: [1, 2],
    answers: {},
    idx: 0,
    submitted: false,
    retry: false,
    parentId: null,
    device: "laptop",
    updatedAt: "2026-12-14T10:00:00.000Z",
    startedAt: "2026-12-14T09:00:00.000Z",
    ...overrides,
  };
}

function doc(overrides = {}) {
  return {
    ...emptyDoc(),
    ...overrides,
    attempts: overrides.attempts || {},
    marks: {
      selected: {},
      learned: {},
      ...(overrides.marks || {}),
    },
    sets: overrides.sets || {},
    receipts: overrides.receipts || {},
  };
}

test('independent answers merge even when both devices navigate', () => {
  const make = changes => doc({attempts:{'attempt-1':attempt({order:[1,2,3],...changes})}});
  const result = merge(make({}),make({idx:1,answers:{1:1}}),make({idx:2,answers:{2:2}}),questions);
  assert.deepEqual(result.conflicts, []);
  assert.equal(result.doc.attempts['attempt-1'].idx,2);
  assert.deepEqual(result.doc.attempts['attempt-1'].answers,{'1':1,'2':2});
});

test('keeps the furthest index when concurrent disjoint answers complete the order', () => {
  const make = changes => doc({attempts:{'attempt-1':attempt({order:[1,2,3],...changes})}});
  const base = make({});
  const local = make({idx:1, answers:{1:1, 3:1}});
  const remote = make({idx:2, answers:{2:2}});

  const result = merge(base, local, remote, questions);
  assert.deepEqual(result.conflicts, []);
  assert.equal(result.doc.attempts['attempt-1'].idx, 2);
  assert.deepEqual(result.doc.attempts['attempt-1'].answers, {'1':1, '2':2, '3':1});

  const reverse = merge(base, remote, local, questions);
  assert.deepEqual(reverse.conflicts, []);
  assert.equal(reverse.doc.attempts['attempt-1'].idx, 2);
  assert.deepEqual(reverse.doc.attempts['attempt-1'].answers, {'1':1, '2':2, '3':1});
});

test("emptyDoc is a fresh valid document", () => {
  const first = emptyDoc();
  const second = emptyDoc();
  assert.notStrictEqual(first, second);
  assert.deepStrictEqual(first, second);
  assert.doesNotThrow(() => validateDoc(first, questions));
});

test("validateDoc rejects unsafe keys, unknown questions, and invalid options", () => {
  const unsafe = doc();
  Object.defineProperty(unsafe.attempts, "__proto__", { value: attempt(), enumerable: true });
  assert.throws(() => validateDoc(unsafe, questions), /khóa không an toàn|ID không hợp lệ/);

  const unknown = doc({ attempts: { "attempt-1": attempt({ order: [99] }) } });
  assert.throws(() => validateDoc(unknown, questions), /ngân hàng/);

  const invalidOption = doc({ attempts: { "attempt-1": attempt({ answers: { "1": 99 } }) } });
  assert.throws(() => validateDoc(invalidOption, questions), /không có trong câu hỏi/);
});

test("validateDoc rejects an oversized remote attempts map", () => {
  const oversized = doc({
    attempts: Object.fromEntries(Array.from({ length: 5001 }, (_, index) => [`a-${index}`, {}])),
  });
  assert.throws(() => validateDoc(oversized, questions), /quá nhiều phần tử/);
});

test("three-way merge combines answers by question and unions marks, sets, receipts", () => {
  const baseAttempt = attempt({ answers: { "1": 1 } });
  const base = doc({
    attempts: { "attempt-1": baseAttempt },
    marks: { selected: { "1": true }, learned: {} },
    sets: { "set-a": { id: "set-a", order: [1, 2], label: "Ôn tập" } },
    receipts: { "import-a": true },
  });
  const local = doc({
    attempts: { "attempt-1": attempt({ answers: { "1": 1, "2": 2 }, updatedAt: "2026-12-14T10:01:00.000Z" }) },
    marks: { selected: { "1": false }, learned: { "2": true } },
    sets: { "set-a": { id: "set-a", order: [1, 2], label: "Ôn tập" }, "set-local": { id: "set-local", order: [3], label: "Máy A" } },
    receipts: { "import-a": true, "import-local": true },
  });
  const remote = doc({
    attempts: { "attempt-1": attempt({ answers: { "1": 1, "2": 3 }, updatedAt: "2026-12-14T10:02:00.000Z" }) },
    marks: { selected: { "1": true }, learned: { "3": true } },
    sets: { "set-a": { id: "set-a", order: [1, 2], label: "Ôn tập" }, "set-remote": { id: "set-remote", order: [2, 3], label: "Máy B" } },
    receipts: { "import-a": true, "import-remote": true },
  });

  const result = merge(base, local, remote, questions);
  assert.deepStrictEqual(result.conflicts, [{
    id: "attempt:attempt-1",
    title: "Bài làm attempt-1",
    detail: "Có khác biệt cần chọn: câu 2.",
  }]);
  assert.deepStrictEqual(result.doc.attempts["attempt-1"].answers, { "1": 1, "2": 3 });
  assert.equal(result.doc.marks.selected["1"], false, "false is a tombstone and must win");
  assert.equal(result.doc.marks.learned["2"], true);
  assert.equal(result.doc.marks.learned["3"], true);
  assert.ok(result.doc.sets["set-local"]);
  assert.ok(result.doc.sets["set-remote"]);
  assert.deepStrictEqual(result.doc.receipts, { "import-a": true, "import-local": true, "import-remote": true });
  assert.deepStrictEqual(base.attempts["attempt-1"].answers, { "1": 1 }, "merge must not mutate base");
  assert.deepStrictEqual(local.attempts["attempt-1"].answers, { "1": 1, "2": 2 }, "merge must not mutate local");
  assert.deepStrictEqual(remote.attempts["attempt-1"].answers, { "1": 1, "2": 3 }, "merge must not mutate remote");
});

test("resolve both preserves independent attempts with a deterministic local fork", () => {
  const base = doc({ attempts: { "attempt-1": attempt({ answers: { "1": 1 } }) } });
  const local = doc({ attempts: { "attempt-1": attempt({ answers: { "1": 1, "2": 2 } }) } });
  const remote = doc({ attempts: { "attempt-1": attempt({ answers: { "1": 1, "2": 3 } }) } });
  const preview = merge(base, local, remote, questions);
  const result = resolve(base, local, remote, { [preview.conflicts[0].id]: "both" }, questions);

  assert.equal(result.conflicts.length, 0);
  assert.deepStrictEqual(result.doc.attempts["attempt-1"].answers, { "1": 1, "2": 3 });
  assert.deepStrictEqual(result.doc.attempts["attempt-1-local"].answers, { "1": 1, "2": 2 });
  assert.equal(result.doc.attempts["attempt-1-local"].id, "attempt-1-local");
});

test("a local choice after remote submission keeps the submitted remote attempt and forks local work", () => {
  const base = doc({ attempts: { "attempt-1": attempt({ answers: { "1": 1 } }) } });
  const local = doc({ attempts: { "attempt-1": attempt({ answers: { "1": 1, "2": 2 }, idx: 1 }) } });
  const remote = doc({ attempts: { "attempt-1": attempt({ answers: { "1": 1 }, submitted: true, idx: 2 }) } });
  const preview = merge(base, local, remote, questions);
  assert.equal(preview.conflicts.length, 1);

  const result = resolve(base, local, remote, { [preview.conflicts[0].id]: "local" }, questions);
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.doc.attempts["attempt-1"].submitted, true);
  assert.equal(result.doc.attempts["attempt-1-local"].submitted, false);
  assert.deepStrictEqual(result.doc.attempts["attempt-1-local"].answers, { "1": 1, "2": 2 });
});

test("set conflicts support both without mutating inputs", () => {
  const setA = { id: "set-a", order: [1, 2], label: "A" };
  const setB = { id: "set-a", order: [2, 1], label: "B" };
  const base = doc({ sets: { "set-a": setA } });
  const local = doc({ sets: { "set-a": { ...setA, label: "local" } } });
  const remote = doc({ sets: { "set-a": { ...setB, label: "remote" } } });
  const preview = merge(base, local, remote, questions);
  assert.deepStrictEqual(preview.conflicts.map(({ id }) => id), ["set:set-a"]);

  const result = resolve(base, local, remote, { "set:set-a": "both" }, questions);
  assert.equal(result.conflicts.length, 0);
  assert.deepStrictEqual(result.doc.sets["set-a"], remote.sets["set-a"]);
  assert.deepStrictEqual(result.doc.sets["set-a-local"], { ...local.sets["set-a"], id: "set-a-local" });
  assert.deepStrictEqual(local.sets["set-a"], { ...setA, label: "local" });
});
