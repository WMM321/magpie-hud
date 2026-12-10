// 页面服务：插件宿主在 127.0.0.1 上起的本地 HTTP 服务。
// 插件页（sandbox、connect-src 'none'）先跳到本服务，再由本服务同源提供 UI 与 API；
// 这也让 magpie web 下由 Magpie 反代到 _magpie/service/ 时照常工作。

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAX_BODY = 64 * 1024;
export const PLUGIN_BUILD = '0.2.0';

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'self' * wails:",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(data);
}

// Magpie 桌面窗口的页面 origin 是 http://wails.localhost（Wails webview）；
// magpie web 的沙盒页是 opaque origin（Origin: null）；直接打开服务页时也可能带本机 origin。
// 只放行这三类，且 ACAO 必须回声具体 origin，不能用 *（null origin 也不接受 *）。
const ALLOWED_ORIGIN = /^(?:https?:\/\/(?:127\.0\.0\.1|localhost|wails\.localhost|\[::1\])(?::\d+)?|null)$/i;

/** @param {string} origin */
export function isAllowedOrigin(origin) {
  if (!origin) return true; // 同源请求不带 Origin
  return ALLOWED_ORIGIN.test(origin);
}

function corsHeaders(req) {
  const origin = String(req.headers.origin ?? '');
  if (!origin || !isAllowedOrigin(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) return resolve({});
      try {
        const parsed = JSON.parse(text);
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        reject(new Error('请求体不是 JSON'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * @param {object} input
 * @param {ReturnType<import('./hud.mjs').createHud>} input.hud
 * @param {{snapshot:object|null, start?:()=>void, stop?:()=>void}} [input.collector]
 * @param {string} [input.uiFile]
 * @param {() => number} [input.now]
 * @param {(message:string) => void} [input.log]
 */
export function createService({ hud, collector, uiFile = path.join(HERE, 'ui.html'), now = Date.now, log = () => {} }) {
  const server = http.createServer(async (req, res) => {
    try {
      await route(req, res);
    } catch (err) {
      log(`服务请求失败: ${err?.message ?? err}`);
      if (!res.headersSent) sendJson(res, 500, { error: err?.message ?? String(err) });
      else res.end();
    }
  });

  const serviceStatus = () => ({
    ts: now(),
    ...hud.status(),
    snapshot: collector?.snapshot ?? null,
  });

  async function route(req, res) {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const routePath = url.pathname;

    // 防 DNS rebinding：Host 必须是本机回环名。
    const host = String(req.headers.host ?? '').toLowerCase();
    if (host && !/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)) {
      sendJson(res, 403, { error: 'bad host' });
      return;
    }

    const cors = corsHeaders(req);
    for (const [key, value] of Object.entries(cors)) res.setHeader(key, value);
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { ...cors, 'Cache-Control': 'no-store' });
      res.end();
      return;
    }

    // 所有 POST 必须是 application/json：跨站表单无法伪造，跨站 fetch 会先触发 CORS 预检。
    if (req.method === 'POST') {
      const type = String(req.headers['content-type'] ?? '').toLowerCase();
      if (!type.startsWith('application/json')) {
        sendJson(res, 415, { error: 'content-type must be application/json' });
        return;
      }
      // 本地服务不开放跨域：只接受 Magpie 窗口、magpie web 沙盒页与本机来源。
      const origin = String(req.headers.origin ?? '');
      if (!isAllowedOrigin(origin)) {
        sendJson(res, 403, { error: 'cross-origin refused' });
        return;
      }
    }

    if (req.method === 'GET' && (routePath === '/' || routePath === '/ui.html')) {
      const html = fs.readFileSync(uiFile);
      res.writeHead(200, {
        ...cors,
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': CSP,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(html);
      return;
    }

    if (req.method === 'GET' && routePath === '/api/status') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(serviceStatus()));
      return;
    }

    if (req.method === 'GET' && routePath === '/api/snapshot') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ts: now(), snapshot: collector?.snapshot ?? null }));
      return;
    }

    if (req.method === 'GET' && routePath === '/api/health') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, service: 'magpie-hud', build: PLUGIN_BUILD, ts: now() }));
      return;
    }

    if (req.method === 'POST' && routePath === '/api/action') {
      const body = await readBody(req);
      const action = String(body.action ?? '');
      if (action === 'start') return sendJson(res, 200, await hud.start());
      if (action === 'stop') return sendJson(res, 200, await hud.stop());
      if (action === 'restart') return sendJson(res, 200, await hud.restart());
      if (action === 'show' || action === 'hide' || action === 'toggle') {
        return sendJson(res, 200, await hud.window(action));
      }
      sendJson(res, 400, { error: `未知操作: ${action || '(空)'}` });
      return;
    }

    if (req.method === 'POST' && routePath === '/api/config') {
      const body = await readBody(req);
      const patch = body.patch && typeof body.patch === 'object' ? body.patch : body;
      sendJson(res, 200, await hud.configure(patch));
      return;
    }

    if (req.method === 'POST' && routePath === '/api/reset-position') {
      sendJson(res, 200, await hud.resetPosition());
      return;
    }

    sendJson(res, 404, { error: 'not found' });
  }

  return {
    server,
    /** @param {number} port */
    listen(port, host = '127.0.0.1') {
      return new Promise((resolve, reject) => {
        const onError = (err) => {
          server.off('listening', onListening);
          reject(err);
        };
        const onListening = () => {
          server.off('error', onError);
          resolve({ port: server.address().port, host });
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port, host);
      });
    },
    close() {
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
