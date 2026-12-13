/**
 * 游戏雷达 Game Radar - 启动冒烟判定 / Boot-smoke Verdict（纯函数）
 *
 * v14.43.1（复审 P2-4）：tests/visual-regression.mjs 的启动冒烟页（welcome/
 * sidepanel/hub/freegames + 全部像素基线页）只断言两件事——启动期零未捕获异常、
 * 关键容器就绪。判定抽成纯函数的理由：冒烟本身是一个门禁，"门禁被改成恒通过"
 * 必须能被不依赖浏览器的单测 + 变异回放拦住（否则它退化成纯装饰无人知晓）。
 * Pure verdict for the boot-smoke gate: zero page errors AND the ready signal.
 * @param {string[]} errors 启动期未捕获异常（playwright pageerror） / page errors
 * @param {boolean} ready 就绪信号（关键容器已渲染）/ ready signal
 * @param {number} [timeoutMs] 就绪等待上限（仅用于失败文案）/ ready timeout
 * @returns {{ok: boolean, detail: string}}
 */
export function bootSmokeVerdict(errors, ready, timeoutMs = 8000) {
  const list = Array.isArray(errors) ? errors : [];
  let detail = '';
  if (list.length > 0) detail = list[0];
  else if (!ready) detail = `${timeoutMs}ms 内就绪条件未满足`;
  return { ok: list.length === 0 && ready, detail };
}
