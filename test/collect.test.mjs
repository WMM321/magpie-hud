import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Collector } from '../src/collect.mjs';
import { resetInflight } from '../src/gateway.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name) => JSON.parse(readFileSync(path.join(dir, 'fixtures', name), 'utf8'));
const F = {
  trace: fixture('trace-initial.json'),
  usageToday: fixture('usage-today.json'),
  usage7d: fixture('usage-7d.json'),
  concurrency: fixture('concurrency.json'),
  requests: fixture('requests.json'),
};

function json(res, body) {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function route(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/v1/magpie/trace') return json(res, F.trace);
  if (url.pathname === '/v1/magpie/usage') {
    return json(res, url.searchParams.get('period') === '7d' ? F.usage7d : F.usageToday);
  }
  if (url.pathname === '/v1/magpie/usage/requests') return json(res, F.requests);
  if (url.pathname === '/v1/magpie/concurrency') return json(res, F.concurrency);
  res.writeHead(404);
  res.end('not found');
}

async function withGateway(handler, fn) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    resetInflight();
  }
}

test('tick 汇总四类接口生成快照', async () => {
  await withGateway(
    (req, res) => route(req, res),
    async (base) => {
      const collector = new Collector({ base, now: () => 2000 });
      await collector.tick(2000);
      assert.equal(collector.online, true);
      assert.equal(collector.stale, false);
      const snap = collector.snapshot;
      assert.equal(snap.concurrency.running, 2);
      assert.equal(snap.concurrency.waiting, 1);
      assert.equal(snap.today.tokens, 210000);
      assert.equal(snap.today.cost, 1.2345);
      assert.equal(snap.today.unpriced, 2);
      assert.equal(snap.cache7d, 0.3125);
      assert.equal(snap.trace.pid, 7);
      assert.equal(snap.trace.total, 3);
      assert.equal(snap.trace.active, 2);
      assert.equal(snap.avg5m, (800 + 300) / 300);
    },
  );
});

test('单接口失败标记 stale 且不影响其他接口', async () => {
  await withGateway(
    (req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname === '/v1/magpie/trace') {
        res.writeHead(500);
        res.end('boom');
        return;
      }
      route(req, res);
    },
    async (base) => {
      const collector = new Collector({ base, now: () => 2000 });
      await collector.tick(2000);
      assert.equal(collector.stale, true);
      assert.match(collector.lastError.message, /HTTP 500/);
      assert.equal(collector.snapshot.concurrency.running, 2);
      assert.equal(collector.snapshot.online, true);
      assert.equal(collector.snapshot.trace.total, 0);
    },
  );
});

test('网关连续不可达超过 10s 后 offline', async () => {
  await withGateway(
    (req, res) => {
      res.writeHead(500);
      res.end('down');
    },
    async (base) => {
      let now = 2000;
      const collector = new Collector({ base, now: () => now });
      await collector.tick(now);
      assert.equal(collector.online, true);
      now = 2000 + 11000;
      await collector.tick(now);
      assert.equal(collector.online, false);
      assert.equal(collector.snapshot.online, false);
      assert.equal(collector.stale, true);
      assert.ok(collector.snapshot.lastError);
    },
  );
});

test('离线时降频到 5s，恢复响应后 online 复位', async () => {
  let down = true;
  await withGateway(
    (req, res) => {
      if (down) {
        res.writeHead(500);
        res.end('down');
        return;
      }
      route(req, res);
    },
    async (base) => {
      let now = 2000;
      const collector = new Collector({ base, now: () => now });
      await collector.tick(now);
      now = 13000;
      await collector.tick(now);
      assert.equal(collector.online, false);
      now = 18000;
      await collector.tick(now);
      assert.equal(collector.nextAt.trace - now, 5000);
      down = false;
      now = 23000;
      await collector.tick(now);
      assert.equal(collector.online, true);
      assert.equal(collector.snapshot.online, true);
      assert.equal(collector.snapshot.stale, false);
    },
  );
});

test('start 与 stop 管理定时器', () => {
  const collector = new Collector({ base: 'http://127.0.0.1:1', now: () => 0 });
  collector.start();
  assert.ok(collector.timer);
  collector.stop();
  assert.equal(collector.timer, null);
});
