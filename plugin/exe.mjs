// HUD 可执行文件定位：优先级固定，存在性检查可注入以便单测。

import fs from 'node:fs';
import path from 'node:path';

export const FALLBACK_EXE = '';

/**
 * 按 exePath → MAGPIE_HUD_EXE → %LOCALAPPDATA%\Programs\magpie-hud → fallback 的顺序取第一个存在的路径。
 * @param {{env?: Record<string, string | undefined>, optionExe?: string, localAppData?: string, fallback?: string, exists?: (file: string) => boolean}} [input]
 * @returns {{exe: string | null, source: string}}
 */
export function resolveExe({
  env = {},
  optionExe = '',
  localAppData = '',
  fallback = FALLBACK_EXE,
  exists = fs.existsSync,
} = {}) {
  const candidates = [
    ['exePath', optionExe],
    ['MAGPIE_HUD_EXE', env.MAGPIE_HUD_EXE],
    ['localAppData', localAppData ? path.join(localAppData, 'Programs', 'magpie-hud', 'Magpie HUD.exe') : ''],
    ['fallback', fallback],
  ];
  for (const [source, candidate] of candidates) {
    if (typeof candidate === 'string' && candidate.trim() !== '' && exists(candidate)) {
      return { exe: candidate, source };
    }
  }
  return { exe: null, source: 'none' };
}
