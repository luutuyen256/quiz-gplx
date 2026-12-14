import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {answerPoints, questionPoints, lowestFirst} from '../sync/points.mjs';

const questions = Array.from({length: 5}, (_, index) => ({id: index + 1, pdf_correct_option: 2}));
const attempt = (id, answers, parentId = null) => ({id, answers, parentId, retry: !!parentId});

test('wrong answers count once, blanks never advance the reward tier, a new exam resets the tier', () => {
  const attempts = {blank: attempt('blank', {})};
  let parent = 'blank';
  for (const expected of [400, 200, 100, 50, 50]) {
    const current = attempt(`try${Object.keys(attempts).length}`, {1: 2}, parent);
    assert.equal(answerPoints(current, questions[0], attempts), expected);
    current.answers[1] = 1;
    attempts[current.id] = current;
    parent = current.id;
  }
  attempts.new = attempt('new', {1: 2});
  assert.equal(questionPoints(questions, attempts).get(1), 405);
  assert.equal(questionPoints(questions, JSON.parse(JSON.stringify(attempts))).get(1), 405);
});

test('all modes share question totals, including active attempts, without duplicate points on edits', () => {
  const attempts = {full: attempt('full', {1: 1}), visual: attempt('visual', {1: 2}, 'full'), custom: attempt('custom', {2: 1})};
  attempts.custom.answers[2] = 2;
  assert.deepEqual([...questionPoints(questions, attempts).values()], [201,400,0,0,0]);
  attempts.full.parentId = 'visual'; attempts.full.retry = true;
  assert.equal(answerPoints(attempts.visual, questions[0], attempts), 200);
});

test('draws from the lowest tier first, randomizes ties, preserves filters and fills up without duplicates', () => {
  const attempts = {first: attempt('first', {1: 2, 2: 1, 5: 1})};
  const pool = questions.slice(0,4);
  assert.deepEqual(lowestFirst(pool, attempts, 3, () => 0.999), [3,4,2]);
  assert.deepEqual(lowestFirst(pool, attempts, 1, () => 0.6), [4]);
  assert.deepEqual(lowestFirst([...pool, pool[0]], attempts, 0, () => 0.999), [3,4,2,1]);
  assert.deepEqual(lowestFirst([], attempts, 30), []);
});

test('the real bank picks 30 unique unseen questions before previously answered ones', () => {
  const bank = JSON.parse(readFileSync(new URL('../questions.json', import.meta.url)));
  const attempts = {first: attempt('first', Object.fromEntries(bank.slice(0,570).map(question => [question.id, question.pdf_correct_option])))};
  assert.deepEqual(new Set(lowestFirst(bank, attempts, 30)), new Set(bank.slice(570).map(question => question.id)));
});
