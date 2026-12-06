# 整模块调整与配置检查：实施验收记录

日期：2026-12-03。对应方案 R1.2；仅修改文件，未执行 git add、commit 或 push。

## 验证结果

| 验证 | 结果 |
| --- | --- |
| 全部 Python 测试 | 89 项通过，31.662 秒 |
| 整模块编辑浏览器验收 | 标准缩略图、独立预览、应用、撤销／重做、3D、保存重开通过；没有外部 AI 调用 |
| V3 三案浏览器验收 | 三个互异真实计算结果、发送许可、视觉评价、采用、撤销、概念书、保存重开通过 |
| 采用 AI 后再次编辑 | 保留 AI 来源、整模块调整、清除当前过期概念书、新版保存并重开通过；未追加模型请求 |
| 既有入口与地板验收 | 入口选择／删除／失败不变／撤销／保存重开；混凝土地板底面、材质及透明合成捕获通过 |
| 新增模块专项 | 11 项：全部 A/B/C 番手、锁、伪造数据、跨面、实际色带、竖贴台地、右起／裁切／冷库／顶部银带、旧任务绑定和 HTTP 原子性 |
| 前端语法及补丁空白 | 新模块、UI、候选卡语法检查及 git diff --check 通过 |

测试使用隔离临时数据库和本地模拟多模态提供者。没有重写用户案件、没有重启用户的业务服务、没有进行本次真实收费 API 调用。测试不等于所有自然语言都保证产生三案，也不等于客户品牌审批。

现有服务测试在 Python 3.14 下对预期 HTTP 错误出现 ResourceWarning（未即时关闭的既有测试响应），测试断言全部通过；本次新增 HTTP 错误响应测试显式关闭响应。

## 实施对应关系

| 文件 | 本次职责 |
| --- | --- |
| `engine/module_integrity.py` | 标准图库、真实模块位置／番手／板位／合法覆盖验证，不信任前端结果或 trace 标签 |
| `engine/intent_manual.py` | 同案件不可变来源、整模块稀疏替换、旧锁显式解除、未选区域不变、过期评价处理 |
| `engine/pattern_adjacency.py` | 实际裁片连续色带、横向同号、竖向重复、六格千鸟检查；确定性有预算联合选择 |
| `engine/intent_v3.py` | 新 V3 联合选择器、实际改板数代价、原色量软参考、独立最终检查 |
| `engine/intent.py`、`engine/intent_design.py`、`engine/intent_rules.py` | 新 V1/V2/公共边界也执行标准图块校验，旧锁限制候选，不覆盖标准位图 |
| `engine/intent_runs.py`、`engine/intent_multimodal.py` | 收费调用前检查、模型输入标准位图与适用配置规则、新提示词／引擎版本 |
| `server.py` | 模块查询与预览接口、普通计算／新保存校验、来源与案件隔离、历史／分岔重放 |
| `web/module-editor.js`、`web/ui.js`、`web/style.css` | 整模块选取、橙色范围、番手卡、预览／取消／应用、撤销／重做、原子更新 |
| `web/intent-patterns.js` | 工程、标准图块、配置、P.20、视觉评价分开显示 |
| `engine/formats.py` | GLB／DXF／数量表携带当前派生结果和模块调整来源 |
| `tests/test_module_edit.py` | 新模块单元与服务边界测试 |
| `tests/test_intent_candidates.py` | 将旧测试中会制造非标准位图的锁改成真实相容锁；保留固定条件断言 |
| `tests/acceptance/module-edit.cjs`、`tests/acceptance/intent-patterns.cjs` | 真实浏览器整模块流程、采用 AI 后再编辑与保存 |

工作区原本已有较多尚未提交的历史修改；上表说明本次实现相关文件，不代表 VS Code 中所有 M／U 均由本次产生。未清理或覆盖先前工作。

## 兼容和检查范围

- 原几何、开口裁切、板 ID、3D 材质与 Mask 管线继续复用。本次没有为邻接规则重写基础裁切器。
- 新服务计算／保存和 AI 入口执行标准图块校验。低层布局函数保留历史解释能力；不能把调用低层函数得到的对象直接当作新合规设计发布。
- 新邻接联合求解器用于 V3。旧 V1/V2 不被偷偷替换成新构图算法；它们的新输出仍须经过公共标准图块校验。
- 历史存档原样可查看／导出；不破坏性迁移。旧锁冲突的新保存会明确拒绝，需显式整模块标准化。原标准相容的锁继续有效。
- 未配置新策略的旧 V3 任务保留原条件摘要，可继续读取；旧候选没有新配置检查时显示未复核，不能冒称新版检查通过。
- 全银 0 号连续允许；竖贴横向台地 `555` 允许；横贴非零同号和真正跨越阈值的色带分别检查。阈值默认 2，范围 2–8，是产品设置。
- 既有配置问题允许逐步修复，但不得新增问题。未修改模块不能自动重排或减色。
- 选择器采用确定性束搜索、宽度 96；找到结果标为预算内可行，未找到不宣称数学无解。新案必须有可见变化且通过互异筛选。
- 没有新增通用 18% 色率限制。真实项目限制、预算和固定条件继续适用。
- 余白尺度、上强下弱和远景效果未被包装成完整自动认证；候选界面明确提示另行确认。

## 复验命令

在项目目录执行 Python 测试：

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -p 'test_*.py' -q
```

浏览器脚本需要已有 Playwright 和 Chrome。本次使用本机已安装依赖运行，没有安装或升级项目依赖：

```sh
NODE_PATH=/Users/weishaofeng/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules node tests/acceptance/module-edit.cjs
NODE_PATH=/Users/weishaofeng/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules node tests/acceptance/intent-patterns.cjs
NODE_PATH=/Users/weishaofeng/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules node tests/acceptance/floor-entrance.cjs
```

脚本各自启动临时服务和临时数据库，结束自动清理；使用 18976、18975、18974 端口。操作系统或沙箱须允许回环监听。

具体业务操作见 [整模块调整使用方法](../AI方案采用后整模块调整_使用方法_CN.md)。
