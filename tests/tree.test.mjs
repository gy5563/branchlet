// Pure-logic tests for utils/tree.ts — run with `pnpm test` (Node >= 22.6,
// native TS type-stripping; no browser globals needed, storage is never touched).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeTopics,
  newTopic,
  newNode,
  locate,
  indentPx,
  isIndentCapped,
  subtreeHeight,
  countNodes,
  progress,
  topicProgress,
  toggleDone,
  addTask,
  addSiblingAfter,
  indentBlockReason,
  canIndent,
  indentTask,
  canOutdent,
  outdentTask,
  removeTask,
  reorderTask,
  moveTask,
  toMarkdown,
  slugify,
} from '../utils/tree.ts';

const leaf = (text = '') => newNode(text);
/** Chain of n nested nodes, innermost last. Returns the root. */
function chain(n) {
  const root = leaf('L1');
  let cur = root;
  for (let i = 2; i <= n; i++) {
    const c = leaf('L' + i);
    cur.children.push(c);
    cur = c;
  }
  return root;
}
const maxDepthOf = (nodes, d = 1) =>
  nodes.reduce((m, n) => Math.max(m, n.children.length ? maxDepthOf(n.children, d + 1) : d), 0);

test('subtreeHeight: leaf, deep chain, and unbounded breadth', () => {
  assert.equal(subtreeHeight(leaf()), 1);
  assert.equal(subtreeHeight(chain(25)), 25);
  // Regression: Math.max(...children.map()) overflowed the call stack here.
  const wide = leaf('parent');
  wide.children = Array.from({ length: 200_000 }, () => leaf());
  assert.equal(subtreeHeight(wide), 2);
});

test('sanitizeTopics: rejects garbage, fixes ids, keeps arbitrarily deep chains', () => {
  assert.deepEqual(sanitizeTopics(null), []);
  assert.deepEqual(sanitizeTopics('nope'), []);
  const deep = { id: 't', title: 'deep', tasks: [] };
  let cur = deep.tasks;
  for (let i = 0; i < 40; i++) {
    const n = { id: 'n' + i, text: 'x', done: false, children: [] };
    cur.push(n);
    cur = n.children;
  }
  const dup = { id: 't', title: 'dup', tasks: [{ id: 'same', text: 'a', children: [{ id: 'same', text: 'b', children: [] }] }] };
  const out = sanitizeTopics([deep, dup, 42, null]);
  assert.equal(out.length, 2);
  assert.equal(maxDepthOf(out[0].tasks), 40, 'no depth cap');
  const ids = [out[1].tasks[0].id, out[1].tasks[0].children[0].id];
  assert.notEqual(ids[0], ids[1], 'duplicate ids regenerated');
});

test('sanitizeTopics: timer validation', () => {
  const t = {
    id: 't', title: 'x', tasks: [
      { id: 'a', text: 'ok', timer: { minutes: 5, endsAt: Date.now() + 300000 }, children: [] },
      { id: 'b', text: 'bad', timer: { minutes: -1, endsAt: 0 }, children: [] },
      { id: 'c', text: 'bad2', timer: { minutes: 9999, endsAt: NaN }, children: [] },
    ],
  };
  const [topic] = sanitizeTopics([t]);
  assert.ok(topic.tasks[0].timer);
  assert.equal(topic.tasks[1].timer, undefined);
  assert.equal(topic.tasks[2].timer, undefined);
});

test('addTask nests to any depth', () => {
  const topic = newTopic('deep');
  topic.tasks.push(chain(25));
  // walk to the innermost node
  let cur = topic.tasks[0];
  while (cur.children.length) cur = cur.children[0];
  assert.equal(locate(topic.tasks, cur.id).depth, 25);
  const child = addTask(topic, cur.id, 'deeper');
  assert.ok(child);
  assert.equal(locate(topic.tasks, child.id).depth, 26);
  assert.ok(addTask(topic, null, 'root ok'));
  assert.equal(addTask(topic, 'ghost', 'nope'), null);
});

test('indent/outdent: only the first sibling is blocked, depth is unlimited', () => {
  const topic = newTopic('io');
  const a = addTask(topic, null, 'a');
  const b = addTask(topic, null, 'b');
  assert.equal(indentBlockReason(topic, a.id), 'sibling'); // first child can't indent
  assert.equal(canIndent(topic, b.id), true);
  assert.ok(indentTask(topic, b.id));
  assert.equal(a.children.length, 1);
  assert.equal(locate(topic.tasks, b.id).depth, 2);
  assert.ok(canOutdent(topic, b.id));
  assert.ok(outdentTask(topic, b.id));
  assert.equal(topic.tasks.length, 2);
  assert.equal(locate(topic.tasks, b.id).depth, 1);
  assert.equal(canOutdent(topic, b.id), false); // root can't outdent

  // indenting a tall subtree works: no depth/height cap
  const tall = newTopic('tall');
  addTask(tall, null, 'prev');
  const tallRoot = addTask(tall, null, 'tall');
  tallRoot.children.push(chain(12)); // 12 levels below it
  assert.equal(indentBlockReason(tall, tallRoot.id), null);
  assert.ok(indentTask(tall, tallRoot.id));
  assert.equal(locate(tall.tasks, tallRoot.id).depth, 2);
  assert.equal(locate(tall.tasks, tallRoot.id).depth + subtreeHeight(tallRoot) - 1, 14);
});

test('toggleDone cascades down only', () => {
  const topic = newTopic('cascade');
  const p = addTask(topic, null, 'parent');
  const c = addTask(topic, p.id, 'child');
  addTask(topic, c.id, 'grandchild');
  toggleDone(topic, p.id);
  assert.ok(p.done && c.done && c.children[0].done);
  toggleDone(topic, c.id); // uncheck child subtree — parent keeps its flag
  assert.ok(p.done);
  assert.ok(!c.done && !c.children[0].done);
  assert.deepEqual(progress(p), { done: 0, total: 2 });
  assert.deepEqual(topicProgress(topic), { done: 1, total: 3 });
});

test('removeTask and countNodes', () => {
  const topic = newTopic('rm');
  const p = addTask(topic, null, 'p');
  addTask(topic, p.id, 'c');
  assert.equal(countNodes(topic.tasks), 2);
  assert.ok(removeTask(topic, p.id));
  assert.equal(countNodes(topic.tasks), 0);
  assert.equal(removeTask(topic, 'ghost'), false);
});

test('addSiblingAfter inserts right after the target at its own level', () => {
  const topic = newTopic('sib');
  const a = addTask(topic, null, 'A');
  const b = addTask(topic, null, 'B');
  const b1 = addTask(topic, b.id, 'B1');

  const x = addSiblingAfter(topic, a.id, 'X');
  assert.deepEqual(topic.tasks.map((n) => n.text), ['A', 'X', 'B']);
  assert.equal(x.text, 'X');
  assert.equal(topic.tasks[1].id, x.id);

  // Inside a parent: the new sibling lands in the parent's children, after B1.
  const y = addSiblingAfter(topic, b1.id, 'B2');
  assert.deepEqual(b.children.map((n) => n.text), ['B1', 'B2']);
  assert.equal(b.children[1].id, y.id);
  assert.equal(locate(topic.tasks, y.id).parent.id, b.id);

  assert.equal(addSiblingAfter(topic, 'ghost', 'nope'), null);
});

test('reorderTask: swaps same-level siblings with subtrees intact, blocks cross-level', () => {
  const topic = newTopic('reorder');
  const a = addTask(topic, null, 'A');
  const a1 = addTask(topic, a.id, 'A1');
  const a2 = addTask(topic, a.id, 'A2');
  const a3 = addTask(topic, a.id, 'A3');
  const b = addTask(topic, null, 'B');
  const b1 = addTask(topic, b.id, 'B1');
  const c = addTask(topic, null, 'C');

  // Root level forward: A -> C => [B, C, A], subtree of A moves with A
  assert.equal(reorderTask(topic, a.id, c.id), true);
  assert.deepEqual(topic.tasks.map((n) => n.id), [b.id, c.id, a.id]);
  assert.deepEqual(topic.tasks[2].children.map((n) => n.id), [a1.id, a2.id, a3.id]);

  // Root level backward: A -> B => [A, B, C]
  assert.equal(reorderTask(topic, a.id, b.id), true);
  assert.deepEqual(topic.tasks.map((n) => n.id), [a.id, b.id, c.id]);

  // Nested same-level siblings: A3 -> A1 => [A3, A1, A2]
  assert.equal(reorderTask(topic, a3.id, a1.id), true);
  assert.deepEqual(a.children.map((n) => n.id), [a3.id, a1.id, a2.id]);

  // Cross-level / different parent blocked
  assert.equal(reorderTask(topic, a1.id, b.id), false);
  assert.equal(reorderTask(topic, a1.id, b1.id), false);
  assert.equal(reorderTask(topic, a.id, a.id), false);
  assert.equal(reorderTask(topic, a.id, 'ghost'), false);
  assert.deepEqual(topic.tasks.map((n) => n.id), [a.id, b.id, c.id]);
  assert.deepEqual(a.children.map((n) => n.id), [a3.id, a1.id, a2.id]);
});

test('toMarkdown + slugify', () => {
  const topic = newTopic('我的清单');
  const p = addTask(topic, null, 'parent');
  addTask(topic, p.id, 'child');
  toggleDone(topic, p.id);
  const md = toMarkdown(topic);
  assert.ok(md.startsWith('# 我的清单\n'));
  assert.ok(md.includes('- [x] parent'));
  assert.ok(md.includes('  - [x] child'));
  assert.ok(md.includes('2/2 done'));
  assert.equal(slugify('我的清单'), 'topic'); // non-Latin falls back
  assert.equal(slugify('Hello, World!'), 'hello-world');
});

test('indentPx caps visual indentation so deep rows keep their width', () => {
  assert.equal(indentPx(1), 4);
  assert.equal(indentPx(2), 22); // 4 + 18
  assert.equal(indentPx(6), 94); // 4 + 5 * 18 — cap reached
  assert.equal(indentPx(7), 94); // no further growth
  assert.equal(indentPx(25), 94);
  assert.equal(indentPx(1, 'compact'), 4);
  assert.equal(indentPx(4, 'compact'), 40); // 4 + 3 * 12
  assert.equal(indentPx(9, 'compact'), 40);
});

test('isIndentCapped flags only rows past the visual cap', () => {
  assert.equal(isIndentCapped(6), false);
  assert.equal(isIndentCapped(7), true);
  assert.equal(isIndentCapped(4, 'compact'), false); // depth 4 = 3 tiers, at the cap
  assert.equal(isIndentCapped(5, 'compact'), true);
});

test('moveTask: reorders siblings via before/after (same-list index shifts are safe)', () => {
  const topic = newTopic('move');
  const a = addTask(topic, null, 'A');
  const b = addTask(topic, null, 'B');
  const c = addTask(topic, null, 'C');
  assert.equal(moveTask(topic, c.id, a.id, 'before'), true);
  assert.deepEqual(topic.tasks.map((n) => n.text), ['C', 'A', 'B']);
  assert.equal(moveTask(topic, a.id, b.id, 'after'), true);
  assert.deepEqual(topic.tasks.map((n) => n.text), ['C', 'B', 'A']);
  // already directly after B — no-op
  assert.equal(moveTask(topic, a.id, b.id, 'after'), false);
  assert.deepEqual(topic.tasks.map((n) => n.text), ['C', 'B', 'A']);
});

test('moveTask: nests into another parent as last child and expands a collapsed target', () => {
  const topic = newTopic('nest');
  const p1 = addTask(topic, null, 'P1');
  const p2 = addTask(topic, null, 'P2');
  const c1 = addTask(topic, p1.id, 'C1');
  p2.collapsed = true;
  assert.equal(moveTask(topic, c1.id, p2.id, 'inside'), true);
  assert.deepEqual(p1.children, []);
  assert.deepEqual(p2.children.map((n) => n.text), ['C1']);
  assert.equal(p2.collapsed, false);
  // already the last child of P2 — no-op
  assert.equal(moveTask(topic, c1.id, p2.id, 'inside'), false);
  assert.deepEqual(p2.children.map((n) => n.text), ['C1']);
});

test('moveTask: lifts a subtask to root and carries its subtree', () => {
  const topic = newTopic('lift');
  const a = addTask(topic, null, 'A');
  const b = addTask(topic, null, 'B');
  const a1 = addTask(topic, a.id, 'A1');
  const a1x = addTask(topic, a1.id, 'A1x');
  assert.equal(moveTask(topic, a1.id, b.id, 'after'), true);
  assert.deepEqual(topic.tasks.map((n) => n.text), ['A', 'B', 'A1']);
  assert.equal(locate(topic.tasks, a1x.id).parent.id, a1.id);
  assert.deepEqual(a.children, []);
  assert.equal(moveTask(topic, b.id, a.id, 'before'), true);
  assert.deepEqual(topic.tasks.map((n) => n.text), ['B', 'A', 'A1']);
});

test('moveTask: rejects self, own descendants and unknown ids', () => {
  const topic = newTopic('guard');
  const a = addTask(topic, null, 'A');
  const a1 = addTask(topic, a.id, 'A1');
  const b = addTask(topic, null, 'B');
  assert.equal(moveTask(topic, a.id, a.id, 'inside'), false);
  assert.equal(moveTask(topic, a.id, a1.id, 'inside'), false);
  assert.equal(moveTask(topic, a.id, a1.id, 'before'), false);
  assert.equal(moveTask(topic, a.id, a1.id, 'after'), false);
  assert.equal(moveTask(topic, 'ghost', b.id, 'inside'), false);
  assert.equal(moveTask(topic, a.id, 'ghost', 'inside'), false);
  assert.deepEqual(topic.tasks.map((n) => n.text), ['A', 'B']);
  assert.deepEqual(a.children.map((n) => n.text), ['A1']);
});
