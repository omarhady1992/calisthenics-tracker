#!/usr/bin/env node
'use strict';
const assert = require('assert');
const T = require('./timer-engine.js');
const Emom = require('./emom.js');

// Existing EMOM tests still matter — run the file via assert the API is intact
assert.strictEqual(Emom.normalizeConfig({ rounds: 7 }).minutesTotal, 28);

// Clock formatting
assert.strictEqual(T.formatClock(9), '9');
assert.strictEqual(T.formatClock(45, 45), '45');
assert.strictEqual(T.formatClock(300, 300), '5:00');
assert.strictEqual(T.formatClock(65, 300), '1:05');
assert.strictEqual(T.formatClock(0, 300), '0:00');

// Hold: 3×40s + 60s rest + 3s lead
const hollow = T.buildHoldSegments({ name: 'Hollow hold', durationSec: 40, sets: 3, restSec: 60, leadMs: 3000, logAs: 'Hollow body hold' });
assert.strictEqual(hollow[0].kind, 'lead');
assert.strictEqual(hollow.filter(s => s.kind === 'work').length, 3);
assert.strictEqual(hollow.filter(s => s.kind === 'rest').length, 2);
assert.strictEqual(T.sessionDuration(hollow), 3000 + 3 * 40000 + 2 * 60000);

let st = T.stateAt(0, hollow);
assert.strictEqual(st.phase, 'lead');
assert.strictEqual(st.remainingSec, 3);
assert.strictEqual(st.label, 'Get ready');

st = T.stateAt(3000, hollow);
assert.strictEqual(st.phase, 'work');
assert.strictEqual(st.label, 'Set 1/3');
assert.strictEqual(st.name, 'Hollow hold');
assert.strictEqual(st.remainingSec, 40);

st = T.stateAt(3000 + 40000, hollow);
assert.strictEqual(st.phase, 'rest');
assert.strictEqual(st.remainingSec, 60);

st = T.stateAt(3000 + 40000 + 60000, hollow);
assert.strictEqual(st.label, 'Set 2/3');
assert.strictEqual(st.remainingSec, 40);

st = T.stateAt(T.sessionDuration(hollow) - 1, hollow);
assert.strictEqual(st.done, false);
assert.strictEqual(st.label, 'Set 3/3');
st = T.stateAt(T.sessionDuration(hollow), hollow);
assert.strictEqual(st.done, true);
assert.strictEqual(st.label, 'Done');

// Side plank: auto left/right switch inside each set
const side = T.buildHoldSegments({ name: 'Side plank', durationSec: 30, sets: 2, restSec: 30, perSide: true, leadMs: 3000 });
const work = side.filter(s => s.kind === 'work');
assert.deepStrictEqual(work.map(s => s.side), ['left', 'right', 'left', 'right']);
assert.strictEqual(work[0].set, 1);
assert.strictEqual(work[1].set, 1);
assert.strictEqual(work[2].set, 2);
st = T.stateAt(3000, side);
assert.strictEqual(st.side, 'left');
assert.match(st.label, /Left/);
st = T.stateAt(3000 + 30000, side);
assert.strictEqual(st.side, 'right');
assert.match(st.label, /Right/);
assert.strictEqual(st.set, 1);

// Timestamp jump still lands on the right set
st = T.stateAt(3000 + 40000 + 60000 + 5000, hollow);
assert.strictEqual(st.label, 'Set 2/3');
assert.strictEqual(st.remainingSec, 35);

// Rest timer: no lead, 60s, 3-2-1 then final
const rest = T.buildCountdownSegments({ name: 'Rest', durationSec: 60, leadMs: 0, kind: 'rest' });
assert.strictEqual(T.sessionDuration(rest), 60000);
st = T.stateAt(0, rest);
assert.strictEqual(st.phase, 'rest');
assert.strictEqual(st.remainingSec, 60);
const restBeeps = T.beepsBetween(-1, 60000, rest);
assert.deepStrictEqual(
  restBeeps.filter(e => e.type === 'countdown' || e.type === 'final').map(e => e.type + (e.sec || '')),
  ['countdown3', 'countdown2', 'countdown1', 'final']
);

// Practice 5 min
const prac = T.buildCountdownSegments({
  name: 'Handstand kick-up practice', durationSec: 300, leadMs: 3000, kind: 'work',
  logAs: 'Handstand kick-up practice'
});
st = T.stateAt(3000, prac);
assert.strictEqual(st.remainingSec, 300);
assert.strictEqual(T.formatClock(st.remainingSec, 300), '5:00');
st = T.stateAt(3000 + 300000, prac);
assert.strictEqual(st.done, true);
const pracEnd = T.beepsBetween(3000 + 300000 - 50, 3000 + 300000, prac);
assert.ok(pracEnd.some(e => e.type === 'final'));
assert.ok(pracEnd.some(e => e.type === 'final-log' && e.logAs === 'Handstand kick-up practice' && e.logSeconds === 300));

// Hold set-end logs prefill seconds, not rest
const holdBeeps = T.beepsBetween(3000 + 39999, 3000 + 40000, hollow);
assert.ok(holdBeeps.some(e => e.type === 'end' && e.logAs === 'Hollow body hold' && e.logSeconds === 40));

// 3-2-1 lead then start beep for first hold
const startBeeps = T.beepsBetween(-1, 3000, hollow);
assert.deepStrictEqual(
  startBeeps.filter(e => e.type === 'countdown' || e.type === 'minute').map(e => e.type + (e.sec || '')),
  ['countdown3', 'countdown2', 'countdown1', 'minute']
);

// Side switch beep, not a set-end log between left and right
const switchBeeps = T.beepsBetween(3000 + 29999, 3000 + 30000, side);
assert.ok(switchBeeps.some(e => e.type === 'switch'));
assert.ok(!switchBeeps.some(e => e.type === 'end'));

// Midday session: expected items and ~10 min
const mid = T.middaySegments();
assert.strictEqual(mid[0].kind, 'lead');
const names = mid.filter(s => s.kind !== 'lead' && s.kind !== 'rest').map(s => s.name);
assert.deepStrictEqual([...new Set(names)], [
  'Doorway chest stretch',
  'Chin tucks',
  'Wall slides',
  'Prone Y-T raises',
  'Scap pull-ups',
  'Dead bugs',
  'Side plank',
  'Bird dogs',
  'Forearm plank'
]);
const midMs = T.sessionDuration(mid);
assert.ok(midMs >= 8 * 60000 && midMs <= 12 * 60000, 'midday should be ~10 min, got ' + midMs);
assert.strictEqual(mid.filter(s => s.name === 'Side plank').length, 4);
assert.strictEqual(mid.filter(s => s.kind === 'reps').length, 6);
assert.ok(mid.filter(s => s.kind === 'reps').every(s => s.awaitNext));
st = T.stateAt(3000, mid);
assert.strictEqual(st.name, 'Doorway chest stretch');
st = T.stateAt(midMs, mid);
assert.strictEqual(st.done, true);
const midFinal = T.beepsBetween(midMs - 10, midMs, mid);
assert.ok(midFinal.some(e => e.type === 'final'));

// Name matching for workout-log prefill
assert.ok(T.namesMatch('Chest-to-wall handstand hold', 'Handstand wall hold'));
assert.ok(T.namesMatch('Hollow body hold', 'Hollow hold'));
assert.ok(T.namesMatch('False-grip hang', 'False-grip hang'));
assert.ok(T.namesMatch('Handstand kick-up practice', 'Handstand kick-up practice'));
assert.ok(!T.namesMatch('Dips', 'Hollow hold'));
assert.strictEqual(T.canonicalLogName('Handstand wall hold'), 'Chest-to-wall handstand hold');

// Catch-up keeps logs and only the last audible beep
const many = T.beepsBetween(-1, T.sessionDuration(hollow), hollow);
const caught = T.catchUpBeeps(many, T.sessionDuration(hollow), 1500);
assert.strictEqual(caught.filter(e => e.type === 'final').length, 1);
assert.ok(caught.filter(e => e.type === 'end' || e.type === 'final-log').length >= 3);


// Runner skipToNext advances to the next segment via wall-clock seek
let fakeNow = 1_000_000;
const segs = () => T.buildHoldSegments({ name: 'Hollow hold', durationSec: 40, sets: 2, restSec: 60, leadMs: 3000, logAs: 'Hollow body hold' });
const logs = [];
const r = T.createRunner({
  now: () => fakeNow,
  segments: segs,
  onRender: function () {},
  onEvents: function (evs) { evs.forEach(e => logs.push(e.type)); }
});
r.start();
assert.strictEqual(r.state().phase, 'lead');
fakeNow += 3000;
r.tick();
assert.strictEqual(r.state().phase, 'work');
assert.strictEqual(r.state().set, 1);
r.skipToNext();
assert.strictEqual(r.state().phase, 'rest');
assert.ok(logs.includes('end'));
r.reset();

console.log('timer-engine.test.js: all assertions passed');
