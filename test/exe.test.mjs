import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { resolveExe } from '../plugin/exe.mjs';

const LOCAL_APP_DATA = 'C:\\Users\\tester\\AppData\\Local';
const LOCAL_EXE = path.join(LOCAL_APP_DATA, 'Programs', 'magpie-hud', 'Magpie HUD.exe');
const FALLBACK_EXE = 'D:\\build\\win-unpacked\\Magpie HUD.exe';

function existsOnly(...files) {
  const set = new Set(files);
  return (file) => set.has(file);
}

test('MAGPIE_HUD_EXE 优先级最高', () => {
  const envExe = 'D:\\custom\\HUD.exe';
  const result = resolveExe({
    env: { MAGPIE_HUD_EXE: envExe },
    optionExe: 'E:\\option\\HUD.exe',
    localAppData: LOCAL_APP_DATA,
    fallback: FALLBACK_EXE,
    exists: existsOnly(envExe, 'E:\\option\\HUD.exe', LOCAL_EXE, FALLBACK_EXE),
  });
  assert.deepEqual(result, { exe: envExe, source: 'MAGPIE_HUD_EXE' });
});

test('环境变量指向不存在的路径时回落到 exePath', () => {
  const result = resolveExe({
    env: { MAGPIE_HUD_EXE: 'D:\\missing\\HUD.exe' },
    optionExe: 'E:\\option\\HUD.exe',
    localAppData: LOCAL_APP_DATA,
    exists: existsOnly('E:\\option\\HUD.exe'),
  });
  assert.deepEqual(result, { exe: 'E:\\option\\HUD.exe', source: 'exePath' });
});

test('没有环境变量与选项时用 %LOCALAPPDATA% 安装路径', () => {
  const result = resolveExe({ env: {}, localAppData: LOCAL_APP_DATA, exists: existsOnly(LOCAL_EXE) });
  assert.deepEqual(result, { exe: LOCAL_EXE, source: 'localAppData' });
});

test('都没装时回落到显式传入的构建产物', () => {
  const result = resolveExe({
    env: {},
    localAppData: LOCAL_APP_DATA,
    fallback: FALLBACK_EXE,
    exists: existsOnly(FALLBACK_EXE),
  });
  assert.deepEqual(result, { exe: FALLBACK_EXE, source: 'fallback' });
});

test('全都不存在时返回 null 且不抛错', () => {
  const result = resolveExe({ env: {}, localAppData: LOCAL_APP_DATA, exists: () => false });
  assert.deepEqual(result, { exe: null, source: 'none' });
});

test('空白路径被忽略', () => {
  const result = resolveExe({
    env: { MAGPIE_HUD_EXE: '   ' },
    optionExe: '',
    localAppData: '',
    fallback: FALLBACK_EXE,
    exists: existsOnly(FALLBACK_EXE),
  });
  assert.deepEqual(result, { exe: FALLBACK_EXE, source: 'fallback' });
});
