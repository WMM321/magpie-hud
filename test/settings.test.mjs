import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_SETTINGS,
  clampOpacity,
  normalizeSettings,
  loadSettings,
  saveSettings,
  isVisibleOnAnyDisplay,
  resolveStartBounds,
} from '../src/settings.mjs';

test('不透明度夹到 40%–100%', () => {
  assert.equal(clampOpacity(0.2), 0.4);
  assert.equal(clampOpacity(1.5), 1);
  assert.equal(clampOpacity(0.833), 0.83);
});

test('normalizeSettings 合并默认值并钳制尺寸', () => {
  const settings = normalizeSettings({ width: 100, height: 9999, opacity: 2 });
  assert.equal(settings.width, 320);
  assert.equal(settings.height, 4000);
  assert.equal(settings.opacity, 1);
  assert.equal(settings.alwaysOnTop, true);
});

test('normalizeSettings 对损坏输入回退默认值', () => {
  assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings('bad'), DEFAULT_SETTINGS);
});

test('loadSettings 文件不存在时回退默认值', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'magpie-hud-settings-'));
  const settings = loadSettings(path.join(dir, 'missing.json'));
  assert.deepEqual(settings, DEFAULT_SETTINGS);
});

test('loadSettings 文件损坏时回退默认值', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'magpie-hud-settings-'));
  const file = path.join(dir, 'settings.json');
  fs.writeFileSync(file, '{broken', 'utf8');
  assert.deepEqual(loadSettings(file), DEFAULT_SETTINGS);
});

test('saveSettings 原子写入后可读回', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'magpie-hud-settings-'));
  const file = path.join(dir, 'nested', 'settings.json');
  saveSettings(file, { ...DEFAULT_SETTINGS, opacity: 0.55, clickThrough: true });
  const loaded = loadSettings(file);
  assert.equal(loaded.opacity, 0.55);
  assert.equal(loaded.clickThrough, true);
  assert.equal(fs.existsSync(`${file}.${process.pid}.tmp`), false);
});

test('可见性判断要求任一边重叠至少 40px', () => {
  const displays = [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }];
  assert.equal(isVisibleOnAnyDisplay({ x: 100, y: 100, width: 380, height: 168 }, displays), true);
  assert.equal(isVisibleOnAnyDisplay({ x: 1915, y: 100, width: 380, height: 168 }, displays), false);
  assert.equal(isVisibleOnAnyDisplay({ x: 5000, y: 5000, width: 380, height: 168 }, displays), false);
});

test('位置不可见时拉回主屏中心', () => {
  const primary = { workArea: { x: 0, y: 0, width: 1920, height: 1080 } };
  const displays = [primary];
  const bounds = resolveStartBounds({ x: 9000, y: 9000, width: 380, height: 168 }, displays, primary);
  assert.equal(bounds.x, Math.round((1920 - 380) / 2));
  assert.equal(bounds.y, Math.round((1080 - 168) / 2));
  assert.equal(bounds.width, 380);
  assert.equal(bounds.height, 168);
});

test('上次位置仍可见时沿用', () => {
  const primary = { workArea: { x: 0, y: 0, width: 1920, height: 1080 } };
  const bounds = resolveStartBounds({ x: 100, y: 120, width: 380, height: 168 }, [primary], primary);
  assert.deepEqual(bounds, { x: 100, y: 120, width: 380, height: 168 });
});
