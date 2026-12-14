import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStats,
  filterAttempts,
  getResumeAttempts,
  getStudyIds,
  scoreAttempt,
} from '../sync/stats.mjs';

const questions = [
  { id: 1, chapter: 'I', critical: false, site_correct_option: 2, options: [{ id: 1 }, { id: 2 }] },
  { id: 2, chapter: 'II', critical: true, site_correct_option: 1, options: [{ id: 1 }, { id: 2 }] },
  { id: 3, chapter: 'II', critical: false, site_correct_option: 3, options: [{ id: 1 }, { id: 2 }, { id: 3 }] },
  { id: 4, chapter: 'III', critical: false, site_correct_option: 1, options: [{ id: 1 }, { id: 2 }] },
];

const doc = {
  attempts: {
    original: {
      id: 'original', mode: 'full', order: [1, 2, 3], answers: { 1: 2, 2: 2 }, idx: 2,
      submitted: true, retry: false, parentId: null, device: 'Laptop',
      updatedAt: '2026-12-12T09:00:00.000Z', startedAt: '2026-12-12T08:00:00.000Z',
    },
    retry: {
      id: 'retry', mode: 'full', order: [1, 2, 3], answers: { 1: 1, 2: 1, 3: 3 }, idx: 2,
      submitted: true, retry: true, parentId: 'original', device: 'Điện thoại',
      updatedAt: '2026-12-13T09:00:00.000Z', startedAt: '2026-12-13T08:00:00.000Z',
    },
    draft: {
      id: 'draft', mode: 'custom', order: [4], answers: {}, idx: 0,
      submitted: false, retry: false, parentId: null, device: 'Laptop',
      updatedAt: null, startedAt: null,
    },
  },
};

test('scoreAttempt distinguishes blank from wrong and calculates both rates', () => {
  assert.deepEqual(scoreAttempt(doc.attempts.original, questions), {
    total: 3, answered: 2, correct: 1, wrong: 1, blank: 1,
    answerAccuracy: 0.5, examScore: 1 / 3,
  });
});

test('buildStats reports unique progress and retry-aware accuracy', () => {
  const stats = buildStats(doc, questions);
  assert.equal(stats.attemptCount, 3);
  assert.equal(stats.submittedCount, 2);
  assert.equal(stats.inProgressCount, 1);
  assert.equal(stats.retryCount, 1);
  assert.equal(stats.uniqueAnswered, 3);
  assert.equal(stats.uniqueUnseen, 1);
  assert.equal(stats.wrongEver, 2);
  assert.equal(stats.wrongLatest, 1);
  assert.deepEqual(stats.critical, []);
  assert.equal(stats.chapter.find((item) => item.chapter === 'II').wrong, 1);
  assert.equal(stats.device.find((item) => item.device === 'Laptop').attempts, 2);
  assert.equal(stats.day.length, 2);
});

test('original filter excludes retries without mutating the document', () => {
  const before = JSON.stringify(doc);
  const stats = buildStats(doc, questions, { includeRetries: false });
  assert.equal(stats.attemptCount, 2);
  assert.equal(stats.retryCount, 0);
  assert.equal(JSON.stringify(doc), before);
  assert.deepEqual(filterAttempts(doc, 'retry').map((attempt) => attempt.id), ['retry']);
});

test('latest wrong and unseen study queues are deterministic', () => {
  assert.deepEqual(getStudyIds(doc, questions, 'wrong'), [1]);
  assert.deepEqual(getStudyIds(doc, questions, 'wrong-ever'), [1, 2]);
  assert.deepEqual(getStudyIds(doc, questions, 'unseen'), [4]);
  assert.deepEqual(getStudyIds(doc, questions, 'critical'), []);
});

test('resume queue includes submitted attempts only when explicitly submitted is false', () => {
  assert.deepEqual(getResumeAttempts(doc).map((attempt) => attempt.id), ['draft']);
});

test('does not invent latest order when competing legacy attempts have no dates', () => {
  const noDates = {
    attempts: {
      a: { order: [1], answers: { 1: 1 }, submitted: true, retry: false, device: 'A', updatedAt: null, startedAt: null },
      b: { order: [1], answers: { 1: 2 }, submitted: true, retry: false, device: 'B', updatedAt: null, startedAt: null },
    },
  };
  const stats = buildStats(noDates, questions);
  assert.equal(stats.wrongLatest, 0);
  assert.deepEqual(getStudyIds(noDates, questions, 'wrong'), []);
  assert.equal(stats.latest.find((item) => item.qid === 1).ambiguous, true);
});
