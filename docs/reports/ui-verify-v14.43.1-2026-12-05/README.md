# UI 真机验证证据（v14.43.1 · 2026-12-05）

复审报告 §9.5 的原始证据。headless Chromium 持久上下文装载扩展（方法同 `scripts/package-smoke.mjs`），
分别以仓库根（源码树形态）与 `dist/`（构建产物）为扩展目录运行。结论：全部检查项通过。

| 文件 | 内容 |
| --- | --- |
| `ui-sourcetree-banner.png` | 仓库根直载：右上角横幅"扩展被装载自未构建的源码目录…"，徽章 0 |
| `ui-dist-list.png` | dist：列表好评率徽章 8 个，无横幅 |
| `ui-llm-probe-insecure.png` | 设置页"测试连接"：非 https 远程端点被后台准入拒绝，error 样式 |
| `ui-llm-probe-unreachable.png` | 不可达端点归一为"Failed to fetch" |
| `ui-llm-probe-local-refused.png` | 本地端点（预授予 host 权限、端口关闭）：有界返回"连接失败" |
| `ui-llm-probe-local-pending.png` | 本地端点未预授予：权限申请挂起于"测试中..."（headless 无授权弹窗） |
| `ui-llm-temp-after.png` | 修复后 LLM Temperature：标签"0.3"、手输框"30"（滑块组仍无样式，见报告 9.3 l） |
| `result-ui-verify.txt` / `result-ui-verify-llm.txt` / `result-ui-temp-probe.txt` | 三次运行的逐项结果（页内耗时时间线） |
| `probes/*.mjs.txt` | 探针脚本（存档，未入库为代码；复现时去掉 `.txt` 后 `node <脚本> <仓库根> <输出目录>`） |

页内耗时口径：MutationObserver + `sendMessage` 包装在页面内计时（点击事件 → 结果文案），不含自动化的
点击 / 轮询开销。实测：准入拒绝 2ms、不可达 71ms、本地连接被拒 27ms。

未覆盖：有头浏览器的授权弹窗交互（用户点"允许"后的结果）。
