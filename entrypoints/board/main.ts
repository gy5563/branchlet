import './style.css';
import * as React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import {
  type Topic,
  type TaskNode,
  type Density,
  loadTopics,
  sanitizeTopics,
  saveTopics,
  newTopic,
  locate,
  addTask,
  addSiblingAfter,
  removeTask,
  moveTask,
  indentBlockReason,
  indentTask,
  outdentTask,
  progress,
  topicProgress,
  countNodes,
  toggleDone,
  touch,
  toMarkdown,
  slugify,
} from '../../utils/tree';
import { downloadText } from '../../utils/download';
import { TaskTree, type TaskField, autosizeField } from './TaskTree';

// Minimal typing — TS's DOM lib may not ship DocumentPictureInPicture yet.
interface DocPip {
  readonly window: Window | null;
  requestWindow(options?: {
    width?: number;
    height?: number;
    disallowReturnToOpener?: boolean;
    copyStyleSheets?: boolean;
  }): Promise<Window>;
}

let topics: Topic[] = [];
let activeId: string | null = null;
let savedFlashTimer: ReturnType<typeof setTimeout> | undefined;
let statusTimer: ReturnType<typeof setTimeout> | undefined;
// Canonical-JSON snapshots of our own recent writes, so storage.onChanged can
// skip self-echoes — applying them would re-render mid-keystroke (and steal
// focus while editing in PiP, where the opener's activeElement is not the
// editor). Refcounted in case an external write interleaves two identical
// saves. lastSavedSnap skips no-op writes entirely: chrome.storage fires no
// onChanged when the value is unchanged, so registering an echo for one would
// leak an entry that could later swallow a genuine external write.
const recentSaves = new Map<string, number>();
let lastSavedSnap: string | null = null;
function consumeSnap(snap: string) {
  const n = recentSaves.get(snap);
  if (n === undefined) return;
  if (n <= 1) recentSaves.delete(snap);
  else recentSaves.set(snap, n - 1);
}
// chrome.storage canonicalizes object keys (sorted) on the way back out, so
// raw JSON.stringify of our in-memory state never matches the echo. Compare
// sorted-key serializations instead, or every self-echo looks like an external
// write and re-renders mid-typing (stealing focus in the PiP window).
function canonicalJson(v: unknown): string {
  return JSON.stringify(v, (_k, val: unknown) => {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const o = val as Record<string, unknown>;
      const sorted: Record<string, unknown> = {};
      for (const k of Object.keys(o).sort()) sorted[k] = o[k];
      return sorted;
    }
    return val;
  });
}
let pipWin: Window | null = null;
let restoreDock: (() => void) | null = null;

// UI-only: the task row the user is currently working in (a persistent "you are here" marker).
let focusedTaskId: string | null = null;
// Row indentation density, derived from the tree pane's width (see syncDensity).
let density: Density = 'comfortable';
let fadeOn = false;
let treeRev = 0;
// Board window id while the list is floated, so docking can bring it back.
let boardWindowId: number | null = null;

// Static markup only — all user text goes through .value / textContent.
document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
  <div class="flex h-screen bg-neutral-50 font-sans text-neutral-800">
    <aside class="flex w-56 shrink-0 flex-col border-r border-neutral-200 bg-white">
      <div class="flex items-center justify-between px-3 py-2">
        <span class="text-sm font-bold tracking-tight">Fission</span>
        <span id="saved" class="text-xs text-neutral-400"></span>
      </div>
      <div class="px-2 pb-2">
        <button id="new-topic" class="w-full rounded-md border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-600 hover:border-neutral-400 hover:text-neutral-800">
          + New topic
        </button>
      </div>
      <div id="topics" class="min-h-0 flex-1 overflow-y-auto"></div>
    </aside>
    <main id="pane" class="flex min-h-0 min-w-0 flex-1 flex-col">
      <div id="empty" class="flex flex-1 items-center justify-center p-6 text-center text-sm text-neutral-400">
        Create a topic to start breaking things down.
      </div>
      <div id="topic-view" class="hidden min-h-0 flex-1 flex-col">
        <header class="relative flex items-center gap-2 border-b border-neutral-200 px-3 py-2">
          <input id="topic-title" title="Rename topic"
            class="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 py-0.5 text-sm font-semibold outline-none hover:border-neutral-200 focus:border-neutral-400 focus:ring-2 focus:ring-neutral-200" />
          <span id="topic-progress" class="shrink-0 text-xs text-neutral-400"></span>
          <button id="more" title="Timer, export, fade" aria-haspopup="true" aria-expanded="false"
            class="shrink-0 rounded-md px-2 py-1 text-sm leading-none text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800">⋯</button>
          <button id="float" class="shrink-0 rounded-md bg-neutral-700 px-3 py-1 text-xs font-medium text-white hover:bg-neutral-800 shadow-sm">⧉ Float</button>
          <div id="more-pop" class="absolute right-3 top-full z-10 mt-1 hidden w-48 rounded-lg border border-neutral-200 bg-white p-1 text-xs shadow-md">
            <button id="timer" title="Set a countdown timer for the current task"
              class="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left hover:bg-neutral-100">Timer for current task<span class="text-[10px] text-neutral-400">⏱</span></button>
            <button id="export-pdf" title="Export the visual tree (with checked states) as PDF"
              class="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left hover:bg-neutral-100"><span id="export-pdf-label">Export PDF</span><span class="text-[10px] text-neutral-400">↓</span></button>
            <button id="export-md" title="Export as a Markdown checklist"
              class="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left hover:bg-neutral-100">Export Markdown<span class="text-[10px] text-neutral-400">↓</span></button>
            <div class="my-1 border-t border-neutral-100"></div>
            <button id="fade" title="Fade the floating window when the pointer leaves — the current task stays visible" aria-pressed="false"
              class="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left hover:bg-neutral-100"><span>Fade when idle</span><span id="fade-check" class="text-neutral-500"></span></button>
          </div>
          <div id="timer-pop"
            class="absolute right-0 top-full z-10 mt-1 hidden w-56 rounded-lg border border-neutral-200 bg-white p-2 shadow-md">
            <div class="flex gap-1">
              <button data-timer-preset="5" class="flex-1 rounded-md border border-neutral-200 bg-white px-1 py-1 text-[10px] text-neutral-600 hover:bg-neutral-100 hover:text-neutral-800">5 min</button>
              <button data-timer-preset="15" class="flex-1 rounded-md border border-neutral-200 bg-white px-1 py-1 text-[10px] text-neutral-600 hover:bg-neutral-100 hover:text-neutral-800">15 min</button>
              <button data-timer-preset="25" class="flex-1 rounded-md border border-neutral-200 bg-white px-1 py-1 text-[10px] text-neutral-600 hover:bg-neutral-100 hover:text-neutral-800">25 min</button>
              <button data-timer-preset="45" class="flex-1 rounded-md border border-neutral-200 bg-white px-1 py-1 text-[10px] text-neutral-600 hover:bg-neutral-100 hover:text-neutral-800">45 min</button>
            </div>
            <div class="mt-2 flex items-center gap-1">
              <input id="timer-custom" type="number" min="0.1" max="1440" step="0.1" value="25" title="Custom minutes"
                class="w-16 rounded-md border border-neutral-200 px-1 py-0.5 text-xs outline-none focus:border-neutral-400 focus:ring-2 focus:ring-neutral-200" />
              <span class="text-[10px] text-neutral-400">min</span>
              <button id="timer-start" class="ml-auto rounded bg-neutral-600 px-2 py-1 text-[10px] font-medium text-white hover:bg-neutral-700 shadow-sm">Start</button>
            </div>
            <button id="timer-cancel" class="mt-2 hidden w-full rounded-md border border-neutral-200 bg-white px-2 py-1 text-[10px] text-red-500 hover:bg-neutral-100">Cancel timer</button>
          </div>
        </header>
        <div id="tree-scroll" class="min-h-0 flex-1 overflow-auto p-3">
          <div id="tree"></div>
          <button id="add-root"
            class="mt-1 w-full rounded-md px-1 py-1 text-left text-sm text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700">
            ＋ Add a task
          </button>
        </div>
        <p id="status" class="px-3 pb-2 text-xs text-neutral-500"></p>
      </div>
      <div id="pip-placeholder" class="hidden flex-1 items-center justify-center p-6 text-center text-sm text-neutral-400">
        Floating on top — close that window to bring the list back here.
      </div>
    </main>
  </div>
`;

const topicsEl = document.getElementById('topics')!;
const treeEl = document.getElementById('tree')!;
let treeRoot = createRoot(treeEl);

// Recreate the React root whenever #tree moves between the board window and
// Document PiP. Adopting existing DOM nodes into another document updates
// ownerDocument but preserves their original window's prototypes, which breaks
// @dnd-kit's cross-realm instanceof checks (getOwnerDocument / MouseSensor).
function remountTreeRoot() {
  flushSync(() => {
    treeRoot.unmount();
  });
  treeRoot = createRoot(treeEl);
}
// Cached node reference: the mount MOVES into the PiP document while floating,
// so document.getElementById('topic-view') in the opener returns null there.
const topicViewEl = document.getElementById('topic-view')!;
const titleInput = document.getElementById('topic-title') as HTMLInputElement;
const progressEl = document.getElementById('topic-progress')!;
const savedEl = document.getElementById('saved')!;
const statusEl = document.getElementById('status')!;
const floatBtn = document.getElementById('float') as HTMLButtonElement;
const fadeBtn = document.getElementById('fade') as HTMLButtonElement;
const timerBtn = document.getElementById('timer') as HTMLButtonElement;
const timerPop = document.getElementById('timer-pop')!;
const timerCustom = document.getElementById('timer-custom') as HTMLInputElement;
const timerStartBtn = document.getElementById('timer-start') as HTMLButtonElement;
const timerCancelBtn = document.getElementById('timer-cancel') as HTMLButtonElement;
const treeScrollEl = document.getElementById('tree-scroll')!;
const moreBtn = document.getElementById('more') as HTMLButtonElement;
const morePop = document.getElementById('more-pop')!;
const exportPdfLabel = document.getElementById('export-pdf-label')!;

function active(): Topic | undefined {
  return topics.find((t) => t.id === activeId);
}

function setStatus(msg: string) {
  statusEl.textContent = msg;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    statusEl.textContent = '';
  }, 3000);
}

function flashSaved() {
  savedEl.textContent = 'saved';
  clearTimeout(savedFlashTimer);
  savedFlashTimer = setTimeout(() => {
    savedEl.textContent = '';
  }, 1500);
}

// Write-through persistence: every mutation is saved immediately. A debounced
// save kept edits in memory until the timer fired, and close-time flushes are
// unreliable — the renderer can be torn down before the async write lands
// (and may not fire pagehide/visibilitychange at all), so closing the window
// right after typing lost the last edits.
function save() {
  const snap = canonicalJson(topics);
  if (snap === lastSavedSnap) {
    flashSaved(); // already persisted verbatim — nothing to write, no echo coming
    return;
  }
  lastSavedSnap = snap;
  recentSaves.set(snap, (recentSaves.get(snap) ?? 0) + 1);
  void saveTopics(topics)
    .then(flashSaved)
    .catch(() => {
      consumeSnap(snap);
      if (lastSavedSnap === snap) lastSavedSnap = null; // retry must not be skipped
      setStatus('Save failed — device storage may be full.');
    });
}

/** Bring an element into view within the scrolling tree pane (the "snap"). */
function snapTo(el: HTMLElement) {
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** Highlight the active task row — a persistent "you are here" marker that
 *  follows focus/interaction and survives re-renders and horizontal scroll. */
function markActiveRow(id: string | null) {
  focusedTaskId = id;
  for (const el of treeEl.querySelectorAll<HTMLElement>('[data-id]')) {
    el.classList.toggle('row-active', el.dataset.id === id);
  }
}

function updateFadeBtn() {
  const check = document.getElementById('fade-check');
  if (check) check.textContent = fadeOn ? '✓' : '';
  fadeBtn.setAttribute('aria-pressed', String(fadeOn));
}

function applyFade(idle: boolean) {
  topicViewEl.classList.toggle('fade-idle', fadeOn && pipWin !== null && idle);
}

// --- Sidebar: topics -----------------------------------------------------------
function renderTopics() {
  topicsEl.innerHTML = '';
  if (topics.length === 0) {
    const p = document.createElement('p');
    p.className = 'px-3 py-4 text-xs text-neutral-400';
    p.textContent = 'No topics yet. A topic is a project or area you want to break down.';
    topicsEl.appendChild(p);
    return;
  }
  for (const t of topics) {
    const row = document.createElement('div');
    row.className =
      'group flex cursor-pointer items-center gap-1 border-b border-neutral-100 px-2 py-2 ' +
      (t.id === activeId ? 'bg-neutral-100' : 'hover:bg-neutral-50');

    const body = document.createElement('div');
    body.className = 'min-w-0 flex-1';
    const title = document.createElement('p');
    title.className = 'truncate text-xs font-medium';
    title.textContent = t.title;
    body.append(title);

    const rename = document.createElement('button');
    rename.className =
      'rounded-md px-1 text-xs text-neutral-300 opacity-0 hover:bg-neutral-100 hover:text-neutral-700 group-hover:opacity-100';
    rename.textContent = '✎';
    rename.title = 'Rename topic';
    rename.addEventListener('click', (e) => {
      e.stopPropagation();
      const input = document.createElement('input');
      input.className = 'w-full rounded border border-neutral-300 px-1 text-xs outline-none';
      input.value = t.title;
      title.replaceWith(input);
      input.focus();
      input.select();
      const commit = () => {
        t.title = input.value.trim() || 'Untitled topic';
        touch(t);
        save();
        renderTopics();
        if (activeId === t.id) {
          titleInput.value = t.title;
          if (pipWin && !pipWin.closed) pipWin.document.title = `Fission — ${t.title}`;
        }
      };
      input.addEventListener('blur', commit);
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') input.blur();
        if (ev.key === 'Escape') {
          input.value = t.title;
          input.blur();
        }
      });
    });

    const del = document.createElement('button');
    del.className =
      'rounded-md px-1 text-xs text-neutral-300 opacity-0 hover:bg-neutral-100 hover:text-neutral-700 group-hover:opacity-100';
    del.textContent = '×';
    del.title = 'Delete topic';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      const n = countNodes(t.tasks);
      if (!confirm(`Delete topic “${t.title}”${n ? ` and its ${n} task${n === 1 ? '' : 's'}` : ''}?`)) return;
      topics = topics.filter((x) => x.id !== t.id);
      save();
      if (activeId === t.id) selectTopic(topics[0]?.id ?? null);
      else renderTopics();
    });

    row.append(body, rename, del);
    row.addEventListener('click', () => selectTopic(t.id));
    topicsEl.appendChild(row);
  }
}

// --- Tree ----------------------------------------------------------------------
const badgeClass = (p: { done: number; total: number }) =>
  'shrink-0 text-[10px] tabular-nums ' + (p.total === 0 ? 'text-neutral-300' : 'text-neutral-400');

function updateBadges() {
  const t = active();
  if (!t) return;
  const tp = topicProgress(t);
  progressEl.textContent = tp.total ? `${tp.done}/${tp.total} done` : '';
  for (const el of treeEl.querySelectorAll<HTMLElement>('[data-badge]')) {
    const loc = locate(t.tasks, el.dataset.badge!);
    if (!loc) continue;
    const p = progress(loc.node);
    el.textContent = p.total ? `${p.done}/${p.total}` : '';
    el.className = 'mt-1 ' + badgeClass(p);
  }
}

// Inline fields: every task row is a live textarea. Enter adds the next sibling,
// Tab nests, Shift+Tab pulls out, Backspace on an empty row removes it.
function fieldFor(id: string): TaskField | null {
  return treeEl.querySelector<TaskField>(`[data-id="${CSS.escape(id)}"] [data-label]`);
}

/** Re-measure every visible task field (window / PiP resize changed wrapping). */
function relayoutFields(): void {
  if (topicViewEl.classList.contains('hidden')) return;
  for (const el of treeEl.querySelectorAll<HTMLTextAreaElement>('[data-label]')) {
    autosizeField(el);
  }
}
/** Pick row density from the pane width; returns true when density changed. */
function syncDensity(): boolean {
  const w = treeScrollEl.clientWidth;
  if (w === 0) return false; // hidden / not laid out yet — keep the last density
  const next: Density = w < 520 ? 'compact' : 'comfortable';
  if (next === density) return false;
  density = next;
  return true;
}

function focusField(id: string, caret?: number | null): void {
  const field = fieldFor(id);
  if (!field) return;
  field.focus();
  const pos = Math.max(0, Math.min(caret ?? field.value.length, field.value.length));
  try {
    field.setSelectionRange(pos, pos);
  } catch {
    /* not focusable right now */
  }
}

function doIndent(id: string) {
  const t = active();
  if (!t) return;
  const caret = fieldFor(id)?.selectionStart ?? null;
  if (indentTask(t, id)) {
    renderTree(id, caret);
    save();
    return;
  }
  if (indentBlockReason(t, id) === 'sibling') setStatus('Needs a sibling above to nest under.');
}

function doOutdent(id: string) {
  const t = active();
  if (!t) return;
  const caret = fieldFor(id)?.selectionStart ?? null;
  if (outdentTask(t, id)) {
    renderTree(id, caret);
    save();
  }
}

function addSubtask(parentId: string) {
  const t = active();
  if (!t) return;
  const loc = locate(t.tasks, parentId);
  if (!loc) return;
  loc.node.collapsed = false;
  const node = addTask(t, parentId);
  if (node) {
    renderTree(node.id);
    save();
  }
}

function addSibling(id: string) {
  const t = active();
  if (!t) return;
  const node = addSiblingAfter(t, id);
  if (node) {
    renderTree(node.id);
    save();
  }
}

function addRoot() {
  const t = active();
  if (!t) return;
  const node = addTask(t, null);
  if (node) {
    renderTree(node.id);
    save();
  }
}

function deleteTask(n: TaskNode, force = false) {
  const t = active();
  if (!t) return;
  if (!force && n.children.length) {
    const c = countNodes(n.children);
    if (!confirm(`Delete “${n.text || 'task'}” and its ${c} subtask${c === 1 ? '' : 's'}?`)) return;
  }
  const loc = locate(t.tasks, n.id);
  const focusId = loc ? (loc.list[loc.index - 1]?.id ?? loc.parent?.id ?? null) : null;
  removeTask(t, n.id);
  renderTree(focusId);
  renderTopics();
  save();
}

/** Backspace on an empty field: remove it silently (confirm if it has children),
 *  keeping one blank row so there is always somewhere to type. */
function deleteEmpty(id: string) {
  const t = active();
  if (!t) return;
  const loc = locate(t.tasks, id);
  if (!loc || loc.node.text !== '') return;
  if (loc.node.children.length) {
    deleteTask(loc.node);
    return;
  }
  if (countNodes(t.tasks) <= 1) {
    renderTree(id);
    return;
  }
  const prev = loc.list[loc.index - 1]?.id ?? loc.parent?.id ?? loc.list[loc.index + 1]?.id ?? null;
  removeTask(t, id);
  renderTree(prev);
  save();
}

function renderTree(focusId?: string | null, caret?: number | null) {
  const t = active() ?? null;
  treeRev += 1;
  const element = React.createElement(TaskTree, {
    topic: t,
    rev: treeRev,
    focusedTaskId,
    density,
    overlayContainer: treeEl.ownerDocument.body,
    fmtRemaining,
    onFocusTask: (id, field) => {
      markActiveRow(id);
      snapTo(field);
    },
    onToggleFold: (id) => {
      const cur = active();
      const loc = cur && locate(cur.tasks, id);
      if (!cur || !loc) return;
      markActiveRow(id);
      loc.node.collapsed = !loc.node.collapsed;
      touch(cur);
      renderTree();
      save();
    },
    onToggleDone: (id) => {
      const cur = active();
      if (!cur) return;
      markActiveRow(id);
      toggleDone(cur, id);
      renderTree();
      save();
    },
    onAddSubtask: (parentId) => addSubtask(parentId),
    onAddSibling: (id) => addSibling(id),
    onIndent: (id) => doIndent(id),
    onOutdent: (id) => doOutdent(id),
    onDelete: (node) => deleteTask(node),
    onDeleteEmpty: (id) => deleteEmpty(id),
    onOpenTimer: (id) => {
      markActiveRow(id);
      openTimerPop(id);
    },
    onTextChange: (id, text) => {
      const cur = active();
      const loc = cur && locate(cur.tasks, id);
      if (!cur || !loc) return;
      loc.node.text = text;
      touch(cur);
      const field = fieldFor(id);
      if (field) autosizeField(field);
      save();
    },
    onDragStartTask: (id) => {
      closeTimerPop();
      markActiveRow(id);
    },
    onMoveTask: (activeTaskId, targetTaskId, zone) => {
      const cur = active();
      if (!cur) return;
      if (moveTask(cur, activeTaskId, targetTaskId, zone)) {
        renderTree();
        save();
      }
    },
  });
  flushSync(() => {
    treeRoot.render(element);
  });
  if (!t) return;
  updateBadges();
  if (focusId) focusField(focusId, caret);
}

function renderTopicView() {
  const t = active();
  const view = topicViewEl;
  const empty = document.getElementById('empty')!;
  const ph = document.getElementById('pip-placeholder')!;
  const floating = !!pipWin && !pipWin.closed;
  if (!t) {
    if (floating) pipWin?.close();
    view.classList.add('hidden');
    view.classList.remove('flex');
    ph.classList.add('hidden');
    ph.classList.remove('flex');
    empty.classList.remove('hidden');
    empty.classList.add('flex');
    return;
  }
  empty.classList.add('hidden');
  empty.classList.remove('flex');
  titleInput.value = t.title;
  if (floating) {
    ph.classList.remove('hidden');
    ph.classList.add('flex');
    if (pipWin) pipWin.document.title = `Fission — ${t.title}`;
  } else {
    ph.classList.add('hidden');
    ph.classList.remove('flex');
    view.classList.remove('hidden');
    view.classList.add('flex');
  }
  // Render AFTER the view is visible: auto-height fields read scrollHeight,
  // which is 0 while display:none — measuring hidden would collapse every row.
  syncDensity();
  renderTree();
}

function selectTopic(id: string | null) {
  activeId = id;
  focusedTaskId = null;
  renderTopics();
  renderTopicView();
}

// --- Topic-level controls -------------------------------------------------------
document.getElementById('new-topic')!.addEventListener('click', () => {
  const t = newTopic(`Topic ${topics.length + 1}`);
  topics.unshift(t);
  save();
  selectTopic(t.id);
  titleInput.focus();
  titleInput.select();
});

titleInput.addEventListener('input', () => {
  const t = active();
  if (!t) return;
  t.title = titleInput.value;
  touch(t);
  save();
});
// Enter in the topic title moves straight into the list: focus the first task,
// or add a blank one when the topic is empty.
titleInput.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  titleInput.blur();
  const t = active();
  if (!t) return;
  if (t.tasks.length === 0) addRoot();
  else focusField(t.tasks[0]!.id);
});
titleInput.addEventListener('change', () => {
  const t = active();
  if (!t) return;
  t.title = titleInput.value.trim() || 'Untitled topic';
  titleInput.value = t.title;
  touch(t);
  renderTopics();
  if (pipWin && !pipWin.closed) pipWin.document.title = `Fission — ${t.title}`;
  save();
});

document.getElementById('add-root')!.addEventListener('click', () => addRoot());

fadeBtn.addEventListener('click', () => {
  fadeOn = !fadeOn;
  void browser.storage?.local.set({ fade: fadeOn });
  updateFadeBtn();
  if (!fadeOn) topicViewEl.classList.remove('fade-idle');
  setStatus(fadeOn ? 'Fade on — floating window dims when the pointer leaves' : 'Fade off');
});

// --- Countdown timer --------------------------------------------------------------
// UI-only: which task the open popover targets.
let timerTargetId: string | null = null;

/** mm:ss remaining (h:mm:ss past an hour), floored at zero. */
function fmtRemaining(endsAt: number): string {
  const s = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function closeTimerPop() {
  timerPop.classList.add('hidden');
  timerTargetId = null;
}

function openTimerPop(id: string) {
  const t = active();
  const loc = t && locate(t.tasks, id);
  if (!loc) return;
  timerTargetId = id;
  timerCustom.value = '25';
  timerCancelBtn.classList.toggle('hidden', !loc.node.timer);
  timerPop.classList.remove('hidden');
}

function startTimer(minutes: number) {
  const t = active();
  const loc = t && timerTargetId !== null && locate(t.tasks, timerTargetId);
  if (!t || !loc) {
    closeTimerPop();
    return;
  }
  if (!Number.isFinite(minutes) || minutes < 0.1 || minutes > 1440) {
    setStatus('Timer must be between 0.1 and 1440 minutes.');
    return;
  }
  loc.node.timer = { minutes, endsAt: Date.now() + minutes * 60000 };
  touch(t);
  renderTree();
  save();
  closeTimerPop();
}

timerBtn.addEventListener('click', () => {
  closeMorePop();
  if (!timerPop.classList.contains('hidden')) {
    closeTimerPop();
    return;
  }
  if (focusedTaskId === null) {
    setStatus('Focus a task first — click its text.');
    return;
  }
  openTimerPop(focusedTaskId);
});
for (const b of timerPop.querySelectorAll<HTMLButtonElement>('[data-timer-preset]')) {
  b.addEventListener('click', () => startTimer(Number(b.dataset.timerPreset)));
}
timerStartBtn.addEventListener('click', () => startTimer(parseFloat(timerCustom.value)));
timerCancelBtn.addEventListener('click', () => {
  const t = active();
  const loc = t && timerTargetId !== null && locate(t.tasks, timerTargetId);
  if (t && loc && loc.node.timer) {
    delete loc.node.timer;
    touch(t);
    renderTree();
    save();
  }
  closeTimerPop();
});

// Escape / outside-click close. Listeners sit on both the document and the
// topic-view mount: while floated, PiP events never reach the opener document
// but still bubble through the mount that moved with them.
const onTimerEscape = (e: Event) => {
  if ((e as KeyboardEvent).key === 'Escape' && !timerPop.classList.contains('hidden')) closeTimerPop();
};
const onTimerOutside = (e: Event) => {
  if (timerPop.classList.contains('hidden')) return;
  if ((e.target as HTMLElement).closest('#timer-pop, #timer')) return;
  closeTimerPop();
};
for (const target of [document, document.getElementById('topic-view')!]) {
  target.addEventListener('keydown', onTimerEscape);
  target.addEventListener('click', onTimerOutside);
}

// --- ⋯ menu: keeps timer, export and fade out of the header ---------------------
function closeMorePop() {
  morePop.classList.add('hidden');
  moreBtn.setAttribute('aria-expanded', 'false');
}
moreBtn.addEventListener('click', () => {
  const opening = morePop.classList.contains('hidden');
  if (opening) closeTimerPop();
  morePop.classList.toggle('hidden', !opening);
  moreBtn.setAttribute('aria-expanded', String(opening));
});
const onMoreEscape = (e: Event) => {
  if ((e as KeyboardEvent).key === 'Escape') closeMorePop();
};
const onMoreOutside = (e: Event) => {
  if (morePop.classList.contains('hidden')) return;
  if ((e.target as HTMLElement).closest('#more-pop, #more')) return;
  closeMorePop();
};
for (const target of [document, topicViewEl]) {
  target.addEventListener('keydown', onMoreEscape);
  target.addEventListener('click', onMoreOutside);
}

// --- Export ---------------------------------------------------------------------
const exportPdfBtn = document.getElementById('export-pdf') as HTMLButtonElement;
const exportMdBtn = document.getElementById('export-md') as HTMLButtonElement;
exportPdfBtn.addEventListener('click', async () => {
  closeMorePop();
  const t = active();
  if (!t || exportPdfBtn.disabled) return;
  if (countNodes(t.tasks) === 0) { setStatus('Add some tasks first'); return; }
  exportPdfBtn.disabled = true;
  exportPdfLabel.textContent = 'Working…';
  try {
    // Lazy-load jsPDF so the board's initial bundle stays small.
    const { exportTopicPdf } = await import('../../utils/pdf');
    await exportTopicPdf(t, exportPdfBtn.ownerDocument);
    setStatus('PDF exported ✓');
  } catch (err) {
    setStatus(`PDF failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    exportPdfBtn.disabled = false;
    exportPdfLabel.textContent = 'Export PDF';
  }
});
exportMdBtn.addEventListener('click', () => {
  closeMorePop();
  const t = active();
  if (!t) return;
  if (countNodes(t.tasks) === 0) { setStatus('Add some tasks first'); return; }
  const date = new Date().toISOString().slice(0, 10);
  downloadText(
    `fission-${slugify(t.title)}-${date}.md`,
    toMarkdown(t),
    'text/markdown',
    exportMdBtn.ownerDocument,
  );
  setStatus('Markdown exported ✓');
});

// --- Cross-window sync -----------------------------------------------------------
browser.storage?.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !changes.topics) return;
  const next = changes.topics.newValue;
  if (!Array.isArray(next)) return;
  const snap = canonicalJson(next);
  if (recentSaves.has(snap)) {
    consumeSnap(snap); // our own write — state is already current
    return;
  }
  const ae = document.activeElement;
  const typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA');
  if (typing && (ae.closest('#tree') || ae.id === 'topic-title')) return; // mid-keystroke
  topics = sanitizeTopics(next);
  lastSavedSnap = null; // stored value changed under us — the next save must write
  if (!active()) selectTopic(topics[0]?.id ?? null);
  else {
    renderTopics();
    renderTopicView();
  }
});

// --- Document Picture-in-Picture --------------------------------------------------
function mirrorStyles(target: Document) {
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      if (sheet.href) {
        target.head.appendChild(
          Object.assign(target.createElement('link'), { rel: 'stylesheet', href: sheet.href }),
        );
      } else {
        const rules = Array.from(sheet.cssRules)
          .map((r) => r.cssText)
          .join('\n');
        if (rules) target.head.appendChild(target.createElement('style')).textContent = rules;
      }
    } catch {
      /* cross-origin sheet — nothing we can copy */
    }
  }
}

async function minimizeBoardWindow() {
  try {
    const w = await browser.windows.getCurrent();
    if (w.id != null) {
      boardWindowId = w.id;
      await browser.windows.update(w.id, { state: 'minimized' });
    }
  } catch {
    /* windows API unavailable — leave the board where it is */
  }
}

async function restoreBoardWindow() {
  try {
    if (boardWindowId != null) {
      await browser.windows.update(boardWindowId, { state: 'normal', focused: true });
    }
  } catch {
    /* window may be gone */
  }
  boardWindowId = null;
}

async function floatIntoPip() {
  const t = active();
  if (!t) return;
  // A previous PiP may have died without firing pagehide (abrupt teardown);
  // recover the mount before trying to float again.
  if (pipWin?.closed) restoreDock?.();
  const dpi = (window as Window & { documentPictureInPicture?: DocPip }).documentPictureInPicture;
  if (!dpi) {
    setStatus('Document PiP not supported here (Chrome 116+).');
    return;
  }
  if (pipWin && !pipWin.closed) {
    pipWin.focus();
    return;
  }
  try {
    const win = await dpi.requestWindow({ width: 440, height: 600, copyStyleSheets: true });
    pipWin = win;
    win.document.title = `Fission — ${t.title}`;
    if (win.document.styleSheets.length === 0) mirrorStyles(win.document);
    win.document.body.className = 'm-0 flex h-screen flex-col bg-neutral-50 font-sans text-neutral-800';
    // Move the SAME topic view (header + tree) into the PiP window — live DOM,
    // so every edit/check/add works while floating, and docking restores it.
    const mount = document.getElementById('topic-view')!;
    const originalParent = mount.parentElement!;
    win.document.body.append(mount);
    win.document.addEventListener('mouseenter', () => applyFade(false));
    win.document.addEventListener('mouseleave', () => applyFade(true));
    // Resizing the PiP window: Chromium does not reliably deliver a ResizeObserver
    // created in the opener realm for an element that moved into the PiP document,
    // so listen on the PiP window itself as well (board window uses the observer).
    win.addEventListener('resize', () => {
      if (syncDensity()) renderTree();
      relayoutFields();
    });
    mount.classList.remove('hidden');
    mount.classList.add('flex');
    // Recreate the React root in the PiP document so every tree node gets PiP's
    // prototypes and SortableOverlay portals into pipWin.document.body.
    remountTreeRoot();
    syncDensity();
    renderTree();
    document.getElementById('empty')!.classList.add('hidden');
    document.getElementById('empty')!.classList.remove('flex');
    const ph = document.getElementById('pip-placeholder')!;
    ph.classList.remove('hidden');
    ph.classList.add('flex');
    floatBtn.textContent = '⧉ Dock';
    void minimizeBoardWindow();
    setStatus('floating ✓ — close the PiP window to dock it back');
    const dockBack = () => {
      if (!pipWin) return; // already docked — pagehide and explicit Dock can both run
      pipWin = null;
      originalParent.append(mount);
      remountTreeRoot();
      mount.classList.remove('fade-idle');
      ph.classList.add('hidden');
      ph.classList.remove('flex');
      floatBtn.textContent = '⧉ Float';
      statusEl.textContent = '';
      renderTopicView();
      void restoreBoardWindow();
    };
    restoreDock = dockBack;
    win.addEventListener('pagehide', dockBack);
  } catch (err) {
    setStatus(`Failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

floatBtn.addEventListener('click', () => {
  if (pipWin && !pipWin.closed) {
    pipWin.close();
    // Restore synchronously — pagehide may never fire on abrupt teardown.
    restoreDock?.();
  } else {
    void floatIntoPip();
  }
});

// --- Init -------------------------------------------------------------------------
void (async () => {
  const pref = await browser.storage?.local.get(['fade']);
  fadeOn = pref?.fade === true;
  updateFadeBtn();
  topics = await loadTopics();
  let freshId: string | null = null;
  if (topics.length === 0) {
    // First run: land in a topic with a blank row already focused — open, type.
    const t = newTopic('Inbox');
    const first = addTask(t, null);
    topics = [t];
    freshId = first?.id ?? null;
  }
  selectTopic(topics[0]?.id ?? null);
  if (freshId) {
    save();
    focusField(freshId);
  }
  // One observer covers both windows: #tree-scroll is the same element before
  // and after it moves into PiP. Density only flips when crossing 520px; field
  // heights re-measure on every size change.
  new ResizeObserver(() => {
    if (syncDensity()) renderTree();
    relayoutFields();
  }).observe(treeScrollEl);
  // One shared 1s tick: refreshes chip text/state in place — never renderTree()
  // or save(), so label identity and focus survive while typing (also in PiP,
  // where this board-window interval keeps running on the moved DOM).
  setInterval(() => {
    for (const chip of treeEl.querySelectorAll<HTMLElement>('[data-timer-id]')) {
      const ends = Number(chip.dataset.ends);
      if (!Number.isFinite(ends)) continue;
      if (ends > Date.now()) {
        chip.textContent = `⏱ ${fmtRemaining(ends)}`;
      } else if (chip.dataset.state !== 'done') {
        chip.dataset.state = 'done';
        chip.classList.add('timer-done');
        chip.textContent = '⏰ time’s up';
        chip.closest('[data-id]')?.classList.add('row-timer-done');
        const t = active();
        const loc = t && locate(t.tasks, chip.dataset.timerId!);
        setStatus(`Time’s up — ${loc?.node.text || 'task'}`);
      }
    }
  }, 1000);
})();
