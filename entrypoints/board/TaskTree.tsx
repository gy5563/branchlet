import * as React from 'react';
import {
  Sortable,
  SortableContent,
  SortableItem,
  SortableItemHandle,
  SortableOverlay,
  useSortableItem,
} from '../../components/ui/sortable';
import {
  type Topic,
  type TaskNode,
  type CheckState,
  type Density,
  checkState,
  progress,
  indentPx,
  isIndentCapped,
} from '../../utils/tree';

export type TaskField = HTMLTextAreaElement;

export interface TaskTreeProps {
  topic: Topic | null;
  rev: number;
  focusedTaskId: string | null;
  density: Density;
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
  onReorder: (activeId: string, overId: string) => void;
}

// Parents are square — they check their whole subtree. Leaves are round.
const cbClass = (s: CheckState, parent: boolean) =>
  'flex h-4 w-4 shrink-0 items-center justify-center border text-[9px] leading-none ' +
  (parent ? 'rounded-[5px] ' : 'rounded-full ') +
  (s === 'all'
    ? 'border-neutral-700 bg-neutral-700 text-white'
    : 'border-neutral-300 bg-white text-transparent hover:border-neutral-400');

const cbGlyph = (s: CheckState) => (s === 'all' ? '✓' : '');

const fieldClass = (done: boolean) =>
  'block w-full resize-none overflow-hidden break-words rounded-md border border-transparent bg-transparent px-1 py-0.5 text-sm leading-5 outline-none placeholder:text-neutral-400 focus:border-neutral-300' +
  (done ? ' text-neutral-400 line-through' : '');

const badgeClass = 'shrink-0 text-[10px] tabular-nums text-neutral-400';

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
  density: Density;
  canDrag: boolean;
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
  density,
  canDrag,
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
  const { listeners } = useSortableItem();
  const fieldRef = React.useRef<TaskField | null>(null);
  const hasChildren = node.children.length > 0;
  const state = checkState(node);
  const prog = progress(node);
  const timerDone = !!node.timer && node.timer.endsAt <= Date.now();
  const capped = isIndentCapped(depth, density);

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

  const handleRowMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!canDrag) return;
    if (
      (e.target as HTMLElement).closest(
        'button, input, textarea, [data-timer-id], [data-no-drag]',
      )
    ) {
      return;
    }
    (listeners?.onMouseDown as ((ev: React.MouseEvent) => void) | undefined)?.(e);
  };

  const handleRowTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!canDrag) return;
    if (
      (e.target as HTMLElement).closest(
        'button, input, textarea, [data-timer-id], [data-no-drag]',
      )
    ) {
      return;
    }
    (listeners?.onTouchStart as ((ev: React.TouchEvent) => void) | undefined)?.(e);
  };

  return (
    <div
      data-id={node.id}
      className={
        'row group flex min-w-full items-start gap-1 rounded-md px-1 py-0.5 hover:bg-neutral-100' +
        (node.id === focusedTaskId ? ' row-active' : '') +
        (timerDone ? ' row-timer-done' : '')
      }
      style={{ paddingLeft: `${indentPx(depth, density)}px` }}
      onMouseDown={handleRowMouseDown}
      onTouchStart={handleRowTouchStart}
    >
      {canDrag ? (
        <SortableItemHandle
          data-drag-handle={node.id}
          title="Drag to reorder (same level)"
          aria-label={`Reorder ${node.text || 'task'}`}
          className="mt-1 flex h-5 w-4 shrink-0 items-center justify-center rounded text-neutral-300 group-hover:text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
          onClick={(e) => e.stopPropagation()}
        >
          <GripIcon />
        </SortableItemHandle>
      ) : (
        <span className="mt-1 h-5 w-4 shrink-0" aria-hidden="true" />
      )}

      {hasChildren ? (
        <button
          type="button"
          className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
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

      {capped && (
        <span
          data-depth-chip={node.id}
          data-no-drag
          title={`Nesting level ${depth}`}
          className="mt-1 shrink-0 rounded bg-neutral-100 px-1 text-[10px] leading-4 tabular-nums text-neutral-400"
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
            'mt-1 shrink-0 cursor-pointer rounded border border-neutral-200 px-1 text-[10px] tabular-nums text-neutral-500' +
            (timerDone ? ' timer-done' : '')
          }
          title="Timer — click to change or cancel"
          onClick={(e) => {
            e.stopPropagation();
            onOpenTimer(node.id);
          }}
        >
          {timerDone ? '⏰ time’s up' : `⏱ ${fmtRemaining(node.timer.endsAt)}`}
        </span>
      )}

      <button
        type="button"
        className="mt-0.5 shrink-0 rounded-md px-1 text-xs leading-6 text-neutral-300 hover:bg-neutral-100 hover:text-neutral-700"
        title="Add subtask"
        onClick={(e) => {
          e.stopPropagation();
          onAddSubtask(node.id);
        }}
      >
        ＋
      </button>
      <button
        type="button"
        className="mt-0.5 shrink-0 rounded-md px-1 text-xs leading-6 text-neutral-400 opacity-0 hover:bg-neutral-100 hover:text-neutral-700 group-focus-within:opacity-100 group-hover:opacity-100"
        title="Delete task"
        onClick={(e) => {
          e.stopPropagation();
          onDelete(node);
        }}
      >
        ×
      </button>
    </div>
  );
}

function DragOverlayRow({
  node,
  depth,
  density,
  isFocused,
  fmtRemaining,
}: {
  node: TaskNode;
  depth: number;
  density: Density;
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
        'flex items-center gap-1 rounded-md border bg-white/95 px-1 py-0.5 font-sans text-neutral-800 shadow-lg ring-1 ring-neutral-900/5 ' +
        (isFocused ? 'border-neutral-400 bg-neutral-50/95' : 'border-neutral-300')
      }
      style={{ paddingLeft: `${indentPx(depth, density)}px` }}
    >
      <span className="flex h-5 w-4 shrink-0 items-center justify-center text-neutral-500">
        <GripIcon />
      </span>
      {hasChildren ? (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center text-neutral-400">
          <ChevronIcon collapsed={node.collapsed} />
        </span>
      ) : (
        <span className="h-6 w-6 shrink-0" />
      )}
      <span className={cbClass(state, hasChildren)}>{cbGlyph(state)}</span>
      <span
        className={
          'min-w-0 flex-1 truncate px-1 py-0.5 text-sm leading-5' +
          (node.done ? ' text-neutral-400 line-through' : '')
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
            'shrink-0 rounded border px-1 text-[10px] tabular-nums ' +
            (timerDone
              ? 'border-amber-400 bg-amber-100 text-amber-800'
              : 'border-neutral-200 text-neutral-500')
          }
        >
          {timerDone ? '⏰ time’s up' : `⏱ ${fmtRemaining(node.timer.endsAt)}`}
        </span>
      )}
    </div>
  );
}

interface SiblingListProps extends Omit<TaskTreeProps, 'topic'> {
  topic: Topic;
  nodes: TaskNode[];
  depth: number;
}

function SiblingList(props: SiblingListProps) {
  const {
    nodes,
    depth,
    rev,
    focusedTaskId,
    overlayContainer,
    fmtRemaining,
    onDragStartTask,
    onReorder,
  } = props;

  // Fresh array identity whenever rev changes (utils/tree mutates lists in place),
  // while staying referentially stable during an active drag.
  const itemsValue = React.useMemo(() => [...nodes], [nodes, rev]);
  const canDrag = itemsValue.length > 1;

  return (
    <Sortable
      value={itemsValue}
      getItemValue={(n) => n.id}
      getItemLabel={(n) => n.text || 'Untitled task'}
      orientation="vertical"
      onDragStart={(e) => {
        onDragStartTask(String(e.active.id));
      }}
      onMove={({ activeIndex, overIndex }) => {
        const activeNode = itemsValue[activeIndex];
        const overNode = itemsValue[overIndex];
        if (activeNode && overNode) {
          onReorder(activeNode.id, overNode.id);
        }
      }}
    >
      <SortableContent className="flex min-w-full flex-col">
        {itemsValue.map((node) => (
          <SortableItem
            key={node.id}
            value={node.id}
            className="flex min-w-full flex-col"
          >
            <TaskRow
              node={node}
              depth={depth}
              density={props.density}
              canDrag={canDrag}
              rev={rev}
              focusedTaskId={focusedTaskId}
              fmtRemaining={fmtRemaining}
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
              <SiblingList
                {...props}
                nodes={node.children}
                depth={depth + 1}
              />
            )}
          </SortableItem>
        ))}
      </SortableContent>
      <SortableOverlay container={overlayContainer}>
        {({ value }) => {
          const activeNode = itemsValue.find((n) => n.id === value);
          if (!activeNode) return null;
          return (
            <DragOverlayRow
              node={activeNode}
              depth={depth}
              density={props.density}
              isFocused={focusedTaskId === activeNode.id}
              fmtRemaining={fmtRemaining}
            />
          );
        }}
      </SortableOverlay>
    </Sortable>
  );
}

export function TaskTree(props: TaskTreeProps) {
  const { topic } = props;
  if (!topic || topic.tasks.length === 0) return null;
  return <SiblingList {...props} topic={topic} nodes={topic.tasks} depth={1} />;
}
