/** Four invented weeks, counted twice: once by the reports, and once beside them. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { replay, FROM, TO } from '../scripts/replay-sales.js';
test('four weeks of invented activity: every report agrees with a separate count, and nothing from outside the window gets in', async () => {
  const r = await replay(); try {
    assert.equal(r.days, 28, `${FROM} to ${TO}`); assert.equal(r.minutes, 28 * 1440 + 60, 'the clocks went back once'); assert.ok(r.outside > 5, 'things happened before and after too');
    for (const x of r.rows) { assert.equal(x.report, x.counted, x.name); if (x.daily !== null) assert.equal(x.daily, x.counted, `${x.name}, days added up`); }
    for (const k of ['assisted unchanged', 'assisted edited', 'assisted refused', 'ai alone']) assert.ok(r.rows.find((x) => x.name === k).report > 0, k); assert.equal(r.cash.check.missing.length, 0); assert.equal(r.forecast.enough, true); assert.ok(r.fast.median >= 20 && r.fast.median <= 320); assert.equal(r.ai.roles[0].cents.toFixed(2), (r.ai.roles[0].asked * 0.45).toFixed(2));
  } finally { r.stop(); }
});
