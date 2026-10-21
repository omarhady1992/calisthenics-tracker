/* Pure logic for the calisthenics tracker. Works in the browser (window.FitLogic) and in Node (require). */
(function (root) {
  'use strict';

  // ---------- Workout plan ----------
  // type: 'reps' | 'seconds'; target: per-set target; top: top of range (used for progression rules)
  const PLAN = {
    'Day 1 Pull': {
      durationMin: 30,
      exercises: [
        { name: 'Explosive chest-to-bar pull-ups', type: 'reps', sets: 5, target: 4, low: 3, top: 4, progress: 'Add a rep per set (5x5), or start practising jumping/band-assisted muscle-up transitions.' },
        { name: 'Archer pull-ups', type: 'reps', sets: 3, target: 4, top: 4, perSide: true, progress: 'Go to 3x5 per side, then try typewriter pull-ups.' },
        { name: '5-second negative pull-ups', type: 'reps', sets: 2, target: 5, top: 5, progress: 'Slow the negative to 8 seconds, or switch to negative muscle-ups.' },
        { name: 'Hollow body hold', type: 'seconds', sets: 3, target: 30, top: 30, progress: 'Go to 3x45s, or add hollow body rocks.' }
      ]
    },
    'Day 2 Push': {
      durationMin: 30,
      exercises: [
        { name: 'Chest-to-wall handstand hold', type: 'seconds', sets: 5, target: 30, top: 30, progress: 'Go to 5x45s, then add shoulder taps against the wall.' },
        { name: 'Feet-elevated pike push-ups', type: 'reps', sets: 4, target: 8, top: 8, progress: 'Raise your feet higher or go to 4x10 before moving toward wall handstand push-up negatives.' },
        { name: 'Chair dips', type: 'reps', sets: 4, target: null, top: 15, note: '2 reps short of failure', progress: 'You are at 15+ on every set: add a loaded backpack or slow 3-second negatives.' },
        { name: 'Pseudo planche push-ups', type: 'reps', sets: 3, target: 10, top: 10, progress: 'Lean further forward past your hands, or go to 3x12.' }
      ]
    },
    'Day 3 Legs': {
      durationMin: 30,
      exercises: [
        { name: 'Bulgarian split squats', type: 'reps', sets: 4, target: 10, top: 10, perSide: true, progress: 'Go to 4x12 per side or hold a loaded backpack.' },
        { name: 'Assisted pistol squats', type: 'reps', sets: 3, target: 5, top: 5, perSide: true, progress: 'Use less assistance from the doorframe (fingertips only), then try box pistols.' },
        { name: 'Hanging leg raises', type: 'reps', sets: 3, target: 10, top: 10, progress: 'Progress toward toes-to-bar.' },
        { name: 'Chair L-sit', type: 'seconds', sets: 3, target: 15, top: 15, progress: 'Go to 3x20s, then try it on the floor or parallettes.' }
      ]
    },
    'Day 4 EMOM': {
      durationMin: 20,
      emom: true,
      exercises: [
        { name: 'Explosive pull-ups', type: 'reps', sets: 5, target: 5, top: 5, progress: 'All rounds complete: go to 6 reps or add a 6th round.' },
        { name: 'Push-ups', type: 'reps', sets: 5, target: 15, top: 15, progress: 'All rounds complete: go to 18 reps or switch to diamond push-ups.' },
        { name: 'Jump squats', type: 'reps', sets: 5, target: 15, top: 15, progress: 'All rounds complete: go to 18 reps or add tuck jumps.' },
        { name: 'Hanging knee raises', type: 'reps', sets: 5, target: 10, top: 10, progress: 'All rounds complete: switch to hanging leg raises.' }
      ]
    },
    'Other': { durationMin: 30, exercises: [] }
  };
  const DAYS = Object.keys(PLAN);
  const PLANNED_PER_WEEK = 4;

  const FOOD_PRESETS = [
    { key: 'eggs', label: '4 eggs', unit: 'x 4 eggs', proteinG: 24, kcal: 310 },
    { key: 'chicken', label: '100 g chicken breast', unit: 'x 100 g cooked chicken breast', proteinG: 31, kcal: 165 },
    { key: 'cottage', label: '100 g cottage cheese', unit: 'x 100 g cottage cheese', proteinG: 11, kcal: 98 },
    { key: 'chickpeas', label: '100 g chickpeas', unit: 'x 100 g cooked chickpeas', proteinG: 9, kcal: 164 }
  ];
  const MEALS = ['Breakfast', 'Lunch', 'Snack', 'Dinner'];

  const DEFAULT_SETTINGS = { proteinTargetG: 140, kcalTargetMin: 2000, kcalTargetMax: 2200, heightCm: 173 };

  function presetDescription(p, mult) {
    const m = Number(mult) || 1;
    if (p.key === 'eggs') return (4 * m) + ' eggs';
    const g = Math.round(100 * m);
    return g + ' g ' + p.unit.replace('x 100 g ', '');
  }
  function applyPreset(p, mult) {
    const m = Number(mult) || 1;
    return { description: presetDescription(p, m), proteinG: round1(p.proteinG * m), kcal: Math.round(p.kcal * m) };
  }

  // ---------- Dates (all YYYY-MM-DD strings, computed in UTC to avoid DST issues) ----------
  function pad(n) { return String(n).padStart(2, '0'); }
  function todayLocal(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parse(s) { return new Date(s + 'T00:00:00Z'); }
  function fmt(d) { return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  function addDays(s, n) { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return fmt(d); }
  function weekStart(s) { const d = parse(s); return addDays(s, -d.getUTCDay()); } // Sunday
  function inRange(s, a, b) { return s >= a && s <= b; }
  function isDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && fmt(parse(s)) === s; }
  function round1(x) { return Math.round(x * 10) / 10; }

  // ---------- Data validation / normalisation ----------
  function emptyData() { return { workouts: [], food: [], weight: [], settings: Object.assign({}, DEFAULT_SETTINGS) }; }
  function normalize(d) {
    if (!d || typeof d !== 'object') throw new Error('Data is not an object');
    const out = {
      workouts: Array.isArray(d.workouts) ? d.workouts : [],
      food: Array.isArray(d.food) ? d.food : [],
      weight: Array.isArray(d.weight) ? d.weight : [],
      settings: Object.assign({}, DEFAULT_SETTINGS, d.settings || {})
    };
    return out;
  }
  function validate(d) {
    const errs = [];
    ['workouts', 'food', 'weight'].forEach(k => { if (!Array.isArray(d[k])) errs.push(k + ' must be an array'); });
    if (errs.length) return errs;
    d.workouts.forEach((w, i) => {
      if (!isDate(w.date)) errs.push('workouts[' + i + '].date invalid');
      if (!Array.isArray(w.exercises)) errs.push('workouts[' + i + '].exercises must be an array');
    });
    d.food.forEach((f, i) => { if (!isDate(f.date)) errs.push('food[' + i + '].date invalid'); });
    d.weight.forEach((w, i) => {
      if (!isDate(w.date)) errs.push('weight[' + i + '].date invalid');
      if (typeof w.kg !== 'number' || !(w.kg > 0)) errs.push('weight[' + i + '].kg invalid');
    });
    return errs;
  }
  function sortData(d) {
    const by = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    d.workouts.sort(by); d.food.sort(by); d.weight.sort(by);
    return d;
  }
  function sameEntry(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  // ---------- Stats ----------
  function dayTotals(data, date) {
    const items = data.food.filter(f => f.date === date);
    return {
      items,
      proteinG: round1(items.reduce((s, f) => s + (Number(f.proteinG) || 0), 0)),
      kcal: Math.round(items.reduce((s, f) => s + (Number(f.kcal) || 0), 0))
    };
  }

  function weightSeries(data) {
    const w = data.weight.slice().sort((a, b) => (a.date < b.date ? -1 : 1));
    return w.map(e => {
      const from = addDays(e.date, -6);
      const win = w.filter(x => inRange(x.date, from, e.date));
      return { date: e.date, kg: e.kg, avg7: round1(win.reduce((s, x) => s + x.kg, 0) / win.length) };
    });
  }

  function workoutsPerWeek(data, endDate, weeks) {
    weeks = weeks || 8;
    const end = weekStart(endDate);
    const out = [];
    for (let i = weeks - 1; i >= 0; i--) {
      const ws = addDays(end, -7 * i), we = addDays(ws, 6);
      out.push({ weekStart: ws, count: data.workouts.filter(w => inRange(w.date, ws, we)).length });
    }
    return out;
  }

  function setValue(s) {
    if (s == null) return 0;
    if (typeof s.reps === 'number') return s.reps;
    if (typeof s.seconds === 'number') return s.seconds;
    return 0;
  }
  function setUnit(sets) { return (sets || []).some(s => typeof s.seconds === 'number' && s.reps == null) ? 's' : 'reps'; }

  function exerciseNames(data) {
    const set = new Set();
    data.workouts.forEach(w => (w.exercises || []).forEach(e => e.name && set.add(e.name)));
    return Array.from(set).sort();
  }

  function exerciseProgress(data, name) {
    const byDate = {};
    data.workouts.forEach(w => (w.exercises || []).forEach(e => {
      if (e.name !== name) return;
      const vals = (e.sets || []).map(setValue);
      if (!vals.length) return;
      const cur = byDate[w.date] || { date: w.date, best: 0, total: 0, unit: setUnit(e.sets) };
      cur.best = Math.max(cur.best, Math.max.apply(null, vals));
      cur.total += vals.reduce((a, b) => a + b, 0);
      byDate[w.date] = cur;
    }));
    return Object.values(byDate).sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  // Consecutive completed weeks with >= 4 sessions. The current week counts once it hits 4; otherwise it doesn't break the streak.
  function weekStreak(data, today) {
    const count = ws => data.workouts.filter(w => inRange(w.date, ws, addDays(ws, 6))).length;
    let ws = weekStart(today), n = 0;
    if (count(ws) >= PLANNED_PER_WEEK) n++;
    ws = addDays(ws, -7);
    for (let i = 0; i < 520 && count(ws) >= PLANNED_PER_WEEK; i++) { n++; ws = addDays(ws, -7); }
    return n;
  }
  // Consecutive days (ending today, or yesterday if nothing logged yet today) with anything logged.
  function logStreak(data, today) {
    const days = new Set([].concat(data.workouts, data.food, data.weight).map(x => x.date));
    let d = days.has(today) ? today : addDays(today, -1), n = 0;
    while (days.has(d) && n < 5000) { n++; d = addDays(d, -1); }
    return n;
  }
  // Consecutive days hitting the protein target (today counts only if already hit).
  function proteinStreak(data, today) {
    const t = data.settings.proteinTargetG;
    const hit = d => dayTotals(data, d).proteinG >= t;
    let d = hit(today) ? today : addDays(today, -1), n = 0;
    while (hit(d) && n < 5000) { n++; d = addDays(d, -1); }
    return n;
  }

  // ---------- Weekly report ----------
  function volumeByExercise(workouts) {
    const v = {};
    workouts.forEach(w => (w.exercises || []).forEach(e => {
      if (!e.name) return;
      const cur = v[e.name] || { reps: 0, seconds: 0 };
      (e.sets || []).forEach(s => {
        if (typeof s.reps === 'number') cur.reps += s.reps;
        else if (typeof s.seconds === 'number') cur.seconds += s.seconds;
      });
      v[e.name] = cur;
    }));
    return v;
  }
  function planExercise(name) {
    for (const d of DAYS) for (const e of PLAN[d].exercises) if (e.name === name) return e;
    return null;
  }
  function lastWeightOnOrBefore(data, date) {
    const w = data.weight.filter(x => x.date <= date).sort((a, b) => (a.date < b.date ? -1 : 1));
    return w.length ? w[w.length - 1] : null;
  }

  function weeklyReport(rawData, anyDateInWeek) {
    const data = normalize(rawData);
    const st = data.settings;
    const ws = weekStart(anyDateInWeek), we = addDays(ws, 6);
    const pws = addDays(ws, -7), pwe = addDays(ws, -1);
    const wk = data.workouts.filter(w => inRange(w.date, ws, we)).sort((a, b) => (a.date < b.date ? -1 : 1));
    const prev = data.workouts.filter(w => inRange(w.date, pws, pwe));
    const vol = volumeByExercise(wk), pvol = volumeByExercise(prev);
    const names = Array.from(new Set(Object.keys(vol).concat(Object.keys(pvol)))).sort();
    const volume = names.map(n => {
      const c = vol[n] || { reps: 0, seconds: 0 }, p = pvol[n] || { reps: 0, seconds: 0 };
      const unit = (c.seconds || p.seconds) && !(c.reps || p.reps) ? 's' : 'reps';
      const cur = unit === 's' ? c.seconds : c.reps, pr = unit === 's' ? p.seconds : p.reps;
      return { name: n, unit, current: cur, previous: pr, change: cur - pr, changePct: pr ? Math.round((cur - pr) / pr * 100) : null };
    });

    // Nutrition: average over days that have any food logged
    const foodDays = [];
    for (let i = 0; i < 7; i++) { const d = addDays(ws, i); const t = dayTotals(data, d); if (t.items.length) foodDays.push({ date: d, proteinG: t.proteinG, kcal: t.kcal }); }
    const avgP = foodDays.length ? round1(foodDays.reduce((s, x) => s + x.proteinG, 0) / foodDays.length) : null;
    const avgK = foodDays.length ? Math.round(foodDays.reduce((s, x) => s + x.kcal, 0) / foodDays.length) : null;
    const proteinDaysHit = foodDays.filter(x => x.proteinG >= st.proteinTargetG).length;

    // Weight: last weigh-in in week vs last weigh-in before the week (fallback: first in week)
    const inWeek = data.weight.filter(x => inRange(x.date, ws, we)).sort((a, b) => (a.date < b.date ? -1 : 1));
    let wStart = lastWeightOnOrBefore(data, pwe) || (inWeek.length ? inWeek[0] : null);
    const wEnd = inWeek.length ? inWeek[inWeek.length - 1] : null;
    if (wStart && wEnd && wStart.date === wEnd.date) wStart = null;
    const weight = { start: wStart, end: wEnd, change: wStart && wEnd ? round1(wEnd.kg - wStart.kg) : null };

    const rpes = wk.map(w => Number(w.rpe)).filter(x => x >= 1 && x <= 10);
    const avgRpe = rpes.length ? round1(rpes.reduce((a, b) => a + b, 0) / rpes.length) : null;
    const totalMin = wk.reduce((s, w) => s + (Number(w.durationMin) || 0), 0);

    const highlights = [], suggestions = [];
    const sessions = wk.length;
    const daysDone = Array.from(new Set(wk.map(w => w.day)));
    if (sessions >= PLANNED_PER_WEEK) highlights.push('All ' + PLANNED_PER_WEEK + ' planned sessions done (' + sessions + ' total).');
    else if (sessions > 0) {
      const missing = DAYS.filter(d => d !== 'Other' && daysDone.indexOf(d) < 0);
      suggestions.push(sessions + '/' + PLANNED_PER_WEEK + ' sessions this week.' + (missing.length ? ' Missing: ' + missing.join(', ') + '.' : ''));
    } else suggestions.push('No workouts logged this week. Even one 20-minute EMOM keeps the habit alive.');

    // Progression: latest session of each plan exercise this week, all sets at/above top of range
    const seen = {};
    for (let i = wk.length - 1; i >= 0; i--) {
      (wk[i].exercises || []).forEach(e => {
        if (seen[e.name]) return; seen[e.name] = true;
        const pe = planExercise(e.name); if (!pe || !e.sets || !e.sets.length) return;
        const vals = e.sets.map(setValue);
        const allTop = vals.length >= pe.sets && vals.every(v => v >= pe.top);
        if (allTop) suggestions.push(e.name + ': hit ' + pe.top + (pe.type === 'seconds' ? 's' : '') + ' on all ' + vals.length + ' sets. ' + pe.progress);
      });
    }
    volume.forEach(v => {
      if (v.previous > 0 && v.changePct !== null && v.changePct >= 10) highlights.push(v.name + ': volume up ' + v.changePct + '% (' + v.previous + ' → ' + v.current + ' ' + v.unit + ').');
      if (v.previous > 0 && v.current > 0 && v.changePct !== null && v.changePct <= -20) suggestions.push(v.name + ': volume down ' + Math.abs(v.changePct) + '% vs last week.');
    });
    // Personal bests (best set this week > every previous best)
    names.forEach(n => {
      const prog = exerciseProgress(data, n);
      const before = prog.filter(p => p.date < ws), during = prog.filter(p => inRange(p.date, ws, we));
      if (!before.length || !during.length) return;
      const pb = Math.max.apply(null, before.map(p => p.best)), cb = Math.max.apply(null, during.map(p => p.best));
      if (cb > pb) highlights.push('New best set on ' + n + ': ' + cb + ' ' + during[0].unit + ' (previous best ' + pb + ').');
    });

    if (avgRpe !== null && avgRpe >= 9) suggestions.push('Average RPE ' + avgRpe + ': very hard week. Sleep well and consider a lighter session before pushing harder.');
    else if (avgRpe !== null && avgRpe <= 6 && sessions >= 3) suggestions.push('Average RPE ' + avgRpe + ': you have room to push. Add a rep or a harder progression.');

    if (avgP !== null) {
      if (avgP >= st.proteinTargetG) highlights.push('Protein averaged ' + avgP + ' g/day (target ' + st.proteinTargetG + ' g).');
      else if (avgP < st.proteinTargetG * 0.9) suggestions.push('Protein averaged ' + avgP + ' g/day, below ' + st.proteinTargetG + ' g. Add ~' + Math.ceil((st.proteinTargetG - avgP) / 31 * 100 / 50) * 50 + ' g of chicken or a cottage cheese snack.');
      if (avgK > st.kcalTargetMax) suggestions.push('Calories averaged ' + avgK + ' kcal, above the ' + st.kcalTargetMin + '–' + st.kcalTargetMax + ' range. Watch oil and portions of rice/bread.');
      else if (avgK < st.kcalTargetMin - 300) suggestions.push('Calories averaged ' + avgK + ' kcal, well under target. Eat a bit more so training and recovery don\'t suffer.');
      else if (avgK >= st.kcalTargetMin && avgK <= st.kcalTargetMax) highlights.push('Calories in range: ' + avgK + ' kcal/day.');
      if (foodDays.length < 5) suggestions.push('Food logged on only ' + foodDays.length + '/7 days; averages may be off.');
    } else suggestions.push('No food logged this week.');

    if (weight.change !== null && weight.start) {
      const pct = weight.change / weight.start.kg * 100;
      if (pct < -1) suggestions.push('Weight dropped ' + Math.abs(weight.change) + ' kg (' + Math.abs(round1(pct)) + '%): faster than ~0.5–1%/week. Eat a little more to protect strength.');
      else if (weight.change < 0) highlights.push('Weight down ' + Math.abs(weight.change) + ' kg: a steady pace.');
      else if (weight.change > 0.3 && avgK !== null && avgK > st.kcalTargetMax) suggestions.push('Weight up ' + weight.change + ' kg with calories above target. Tighten portions.');
    } else if (!inWeek.length) suggestions.push('No weigh-in this week. Weigh in at least twice, same time each morning.');

    return {
      weekStart: ws, weekEnd: we, sessions, planned: PLANNED_PER_WEEK, daysDone, totalMin, avgRpe,
      volume, nutrition: { daysLogged: foodDays.length, avgProteinG: avgP, avgKcal: avgK, proteinDaysHit, days: foodDays },
      weight, highlights, suggestions
    };
  }

  // ---------- Base64 UTF-8 ----------
  function b64encode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function b64decode(b64) {
    const bin = atob(String(b64).replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  // ---------- GitHub Contents API store ----------
  function GitHubStore(opts) {
    this.token = opts.token; this.owner = opts.owner; this.repo = opts.repo;
    this.path = opts.path || 'data.json'; this.branch = opts.branch || '';
    this.fetch = opts.fetch || (typeof fetch !== 'undefined' ? fetch.bind(root) : null);
    this.sha = null;
  }
  GitHubStore.prototype._req = async function (method, url, body) {
    const res = await this.fetch(url, {
      method, cache: 'no-store',
      headers: { 'Authorization': 'Bearer ' + this.token, 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
    let json = null; try { json = await res.json(); } catch (e) { /* empty */ }
    if (!res.ok) { const err = new Error((json && json.message) || ('HTTP ' + res.status)); err.status = res.status; throw err; }
    return json;
  };
  GitHubStore.prototype._url = function () {
    return 'https://api.github.com/repos/' + encodeURIComponent(this.owner) + '/' + encodeURIComponent(this.repo) + '/contents/' + this.path.split('/').map(encodeURIComponent).join('/');
  };
  GitHubStore.prototype.load = async function () {
    let j;
    try { j = await this._req('GET', this._url() + (this.branch ? '?ref=' + encodeURIComponent(this.branch) : '') + (this.branch ? '&' : '?') + 't=' + Date.now()); }
    catch (e) { if (e.status === 404) { this.sha = null; return { data: emptyData(), sha: null, missing: true }; } throw e; }
    let text;
    if (j.content && j.encoding === 'base64') text = b64decode(j.content);
    else { // files > 1 MB: fetch the blob
      const blob = await this._req('GET', 'https://api.github.com/repos/' + this.owner + '/' + this.repo + '/git/blobs/' + j.sha);
      text = b64decode(blob.content);
    }
    this.sha = j.sha;
    return { data: normalize(JSON.parse(text)), sha: j.sha };
  };
  GitHubStore.prototype.save = async function (data, message, sha) {
    const body = { message: message || 'Update data.json', content: b64encode(JSON.stringify(data, null, 2) + '\n') };
    if (sha) body.sha = sha;
    if (this.branch) body.branch = this.branch;
    const j = await this._req('PUT', this._url(), body);
    this.sha = j.content.sha;
    return this.sha;
  };
  // Refetch latest, apply mutator, write. On a sha conflict (409/422) refetch and retry.
  GitHubStore.prototype.mutate = async function (mutator, message, retries) {
    retries = retries == null ? 4 : retries;
    for (let attempt = 0; ; attempt++) {
      const { data, sha } = await this.load();
      const res = mutator(data);
      const next = sortData(res || data);
      try { await this.save(next, message, sha); return next; }
      catch (e) {
        if ((e.status === 409 || e.status === 422) && attempt < retries) { await new Promise(r => setTimeout(r, 300 * (attempt + 1))); continue; }
        throw e;
      }
    }
  };

  const L = {
    PLAN, DAYS, PLANNED_PER_WEEK, FOOD_PRESETS, MEALS, DEFAULT_SETTINGS,
    applyPreset, todayLocal, addDays, weekStart, isDate, round1,
    emptyData, normalize, validate, sortData, sameEntry,
    dayTotals, weightSeries, workoutsPerWeek, exerciseNames, exerciseProgress, setValue, setUnit,
    weekStreak, logStreak, proteinStreak, weeklyReport, volumeByExercise,
    b64encode, b64decode, GitHubStore
  };
  if (typeof module === 'object' && module.exports) module.exports = L; else root.FitLogic = L;
})(typeof window !== 'undefined' ? window : globalThis);
