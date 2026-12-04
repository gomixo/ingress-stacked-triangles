const assert = require('node:assert/strict');
const test = require('node:test');
const { makePlan, requestMuFields, updateMuEstimate } = require('./double-anchor-planner.user.js');

test('estimates distinct Fields in batches, retries missing Fields, and invalidates changed geometry', async t => {
  const a = { id: 'A', lat: 0, lng: 100 };
  const b = { id: 'B', lat: 0, lng: 102 };
  const points = Array.from({ length: 18 }, (_, index) => ({
    id: String(index + 1), lat: (index + 1) / 100, lng: 101
  }));
  const { fields } = makePlan({ a, b, regions: [{ points }], pins: [], excluded: [] });
  assert.equal(fields.length, 52);
  const duplicate = { ...fields[0], id: 'duplicate', points: fields[0].points.slice().reverse() };
  const estimate = updateMuEstimate(null, [...fields, duplicate]);
  assert.equal(estimate.fields.size, 52);

  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.match(url, /\/compat\/getMUbulk$/);
    assert.equal(options.credentials, 'omit');
    const { fields: batch } = JSON.parse(options.body);
    requests.push(batch);
    if (requests.length === 2) return new Response(null, { status: 429 });
    return Response.json({ results: batch.map(({ id }, index) => requests.length === 1 && index === 1
      ? { id, ok: false }
      : { id, ok: true, mu: index * 50 }) });
  });

  const firstNotice = await requestMuFields(estimate, new AbortController());
  assert.match(firstNotice, /请求过多/);
  assert.deepEqual(requests.map(batch => batch.length), [50, 2]);
  assert.deepEqual(requests[0][0], { id: '0', coordinates: ['0.000000,100.000000', '0.000000,102.000000', '0.180000,101.000000'] });
  assert.equal(estimate.results.size, 49);
  assert.equal([...estimate.results.values()].reduce((total, mu) => total + mu, 0), 61200);

  assert.equal(await requestMuFields(estimate, new AbortController()), '');
  assert.deepEqual(requests[2].map(({ coordinates }) => coordinates),
    [requests[0][1].coordinates, ...requests[1].map(({ coordinates }) => coordinates)]);
  assert.equal(estimate.results.size, fields.length);
  assert.equal(updateMuEstimate(estimate, fields.slice().reverse()), estimate);

  estimate.controller = new AbortController();
  const changed = { ...fields[0], points: [a, b, { ...points[17], lat: 0.19 }] };
  const next = updateMuEstimate(estimate, [changed, ...fields.slice(1)]);
  assert.equal(estimate.controller.signal.aborted, true);
  assert.equal(next.results.size, 0);
});
