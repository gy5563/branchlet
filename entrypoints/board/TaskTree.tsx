import * as React from 'react';
import { createPortal } from 'react-dom';
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useSensor,
  useSensors,
  type DragMoveEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  type Topic,
  type TaskNode,
  type CheckState,
  type DropZone,
  checkState,
  locate,
  progress,
  indentPx,
} from '../../utils/tree';

export type TaskField = HTMLTextAreaElement;

export interface TaskTreeProps {
  topic: Topic | null;
  rev: number;
  focusedTaskId: string | null;
  overlayContainer: Element | null;
  fmtRemaining: (endsAt: number) => string;
  onFocusTask: (id: string, field: TaskField) => void;
  onToggleFold: (id: string) => void;
  onToggleDone: (id: string) => void;
  onAddSubtask: (parentId: string) => void;
  onAddSibling: (id: string) => void;
  onIndent: (id: string) => void;
  onOutdent: (id: string) => void;
  onDelete: (node: TaskNode) => void;
  onDeleteEmpty: (id: string) => void;
  onOpenTimer: (id: string) => void;
  onTextChange: (id: string, text: string) => void;
  onDragStartTask: (id: string) => void;
  onMoveTask: (activeId: string, targetId: string, zone: DropZone) => void;
}

interface DropTarget {
  id: string;
  zone: DropZone;
}

// Top/bottom 30% of a row = insert before/after it at its level; the middle
// band = drop inside it as a new subtask.
const DROP_EDGE = 0.3;

/** Pointer position of the event that started a drag (mouse/pointer or touch). */
function activatorPoint(ev: Event): { x: number; y: number } | null {
  const p = ev as PointerEvent;
  if (typeof p.clientX === 'number' && typeof p.clientY === 'number') {
    return { x: p.clientX, y: p.clientY };
  }
  const t = (ev as TouchEvent).touches?.[0] ?? (ev as TouchEvent).changedTouches?.[0];
  return t ? { x: t.clientX, y: t.clientY } : null;
}

/** Ids of a node and everything below it (a task can't be dropped into its own subtree). */
function collectSubtreeIds(node: TaskNode, out: Set<string>): void {
  const stack: TaskNode[] = [node];
  while (stack.length) {
    const n = stack.pop()!;
    out.add(n.id);
    for (const c of n.children) stack.push(c);
  }
}

// Parents are square — they check their whole subtree. Leaves are round.
const cbClass = (s: CheckState, parent: boolean) =>
  'flex h-4 w-4 shrink-0 items-center justify-center border ' +
  (parent ? 'rounded-[5px] ' : 'rounded-full ') +
  (s === 'all'
    ? 'border-ink bg-ink text-sheet'
    : 'border-ink-4 bg-sheet text-transparent hover:border-ink-3');

function CheckIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={3.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-2.5 w-2.5"
      aria-hidden="true"
    >
      <path d="m5 12.5 4.5 4.5L19 7" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      className="h-3 w-3"
      aria-hidden="true"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function XIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      className="h-3 w-3"
      aria-hidden="true"
    >
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

const cbGlyph = (s: CheckState) => (s === 'all' ? <CheckIcon /> : null);

const fieldClass = (done: boolean) =>
  'block w-full resize-none overflow-hidden break-words rounded-md border border-transparent bg-transparent px-1 py-0.5 text-[14px] leading-[1.45] outline-none placeholder:text-ink-3' +
  (done ? ' text-ink-3 line-through' : ' text-ink');

const badgeClass = 'shrink-0 font-mono text-[10px] leading-4 tabular-nums text-ink-3';

/** Grow a task field to its content (cap 200px, then scroll). Call only while visible. */
export function autosizeField(el: HTMLTextAreaElement): void {
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  el.style.overflowY = el.scrollHeight > 200 ? 'auto' : 'hidden';
}

function ChevronIcon({ collapsed }: { collapsed?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4"
      aria-hidden="true"
    >
      <path d={collapsed ? 'm9 18 6-6-6-6' : 'm6 9 6 6 6-6'} />
    </svg>
  );
}

function GripIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="9" cy="5" r="1" fill="currentColor" />
      <circle cx="9" cy="12" r="1" fill="currentColor" />
      <circle cx="9" cy="19" r="1" fill="currentColor" />
      <circle cx="15" cy="5" r="1" fill="currentColor" />
      <circle cx="15" cy="12" r="1" fill="currentColor" />
      <circle cx="15" cy="19" r="1" fill="currentColor" />
    </svg>
  );
}

interface TaskRowProps {
  node: TaskNode;
  depth: number;
  dropZone: DropZone | null;
  rev: number;
  focusedTaskId: string | null;
  fmtRemaining: (endsAt: number) => string;
  onFocusTask: (id: string, field: TaskField) => void;
  onToggleFold: (id: string) => void;
  onToggleDone: (id: string) => void;
  onAddSubtask: (parentId: string) => void;
  onAddSibling: (id: string) => void;
  onIndent: (id: string) => void;
  onOutdent: (id: string) => void;
  onDelete: (node: TaskNode) => void;
  onDeleteEmpty: (id: string) => void;
  onOpenTimer: (id: string) => void;
  onTextChange: (id: string, text: string) => void;
}

function TaskRow({
  node,
  depth,
  dropZone,
  rev,
  focusedTaskId,
  fmtRemaining,
  onFocusTask,
  onToggleFold,
  onToggleDone,
  onAddSubtask,
  onAddSibling,
  onIndent,
  onOutdent,
  onDelete,
  onDeleteEmpty,
  onOpenTimer,
  onTextChange,
}: TaskRowProps) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: node.id,
  });
  const fieldRef = React.useRef<TaskField | null>(null);
  const hasChildren = node.children.length > 0;
  const state = checkState(node);
  const prog = progress(node);
  const timerDone = !!node.timer && node.timer.endsAt <= Date.now();
  const showLevel = depth > 1; // every subtask shows its level chip (L2, L3, …)

  // Uncontrolled field: React must not reset the DOM value back to the last
  // rendered prop after each keystroke (no re-render happens while typing —
  // saves are write-through). Sync explicitly only when the model differs,
  // e.g. after an external storage write or a structural re-render.
  React.useLayoutEffect(() => {
    const el = fieldRef.current;
    if (!el) return;
    if (el.value !== node.text) el.value = node.text;
    autosizeField(el);
  }, [node.text, rev]);

  return (
    <div
      ref={setNodeRef}
      data-id={node.id}
      data-drop={dropZone ?? undefined}
      className={
        'row group relative flex min-w-full items-start gap-1 rounded-lg px-1 py-1 hover:bg-inset/45' +
        (node.id === focusedTaskId ? ' row-active' : '') +
        (timerDone ? ' row-timer-done' : '') +
        (isDragging ? ' opacity-40' : '')
      }
      style={{ paddingLeft: `${indentPx(depth)}px` }}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        {...attributes}
        {...listeners}
        data-drag-handle={node.id}
        title="Drag to move — drop on a task to nest, on its edge to reorder"
        aria-label={`Move ${node.text || 'task'}`}
        className="mt-1 flex h-5 w-4 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded text-ink-4 hover:text-ink-2 active:cursor-grabbing"
        onClick={(e) => e.stopPropagation()}
      >
        <GripIcon />
      </button>

      {hasChildren ? (
        <button
          type="button"
          className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-inset hover:text-ink"
          title={node.collapsed ? 'Expand subtasks' : 'Collapse subtasks'}
          data-fold={node.id}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFold(node.id);
          }}
        >
          <ChevronIcon collapsed={node.collapsed} />
        </button>
      ) : (
        <span className="mt-0.5 h-6 w-6 shrink-0" />
      )}

      {showLevel && (
        <span
          data-depth-chip={node.id}
          data-no-drag
          title={`Nesting level ${depth}`}
          className="mt-1 shrink-0 rounded bg-inset px-1 font-mono text-[10px] leading-4 tabular-nums text-ink-3"
        >
          L{depth}
        </span>
      )}

      <button
        type="button"
        className={'mt-1 ' + cbClass(state, hasChildren)}
        title={
          hasChildren
            ? state === 'all'
              ? 'Uncheck all subtasks'
              : 'Check this task and all its subtasks'
            : node.done
              ? 'Mark as not done'
              : 'Mark as done'
        }
        onClick={(e) => {
          e.stopPropagation();
          onToggleDone(node.id);
        }}
      >
        {cbGlyph(state)}
      </button>

      <div className="flex min-w-0 flex-1 items-start">
        <textarea
          ref={fieldRef}
          rows={1}
          data-label={node.id}
          placeholder={depth === 1 ? 'Task…' : 'Subtask…'}
          defaultValue={node.text}
          spellCheck={false}
          className={fieldClass(node.done)}
          onChange={(e) => {
            onTextChange(node.id, e.target.value);
            autosizeField(e.currentTarget);
          }}
          onFocus={(e) => onFocusTask(node.id, e.currentTarget)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return; // IME: Enter picks a candidate
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              onAddSibling(node.id);
            } else if (e.key === 'Tab') {
              e.preventDefault();
              if (e.shiftKey) onOutdent(node.id);
              else onIndent(node.id);
            } else if (e.key === 'Backspace' && node.text === '') {
              e.preventDefault();
              onDeleteEmpty(node.id);
            } else if (e.key === 'Escape') {
              e.currentTarget.blur();
            }
          }}
        />
      </div>

      {hasChildren && (
        <span data-badge={node.id} className={'mt-1 ' + badgeClass}>
          {prog.total ? `${prog.done}/${prog.total}` : ''}
        </span>
      )}

      {node.timer && (
        <span
          data-timer-id={node.id}
          data-ends={String(node.timer.endsAt)}
          data-state={timerDone ? 'done' : 'running'}
          className={
            'mt-1 shrink-0 cursor-pointer rounded border border-rule bg-sheet px-1 font-mono text-[10px] leading-4 tabular-nums text-ink-2' +
            (timerDone ? ' timer-done' : '')
          }
          title="Timer — click to change or cancel"
          onClick={(e) => {
            e.stopPropagation();
            onOpenTimer(node.id);
          }}
        >
          {timerDone ? 'time’s up' : fmtRemaining(node.timer.endsAt)}
        </span>
      )}

      <button
        type="button"
        className="mt-0.5 flex h-6 w-5 shrink-0 items-center justify-center rounded-md text-ink-4 hover:bg-inset hover:text-ink"
        title="Add subtask"
        onClick={(e) => {
          e.stopPropagation();
          onAddSubtask(node.id);
        }}
      >
        <PlusIcon />
      </button>
      <button
        type="button"
        className="mt-0.5 flex h-6 w-5 shrink-0 items-center justify-center rounded-md text-ink-4 opacity-0 hover:bg-inset hover:text-ink group-focus-within:opacity-100 group-hover:opacity-100"
        title="Delete task"
        onClick={(e) => {
          e.stopPropagation();
          onDelete(node);
        }}
      >
        <XIcon />
      </button>
    </div>
  );
}

function DragOverlayRow({
  node,
  depth,
  isFocused,
  fmtRemaining,
}: {
  node: TaskNode;
  depth: number;
  isFocused: boolean;
  fmtRemaining: (endsAt: number) => string;
}) {
  const state = checkState(node);
  const prog = progress(node);
  const hasChildren = node.children.length > 0;
  const timerDone = !!node.timer && node.timer.endsAt <= Date.now();

  return (
    <div
      data-drag-overlay="true"
      className={
        'pointer-events-none flex items-center gap-1 rounded-lg border bg-card px-1 py-1 font-sans text-ink shadow-pop ring-1 ring-ink/5 ' +
        (isFocused ? 'border-ink-4' : 'border-rule')
      }
      style={{ paddingLeft: `${indentPx(depth)}px` }}
    >
      <span className="flex h-5 w-4 shrink-0 items-center justify-center text-ink-3">
        <GripIcon />
      </span>
      {hasChildren ? (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center text-ink-3">
          <ChevronIcon collapsed={node.collapsed} />
        </span>
      ) : (
        <span className="h-6 w-6 shrink-0" />
      )}
      {depth > 1 && (
        <span className="shrink-0 rounded bg-inset px-1 font-mono text-[10px] leading-4 tabular-nums text-ink-3">
          L{depth}
        </span>
      )}
      <span className={cbClass(state, hasChildren)}>{cbGlyph(state)}</span>
      <span
        className={
          'min-w-0 flex-1 truncate px-1 py-0.5 text-[14px] leading-[1.45]' +
          (node.done ? ' text-ink-3 line-through' : ' text-ink')
        }
      >
        {node.text || (depth === 1 ? 'Task…' : 'Subtask…')}
      </span>
      {hasChildren && prog.total > 0 && (
        <span className={badgeClass}>{`${prog.done}/${prog.total}`}</span>
      )}
      {node.timer && (
        <span
          className={
            'shrink-0 rounded border px-1 font-mono text-[10px] leading-4 tabular-nums ' +
            (timerDone
              ? 'border-amber bg-amber-soft text-amber-ink'
              : 'border-rule bg-sheet text-ink-2')
          }
        >
          {timerDone ? 'time’s up' : fmtRemaining(node.timer.endsAt)}
        </span>
      )}
    </div>
  );
}

interface SiblingListProps extends Omit<TaskTreeProps, 'topic'> {
  topic: Topic;
  nodes: TaskNode[];
  depth: number;
  activeId: string | null;
  drop: DropTarget | null;
}

function SiblingList(props: SiblingListProps) {
  const { nodes, depth, drop } = props;
  return (
    <div className="flex min-w-full flex-col">
      {nodes.map((node) => (
        <div key={node.id} className="flex min-w-full flex-col">
          <TaskRow
            node={node}
            depth={depth}
            dropZone={drop?.id === node.id ? drop.zone : null}
            rev={props.rev}
            focusedTaskId={props.focusedTaskId}
            fmtRemaining={props.fmtRemaining}
            onFocusTask={props.onFocusTask}
            onToggleFold={props.onToggleFold}
            onToggleDone={props.onToggleDone}
            onAddSubtask={props.onAddSubtask}
            onAddSibling={props.onAddSibling}
            onIndent={props.onIndent}
            onOutdent={props.onOutdent}
            onDelete={props.onDelete}
            onDeleteEmpty={props.onDeleteEmpty}
            onOpenTimer={props.onOpenTimer}
            onTextChange={props.onTextChange}
          />
          {!node.collapsed && node.children.length > 0 && (
            <SiblingList {...props} nodes={node.children} depth={depth + 1} />
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * One DndContext for the whole tree (not one per sibling list), so a task can
 * be dragged across parents. The drop target is computed from the pointer:
 * top/bottom edge of a row inserts before/after it at that level, the middle
 * band nests inside it. Dragging a task onto itself or its own subtree is
 * ignored (blocked set).
 */
function TreeDrag(props: TaskTreeProps & { topic: Topic }) {
  const { topic, overlayContainer } = props;
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [drop, setDrop] = React.useState<DropTarget | null>(null);
  const blockedRef = React.useRef<Set<string>>(new Set());
  const dropRef = React.useRef<DropTarget | null>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
  );

  const applyDrop = (next: DropTarget | null) => {
    const cur = dropRef.current;
    if ((cur?.id ?? null) === (next?.id ?? null) && (cur?.zone ?? null) === (next?.zone ?? null)) {
      return;
    }
    dropRef.current = next;
    setDrop(next);
  };

  const computeDrop = (clientX: number, clientY: number): DropTarget | null => {
    const doc = overlayContainer?.ownerDocument ?? document;
    const el = doc.elementFromPoint(clientX, clientY) as HTMLElement | null;
    const row = el?.closest<HTMLElement>('#tree [data-id]');
    const id = row?.dataset.id;
    if (!id || blockedRef.current.has(id)) return null; // self / own subtree / outside the tree
    const r = row.getBoundingClientRect();
    const rel = (clientY - r.top) / Math.max(r.height, 1);
    const zone: DropZone = rel < DROP_EDGE ? 'before' : rel > 1 - DROP_EDGE ? 'after' : 'inside';
    return { id, zone };
  };

  const onDragStart = (e: DragStartEvent) => {
    const id = String(e.active.id);
    const loc = locate(topic.tasks, id);
    const blocked = new Set<string>();
    if (loc) collectSubtreeIds(loc.node, blocked);
    blockedRef.current = blocked;
    dropRef.current = null;
    setActiveId(id);
    setDrop(null);
    props.onDragStartTask(id);
  };

  const onDragMove = (e: DragMoveEvent) => {
    const p = activatorPoint(e.activatorEvent);
    if (!p) return;
    applyDrop(computeDrop(p.x + e.delta.x, p.y + e.delta.y));
  };

  const settle = (commit: boolean) => {
    const active = activeId;
    const target = dropRef.current;
    blockedRef.current = new Set();
    dropRef.current = null;
    setActiveId(null);
    setDrop(null);
    if (commit && active && target) props.onMoveTask(active, target.id, target.zone);
  };

  const activeLoc = activeId ? locate(topic.tasks, activeId) : null;
  const activeNode = activeLoc?.node ?? null;

  return (
    <DndContext
      sensors={sensors}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={() => settle(true)}
      onDragCancel={() => settle(false)}
    >
      <SiblingList {...props} nodes={topic.tasks} depth={1} activeId={activeId} drop={drop} />
      {overlayContainer &&
        createPortal(
          <DragOverlay dropAnimation={null} style={{ pointerEvents: 'none' }}>
            {activeNode && activeLoc ? (
              <DragOverlayRow
                node={activeNode}
                depth={activeLoc.depth}
                isFocused={props.focusedTaskId === activeNode.id}
                fmtRemaining={props.fmtRemaining}
              />
            ) : null}
          </DragOverlay>,
          overlayContainer,
        )}
    </DndContext>
  );
}

export function TaskTree(props: TaskTreeProps) {
  const { topic } = props;
  if (!topic || topic.tasks.length === 0) return null;
  return <TreeDrag {...props} topic={topic} />;
}
