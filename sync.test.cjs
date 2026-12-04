const assert = require('node:assert/strict');
const test = require('node:test');
const { mergeSyncGroups, recordSyncGroup, syncKey } = require('./double-anchor-planner.user.js');

const portal = (id, lng) => ({ id, title: id, lat: 0, lng });
const group = (id, end = 'B') => ({
  id, a: portal('A', 0), b: portal(end, 0.04),
  regions: [], pins: [], excluded: [], trial: null, history: []
});
const entries = (pair, heads) => ({ [syncKey(pair)]: heads });
const append = (heads, pair, actor, revision, time = 1, resolve = false) =>
  recordSyncGroup(heads, pair, actor, revision, time, resolve);

test('first sync merges independent groups and repairs a stale whole-file write', () => {
  const left = group('one');
  const right = group('two', 'C');
  const local = entries(left, append([], left, 'a', 'first'));
  const remote = entries(right, append([], right, 'b', 'second'));
  const merged = mergeSyncGroups(local, remote);
  assert.deepEqual(merged, { ...local, ...remote });
  assert.deepEqual(mergeSyncGroups(merged, remote), merged);
  assert.deepEqual(mergeSyncGroups({}, merged), merged);
});

test('offline edits to the same group survive clock skew and repeated sync', () => {
  const pair = group('one');
  const key = syncKey(pair);
  const base = append([], pair, 'seed', 'base', 100);
  const local = entries(pair, append(base, { ...pair, side: 1 }, 'a', 'left', 5));
  const remote = entries(pair, append(base, { ...pair, side: -1 }, 'b', 'right', 3));
  const merged = mergeSyncGroups(local, remote);
  assert.deepEqual(merged, mergeSyncGroups(remote, local));
  assert.deepEqual(merged[key].map(version => version.id), ['left', 'right']);
  assert.deepEqual(mergeSyncGroups(merged, local), merged);

  const change = append(merged[key], { ...merged[key][0].pair, reverse: true }, 'next', 'next');
  const updated = mergeSyncGroups(entries(pair, change), merged);
  assert.deepEqual(updated[key].map(version => version.id), ['next', 'right']);
  const choice = append(updated[key], merged[key][1].pair, 'next', 'chosen', 1, true);
  const resolved = mergeSyncGroups(entries(pair, choice), merged);
  assert.deepEqual(resolved[key].map(version => version.id), ['chosen']);
  assert.equal(resolved[key][0].pair.side, -1);
});

test('a deletion prevents revival of a known draft but preserves a concurrent edit', () => {
  const pair = group('one');
  const key = syncKey(pair);
  const base = append([], pair, 'a', 'base');
  const deletion = entries(pair, append(base, null, 'a', 'delete'));
  const merged = mergeSyncGroups(entries(pair, base), deletion);
  assert.deepEqual(merged[key].map(version => version.pair), [null]);
  const edit = entries(pair, append(base, { ...pair, side: 1 }, 'b', 'edited'));
  const concurrent = mergeSyncGroups(merged, edit);
  assert.deepEqual(concurrent[key].map(version => version.id), ['edited', 'delete']);
});

test('same two anchors use one sync group regardless of selection order', () => {
  const pair = group('one');
  const reversed = { ...pair, id: 'another', a: pair.b, b: pair.a };
  assert.equal(syncKey(pair), syncKey(reversed));
  const merged = mergeSyncGroups(entries(pair, append([], pair, 'one', 'first')),
    entries(reversed, append([], reversed, 'two', 'second')));
  assert.deepEqual(merged[syncKey(pair)].map(version => version.id), ['first', 'second']);
});
