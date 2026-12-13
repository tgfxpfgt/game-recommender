import { test, expect, vi } from 'vitest';
/**
 * 游戏雷达 Game Radar - 测试：测试开销历史与异常发现 / Test Cost History Tests
 *
 * v14.28.11（用户指令 2026-11-12）：gate 步骤耗时历史（gitignored jsonl）+
 * 滚动中位数异常告警——拦静态预算 cap 之下的缓慢漂移。本套件锁纯函数语义：
 * 中位数 / 可判定条件（样本数、噪声下限、失败运行排除）/ 1.5× 异常阈值 /
 * 记录写入（可注入路径）。
 */
import {
  median,
  analyzeStepCost,
  recordStepCost,
  readCostHistory,
  reportCostAnomalies,
  ANOMALY_RATIO
} from '../../scripts/test-cost-history.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('median：奇数/偶数/空数组', () => {
  expect(median([3, 1, 2])).toEqual(2);
  expect(median([4, 1, 2, 3])).toEqual(2.5);
  expect(median([])).toEqual(0);
});

test('analyzeStepCost：样本不足 5 条不可判定', () => {
  const h = [80, 82, 81, 83].map((ms) => ({ step: 'coverage:gate（新增文件行覆盖）', ms: ms * 1000, code: 0 }));
  const r = analyzeStepCost('coverage:gate（新增文件行覆盖）', 90 * 1000, h);
  expect(r.analyzable).toEqual(false);
});

test('analyzeStepCost：失败运行（code≠0）不入中位数样本', () => {
  const ok = [80, 82, 81, 83, 80].map((ms) => ({ step: 'visual（视觉回归）', ms: ms * 1000, code: 0 }));
  const bad = { step: 'visual（视觉回归）', ms: 300 * 1000, code: 1 };
  const r = analyzeStepCost('visual（视觉回归）', 82 * 1000, [...ok, bad]);
  expect(r.analyzable).toEqual(true);
  expect(r.anomaly).toEqual(false); // 失败巨慢样本被排除，中位数仍 ~81s
});

test(`analyzeStepCost：超过 ${ANOMALY_RATIO}× 中位数即异常`, () => {
  const h = [80, 82, 81, 83, 80].map((ms) => ({ step: 'E2E 冒烟（MOCK 离线）', ms: ms * 1000, code: 0 }));
  const hot = analyzeStepCost('E2E 冒烟（MOCK 离线）', 130 * 1000, h); // 中位数 81s，130s ≈ 1.60×
  expect(hot.analyzable).toEqual(true);
  expect(hot.anomaly).toEqual(true);
  const normal = analyzeStepCost('E2E 冒烟（MOCK 离线）', 90 * 1000, h); // ≈1.11×
  expect(normal.anomaly).toEqual(false);
});

test('analyzeStepCost：中位数低于 10s 噪声下限不判定', () => {
  const h = [2, 2, 2, 2, 2].map((ms) => ({ step: 'lint', ms: ms * 1000, code: 0 }));
  const r = analyzeStepCost('lint', 8 * 1000, h); // 4× 于 2s 中位数，但低于噪声下限
  expect(r.analyzable).toEqual(false);
});

test('recordStepCost/readCostHistory：追加可读回 + 损坏行容错', () => {
  // v14.31.3（CodeQL insecure-temporary-file）：mkdtempSync 唯一目录（crypto 级
  // 随机后缀）——Math.random 仍被判定不可预测性不足，改 fs 标准临时目录原语
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gr-costs-test-'));
  const tmp = path.join(tmpDir, 'costs.jsonl');
  try {
    fs.writeFileSync(tmp, '{"broken json\n', 'utf-8'); // 预置损坏行
    recordStepCost('fast', 'lint', 1234, 0, tmp);
    recordStepCost('fast', 'lint', 2345, 1, tmp);
    const rows = readCostHistory(tmp);
    expect(rows.length).toEqual(2);
    expect(rows[0]).toEqual({ ts: expect.any(Number), mode: 'fast', step: 'lint', ms: 1234, code: 0 });
    expect(rows[1].code).toEqual(1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('reportCostAnomalies：只与同门禁模式的历史比较（v14.43.1 全量门误报修复）', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gr-costs-mode-'));
  const tmp = path.join(tmpDir, 'costs.jsonl');
  const step = 'verify:mutations（缺陷回放：放回必须变红）';
  try {
    // fast 历史 = 变更面口径（中位数 17s）；full 历史 = 全量范围（中位数 184s）
    for (const ms of [15000, 18000, 16000, 19000, 17000]) recordStepCost('fast', step, ms, 0, tmp);
    for (const ms of [180000, 190000, 185000, 182000, 184000]) recordStepCost('full', step, ms, 0, tmp);
    const logs = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((m) => logs.push(String(m)));
    try {
      // 全量门回放 200s：与 fast 历史混比约 2×（旧实现必误报），只比同模式约 1.09×
      reportCostAnomalies('full', [{ step, ms: 200000, code: 0 }], new Set(), tmp);
      expect(logs.join('\n')).not.toContain('⚠️');
      // 同模式内的真异常仍要报：fast 回放 60s ≈ 同模式中位数的 3.5×
      reportCostAnomalies('fast', [{ step, ms: 60000, code: 0 }], new Set(), tmp);
      expect(logs.join('\n')).toContain('⚠️');
    } finally {
      spy.mockRestore();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
