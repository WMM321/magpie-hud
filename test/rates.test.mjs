import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createRateTracker,
  addSample,
  routeRate,
  realtimeRate,
  completionRate,
  recordCompletion,
  addRequestRows,
  avg5m,
  pruneCompletions,
} from '../src/rates.mjs';

test('采样不足两个时无速率', () => {
  const tracker = createRateTracker();
  addSample(tracker, { id: 'a', estTok: 100, contentAt: 1000 }, 1000);
  assert.equal(routeRate(tracker, 'a', 1000), null);
});

test('两个采样计算实时速率', () => {
  const tracker = createRateTracker();
  addSample(tracker, { id: 'a', estTok: 100, contentAt: 1000 }, 1000);
  addSample(tracker, { id: 'a', estTok: 250, contentAt: 1500 }, 1500);
  assert.equal(routeRate(tracker, 'a', 1500), 300);
});

test('采样间隔超过 5s 丢弃历史', () => {
  const tracker = createRateTracker();
  addSample(tracker, { id: 'a', estTok: 100, contentAt: 1000 }, 1000);
  addSample(tracker, { id: 'a', estTok: 200, contentAt: 7001 }, 7001);
  assert.equal(routeRate(tracker, 'a', 7001), null);
  addSample(tracker, { id: 'a', estTok: 300, contentAt: 7501 }, 7501);
  assert.equal(routeRate(tracker, 'a', 7501), 200);
});

test('只保留最近 3 秒采样', () => {
  const tracker = createRateTracker();
  addSample(tracker, { id: 'a', estTok: 100, contentAt: 1000 }, 1000);
  addSample(tracker, { id: 'a', estTok: 200, contentAt: 1500 }, 1500);
  addSample(tracker, { id: 'a', estTok: 300, contentAt: 4500 }, 4500);
  const samples = tracker.samples.get('a');
  assert.equal(samples.length, 2);
  assert.equal(samples[0].contentAt, 1500);
});

test('采样过期后速率为 null', () => {
  const tracker = createRateTracker();
  addSample(tracker, { id: 'a', estTok: 100, contentAt: 1000 }, 1000);
  addSample(tracker, { id: 'a', estTok: 200, contentAt: 1500 }, 1500);
  assert.equal(routeRate(tracker, 'a', 5000), null);
});

test('完成速率 = out / (ms - ttft)', () => {
  assert.equal(completionRate({ out: 900, ms: 4000, ttft: 1000 }), 300);
});

test('ms - ttft <= 0 时完成速率不参与', () => {
  assert.equal(completionRate({ out: 900, ms: 1000, ttft: 1000 }), null);
  assert.equal(completionRate({ out: 900, ms: 500, ttft: 1000 }), null);
});

test('完成路由按 route_id 去重', () => {
  const tracker = createRateTracker();
  const rate = recordCompletion(
    tracker,
    { id: 'b', done: true, out: 800, ms: 3000, ttft: 1000, contentAt: 900 },
    900,
  );
  assert.equal(rate, 400);
  assert.equal(
    recordCompletion(tracker, { id: 'b', done: true, out: 800, ms: 3000, ttft: 1000 }, 950),
    null,
  );
  assert.equal(tracker.completions.length, 1);
});

test('requests 行按 route_id 去重并入完成缓冲', () => {
  const tracker = createRateTracker();
  recordCompletion(
    tracker,
    { id: 'b', done: true, out: 800, ms: 3000, ttft: 1000, contentAt: 900 },
    900,
  );
  const added = addRequestRows(
    tracker,
    [
      { route_id: 'b', out: 800, t: 900 },
      { route_id: 'e', out: 300, t: 1300 },
    ],
    1400,
  );
  assert.equal(added.length, 1);
  assert.equal(added[0].routeId, 'e');
  assert.equal(added[0].at, 1300);
  assert.equal(tracker.completions.length, 2);
});

test('近 5 分钟平均 = 窗口内 out 总和 / 300', () => {
  const tracker = createRateTracker();
  tracker.completions.push({ routeId: 'x', out: 600, at: 1000 });
  tracker.completions.push({ routeId: 'y', out: 300, at: 200000 });
  tracker.completions.push({ routeId: 'z', out: 900, at: 400000 });
  assert.equal(avg5m(tracker, 450000), (300 + 900) / 300);
});

test('实时速率为所有进行中路由之和', () => {
  const tracker = createRateTracker();
  addSample(tracker, { id: 'a', estTok: 100, contentAt: 1000 }, 1000);
  addSample(tracker, { id: 'a', estTok: 200, contentAt: 1500 }, 1500);
  addSample(tracker, { id: 'c', estTok: 50, contentAt: 1000 }, 1000);
  addSample(tracker, { id: 'c', estTok: 150, contentAt: 1500 }, 1500);
  const result = realtimeRate(tracker, [{ id: 'a' }, { id: 'c' }], 1500);
  assert.equal(result.total, 400);
  assert.deepEqual(result.byRoute, { a: 200, c: 200 });
});

test('pruneCompletions 丢弃窗口外条目', () => {
  const tracker = createRateTracker();
  tracker.completions.push({ routeId: 'x', out: 100, at: 1000 });
  tracker.completions.push({ routeId: 'y', out: 200, at: 400000 });
  pruneCompletions(tracker, 450000);
  assert.equal(tracker.completions.length, 1);
  assert.equal(tracker.completions[0].routeId, 'y');
});
