// 启动器：把 Electron 缓存固定到 E 盘，再以当前目录启动 Electron。

import { spawn } from 'node:child_process';
import electronPath from 'electron';

process.env.ELECTRON_CACHE ??= 'E:\\DevCaches\\electron-cache';
process.env.ELECTRON_MIRROR ??= 'https://registry.npmmirror.com/-/binary/electron/';

const child = spawn(electronPath, ['.', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: process.env,
});

child.on('error', (err) => {
  console.error('启动 Electron 失败:', err);
  process.exit(1);
});

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
