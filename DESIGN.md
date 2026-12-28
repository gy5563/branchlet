---
version: alpha
name: Branchlet
description: Ink on paper — a quiet, typographic outliner whose tasks float on top of your work.
colors:
  paper: "#f5f1ea"
  sheet: "#fbf9f5"
  card: "#fffdf9"
  inset: "#ece6db"
  rule: "#e3ddd2"
  ink: "#1c1917"
  ink-2: "#57534e"
  ink-3: "#a8a29e"
  ink-4: "#c7c0b5"
  accent: "#15803d"
  accent-soft: "#e6efe2"
  amber: "#b45309"
  amber-ink: "#92400e"
  amber-soft: "#fbf0d5"
typography:
  sans:
    fontFamily: Plex Sans
  serif:
    fontFamily: Plex Serif
    fontWeight: 600
  mono:
    fontFamily: Plex Mono
omitted:
  - section: rounded
    reason: Surfaces use Tailwind's default radius scale; no named rounded tokens exist in the source.
  - section: spacing
    reason: Spacing uses Tailwind's default scale; no named spacing tokens exist in the source.
  - section: motion
    reason: Only two opacity fades exist (rows 120ms, floating chrome 200ms); no motion tokens are defined.
  - section: components
    reason: The board is one surface; component styling is owned by the Tailwind classes in TaskTree.tsx and main.ts.
---

## Overview

Branchlet is a local-only, keyboard-first outliner: tasks are edited in place in a Chrome window or a floating Document Picture-in-Picture window, and every keystroke persists. The interface reads as ink on paper — warm paper surfaces, dark ink type, hairline rules, and a single green accent reserved for where you are working. IBM Plex carries the voice: Serif for the wordmark and topic title, Sans for task text and controls, Mono for counts, timers, and level chips.

## Colors

Warm paper surfaces replace white chrome: `paper` frames the window and sidebar, `sheet` is the working surface, and `card` lifts floating surfaces (menus, timer popover, drag ghost).

- `inset` marks hover fills, level chips, and the selected topic.
- The ink scale carries hierarchy: `ink` for task text and titles, `ink-2` for secondary copy and controls, `ink-3` for metadata (progress counts, chips, timers) and completed task text, `ink-4` for quiet icons and unchecked checkbox borders.
- `accent` and `accent-soft` mark the active task row and valid drag-drop targets. The task tree uses no other color, so the row you are on is the one accent.
- `amber`, `amber-ink`, and `amber-soft` appear only when a countdown timer has finished.
- `rule` draws hairlines: sidebar and header borders, popover outlines, and timer chip borders.

## Typography

- **Plex Serif** (semibold) sets the wordmark and the editable topic title.
- **Plex Sans** sets task text, sidebar topics, buttons, menus, and status copy.
- **Plex Mono** sets every number and machine label: level chips (`L2`), progress counts (`3/5`, `8/16 done`), countdown chips, and the saved flash.
- The Plex faces are bundled with the extension (no network); CJK text falls through to the system CJK font.

## Layout

- Task rows are flat: every depth shares one left edge, and the `L{n}` chip (from L2 down) carries the hierarchy.
- The sidebar is a fixed-width topic column; the task sheet fills the rest, with one header row: topic title, progress count, ⋯ menu, and Float/Dock.
- "+ Add a task" aligns with the task text column, not with the row gutter.
- Task fields grow with their content up to a cap, then scroll internally.

## Elevation & Depth

A single popover shadow lifts floating surfaces — menus, the timer popover, and the drag ghost — above the sheet. Everything else sits flat; separation comes from `rule` hairlines and the paper / sheet / card tones.

## Do's and Don'ts

- Don't introduce another accent color into the task tree; `accent` belongs to the active row and drop targets.
- Don't use `card` for the task sheet or sidebar; it is reserved for floating surfaces.
