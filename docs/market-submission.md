# 发布与市场投稿准备

本文件记录 `dsh-sidebar-active` 在 GitHub 发布、投 `awesome-dsh-plugin` 市场前的检查项和可直接套用的模板。公开仓库：<https://github.com/nana-no-lab/dsh-sidebar-active>（v0.7.0）。

## 1. GitHub 仓库

建议把**本目录（`plugins/dsh-sidebar-active`）的全部内容作为仓库根目录**推送，而不是把整个工作区推上去——市场 CI 会从仓库根读取 `package.json`。

- 仓库名：`dsh-sidebar-active`
- 可见性：公开（市场 CI 需要匿名读取仓库）
- Topic：`dsh-plugin`（市场要求）
- 仓库年龄：创建满 **1 天**后才能过自动检查；先建仓推送，第二天再投 PR 即可。
- 仓库描述（About）：`A compact Active group for the DSH sidebar with group-local retention, fixed sidebar block order, archiving with confirmation and undo, subagent roll-up, inline approvals and Alt+J/K cycling.`
- 不需要先发 npm；`package.json` 已声明 `dsh.bundle` + `cordis.patch.yml`，市场按源码安装。如果未来要 `npm publish`，再把 `"private": true` 改成 `false` 并补 `repository` 等字段。
- `node_modules/` 与 `*.tgz` 已在 `.gitignore`，不要提交。

推送前在插件目录执行：

```sh
npm run check
npm test          # 28 项全部通过
npm pack --dry-run
```

## 2. 市场条目（`awesome-dsh-plugin`）

投稿方式是向 `awesome-dsh-plugin/awesome-dsh-plugin` 开一个只新增一个 YAML 文件的 PR：

```yaml
url: https://github.com/nana-no-lab/dsh-sidebar-active
name: nana-no-lab/dsh-sidebar-active
category: ui
icon: https://raw.githubusercontent.com/nana-no-lab/dsh-sidebar-active/main/assets/icon-180.png
description:
  en: A compact collapsible Active group for the DSH sidebar with running, waiting and unread sessions, group-local retention for finished rows, a fixed order of native pinned block, Active group and ordinary conversations, session archiving that lists active work in a confirmation popover and offers undo, subagent roll-up, inline approvals, and Alt+J / Alt+K cycling.
  zh: 在 DSH 左侧栏提供一个可折叠的“进行中”分组，汇总运行中、等待处理和未读完成的会话；分组顺序固定为原生置顶、进行中、普通会话，已完成会话可在分组内暂留，归档前用确认浮层列出会被停止的工作并在成功后支持撤销，另有子代理归并展开、行内审批及 Alt+J / Alt+K 循环跳转。
```

- 文件名：`data/plugins/nana-no-lab__dsh-sidebar-active.yml`。
- YAML 里不要放注释。
- `category: ui` 贴合“侧栏界面 + 快捷操作”的实际用途；市场允许类别调整，由维护者按实际归类。
- 描述只陈述功能，不用“最好/唯一”等营销词。上面英文一行以句号结尾，且不含 `: `，可直接通过格式检查。
- `icon` 已指向 GitHub 托管的 180×180 PNG：`assets/icon-180.png`（由 `icon.svg` 导出）。
- 截图已声明在仓库根 `screenshots.json`：`assets/screenshot-1-merge.png`、`assets/screenshot-2-flat.png`、`assets/screenshot-3-pin.png`、`assets/screenshot-4-archive.png`，均为 1200×760、虚构演示会话，不含真实对话或账号信息。

## 3. 投稿前自查清单

- [x] 仓库根 `package.json` 声明 `dsh.bundle.patch` 与 `dsh.client`（不是只有 `dsh.client`）。
- [x] `cordis.patch.yml` 在根目录，`id` 与 `name` 正确。
- [x] 真实可运行代码（`lib/client.js` 约 2200 行，零运行时依赖；Host 为合法空入口）。
- [x] `npm run check`、`npm test`（28 项）全部通过。
- [x] MIT `LICENSE`、`CHANGELOG.md`、完整中文 README + English summary。
- [x] 运行时零依赖、不注册路由；隐私说明列清只写本地界面偏好。
- [x] 创建公开 GitHub 仓库并推送本目录内容。
- [x] 给仓库加 `dsh-plugin` topic。
- [ ] 等仓库创建满 1 天后提交条目 PR（fork → 新增 `data/plugins/<owner>__dsh-sidebar-active.yml` → PR；不加 README 改动）。
- [x] 位图 `icon-180.png` 与四张界面示意图，并写入 `screenshots.json`。

## 4. 投稿前建议保留的证据

- `npm test` 输出（28 项通过）。
- 真实 DSH 窗口截图：归并态父行（蓝点但无“运行中”文字）、右键菜单两项及对勾、选中子代理缩进与完成色变灰。
- 版本记录 `CHANGELOG.md`；后续若市场收录，活跃维护会被定期检查，失效或长期无更新会被移除。

## 5. 本项目可对外陈述的功能事实（勿写进市场描述）

- **独立完成**：仓库结构、`dsh.bundle` + `dsh.client` manifest、MIT 许可、CHANGELOG、中文 README 与英文摘要、28 项测试均已齐备。
- **功能范围**：进行中会话分组（客户端热重载单实例保护）、稳定区块顺序（原生置顶 → 进行中 → 普通会话；宿主重挂原生置顶块后用 MutationObserver 归位，CSS order 兜底）、分组内暂留（图钉图标，已完成/空闲仍留在“进行中”并显示“已暂留”标记；只在本组排在前面，不读写原生置顶状态；偏好从旧 `pinned.v1` 自动迁到 `retained.v1`）、会话归档（调用宿主 `uiWorkspace.archiveSession`；活跃工作用锚定浮层列出具体任务，确认后 `{ stopActivity: true }`；失败可重试；成功后弹“撤销”提示并调用宿主 `unarchiveSession`，撤销失败可重试）、触屏/窄屏“更多操作”菜单、子代理归并（`+N` 展开/收起）、平铺子代理模式、选中子代理始终留在父行下、行内批准/拒绝、`Alt+J` / `Alt+K` 循环、主题色与已读退色、界面偏好本地持久化。
- **发布条件**：仓库公开创建满 1 天、加 `dsh-plugin` topic、`npm run check` 与 `npm test` 全部通过即可提交条目 PR；市场推广可另备干净的界面截图与 180×180 位图 icon。
