#!/usr/bin/env node
'use strict';
const assert = require('assert');
const L = require('./logic.js');

// Base names: only (L)/(R) side markers are merged; other brackets are kept.
assert.strictEqual(L.baseExerciseName('Jump lunges (L)'), 'Jump lunges');
assert.strictEqual(L.baseExerciseName('Jump lunges (R)'), 'Jump lunges');
assert.strictEqual(L.baseExerciseName('Assisted pistol squats (more assistance) (L)'), 'Assisted pistol squats (more assistance)');
assert.strictEqual(L.baseExerciseName('pike push-ups'), 'Feet-elevated pike push-ups');
assert.deepStrictEqual(L.splitLoad('Bulgarian split squats +15 kg'), { name: 'Bulgarian split squats', loadKg: 15 });
assert.deepStrictEqual(L.splitLoad('Chair dips'), { name: 'Chair dips', loadKg: null });

const data = L.normalize({
  workouts: [
    { date: '2026-11-01', day: 'Day 3 Legs', exercises: [{ name: 'Jump lunges (L)', sets: [{ reps: 10, seconds: null }] }, { name: 'Jump lunges (R)', sets: [{ reps: 10, seconds: null }] }] },
    { date: '2026-11-08', day: 'Day 3 Legs', exercises: [{ name: 'Jump lunges (L)', sets: [{ reps: 12, seconds: null }] }] },
    { date: '2026-11-10', day: 'Day 3 Legs', exercises: [{ name: 'Bulgarian split squats +10 kg (L)', sets: [{ reps: 8, seconds: null }] }] },
    { date: '2026-11-17', day: 'Day 3 Legs', exercises: [{ name: 'Bulgarian split squats +15 kg (R)', sets: [{ reps: 8, seconds: null }] }] },
    { date: '2026-11-03', day: 'Day 2 Push', exercises: [], notes: '' }
  ],
  food: [
    { date: '2026-11-16', meal: 'Lunch', description: 'Chicken', proteinG: 40, kcal: 200 },
    { date: '2026-11-17', meal: 'snack', description: 'Zero bar', proteinG: 24, kcal: 240 },
    { date: '2026-11-17', meal: 'Snack', description: 'Chicken', proteinG: 40, kcal: 200 }
  ],
  weight: [],
  settings: { proteinTargetG: 140, kcalTargetMin: 1600, kcalTargetMax: 1700 }
});
const before = JSON.stringify(data);

const jl = L.exerciseTrend(data, 'Jump lunges');
assert.deepStrictEqual(jl.map(p => [p.date, p.best, p.total]), [['2026-11-01', 10, 20], ['2026-11-08', 12, 12]]);

const pbs = L.personalBests(data, '2026-11-18');
const jump = pbs.find(p => p.name === 'Jump lunges');
assert.strictEqual(jump.best, 12);
assert.strictEqual(jump.previousBest, 10);
assert.strictEqual(jump.newThisWeek, false); // week of Nov 15–21; Nov 8 is earlier
const bss = pbs.find(p => p.name === 'Bulgarian split squats');
assert.strictEqual(bss.bestLoadKg, 15);
assert.strictEqual(bss.newLoadThisWeek, true);

const nut = L.nutritionTrend(data, '2026-11-17', 3);
assert.deepStrictEqual(nut.days.map(d => d.date), ['2026-11-15', '2026-11-16', '2026-11-17']);
assert.strictEqual(nut.days[0].logged, false);
assert.strictEqual(nut.loggedDays, 2);
assert.strictEqual(nut.days[2].proteinG, 64);

const recent = L.recentFoods(data, 5);
assert.deepStrictEqual(recent.map(r => r.description), ['Chicken', 'Zero bar']);

assert.strictEqual(L.previousSession(data, 'Day 3 Legs', '2026-11-17').date, '2026-11-10');
assert.strictEqual(L.previousSession(data, 'Day 3 Legs', '2026-11-01'), null);

// Insights never modify the data.
assert.strictEqual(JSON.stringify(data), before);
console.log('insights.test.js: all assertions passed');
