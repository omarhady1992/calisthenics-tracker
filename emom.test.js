#!/usr/bin/env node
'use strict';
const assert = require('assert');
const Emom = require('./emom.js');

const cfg = Emom.normalizeConfig({ rounds: 7 });
assert.strictEqual(cfg.rounds, 7);
assert.strictEqual(cfg.exercises.length, 4);
assert.strictEqual(cfg.minutesTotal, 28);
assert.strictEqual(cfg.totalWorkMs, 28 * 60000);
assert.strictEqual(cfg.leadMs, 3000);

// Invalid rounds fall back to 7, and are clamped.
assert.strictEqual(Emom.normalizeConfig({ rounds: 0 }).rounds, 7);
assert.strictEqual(Emom.normalizeConfig({ rounds: 99 }).rounds, 20);
assert.strictEqual(Emom.normalizeConfig({}).rounds, 7);

// Lead-in: 3-2-1
let st = Emom.stateAt(0, cfg);
assert.strictEqual(st.phase, 'lead');
assert.strictEqual(st.remainingSec, 3);
assert.strictEqual(st.round, 1);
assert.strictEqual(st.label, 'Get ready');
assert.strictEqual(st.exercise, 'Explosive pull-ups');

st = Emom.stateAt(1000, cfg);
assert.strictEqual(st.phase, 'lead');
assert.strictEqual(st.remainingSec, 2);

st = Emom.stateAt(2500, cfg);
assert.strictEqual(st.remainingSec, 1);

// First work minute starts at leadMs, shows 60s then counts down.
st = Emom.stateAt(3000, cfg);
assert.strictEqual(st.phase, 'work');
assert.strictEqual(st.label, 'Round 1/7');
assert.strictEqual(st.round, 1);
assert.strictEqual(st.minuteIndex, 0);
assert.strictEqual(st.exercise, 'Explosive pull-ups');
assert.strictEqual(st.remainingSec, 60);
assert.strictEqual(st.nextExercise, 'Decline push-ups');

st = Emom.stateAt(3000 + 1000, cfg);
assert.strictEqual(st.remainingSec, 59);
st = Emom.stateAt(3000 + 59000, cfg);
assert.strictEqual(st.remainingSec, 1);
assert.strictEqual(st.round, 1);
assert.strictEqual(st.exercise, 'Explosive pull-ups');

// Second minute of round 1
st = Emom.stateAt(3000 + 60000, cfg);
assert.strictEqual(st.round, 1);
assert.strictEqual(st.minuteIndex, 1);
assert.strictEqual(st.exercise, 'Decline push-ups');
assert.strictEqual(st.remainingSec, 60);

// Start of round 2 (after 4 minutes)
st = Emom.stateAt(3000 + 4 * 60000, cfg);
assert.strictEqual(st.label, 'Round 2/7');
assert.strictEqual(st.round, 2);
assert.strictEqual(st.exercise, 'Explosive pull-ups');

// Round 3 as in the requested display
st = Emom.stateAt(3000 + 8 * 60000 + 15000, cfg);
assert.strictEqual(st.label, 'Round 3/7');
assert.strictEqual(st.round, 3);
assert.strictEqual(st.exercise, 'Explosive pull-ups');
assert.strictEqual(st.remainingSec, 45);

// Mid last round (round 7 starts after 24 minutes)
st = Emom.stateAt(3000 + 24 * 60000, cfg);
assert.strictEqual(st.label, 'Round 7/7');
assert.strictEqual(st.round, 7);
assert.strictEqual(st.exercise, 'Explosive pull-ups');
assert.ok(st.nextExercise);

st = Emom.stateAt(3000 + 27 * 60000, cfg);
assert.strictEqual(st.round, 7);
assert.strictEqual(st.exercise, 'Hanging leg raises');
assert.strictEqual(st.nextExercise, null);
assert.strictEqual(st.phase, 'work');

// Done at exactly the end, and after
st = Emom.stateAt(3000 + 28 * 60000, cfg);
assert.strictEqual(st.phase, 'done');
assert.strictEqual(st.done, true);
assert.strictEqual(st.label, 'Session complete');
st = Emom.stateAt(3000 + 28 * 60000 + 5000, cfg);
assert.strictEqual(st.done, true);

// Timestamp jump (throttling / backgrounding): clock is computed, not ticked.
const before = Emom.stateAt(3000 + 5000, cfg); // 55s left in minute 1
assert.strictEqual(before.round, 1);
assert.strictEqual(before.exercise, 'Explosive pull-ups');
const after = Emom.stateAt(3000 + 5 * 60000 + 20000, cfg); // 20s into minute index 5
// 0-3 = round 1, 4 = round 2 pull-ups, 5 = decline
assert.strictEqual(after.round, 2);
assert.strictEqual(after.minuteIndex, 5);
assert.strictEqual(after.exercise, 'Decline push-ups');
assert.strictEqual(after.remainingSec, 40);

// Beeps: lead 3-2-1 then first minute long beep
const leadBeeps = Emom.beepsBetween(-1, 3000, cfg);
const types = leadBeeps.map(e => e.type + (e.sec != null ? e.sec : ''));
assert.deepStrictEqual(types, ['countdown3', 'countdown2', 'countdown1', 'minute']);

// 3-2-1 before the second minute, then its long beep
const tMin2 = 3000 + 60000;
const pre = Emom.beepsBetween(tMin2 - 3500, tMin2, cfg);
assert.deepStrictEqual(pre.map(e => e.type + (e.sec != null ? e.sec : '')), ['countdown3', 'countdown2', 'countdown1', 'minute']);

// Final long beep at the end, with 3-2-1 of the last minute
const end = 3000 + 28 * 60000;
const finish = Emom.beepsBetween(end - 3500, end, cfg);
assert.strictEqual(finish[finish.length - 1].type, 'final');
assert.deepStrictEqual(finish.map(e => e.type), ['countdown', 'countdown', 'countdown', 'final']);

// No beeps in the middle of a minute
const mid = Emom.beepsBetween(3000 + 20000, 3000 + 25000, cfg);
assert.deepStrictEqual(mid, []);

// Catch-up: a long background gap should not dump every missed beep
const many = Emom.beepsBetween(0, end, cfg);
assert.ok(many.length > 10);
const caught = Emom.catchUpBeeps(many, end, 1500);
assert.strictEqual(caught.length, 1);
assert.strictEqual(caught[0].type, 'final');
const small = Emom.catchUpBeeps(pre, 200, 1500);
assert.strictEqual(small.length, pre.length);

// 6-round config (old default) still works
const six = Emom.normalizeConfig({ rounds: 6 });
assert.strictEqual(six.minutesTotal, 24);
const sixEnd = Emom.stateAt(six.leadMs + 24 * 60000 - 1, six);
assert.strictEqual(sixEnd.round, 6);
assert.strictEqual(sixEnd.done, false);
assert.strictEqual(Emom.stateAt(six.leadMs + 24 * 60000, six).done, true);

console.log('emom.test.js: all assertions passed');
