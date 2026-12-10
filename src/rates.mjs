// 实时速率与近 5 分钟平均：采样窗口、真实 out 环形缓冲，全部纯函数。

const SAMPLE_WINDOW_MS = 3000;
const MAX_SAMPLE_GAP_MS = 5000;
const AVG_WINDOW_MS = 300_000;
const MAX_COMPLETIONS = 5000;

/** 创建速率追踪器。 */
export function createRateTracker() {
  return {
    samples: new Map(), // routeId -> [{ estTok, contentAt }]
    completions: [], // [{ routeId, out, at, rate }] 环形缓冲
    seenCompletionIds: new Set(), // 已并入完成缓冲的 route_id
  };
}

/**
 * 记录一条进行中路由的采样（estTok + contentAt）。
 * 只保留最近 3 秒采样；与上一采样间隔 >5s 时丢弃历史重新采样。
 * @param {object} tracker
 * @param {object} route trace 中的单条路由
 * @param {number} [now] 当前时间（毫秒）
 */
export function addSample(tracker, route, now = Date.now()) {
  if (!route || route.id == null || route.done === true) return;
  if (typeof route.estTok !== 'number' || typeof route.contentAt !== 'number') return;
  const arr = tracker.samples.get(route.id) ?? [];
  const cutoff = now - SAMPLE_WINDOW_MS;
  while (arr.length && arr[0].contentAt < cutoff) arr.shift();
  const last = arr[arr.length - 1];
  if (last && route.contentAt - last.contentAt > MAX_SAMPLE_GAP_MS) {
    arr.length = 0; // 间隔异常大，旧采样无效
  }
  arr.push({ estTok: route.estTok, contentAt: route.contentAt });
  tracker.samples.set(route.id, arr);
}

/**
 * 单条路由实时速率（tok/s），采样不足或间隔无效时返回 null。
 * @param {object} tracker
 * @param {any} routeId
 * @param {number} [now]
 * @returns {number|null}
 */
export function routeRate(tracker, routeId, now = Date.now()) {
  const arr = tracker.samples.get(routeId);
  if (!arr || arr.length < 2) return null;
  const last = arr[arr.length - 1];
  if (now - last.contentAt > SAMPLE_WINDOW_MS) return null; // 采样已过期
  const prev = arr[arr.length - 2];
  const dt = last.contentAt - prev.contentAt;
  if (dt <= 0 || dt > MAX_SAMPLE_GAP_MS) return null;
  return (last.estTok - prev.estTok) / (dt / 1000);
}

/**
 * 全局实时速率 = 所有进行中路由速率之和。
 * @param {object} tracker
 * @param {object[]} routes 进行中路由列表
 * @param {number} [now]
 * @returns {{ total: number, byRoute: Record<string, number> }}
 */
export function realtimeRate(tracker, routes, now = Date.now()) {
  const byRoute = {};
  let total = 0;
  for (const route of routes) {
    const rate = routeRate(tracker, route.id, now);
    if (rate != null) {
      byRoute[String(route.id)] = rate;
      total += rate;
    }
  }
  return { total, byRoute };
}

/**
 * 完成路由的真实速率：out / ((ms - ttft) / 1000)。
 * ms - ttft <= 0 时返回 null，不用 out/ms 替代。
 * @param {object} route
 * @returns {number|null}
 */
export function completionRate(route) {
  if (!route || typeof route.out !== 'number') return null;
  const decodeMs = (route.ms ?? 0) - (route.ttft ?? 0);
  if (decodeMs <= 0) return null;
  return route.out / (decodeMs / 1000);
}

/**
 * 记录一条完成路由：真实 out 与完成时刻压入环形缓冲，按 route_id 去重。
 * @param {object} tracker
 * @param {object} route
 * @param {number} [now]
 * @returns {number|null} 该条真实速率
 */
export function recordCompletion(tracker, route, now = Date.now()) {
  if (!route || route.id == null || route.done !== true) return null;
  tracker.samples.delete(route.id);
  if (tracker.seenCompletionIds.has(route.id)) return null;
  tracker.seenCompletionIds.add(route.id);
  const at = typeof route.contentAt === 'number' ? route.contentAt : now;
  const out = typeof route.out === 'number' ? route.out : 0;
  const rate = completionRate(route);
  tracker.completions.push({ routeId: route.id, out, at, rate });
  if (tracker.completions.length > MAX_COMPLETIONS) tracker.completions.shift();
  return rate;
}

/**
 * 把 requests 接口回补的行按 route_id 去重并入完成缓冲。
 * 时间戳无法解析的行直接丢弃（不用 now 兜底，否则会全部算作「刚刚完成」，
 * 使 5 分钟平均速率虚高数倍）；落在 5 分钟窗口外的行同样不进缓冲。
 * @param {object} tracker
 * @param {object[]} rows
 * @param {number} [now]
 * @returns {object[]} 实际新增的条目
 */
export function addRequestRows(tracker, rows, now = Date.now()) {
  const added = [];
  for (const row of rows ?? []) {
    const id = row?.route_id;
    if (id == null || tracker.seenCompletionIds.has(id)) continue;
    tracker.seenCompletionIds.add(id);
    const entry = {
      routeId: id,
      out: typeof row.out === 'number' ? row.out : 0,
      at: typeof row.t === 'number' ? row.t : now,
      rate: null,
    };
    tracker.completions.push(entry);
    added.push(entry);
    if (tracker.completions.length > MAX_COMPLETIONS) tracker.completions.shift();
  }
  return added;
}

/**
 * 近 5 分钟平均输出速率 = 窗口内 out 总和 / 300 秒。
 * @param {object} tracker
 * @param {number} [now]
 * @returns {number}
 */
export function avg5m(tracker, now = Date.now()) {
  const cutoff = now - AVG_WINDOW_MS;
  let sum = 0;
  for (const entry of tracker.completions) {
    if (entry.at >= cutoff) sum += entry.out;
  }
  return sum / (AVG_WINDOW_MS / 1000);
}

/** 丢弃窗口外的完成条目，控制长期运行内存。 */
export function pruneCompletions(tracker, now = Date.now()) {
  const cutoff = now - AVG_WINDOW_MS;
  tracker.completions = tracker.completions.filter((entry) => entry.at >= cutoff);
}
