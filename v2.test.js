#!/usr/bin/env node
'use strict';
const assert = require('assert');
const L = require('./logic.js');

// normalize keeps unknown top-level keys (restDays, syncLog)
const n = L.normalize({ workouts: [], food: [], weight: [], restDays: [{ date: '2026-12-02' }], syncLog: ['a'] });
assert.deepStrictEqual(n.restDays, [{ date: '2026-12-02' }]);
assert.deepStrictEqual(n.syncLog, ['a']);

// Ops: append + replay is idempotent
let server = L.normalize({ workouts: [], food: [], weight: [] });
const op1 = L.makeOp([{ type: 'append', coll: 'food', entry: { date: '2026-12-04', meal: 'Snack', description: 'Zero bar', proteinG: 24, kcal: 240, logId: 'x1' } }], 'log');
L.applyOp(server, op1);
L.applyOp(server, op1); // response lost, retry
assert.strictEqual(server.food.length, 1);
assert.deepStrictEqual(L.prunePending(server, [op1]), []);

// Undo: remove only the one-tap entry by exact match
const undo = L.makeOp([{ type: 'remove', coll: 'food', entry: server.food[0] }], 'undo');
L.applyOp(server, undo);
assert.strictEqual(server.food.length, 0);

// Diff: edit => replace; preserves other entries
const before = L.normalize({ workouts: [], food: [{ date: '2026-12-01', description: 'a' }, { date: '2026-12-02', description: 'b' }], weight: [] });
const after = L.cloneJson(before); after.food[1] = { date: '2026-12-02', description: 'b2' };
const ch = L.diffToChanges(before, after);
assert.strictEqual(ch.length, 1); assert.strictEqual(ch[0].type, 'replace');

// Offline edits from two devices: replay on newer remote keeps remote additions
let remote = L.cloneJson(before); remote.food.push({ date: '2026-12-03', description: 'from other device' });
L.applyOp(remote, L.makeOp(ch, 'edit'));
assert.deepStrictEqual(remote.food.map(f => f.description), ['a', 'b2', 'from other device']);

// Rest days: only explicit marks count
const rd = L.normalize({ workouts: [{ date: '2026-11-29', day: 'Day 5 Skills', exercises: [] }, { date: '2026-12-01', day: 'Day 1 Pull', exercises: [] }], food: [], weight: [], restDays: [{ date: '2026-11-30' }] });
const rt = L.restTracker(rd, '2026-12-02');
const st = Object.fromEntries(rt.days.map(d => [d.date, d.status]));
assert.strictEqual(st['2026-11-30'], 'rest');
assert.strictEqual(st['2026-12-02'], 'unmarked');
assert.strictEqual(rt.restTaken, 1);

// Per-set kg and +kg in names both feed load
const w = { date: '2026-12-04', day: 'Day 3 Legs', exercises: [{ name: 'Bulgarian split squats', sets: [{ reps: 8, seconds: null, weight_kg: 15 }] }, { name: 'Jump lunges +5 kg', sets: [{ reps: 10, seconds: null }] }] };
const rows = L.workoutExerciseRows(w);
assert.strictEqual(rows.find(r => r.name === 'Bulgarian split squats').loadKg, 15);
assert.strictEqual(rows.find(r => r.name === 'Jump lunges').loadKg, 5);

// Mirrored top-level sets are not double counted
const wm = { date: '2026-12-04', day: 'Day 2 Push', exercises: [{ name: 'Chair dips', sets: [{ reps: 10, seconds: null }, { reps: 9, seconds: null }] }], sets: [{ exercise: 'Chair dips', reps: [10, 9], sets: 2 }] };
assert.strictEqual(L.exerciseProgress({ workouts: [wm] }, 'Chair dips')[0].total, 19);

// Report text
const txt = L.weeklyReportText(rd, '2026-12-02');
assert.ok(txt.indexOf('Weekly report') >= 0);
assert.ok(txt.indexOf('Rest days marked: 1') >= 0);

// Network error classification
assert.strictEqual(L.isNetworkError(new TypeError('Failed to fetch')), true);
assert.strictEqual(L.isNetworkError({ status: 401 }), false);
assert.strictEqual(L.isNetworkError({ status: 503 }), true);
console.log('v2.test.js: all assertions passed');
