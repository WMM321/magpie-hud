// Magpie 启动器插件：插件宿主启动时与之后每 respawnSeconds 秒检查 HUD 心跳，
// 不在就 detached 拉起；只负责看护，停用插件不会结束已在运行的 HUD。

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_STALE_SECONDS, shouldLaunch } from './decide.mjs';
import { resolveExe } from './exe.mjs';

const TAG = '[magpie-hud-launcher]';
const DEFAULT_RESPAWN_SECONDS = 30;

/**
 * @param {{options?: Record<string, unknown>, onDispose?: (fn: () => void) => void}} [ctx]
 * @returns {Promise<() => void>} dispose：清定时器，不杀 HUD
 */
export default async function magpieHudLauncher(ctx = {}) {
  const options = /** @type {Record<string, unknown>} */ (ctx.options ?? {});
  const enabled = options.enabled !== false;
  const respawnSeconds = positiveNumber(options.respawnSeconds, DEFAULT_RESPAWN_SECONDS);
  const staleSeconds = positiveNumber(options.staleSeconds, DEFAULT_STALE_SECONDS);
  const loadedAt = Date.now();
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const heartbeatFile = path.join(appData, 'magpie-hud', 'alive');

  /** @type {NodeJS.Timeout | null} */
  let timer = null;
  let stopped = false;
  let missingLogged = false;
  let envMissingLogged = false;
  /** @type {string | null} */
  let lastDecision = null;

  const log = (/** @type {string} */ message) => console.log(TAG, message);

  const launch = (/** @type {string} */ exe) => {
    try {
      // 交给系统 shell（explorer）创建进程：插件宿主用 Job Object 管子进程，
      // 直接 spawn/cmd start 都会随宿主重启被连带结束；explorer 在宿主作业之外拉起窗口。
      const child = spawn('explorer.exe', [exe], { detached: true, stdio: 'ignore' });
      child.on('error', (err) => log(`拉起失败: ${err.message}`));
      child.unref();
      log(`已拉起 HUD（${exe}）`);
    } catch (err) {
      log(`拉起失败: ${/** @type {Error} */ (err).message}`);
    }
  };

  const tick = () => {
    if (stopped || !enabled) return;
    const { exe, source } = resolveExe({
      env: process.env,
      optionExe: typeof options.exePath === 'string' ? options.exePath : '',
      localAppData: process.env.LOCALAPPDATA || '',
    });
    // MAGPIE_HUD_EXE 指向不存在的文件时只提示一次，随后按优先级继续回落。
    if (process.env.MAGPIE_HUD_EXE && source !== 'MAGPIE_HUD_EXE' && !envMissingLogged) {
      envMissingLogged = true;
      log(`MAGPIE_HUD_EXE 指向的文件不存在（${process.env.MAGPIE_HUD_EXE}），按优先级回落`);
    }
    if (source === 'MAGPIE_HUD_EXE') envMissingLogged = false;
    if (!exe) {
      if (!missingLogged) {
        missingLogged = true;
        log('未找到 HUD 可执行文件（已查 MAGPIE_HUD_EXE、exePath、%LOCALAPPDATA%\\Programs\\magpie-hud、E 盘构建产物），暂不拉起');
      }
      return;
    }
    missingLogged = false;

    const heartbeat = readHeartbeat(heartbeatFile);
    const alive = isAlive(heartbeat?.pid);
    const decision = shouldLaunch(heartbeat, { now: Date.now(), alive, loadedAt, staleSeconds });
    if (decision !== lastDecision) {
      lastDecision = decision;
      if (decision === 'running') log('HUD 正在运行，保持不动');
      if (decision === 'quit-by-user') log('用户已在托盘主动退出，本次加载期间不再拉起');
    }
    if (decision === 'launch') launch(exe);
  };

  const dispose = () => {
    if (stopped) return;
    stopped = true;
    if (timer) clearInterval(timer);
    timer = null;
    log('看护已停止（已在运行的 HUD 保持不动）');
  };

  if (typeof ctx.onDispose === 'function') {
    try {
      ctx.onDispose(dispose);
    } catch (err) {
      log(`注册 onDispose 失败: ${/** @type {Error} */ (err).message}`);
    }
  }

  tick();
  if (enabled) {
    timer = setInterval(tick, respawnSeconds * 1000);
    timer.unref?.();
  }

  return dispose;
}

/**
 * @param {unknown} value
 * @param {number} fallback
 */
function positiveNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * @param {string} file
 * @returns {import('./decide.mjs').Heartbeat | null}
 */
function readHeartbeat(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * EPERM 也算存活（进程存在但当前用户无权限探测）。
 * @param {unknown} pid
 */
function isAlive(pid) {
  if (!Number.isInteger(pid) || /** @type {number} */ (pid) <= 0) return false;
  try {
    process.kill(/** @type {number} */ (pid), 0);
    return true;
  } catch (err) {
    return /** @type {NodeJS.ErrnoException} */ (err).code === 'EPERM';
  }
}
