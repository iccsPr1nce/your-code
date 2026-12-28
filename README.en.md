<p align="center">
  <picture>
    <source media="(max-width: 600px)" srcset="assets/readme/banner-phone.webp" />
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/banner-dark.webp" />
    <img width="100%" alt="Your Code: an unofficial custom frontend for T3 Code Desktop showing quota alerts and cross-chat citations." src="assets/readme/banner-light.webp" />
  </picture>
</p>

<p align="center">
  <a href="https://github.com/iccsPr1nce/your-code/releases/download/v0.5.4/Your-Code-v0.5.4.zip"><b>Download v0.5.4 ZIP</b></a> ·
  <a href="#install-and-update">Install &amp; Update</a> ·
  <a href="WORKSPACE-UI.md">User Guide (ZH)</a> ·
  <a href="https://github.com/iccsPr1nce/your-code/releases">Releases</a> ·
  <a href="docs/build.md">Build from Source</a> ·
  <a href="README.md">中文</a>
</p>

<p align="center">
  <a href="https://github.com/iccsPr1nce/your-code/releases/tag/v0.5.4"><img src="https://img.shields.io/badge/Release-v0.5.4-0d9488" alt="Release v0.5.4" /></a>
  <a href="https://github.com/pingdotgg/t3code/tree/v0.1.18"><img src="https://img.shields.io/badge/T3%20Code-v0.1.18-334155" alt="Based on T3 Code v0.1.18" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-334155" alt="MIT License" /></a>
</p>

<h3 align="center">An unofficial custom frontend for T3 Code Desktop that rearranges your workbench without touching the backend.</h3>

<p align="center">
  Built for heavy multi-environment, multi-agent workflows: every enhancement toggles independently, and you can switch back anytime.<br />
  Requires a T3 Code Desktop build with custom frontend support (based on <code>v0.1.18</code>). Not affiliated with or endorsed by T3 Tools, Inc.
</p>

<p align="center">
  <img width="100%" alt="Your Code workbench overview showing AI project icons, side-chat entry, bottom quota bar, selection quote toolbar, and a linked side chat" src="assets/readme/showcase-main.webp" />
  <br />
  <sub>AI icons, side-chat cards, bottom quota bar, context ring, and cross-chat quoting are added by Your Code.</sub>
</p>

## Interface Enhancements

Only additions and layout changes on top of upstream T3 Code are listed below.

<table>
  <tr>
    <td width="50%" valign="top">
      <img width="100%" alt="Side-chat entry on a thread card with pinned popover and sidebar notification bell" src="assets/readme/feature-sidechat.webp" />
      <p><b>Side chats, sub-tasks, and priority queue.</b> Hover to preview or click to pin side chats and sub-tasks from each card (blue = running, green = unread). Toggle the sidebar bell to lift active and unread threads—including their side chats—to the top, or promote a side chat into a full thread in one click.</p>
    </td>
    <td width="50%" valign="top">
      <img width="100%" alt="Bottom multi-environment quota bar, filter popover, and 80%/90% alert settings" src="assets/readme/feature-quota.webp" />
      <p><b>Multi-environment quota dock and usage history.</b> Pin accounts from local and remote environments to the sidebar dock with five layouts, drag-to-resize height, per-provider averaging, and 80% yellow / 90% red alerts. The Usage view adds "This year", "All time", custom ranges, and retention settings.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img width="100%" alt="Embedded worktree, branch, and permission controls inside the composer with a hovered context usage ring" src="assets/readme/feature-composer.webp" />
      <p><b>Compact composer and context ring.</b> Environment, worktree, branch, and permission controls move inside the composer. Hover the usage ring to inspect input, cached, output tokens, and compaction thresholds.</p>
    </td>
    <td width="50%" valign="top">
      <img width="100%" alt="AI-generated project icons shown in sidebar thread cards, breadcrumb, and project picker" src="assets/readme/feature-icons.webp" />
      <p><b>Zero-config AI project icons.</b> Right-click any project to generate a 256×256 icon. Reuses your signed-in Codex session with no API key required (custom OpenAI and Gemini endpoints are also supported).</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img width="100%" alt="Codex idle cache-miss warning banner above the composer and an idle auto-compaction countdown bar" src="assets/readme/feature-context.webp" />
      <p><b>Codex cache warnings and idle compaction.</b> High-context threads warn when prolonged idle time risks a prompt-cache miss, with a one-click "New thread with last Q&amp;A" handoff. Opt-in idle auto-compaction supports custom 1–1440 minute wait timers and countdowns.</p>
    </td>
    <td width="50%" valign="top">
      <img width="100%" alt="Per-environment backend compatibility alert and one-click Update and Reload button in Settings" src="assets/readme/feature-updates.webp" />
      <p><b>Compatibility checks and in-place hot updates.</b> Checks frontend vs. backend versions per environment and alerts when T3 upgrades ahead of the UI. Newer releases download, verify SHA-256, overwrite the current folder, and reload automatically.</p>
    </td>
  </tr>
</table>

Everyday quality-of-life touches:

- Quote text bidirectionally between main threads, side chats, and HTML reports with optional comments; the selection toolbar defaults to 16 px right of your cursor (five placements or off).
- After jumping to the bottom to read a new reply, press your mouse Back button to return to the exact line you were reading, and Forward to jump back down; normal scrolling does not pollute history.
- Windows completion notifications auto-dismiss after the system timeout instead of staying pinned on screen, while keeping unread badges intact.

<details>
<summary>View "Settings → Frontend enhancements" screenshots</summary>

<p><img src="assets/readme/settings-sessions.webp" width="100%" alt="Master toggle, sessions and notifications, and composer settings" /></p>
<p><img src="assets/readme/settings-quota.webp" width="100%" alt="Quota source, agent order, dock layout, alerts, and averaging settings" /></p>
<p><img src="assets/readme/settings-icons.webp" width="100%" alt="AI project icon generation and per-project regenerate or clear actions" /></p>

</details>

See [WORKSPACE-UI.md](WORKSPACE-UI.md) for the full option-by-option reference.

## Install and Update

Requires T3 Code Desktop with custom frontend support (`v0.1.18` recommended).

1. Download **[Your-Code-v0.5.4.zip](https://github.com/iccsPr1nce/your-code/releases/download/v0.5.4/Your-Code-v0.5.4.zip)** and extract it to a permanent folder (for example, `Your-Code-Frontend`).
2. Save any unsent drafts, then open **View → Use Custom Frontend…** in T3 Code Desktop (press `Alt` on Windows to reveal the menu bar).
3. Select the folder directly containing `index.html` and `assets`, verify you trust the build, and choose **Trust and Use**.

After reload, open **Settings → Frontend enhancements** to inspect backend compatibility and toggle features.

> [!NOTE]
> Download the `Your-Code-v*.zip` bundle linked above or in [Releases](https://github.com/iccsPr1nce/your-code/releases). GitHub's auto-generated `Source code` archives are for building from source and cannot be loaded directly.

**Future updates**: save drafts, open **Settings → Frontend enhancements → Check for updates**, and click **Update and reload**. Grant write access to your current frontend folder once; future reloads remember it.

## How It Works

This repository does not fork all of T3 Code. It maintains isolated UI components in `apps/web/src/custom-ui`, brand assets, and a minimal patch targeting a pinned upstream release. At build time, `apply.py` validates the upstream checkout, applies the overlay, and builds a static bundle for T3 Code Desktop.

```mermaid
flowchart LR
    T3["T3 Code v0.1.18<br/>Clean upstream source"] --> Apply["apply.py<br/>Verify and overlay"]
    Patch["integration.patch<br/>Minimal integration patch"] --> Apply
    Custom["apps/web/src/custom-ui<br/>Enhancements and locales"] --> Apply
    Apply --> Build["pnpm build<br/>apps/web/dist"]
    Build --> Desktop(["T3 Code Desktop<br/>Use Custom Frontend…"])
```

## Data and Boundaries

- **Local state**: threads, accounts, and backend settings stay in your existing T3 backend. Switching frontends only reloads the renderer; enhancement preferences live locally, and disabling the master switch restores the stock layout while preserving choices.
- **Git working trees**: AI project icons are cached locally in IndexedDB and never written into project repositories. Optional mobile sync writes only to the environment's T3 data directory.
- **Network access**: update checks read public GitHub Release metadata and compatibility manifests only (manual by default) and never upload chat data.
- **Recovery and limits**: return to the bundled UI anytime via **View → Restore Bundled Frontend**, even if a custom build fails to boot. In-place hot updates do not auto-rollback on boot failure; use the menu entry to recover.

## Contributing and License

Start from [`apps/web/src/custom-ui`](apps/web/src/custom-ui) and [`integration.patch`](integration.patch) if you want to customize layouts or add features; full build steps live in [docs/build.md](docs/build.md). Screenshots and pull requests are welcome in [Issues](https://github.com/iccsPr1nce/your-code/issues).

Code is released under the [MIT](LICENSE) license. Upstream trademarks and brand assets remain subject to the [T3 Code Trademark Policy](https://github.com/pingdotgg/t3code/blob/v0.1.18/TRADEMARK.md).
