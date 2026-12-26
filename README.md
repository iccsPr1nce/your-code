<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/banner-dark.webp" />
    <img width="100%" alt="Your Code：把 T3 Code 桌面端改成顺手的样子。右侧示意底栏 80%/90% 额度变色提醒与主对话到侧聊的跨对话引用。" src="assets/readme/banner-light.webp" />
  </picture>
</p>

<p align="center">
  <a href="https://github.com/iccsPr1nce/your-code/releases/download/v0.5.1/Your-Code-v0.5.1.zip"><b>下载 v0.5.1 前端 ZIP</b></a> |
  <a href="https://github.com/iccsPr1nce/your-code/releases">版本记录</a> |
  <a href="WORKSPACE-UI.md">使用指南</a> |
  <a href="#从源码构建">从源码构建</a> |
  <a href="#quick-start">Quick Start (EN)</a>
</p>

<p align="center">
  <a href="https://github.com/iccsPr1nce/your-code/releases/tag/v0.5.1"><img src="https://img.shields.io/badge/Release-v0.5.1-0d9488" alt="Release v0.5.1" /></a>
  <a href="https://github.com/pingdotgg/t3code/tree/v0.1.18"><img src="https://img.shields.io/badge/T3%20Code-v0.1.18-334155" alt="Based on T3 Code v0.1.18" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-2563eb" alt="MIT License" /></a>
</p>

<h3 align="center">基于 T3 Code v0.1.18 的非官方自定义前端，按你的习惯重排工作台。</h3>

<p align="center">
  在不改动上游程序的前提下，给桌面端补上额度底栏与变色提醒、侧聊和子任务入口、主侧聊双向引用、输入框用量环与 AI 项目图标。设置即时生效，随时可以切回官方前端。
</p>

<p align="center">
  <sub>非官方项目，与 T3 Tools, Inc. 无隶属关系，未经其背书，也不由其维护。<br />Unofficial custom frontend for T3 Code. Not affiliated with, endorsed by, or maintained by T3 Tools, Inc.</sub>
</p>

<p align="center">
  <img width="100%" alt="主对话里划选「没给初始值」弹出引用、在当前侧聊中提问、在新侧聊中提问，右侧是由这段引用开出的侧聊；左侧同时展示 AI 项目图标、侧聊 1 入口、5% 上下文用量环与左下角额度栏" src="assets/readme/showcase-main.webp" />
  <br />
  <sub>主对话选中回复即可追问到右侧侧聊；会话卡片的「侧聊 1」、项目名前的 AI 图标、输入框里的 5% 用量环与左下角额度栏均为 Your Code 新增。以下图例只展示本仓库改动，T3 Code 原有界面不再重复介绍。</sub>
</p>

## v0.5.1 有什么变化

**用鼠标侧键回到刚才读的那一行。** 读长回复时，可以先跳到底部看新回答，再按后退侧键回到原来的段落，按前进侧键继续看新回答。滚轮滚动不会新增记录。切换会话后再回来，仍能继续前进或后退。可在「设置 → 前端强化 → 会话与通知」关闭这项功能。

**侧聊读完后，主对话仍按最近活动排序。** 开启铃铛后，侧聊的完成时间会计入所属主对话。即使主对话很久没更新，读完刚结束的侧聊后，也能在最近的会话里找到它。子代理的完成时间不参与这项排序。

## 界面改进

<table>
  <tr>
    <td width="50%">
      <img width="100%" alt="会话卡片底部的「侧聊 1」入口与展开后的固定列表，以及侧栏顶部的通知排序铃铛" src="assets/readme/feature-sidechat.webp" />
      <br />
      <sub><b>侧聊与子任务入口。</b>会话卡片悬停预览、点击固定，蓝点表示运行中，绿点表示完成待查看；侧栏顶部铃铛可切换通知优先排序。</sub>
    </td>
    <td width="50%">
      <img width="100%" alt="侧栏底部额度栏、多环境筛选弹窗，以及额度栏布局、80%/90% 变色提醒和按服务商平均设置" src="assets/readme/feature-quota.webp" />
      <br />
      <sub><b>额度底栏与变色提醒。</b>支持筛选环境、排序 Agent、五种布局与拖动调高；已用达到 80% 显示黄底深色字，达到 90% 显示红底白字。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img width="100%" alt="输入框内嵌当前工作副本、分支和权限控件，以及 5% 上下文用量环悬停显示 token 明细" src="assets/readme/feature-composer.webp" />
      <br />
      <sub><b>输入框用量环与内嵌控件。</b>悬停查看总量、输入、缓存和输出 token；环境、工作副本、分支和权限直接收进输入框。</sub>
    </td>
    <td width="50%">
      <img width="100%" alt="AI 生成的项目图标显示在侧栏会话卡片、顶部面包屑和项目选择器列表中" src="assets/readme/feature-icons.webp" />
      <br />
      <sub><b>AI 项目图标。</b>可手动生成 256×256 图标，新建项目时自动生成默认关闭，缓存在本机 IndexedDB，不往仓库写文件。</sub>
    </td>
  </tr>
</table>

**侧聊转为主对话。** 侧聊最后一轮完成后，点击右上角的分叉按钮，即可将侧聊记录带入同一项目下的新对话。原侧聊默认保留，可在「设置 → 前端强化 → 会话与通知」开启自动归档。有未发送的草稿或新任务时，原侧聊仍会保留。

**引用与批注。** 在主对话里选中助手回复，可以选「在当前侧聊中提问」或「在新侧聊中提问」；在侧聊里选中回复，也能「引用到主对话」，或者点标题旁的「复制侧聊链接」粘贴到其他会话里引用。跨对话引用只追加到目标输入框，保留原有草稿、不自动发送，并支持附带批注。对话里的自包含 HTML 报告也能直接划选文字引用，点引用可跳回报告对应位置。划词引用弹窗默认跟随鼠标松手位置并向右偏移（不压在指针下误触），也可在「设置 → 前端强化 → 会话与通知」切换为选区上方、选区下方、官方默认（鼠标下方）或关闭弹窗（保留快捷键引用）。

**无项目会话。** 分组显示时，「无项目」会话默认按最后一条消息从新到旧排列。旧聊天收到新回复也会排到前面。可在「设置 → 前端强化 → 会话与通知」关闭此项。

**会话与通知排序。** 点击侧栏铃铛开启通知排序，待查看、待处理和工作中的会话优先显示。侧聊运行时，其主对话也按最近活动排入工作中的会话，多个侧聊共用一张卡片。侧聊完成未读时，主对话进入完成待查看区，读完后切换对话，卡片离开优先区，仍保留侧聊的完成时间。在「设置 → 前端强化 → 会话与通知」可选「已读后回到原位」或「按最近活动时间」。打开未读的完成会话后，切到其他会话时卡片才离开优先区。时间模式将活跃会话按最近活动从新到旧排列，切回原模式即可恢复置顶和分组。Windows 完成通知默认按系统设置自动收起，也可切回常驻。

**额度监控与底栏布局。** 点击账户明细里的额度窗口可固定到底栏，再点一次恢复自动选择。也可单独隐藏某个账户。侧栏和底部工具行展示各账户的剩余额度和重置倒计时，点开可筛选只统计哪几台机器、手动刷新或调整 Agent 显示顺序，也支持按服务商查看各账户的等权平均值。额度栏默认与工具图标同行，也可移到工具图标上方或下方；单独成行时拖动上边缘调整高度，双击恢复自动高度。

**当前 Agent 与手机图标。** 额度栏可优先显示当前 Agent，自动匹配模型的额度窗口。AI 项目图标可手动同步到手机，也可在生成后自动同步。当前 Agent 优先与自动同步均默认关闭。

**历史用量。** 费用和 Token 支持今年、全部历史及自定义日期。趋势和时间明细每次展示三个月，可切换按日或按月，翻页时保留完整范围的总量。前端强化中可按环境设置用量保留期限。

**输入框增强。** 右下角用量环实时反映当前上下文占比，悬停时展示已用/上限 token、输入、缓存、输出与自动压缩阈值。环境、工作树、分支和权限控件直接嵌在输入框内，不再多占一行。

**AI 项目图标。** 右键项目可手动生成图标。「新建项目自动生成」默认关闭，可在「设置 → 前端强化 → 项目图标生成」中开启。默认复用已登录的 Codex 调用 OpenAI 生图，也可以切换直连 OpenAI Images、OpenAI Chat 或 Gemini 接口。图标默认缓存在本机 IndexedDB，远程 SSH 项目同样可用；需要更换或清除时，可以在开启文件夹式侧栏后右键项目文件夹点「AI 生成图标」，或在「设置 → 项目 → 项目图标」里操作。

<details>
<summary>查看「设置 → 前端强化」截图（更新与通知 / 额度与底栏 / AI 图标生成）</summary>
<br />
<p>
  <img src="assets/readme/settings-sessions.webp" width="100%" alt="设置 → 前端强化：前端版本、检查更新、会话与通知选项" />
</p>
<p>
  <img src="assets/readme/settings-quota.webp" width="100%" alt="设置 → 前端强化 → 额度与底栏：额度来源、Agent 显示顺序、额度栏布局、变色提醒、按服务商平均" />
</p>
<p>
  <img src="assets/readme/settings-icons.webp" width="100%" alt="设置 → 前端强化 → 项目图标生成与单个项目的重新生成/清除操作，项目路径已打码" />
</p>
</details>

每个开关的完整行为说明写在 [使用指南](WORKSPACE-UI.md) 里。

## 安装

1. 前往 [Releases](https://github.com/iccsPr1nce/your-code/releases) 下载 **[Your-Code-v0.5.1.zip](https://github.com/iccsPr1nce/your-code/releases/download/v0.5.1/Your-Code-v0.5.1.zip)**，完整解压到一个长期保留的目录。
2. 先保存还没发送的草稿，在支持自定义前端的 T3 Code 桌面版里打开 **View → Use Custom Frontend…**（Windows 按 `Alt` 显示菜单，macOS 用顶部菜单）。
3. 选中直接包含 `index.html` 和 `assets` 的文件夹。自定义前端能访问客户端的数据和功能，确认来源可信后再点 **Trust and Use**。
4. 打开 **设置 → 前端强化** 按需调整开关。增强偏好保存在本机，发行包不含个人配置。

> [!NOTE]
> GitHub 自动生成的 `Source code` 压缩包只用于源码开发，不能直接加载。遇到兼容问题或想切回原版，随时通过 **View → Restore Bundled Frontend** 恢复内置前端。

## 更新与校验

「检查更新」会向 GitHub 查询本仓库的最新正式版，不需要登录，也不会发送对话内容。仅在有更高版本且发布包已就绪时显示「下载 ZIP」。自动检查只提醒，不会安装或替换文件，也不会升级 T3 Code 本体。

1. 从同一条 Release 下载 ZIP 和同名的 `.sha256` 校验文件。Windows 可在下载目录执行 `Get-FileHash .\Your-Code-v0.5.1.zip -Algorithm SHA256`，将结果与校验文件中的哈希值对照。安装其他版本时替换文件名中的版本号。
2. 校验一致后解压到新目录，保留旧目录。保存草稿，在「前端更新」一行点「选择目录」，或用桌面端的 **View → Use Custom Frontend…**。
3. 在「设置 → 前端强化」核对版本。如果新版本无法加载，可以重新选择旧目录，或用 **View → Restore Bundled Frontend** 恢复内置前端。

## Quick start

Download **[Your-Code-v0.5.1.zip](https://github.com/iccsPr1nce/your-code/releases/download/v0.5.1/Your-Code-v0.5.1.zip)** from [Releases](https://github.com/iccsPr1nce/your-code/releases) and extract it to a permanent folder. In T3 Code Desktop, choose **View → Use Custom Frontend…** and select the folder containing `index.html`. Only trust builds you have verified. To undo at any time, choose **View → Restore Bundled Frontend**. This release targets T3 Code Desktop `v0.1.18`. Use the Back and Forward mouse buttons to revisit reading positions within a chat. Each thread retains its own history until reload. When notification sorting is on, side chat completions still count toward the parent’s activity after you read them. Use **Settings → Frontend enhancements → Check for updates** for stable Your Code releases. Daily checks are optional and never install updates automatically.

## 工作原理与自定义

这个仓库不拷贝整份 T3 Code 代码，只维护新增的 React 组件、品牌资源和一份面向固定上游版本的最小补丁。构建时把它们叠加到干净的上游检出里，产出独立的静态前端目录：

```mermaid
flowchart LR
    T3["T3 Code v0.1.18<br/>干净上游源码"] --> Apply["apply.py<br/>叠加补丁与资源"]
    Patch["integration.patch<br/>最小接入改动"] --> Apply
    Custom["apps/web/src/custom-ui<br/>增强组件与品牌图标"] --> Apply
    Apply --> Build["pnpm build<br/>apps/web/dist"]
    Build --> Desktop(["T3 Code 桌面端<br/>Use Custom Frontend…"])

    style T3 fill:#1e293b,stroke:#64748b,color:#f8fafc
    style Patch fill:#1e293b,stroke:#64748b,color:#f8fafc
    style Custom fill:#0d9488,stroke:#54dfca,color:#ffffff
    style Apply fill:#334155,stroke:#94a3b8,color:#f8fafc
    style Build fill:#1e293b,stroke:#64748b,color:#f8fafc
    style Desktop fill:#0f172a,stroke:#54dfca,color:#f8fafc
```

如果你想 Fork 后改成自己的版本，通常只需关注下面几处文件：

| 路径 | 说明 |
| --- | --- |
| [`apps/web/src/custom-ui/`](apps/web/src/custom-ui) | 新增的增强组件、状态逻辑、样式与中英文词条（底栏样式见 [`usage-toolbar.css`](apps/web/src/custom-ui/usage-toolbar.css)） |
| [`apps/web/public/`](apps/web/public) | 应用图标、favicon 与 `manifest.webmanifest` |
| [`apps/web/src/components/`](apps/web/src/components) | 替换上游的品牌文字与图标组件 |
| [`integration.patch`](integration.patch) | 接入 T3 Code `v0.1.18` 的最小补丁 |
| [`apply.py`](apply.py) | 把补丁和 `apps/` 叠加到干净上游检出的脚本 |
| [`WORKSPACE-UI.md`](WORKSPACE-UI.md) | 各项开关与交互细则的使用指南 |
| [`assets/readme/`](assets/readme) | README 展示图与双主题横幅 |

改好后按下方步骤编译并在桌面端加载即可。如果做出了顺手的新布局或小功能，欢迎到 [Issues](https://github.com/iccsPr1nce/your-code/issues) 贴张截图，或者直接提 PR。

## 从源码构建

需要 Git、`Node.js 26.14.0`、`pnpm 12.26.0` 和 Python 3。在本仓库根目录执行以下命令，会新建一个干净的构建目录：

```sh
git clone --depth 1 --branch v0.1.18 https://github.com/pingdotgg/t3code.git ../your-code-build
python apply.py ../your-code-build
cd ../your-code-build
pnpm install --filter "@t3tools/web..." --filter "@t3tools/monorepo" --filter "./oxlint-plugin-t3code" --frozen-lockfile
cd apps/web
pnpm run build
```

构建产物位于 `apps/web/dist`。打包桌面端自定义前端时保留默认连接设置，不要配置 `VITE_HTTP_URL` 或 `VITE_WS_URL`。如需对外发布，请去掉源映射、`.vite` 和 `.well-known`，并保留 `LICENSE` 与第三方许可清单。

## 常见问题

**会修改我的会话历史或 T3 Code 原生配置吗？**<br />
加载前端不会迁移或清除会话。关闭「启用前端强化」可恢复原布局并保留增强偏好。修改原生设置、归档侧聊或同步项目图标等操作仍会写入相应的环境。

**升级 T3 Code 后不兼容，或者不想用了怎么恢复？**<br />
在桌面端菜单点击 **View → Restore Bundled Frontend**（Windows 按 `Alt` 呼出菜单）即可切回内置前端。即使页面本身无法打开，桌面菜单依然可用。

**AI 项目图标会往代码目录里写文件吗？**<br />
图标默认缓存在本机 IndexedDB。手动同步或开启自动同步后，图标还会写入项目所属环境的 T3 数据目录，不写入 Git 工作区。

**使用 AI 项目图标必须自己配置 API Key 吗？**<br />
默认不需要。只要本机或已关联环境里登录了 Codex，就能直接复用 Codex 调用 OpenAI 生图；如需直连 OpenAI 或 Gemini 接口，也可以在设置里切换并填入自己的 Key。

## 许可

代码采用 [MIT](LICENSE) 许可。上游商标和品牌素材另受 [T3 Code 上游品牌政策](https://github.com/pingdotgg/t3code/blob/v0.1.18/TRADEMARK.md) 约束。`v0.0.1` 至 `v0.2.0` 标签记录的是早期开发补丁，首个公开发行包为 `v0.3.0`。
