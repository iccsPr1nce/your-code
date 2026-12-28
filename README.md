<p align="center">
  <picture>
    <source media="(max-width: 600px)" srcset="assets/readme/banner-phone.webp" />
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/banner-dark.webp" />
    <img width="100%" alt="Your Code：把 T3 Code 桌面端改成顺手的样子。右侧示意额度预警与主对话到侧聊的跨对话引用。" src="assets/readme/banner-light.webp" />
  </picture>
</p>

<p align="center">
  <a href="https://github.com/iccsPr1nce/your-code/releases/download/v0.5.4/Your-Code-v0.5.4.zip"><b>下载 v0.5.4 前端包</b></a> ·
  <a href="#安装与更新">安装与更新</a> ·
  <a href="WORKSPACE-UI.md">使用指南</a> ·
  <a href="https://github.com/iccsPr1nce/your-code/releases">版本记录</a> ·
  <a href="docs/build.md">源码构建</a> ·
  <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="https://github.com/iccsPr1nce/your-code/releases/tag/v0.5.4"><img src="https://img.shields.io/badge/Release-v0.5.4-0d9488" alt="Release v0.5.4" /></a>
  <a href="https://github.com/pingdotgg/t3code/tree/v0.1.18"><img src="https://img.shields.io/badge/T3%20Code-v0.1.18-334155" alt="基于 T3 Code v0.1.18" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-334155" alt="MIT 许可" /></a>
</p>

<h3 align="center">T3 Code 桌面端的非官方增强前端，不改后端即可重排工作台。</h3>

<p align="center">
  面向多环境、多 Agent 重度使用：每项改动都带独立开关，随时可切回官方界面。<br />
  需使用支持自定义前端的 T3 Code 桌面版（当前基于 <code>v0.1.18</code>），与 T3 Tools, Inc. 无隶属关系，未经其背书。
</p>

<p align="center">
  <img width="100%" alt="Your Code 工作台全貌：左侧显示项目 AI 图标、会话卡片的侧聊入口与多环境额度底栏，中间为主对话与划词引用菜单，右侧为带原文引用的侧聊面板" src="assets/readme/showcase-main.webp" />
  <br />
  <sub>左侧 AI 图标、侧聊入口、额度底栏，中间划词追问与用量环均为本仓库新增。</sub>
</p>

## 界面改进

以下只列出相对 T3 Code 原版的新增与重排，官方原有功能不再重复说明。

<table>
  <tr>
    <td width="50%" valign="top">
      <img width="100%" alt="会话卡片底部的侧聊 1 入口、展开后的固定列表，以及侧栏顶部的通知排序铃铛" src="assets/readme/feature-sidechat.webp" />
      <p><b>侧聊、子任务与优先队列。</b>卡片底部悬停预览、点击固定，蓝点表示运行中，绿点表示完成待看。打开顶栏铃铛后，主对话与活跃或未读侧聊自动浮到最前；聊顺的侧聊还可一键转为主对话。</p>
    </td>
    <td width="50%" valign="top">
      <img width="100%" alt="侧栏底部的多环境额度栏、筛选弹窗，以及布局、80%/90% 变色预警和按服务商平均设置" src="assets/readme/feature-quota.webp" />
      <p><b>多环境额度底栏与长周期用量。</b>把本地与远程环境的常用账户钉在底栏，支持五种布局、拖拽调高、按服务商平均与 80% 黄 / 90% 红预警。用量页同步补齐「今年 / 全部历史 / 自定义」范围与保留期管理。</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img width="100%" alt="输入框内嵌当前工作副本、分支与权限控件，以及 5% 上下文用量环悬停显示输入、缓存和输出明细" src="assets/readme/feature-composer.webp" />
      <p><b>紧凑输入框与上下文透视。</b>环境、工作树、分支与权限控件收进输入框，减少底部行占用；悬停用量环直接看输入、缓存命中、输出与自动压缩阈值。</p>
    </td>
    <td width="50%" valign="top">
      <img width="100%" alt="AI 生成的彩色项目图标显示在侧栏会话卡片、顶部面包屑和项目选择器中" src="assets/readme/feature-icons.webp" />
      <p><b>零配置 AI 项目图标。</b>右键项目生成 256×256 图标，默认复用已登录 Codex 无需另配 API Key（也支持自定义 OpenAI 或 Gemini 接口），方便在多仓库侧栏里一眼辨认。</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img width="100%" alt="上方为高上下文闲置后弹出的缓存未命中预警与带最近问答新开按钮，下方为 59 秒空闲自动压缩倒计时" src="assets/readme/feature-context.webp" />
      <p><b>Codex 缓存预警与空闲压缩。</b>高上下文长对话闲置过久时，输入框上方提醒缓存失效风险，支持「带最近问答新开」快速接力；也可按需开启空闲自动压缩，自定 1–1440 分钟等待与倒计时。</p>
    </td>
    <td width="50%" valign="top">
      <img width="100%" alt="设置页中显示 Render scenarios 后端版本较新的兼容性提醒，以及蓝色的一键更新并重载按钮" src="assets/readme/feature-updates.webp" />
      <p><b>兼容性检测与原目录热更新。</b>按环境独立核对前后端版本，官方升级后主动提示适配状态；后续新版在设置页一键下载、SHA-256 校验、原目录覆盖并自动重载，不用反复选目录。</p>
    </td>
  </tr>
</table>

日常顺手细节：

- 选中主对话、侧聊或 HTML 报告里的文字，可带批注互相引用；弹窗默认跟在鼠标右侧 16 px 防误触，也支持五种定位或关闭。
- 跳到底部看完新回复后，按鼠标后退侧键即可精确回到刚才读到的那一行，按前进侧键再回底部，普通滚动不污染记录。
- Windows 会话完成通知横幅按系统时长自动收起，不再常驻挡屏，同时保留未读状态。

<details>
<summary>展开查看「设置 → 前端强化」配置页截图</summary>

<p><img src="assets/readme/settings-sessions.webp" width="100%" alt="设置 → 前端强化：总开关，以及会话与通知、输入框分组开关" /></p>
<p><img src="assets/readme/settings-quota.webp" width="100%" alt="设置 → 前端强化 → 额度与底栏：来源筛选、Agent 顺序、布局、变色提醒与按服务商平均" /></p>
<p><img src="assets/readme/settings-icons.webp" width="100%" alt="设置 → 前端强化 → 项目图标生成与单项目重新生成、清除操作" /></p>

</details>

每个开关的完整行为与细则见 [使用指南](WORKSPACE-UI.md)。

## 安装与更新

需要支持自定义前端的 T3 Code 桌面端，推荐搭配 `v0.1.18`。

1. 下载 **[Your-Code-v0.5.4.zip](https://github.com/iccsPr1nce/your-code/releases/download/v0.5.4/Your-Code-v0.5.4.zip)**，完整解压到一个长期保留的固定目录（例如 `Your-Code-Frontend`）。
2. 保存未发送的草稿，在桌面端打开 **View → Use Custom Frontend…**（Windows 按 `Alt` 呼出菜单栏，macOS 用顶部菜单）。
3. 选中直接包含 `index.html` 和 `assets` 的文件夹，确认来源可信后点 **Trust and Use**。

窗口自动重载后，打开 **设置 → 前端强化** 即可看到兼容性状态与全部开关。

> [!NOTE]
> 请下载上方链接或 [Releases](https://github.com/iccsPr1nce/your-code/releases) 中以 `Your-Code-v*.zip` 命名的前端包；GitHub 自动生成的 `Source code` 压缩包仅用于源码构建，不能直接加载。

**后续更新**：先保存草稿，在 **设置 → 前端强化 → 检查更新** 中点击 **更新并重载**。首次授权选中当前使用的前端目录，之后重启会记住该目录。

## 工作原理

本仓库不复制整份 T3 Code 代码，只维护 `apps/web/src/custom-ui` 中的增强组件、品牌资源与面向固定上游版本的最小接入补丁。构建脚本校验上游源码提交后将改动叠加，产出供桌面端加载的静态目录。

```mermaid
flowchart LR
    T3["T3 Code v0.1.18<br/>干净上游源码"] --> Apply["apply.py<br/>校验并叠加改动"]
    Patch["integration.patch<br/>最小接入补丁"] --> Apply
    Custom["apps/web/src/custom-ui<br/>增强组件与中英词条"] --> Apply
    Apply --> Build["pnpm build<br/>apps/web/dist"]
    Build --> Desktop(["T3 Code 桌面端<br/>Use Custom Frontend…"])
```

## 数据与边界

- **本地数据**：已有会话、模型账号和原生配置都留在 T3 后端，切换前端只重载界面；「前端强化」偏好存在本机，关闭总开关即可恢复原布局并保留设置。
- **Git 工作区**：AI 项目图标默认缓存在本机 IndexedDB，不写入项目仓库目录；开启手机同步时，仅写入对应环境的 T3 数据目录。
- **联网范围**：检查更新仅读取 GitHub 公开 Release 元数据与兼容性清单，默认手动触发，不上传聊天内容。
- **恢复与限制**：随时可通过桌面菜单 **View → Restore Bundled Frontend** 切回内置前端，即使自定义页面打不开也依然可用。原目录热更新若在重载后启动失败，不会自动回滚，需从该菜单恢复官方前端。

## 参与开发与许可

想自定义布局或新增功能，可以从 [`apps/web/src/custom-ui`](apps/web/src/custom-ui) 与 [`integration.patch`](integration.patch) 看起，完整构建命令见 [构建指南](docs/build.md)。欢迎在 [Issues](https://github.com/iccsPr1nce/your-code/issues) 分享截图或提 PR。

本仓库代码采用 [MIT](LICENSE) 许可，上游商标与品牌素材另受 [T3 Code 品牌政策](https://github.com/pingdotgg/t3code/blob/v0.1.18/TRADEMARK.md) 约束。
