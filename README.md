<div align="center">

<img src="./public/icon/128.png" width="72" height="72" alt="Branchlet logo" />

# Branchlet

**Break big tasks into small steps that float on top.**

Type a task, press Enter for the next one, Tab to nest it. When it's time to work, float the list into an always-on-top Picture-in-Picture window and check things off as you go.

[![Chrome 116+][chrome-badge]][pip-docs]
[![Manifest V3][mv3-badge]][repo-url]
[![Local-Only][privacy-badge]](./PRIVACY.md)
[![MIT License][license-badge]](./LICENSE)

[How it works](#how-it-works) · [More](#more-when-you-need-it) · [Install](#install) · [Shortcuts](#keyboard-shortcuts) · [Development](#development)

</div>

---

## Screenshots

<img src="./store-assets/01-nested-checklists.png" alt="Branchlet nested checklists" width="840" />

<table>
  <tr>
    <td width="50%"><img src="./store-assets/02-floating-pip.png" alt="Floating Picture-in-Picture window" /></td>
    <td width="50%"><img src="./store-assets/03-task-timers.png" alt="Per-task countdown timers" /></td>
  </tr>
  <tr>
    <td width="50%"><img src="./store-assets/04-pdf-and-markdown-export.png" alt="Visual PDF and Markdown export" /></td>
    <td width="50%"><img src="./store-assets/05-deep-nesting-and-privacy.png" alt="Deep nesting and key-first editing" /></td>
  </tr>
</table>

## How it works

- **Type, Enter, Tab** — every task is a live field. Click the text and type; `Enter` adds the next task at the same level, `Tab` nests it under the task above (as deep as you need — rows are flat, no indentation; every subtask carries its level chip (`L2`, `L3`, …) instead, so the text column never collapses in any window), `Shift + Tab` pulls it back out, `Backspace` on an empty row removes it. No popups, no edit mode.
- **Down-only check-off** — checking a parent clears its whole subtree; a child never flips its parent. Parent rows are square and show how many subtasks are done (`3/5`); leaf rows are round.
- **Floating Document PiP** — click **⧉ Float** to move the live list into an always-on-top window with full editing and an active-row highlight. The board steps out of the way while the list floats and comes back when you close the PiP window.
- **Drag to move anywhere** — every row has a grip handle. Drop **on a task** to nest it as that task's last subtask (collapsed targets expand), or on a row's **top/bottom edge** to insert before/after it at that level; the subtree comes along. Dropping a task on itself or its own subtree is ignored.
- **Keyboard first** — the whole list is one column of fields: type, `Enter`, `Enter`, `Tab`, keep typing.
- **100% local & private** — write-through persistence in `chrome.storage.local`. No network calls, telemetry, or account required ([Privacy Policy](./PRIVACY.md)).

## More, when you need it

The **⋯** menu in the header keeps the rest out of the way until you ask for it:

- **Timer for current task** — `5 / 15 / 25 / 45 min` or a custom countdown on the task you're in; it persists across reloads and stays live while floating.
- **Export PDF** — a left-to-right vector tree diagram (lazy-loaded jsPDF with bundled CJK font support).
- **Export Markdown** — a nested `- [x]` checklist.
- **Fade when idle** — while floating, dims everything but the current row when the pointer leaves the window. Off by default.

## Install

Requires **Chrome 116+** (for [Document Picture-in-Picture][pip-docs]) and [pnpm](https://pnpm.io/).

```sh
git clone https://github.com/gy5563/branchlet.git
cd branchlet
pnpm install
pnpm build
```

Load the unpacked extension in Chrome:

1. Open `chrome://extensions` and enable **Developer mode**
2. Click **Load unpacked** and select `.output/chrome-mv3`
3. Click the Branchlet toolbar icon — the board opens directly, with a blank row ready to type into

## Keyboard Shortcuts

| Key | Where | Action |
| --- | --- | --- |
| `Enter` | Task field | Add the next task at the same level |
| `Shift + Enter` | Task field | Newline inside the same task |
| `Tab` / `Shift + Tab` | Task field | Nest under the task above / pull out one level |
| `Backspace` | Empty task field | Remove the empty row |
| `Esc` | Task field | Leave the field |
| `⋯` | Header | Timer, export, fade |

## Development

```sh
pnpm dev        # WXT dev server with HMR
pnpm compile    # TypeScript typecheck (run `pnpm exec wxt prepare` if .wxt types are missing)
pnpm test       # Unit tests via Node's built-in test runner
pnpm build      # Production build → .output/chrome-mv3
```

<details>
<summary><strong>Chromium note for <code>pnpm dev</code> (Chrome ≥ 137)</strong></summary>

Branded Chrome ≥ 137 blocks `--load-extension`. `pnpm dev` automatically uses an unbranded Chromium if installed once (or point `FISSION_CHROMIUM` at any Chromium / Chrome-for-Testing binary):

```sh
npx @puppeteer/browsers install chromium@latest --path ~/.hermes/browsers
```

**If the toolbar icon stops responding after a save:** Chromium 160 disables an unpacked extension when it calls `chrome.runtime.reload()` — which WXT's hot reload uses. Restart `pnpm dev` to load the extension fresh; the icon works again until the next hot reload.

</details>

<details>
<summary><strong>Project architecture &amp; stack</strong></summary>

Built with **WXT**, **React 19**, **Tailwind CSS v4**, **dnd-kit**, and **jsPDF** — set in **IBM Plex** (Sans / Serif / Mono, bundled locally).

| Path | Role |
| --- | --- |
| `utils/tree.ts` | Topic/task model (incl. timers), tree ops, unlimited nesting, down-only cascade, Markdown export |
| `utils/pdf.ts` | Lazy-loaded jsPDF horizontal tree diagram renderer with bundled Noto Sans CJK (OFL-1.1) |
| `entrypoints/background.ts` | Toolbar click → opens and focuses the single persistent board window |
| `entrypoints/board/` | Topic sidebar, inline-field checklist tree, Document PiP host, ⋯ menu (timer, export, fade) |
| `DESIGN.md` | Design language: ink-on-paper tokens, IBM Plex typography roles, elevation, do's and don'ts |
| `public/fonts/` | Bundled IBM Plex latin subsets (woff2, inlined at build for PiP) + Noto Sans CJK for PDF export |
| `public/icon/` | MV3 PNG icons (`16`–`128` px); source vector in `docs/branchlet-logo.svg` |

</details>

## License

Distributed under the MIT License. See [LICENSE](./LICENSE) for details.

[repo-url]: https://github.com/gy5563/branchlet
[pip-docs]: https://developer.chrome.com/docs/web-platform/document-picture-in-picture
[chrome-badge]: https://img.shields.io/badge/Chrome-116%2B-18181b?style=flat-square&logo=googlechrome&logoColor=white
[mv3-badge]: https://img.shields.io/badge/Manifest-V3-18181b?style=flat-square
[privacy-badge]: https://img.shields.io/badge/Privacy-100%25%20Local-16a34a?style=flat-square
[license-badge]: https://img.shields.io/badge/License-MIT-18181b?style=flat-square
