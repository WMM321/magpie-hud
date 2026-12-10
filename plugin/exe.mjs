// HUD 可执行文件定位：优先级固定，存在性检查可注入以便单测。

import fs from 'node:fs';
import path from 'node:path';

export const FALLBACK_EXE = 'E:\\DevCaches\\magpie-hud-dist\\win-unpacked\\Magpie HUD.exe';

/**
 * 按 MAGPIE_HUD_EXE → exePath → %LOCALAPPDATA%\Programs\magpie-hud → 构建产物 的顺序取第一个存在的路径。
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
    ['MAGPIE_HUD_EXE', env.MAGPIE_HUD_EXE],
    ['exePath', optionExe],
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
