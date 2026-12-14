const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const core = read('シナリオ/シナリオ１/common/scenario_core.js');

function browser(data = new Map()) {
  const ctx = vm.createContext({
    localStorage: {
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, String(value)),
      removeItem: key => data.delete(key)
    },
    location: { search: '' }, URLSearchParams, prompt: () => 'A01'
  });
  ctx.window = ctx;
  vm.runInContext(core, ctx);
  return ctx;
}

test('全10問を重複なく出題し、最後の次はない', () => {
  const { QuizFlow: flow } = browser();
  for (let i = 0; i < 30; i++) {
    const order = flow.startNewRun();
    assert.deepEqual([...order].sort((a,b) => a-b), [1,2,3,4,5,6,7,8,9,10]);
    assert.equal(flow.getNextQ(order[9]), null);
  }
});

test('誤答だけを先頭に置き、残りも一度ずつ出題する', () => {
  const { QuizState: state, QuizFlow: flow } = browser();
  state.setAnswer(2, true);
  state.setAnswer(8, false);
  state.setAnswer(3, false);
  const order = [...flow.startNewRun()];
  assert.deepEqual(order.slice(0,2), [3,8]);
  assert.deepEqual(order.slice(2).sort((a,b) => a-b), [1,2,4,5,6,7,9,10]);
});

test('再読み込み後も回答と出題順を保持し、回答を更新・消去できる', () => {
  const data = new Map();
  const first = browser(data);
  const order = first.QuizFlow.startNewRun();
  first.QuizState.setAnswer(4, false, 'a', 'b');
  const { QuizState: state, QuizFlow: flow } = browser(data);
  assert.deepEqual([...flow.ensureOrder().order], [...order]);
  assert.equal(state.load().answers[4].choice, 'a');
  assert.deepEqual([...state.getWrongList()], [4]);
  state.setAnswer(4, true, 'b', 'b');
  assert.equal(state.summary().correct, 1);
  assert.equal(state.getWrongList().length, 0);
  state.clear();
  assert.equal(Object.keys(state.load().answers).length, 0);
});

test('ホームでは前回の誤答を優先してから回答を消去する', () => {
  const ctx = browser();
  ctx.QuizState.setAnswer(9, false);
  vm.runInContext('Math.random = () => 0', ctx);
  let start;
  ctx.document = { getElementById: () => ({ addEventListener: (_, fn) => { start = fn; } }) };
  const html = read('index.html');
  const offset = html.indexOf('document.getElementById("startSmishing").addEventListener');
  assert.ok(offset >= 0);
  vm.runInContext(html.slice(offset, html.indexOf('</script>', offset)), ctx);
  start({ preventDefault() {} });
  assert.match(ctx.location.href, /quiz_delivery\.html\?q=9$/);
  assert.equal(ctx.QuizState.getWrongList().length, 0);
});

function withLogger(data) {
  const ctx = browser(data);
  ctx.crypto = require('node:crypto').webcrypto;
  vm.runInContext(read('assets/logger.js'), ctx);
  return ctx;
}

const key = 'sec_learn_events';
test('クリック・入力・自由記述を除外し、正誤だけを記録する', () => {
  const data = new Map();
  const { SecLogger: logger } = withLogger(data);
  const extra = { text: 'private', href: 'private', choice: 'private' };
  logger.log('click', 'input', extra);
  logger.log('survey', 'delivery10_v1', extra);
  logger.log('decision', 'phish_input_submit', extra);
  logger.log('decision', 'quiz_answer', { q: 11, isCorrect: false });
  logger.log('decision', 'quiz_answer', { q: 1, isCorrect: 'false' });
  assert.equal(data.has(key), false);
  logger.log('decision', 'quiz_answer', { q: 1, isCorrect: false, ...extra });
  assert.deepEqual(JSON.parse(data.get(key))[0].meta, { q: 1, isCorrect: false });
  assert.ok(!data.get(key).includes('private'));
});

test('旧ログを絞り込み、最新500件を保持する', () => {
  const data = new Map();
  const { QuizState: state } = withLogger(data);
  const old = { event_type: 'decision', target: 'quiz_answer', ts: new Date().toISOString(),
    meta: { q: 3, isCorrect: true, text: 'private' } };
  data.set(key, JSON.stringify([{event_type:'click'}, ...Array(499).fill(old)]));
  state.setAnswer(1, false);
  assert.equal(JSON.parse(data.get(key)).length, 500);
  assert.ok(!data.get(key).includes('private'));
  state.setAnswer(2, true);
  const rows = JSON.parse(data.get(key));
  assert.equal(rows.length, 500);
  assert.deepEqual(rows.slice(-2).map(row => row.meta.q), [1,2]);
});

test('破損したログから復帰し、ログ書き込み失敗時も回答を保存する', () => {
  const data = new Map([[key, '{']]);
  const ctx = withLogger(data);
  ctx.QuizState.setAnswer(1, true);
  assert.equal(JSON.parse(data.get(key)).length, 1);
  const save = ctx.localStorage.setItem;
  ctx.localStorage.setItem = (k,v) => {
    if (k === key) throw new Error('quota');
    save(k,v);
  };
  ctx.QuizState.setAnswer(2, false);
  assert.deepEqual([...ctx.QuizState.getWrongList()], [2]);
});
