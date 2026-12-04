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
    'Day 5 Skills': {
      durationMin: 30,
      exercises: [
        { name: 'High pull-ups', type: 'reps', sets: 5, target: 3, top: 3, progress: 'Go to 5x5, or add a pause at the top.' },
        { name: 'False-grip hang', type: 'seconds', sets: 3, target: 20, top: 20, progress: 'Go to 3x30s, then try false-grip pull-ups.' },
        { name: 'Handstand kick-up practice', type: 'seconds', sets: 1, target: 300, top: 300, progress: 'Spend quality minutes on kick-ups; add freestanding attempts when consistent.' },
        { name: 'Burpee pull-ups', type: 'reps', sets: 3, target: 8, top: 8, progress: 'Go to 3x10, or slow the burpee.' }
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

  const DEFAULT_FAVOURITES = [
    { key: 'breakfast', label: 'Usual breakfast', description: 'Usual breakfast', proteinG: 42, kcal: 495, defaultMeal: 'Breakfast' },
    { key: 'zero-bar', label: 'Zero bar', description: 'Zero bar', proteinG: 24, kcal: 240, defaultMeal: 'Snack' },
    { key: 'egg', label: 'Egg', description: '1 egg', proteinG: 6, kcal: 70 },
    { key: 'cottage-200', label: '200 g cottage cheese', description: '200 g cottage cheese (estimate)', proteinG: 22, kcal: 196, estimate: true }
  ];
  const DEFAULT_SETTINGS = { proteinTargetG: 140, kcalTargetMin: 1600, kcalTargetMax: 1700, heightCm: 173, favourites: DEFAULT_FAVOURITES.slice() };

  // MET values (kcal = MET × kg × hours). Intensity keys: low, mod, high.
  const ACTIVITY_METS = {
    football: { low: 5, mod: 7, high: 10 },
    soccer: { low: 5, mod: 7, high: 10 },
    '5-a-side': { low: 5, mod: 7, high: 10 },
    'long shift': { low: 1.8, mod: 2.5, high: 3.3 },
    shift: { low: 1.8, mod: 2.5, high: 3.3 },
    work: { low: 1.8, mod: 2.5, high: 3.3 },
    walking: { low: 2.8, mod: 3.5, high: 5 },
    running: { low: 7, mod: 9.8, high: 12 },
    cycling: { low: 4, mod: 6.8, high: 10 },
    swimming: { low: 5, mod: 7, high: 10 },
    default: { low: 3, mod: 4.5, high: 7 }
  };

  const EXERCISE_ALIASES = {
    'chair dips': 'Chair dips',
    dips: 'Chair dips',
    'pseudo planche': 'Pseudo planche push-ups',
    'pseudo planche push-ups': 'Pseudo planche push-ups',
    'pseudo planche push ups': 'Pseudo planche push-ups',
    'handstand': 'Chest-to-wall handstand hold',
    'handstand hold': 'Chest-to-wall handstand hold',
    'handstand holds': 'Chest-to-wall handstand hold',
    'chest-to-wall handstand hold': 'Chest-to-wall handstand hold',
    'chest to wall handstand hold': 'Chest-to-wall handstand hold',
    'explosive pull-ups': 'Explosive pull-ups',
    'explosive pull ups': 'Explosive pull-ups',
    'explosive c2b pull-ups': 'Explosive chest-to-bar pull-ups',
    'explosive chest-to-bar pull-ups': 'Explosive chest-to-bar pull-ups',
    'decline push-ups': 'Decline push-ups',
    'decline push ups': 'Decline push-ups',
    'decline finisher': 'Decline push-ups (finisher)',
    'jump squats': 'Jump squats',
    'hanging knee raises': 'Hanging knee raises',
    'push-ups': 'Push-ups',
    'push ups': 'Push-ups',
    'pike push-ups': 'Feet-elevated pike push-ups',
    'pike': 'Feet-elevated pike push-ups',
    'hollow hold': 'Hollow body hold',
    'hollow body hold': 'Hollow body hold',
    'archer pull-ups': 'Archer pull-ups',
    'archer negatives': 'Archer pull-ups',
    'chin-ups': 'Chin-ups',
    'high pull-ups': 'High pull-ups',
    'false-grip hang': 'False-grip hang',
    'handstand kick-up practice': 'Handstand kick-up practice',
    'burpee pull-ups': 'Burpee pull-ups'
  };
  const FEATURED_PROGRESS = [
    { key: 'dips', label: 'Chair dips', names: ['Chair dips'], unit: 'reps' },
    { key: 'planche', label: 'Pseudo planche', names: ['Pseudo planche push-ups'], unit: 'reps' },
    { key: 'handstand', label: 'Handstand hold', names: ['Chest-to-wall handstand hold'], unit: 's' },
    { key: 'emom', label: 'EMOM reps', names: ['Explosive pull-ups', 'Push-ups', 'Decline push-ups', 'Jump squats', 'Hanging knee raises'], unit: 'reps', emom: true }
  ];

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
  function todayLocal(d) {
    d = d || new Date();
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    } catch (e) {
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    }
  }
  function parse(s) { return new Date(s + 'T00:00:00Z'); }
  function fmt(d) { return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  function addDays(s, n) { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return fmt(d); }
  function weekStart(s) { const d = parse(s); return addDays(s, -d.getUTCDay()); } // Sunday
  function inRange(s, a, b) { return s >= a && s <= b; }
  function isDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && fmt(parse(s)) === s; }
  function round1(x) { return Math.round(x * 10) / 10; }

  // ---------- Data validation / normalisation ----------
  function emptyData() {
    return { workouts: [], food: [], weight: [], activities: [], settings: Object.assign({}, DEFAULT_SETTINGS, { favourites: DEFAULT_FAVOURITES.map(f => Object.assign({}, f)) }) };
  }
  function normalize(d) {
    if (!d || typeof d !== 'object') throw new Error('Data is not an object');
    const settings = Object.assign({}, DEFAULT_SETTINGS, d.settings || {});
    if (!Array.isArray(settings.favourites) || !settings.favourites.length) {
      settings.favourites = DEFAULT_FAVOURITES.map(f => Object.assign({}, f));
    }
    const out = {
      workouts: Array.isArray(d.workouts) ? d.workouts : [],
      food: Array.isArray(d.food) ? d.food : [],
      weight: Array.isArray(d.weight) ? d.weight : [],
      activities: Array.isArray(d.activities) ? d.activities : [],
      settings: settings
    };
    // Keep any other top-level keys (e.g. restDays, syncLog) so saving never drops data.
    Object.keys(d).forEach(k => { if (!Object.prototype.hasOwnProperty.call(out, k)) out[k] = d[k]; });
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
      if (w.source != null && w.source !== 'home' && w.source !== 'clinic') errs.push('weight[' + i + '].source invalid');
    });
    (d.activities || []).forEach((a, i) => {
      if (!isDate(a.date)) errs.push('activities[' + i + '].date invalid');
    });
    if (d.restDays != null && !Array.isArray(d.restDays)) errs.push('restDays must be an array');
    (Array.isArray(d.restDays) ? d.restDays : []).forEach((r, i) => {
      const dt = typeof r === 'string' ? r : r && r.date;
      if (!isDate(dt)) errs.push('restDays[' + i + '] invalid date');
    });
    return errs;
  }
  function sortData(d) {
    const by = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    d.workouts.sort(by); d.food.sort(by); d.weight.sort(by);
    if (Array.isArray(d.activities)) d.activities.sort(by);
    if (Array.isArray(d.restDays)) d.restDays.sort((a, b) => { const x = typeof a === 'string' ? a : (a && a.date) || '', y = typeof b === 'string' ? b : (b && b.date) || ''; return x < y ? -1 : x > y ? 1 : 0; });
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

  function weightSource(e) {
    if (!e) return 'home';
    if (e.source === 'clinic' || e.source === 'home') return e.source;
    const n = String(e.notes || '').toLowerCase();
    if (/(camp\s*-?\s*clinic|clinic weigh|weigh-?in at (the )?clinic|\bclinic\b)/.test(n) && !/home/.test(n)) return 'clinic';
    return 'home';
  }
  function seriesAvg7(entries) {
    const w = entries.slice().sort((a, b) => (a.date < b.date ? -1 : 1));
    return w.map(e => {
      const from = addDays(e.date, -6);
      const win = w.filter(x => inRange(x.date, from, e.date));
      return { date: e.date, kg: e.kg, avg7: round1(win.reduce((s, x) => s + x.kg, 0) / win.length), source: weightSource(e) };
    });
  }
  // Backward compatible: all entries, but 7-day avg never mixes home with clinic.
  function weightSeries(data, source) {
    let w = (data.weight || []).slice();
    if (source) w = w.filter(e => weightSource(e) === source);
    if (!source) {
      const home = seriesAvg7(w.filter(e => weightSource(e) === 'home'));
      const clinic = seriesAvg7(w.filter(e => weightSource(e) === 'clinic'));
      return home.concat(clinic).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.source < b.source ? -1 : 1));
    }
    return seriesAvg7(w);
  }
  function weightSeriesBySource(data) {
    return {
      home: weightSeries(data, 'home'),
      clinic: weightSeries(data, 'clinic')
    };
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

  function canonicalExercise(name) {
    if (!name) return '';
    const k = String(name).trim().toLowerCase().replace(/\s+/g, ' ');
    return EXERCISE_ALIASES[k] || String(name).trim();
  }

  function structuredSets(w) {
    const out = [];
    (w.exercises || []).forEach(e => {
      if (!e || !e.name) return;
      const sets = (e.sets || []).map(s => ({ reps: s.reps, seconds: s.seconds, weight_kg: s.weight_kg }));
      if (sets.length) out.push({ name: canonicalExercise(e.name), sets: sets });
    });
    // The app stores a mirror of exercises[] in the optional top-level sets[]. Only use it when
    // exercises[] is empty, otherwise every set would be counted twice.
    const topSets = out.length ? [] : (w.sets || []);
    topSets.forEach(s => {
      if (!s) return;
      const name = canonicalExercise(s.exercise || s.name);
      if (!name) return;
      const sets = expandStructuredSet(s);
      if (sets.length) out.push({ name, sets });
    });
    return mergeNamedSets(out);
  }

  function expandStructuredSet(s) {
    const nSets = typeof s.sets === 'number' && s.sets > 0 ? s.sets : null;
    const toArr = (v) => Array.isArray(v) ? v : (v != null && v !== '' && isFinite(Number(v)) ? [Number(v)] : []);
    const reps = toArr(s.reps), secs = toArr(s.seconds);
    const vals = secs.length ? secs : reps;
    const unit = secs.length ? 'seconds' : 'reps';
    if (!vals.length) return [];
    const times = nSets && vals.length === 1 ? nSets : vals.length;
    const out = [];
    for (let i = 0; i < times; i++) {
      const v = vals.length === 1 ? vals[0] : vals[i];
      if (v == null || !isFinite(Number(v))) continue;
      const row = { reps: null, seconds: null };
      row[unit] = Number(v);
      if (s.weight_kg != null && isFinite(Number(s.weight_kg))) row.weight_kg = Number(s.weight_kg);
      out.push(row);
    }
    return out;
  }

  function mergeNamedSets(list) {
    const by = {};
    list.forEach(e => {
      const cur = by[e.name] || { name: e.name, sets: [] };
      cur.sets = cur.sets.concat(e.sets);
      by[e.name] = cur;
    });
    return Object.values(by);
  }

  function workoutExercises(w, opts) {
    opts = opts || {};
    const fromStruct = structuredSets(w);
    if (fromStruct.length) return fromStruct;
    if (opts.parseNotes !== false) {
      const parsed = parseWorkoutNotes(w.notes || '');
      if (parsed.exercises.length) return parsed.exercises;
    }
    return [];
  }

  function exerciseNames(data) {
    const set = new Set();
    (data.workouts || []).forEach(w => workoutExercises(w).forEach(e => e.name && set.add(e.name)));
    return Array.from(set).sort();
  }

  function exerciseProgress(data, name) {
    const want = canonicalExercise(name);
    const byDate = {};
    (data.workouts || []).forEach(w => workoutExercises(w).forEach(e => {
      if (canonicalExercise(e.name) !== want) return;
      const vals = (e.sets || []).map(setValue);
      if (!vals.length) return;
      const cur = byDate[w.date] || { date: w.date, best: 0, total: 0, unit: setUnit(e.sets) };
      cur.best = Math.max(cur.best, Math.max.apply(null, vals));
      cur.total += vals.reduce((a, b) => a + b, 0);
      byDate[w.date] = cur;
    }));
    return Object.values(byDate).sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  function featuredProgress(data) {
    return FEATURED_PROGRESS.map(spec => {
      if (spec.emom) {
        const byDate = {};
        (data.workouts || []).forEach(w => {
          if (w.day && w.day !== 'Day 4 EMOM') return;
          const exs = workoutExercises(w).filter(e => spec.names.indexOf(canonicalExercise(e.name)) >= 0);
          if (!exs.length) return;
          // If it's not marked EMOM but has those lifts, still count when day is EMOM only (already filtered)
          const total = exs.reduce((s, e) => s + (e.sets || []).reduce((a, b) => a + setValue(b), 0), 0);
          const parts = {};
          exs.forEach(e => { parts[canonicalExercise(e.name)] = (e.sets || []).reduce((a, b) => a + setValue(b), 0); });
          byDate[w.date] = { date: w.date, best: total, total: total, unit: 'reps', parts };
        });
        return Object.assign({}, spec, { points: Object.values(byDate).sort((a, b) => (a.date < b.date ? -1 : 1)) });
      }
      let points = [];
      spec.names.forEach(n => { points = points.concat(exerciseProgress(data, n)); });
      const by = {};
      points.forEach(p => {
        const cur = by[p.date] || { date: p.date, best: 0, total: 0, unit: p.unit };
        cur.best = Math.max(cur.best, p.best);
        cur.total += p.total;
        by[p.date] = cur;
      });
      return Object.assign({}, spec, { points: Object.values(by).sort((a, b) => (a.date < b.date ? -1 : 1)) });
    });
  }

  function parseWorkoutNotes(notes) {
    const text = String(notes || '').replace(/\s+/g, ' ').trim();
    if (!text) return { exercises: [], unparsed: false, reason: '', raw: text };
    const found = [];
    const consumed = [];
    const aliasKeys = Object.keys(EXERCISE_ALIASES).sort((a, b) => b.length - a.length);
    const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const overlaps = (a, b) => a.start < b.end && b.start < a.end;
    const take = (start, end) => {
      const span = { start, end };
      if (consumed.some(c => overlaps(c, span))) return false;
      consumed.push(span);
      return true;
    };
    function add(name, sets) {
      if (!name || !sets.length) return;
      found.push({ name: canonicalExercise(name), sets });
    }
    function nums(str) {
      return String(str).split('/').map(x => Number(String(x).trim())).filter(v => isFinite(v) && v > 0);
    }
    const roundsM = text.match(/(\d+)\s*rounds?/i);
    const roundsN = roundsM ? Number(roundsM[1]) : null;

    aliasKeys.forEach(key => {
      const re = new RegExp('\\b' + escRe(key) + 's?\\s+((?:\\d+(?:\\.\\d+)?)(?:\\s*/\\s*\\d+(?:\\.\\d+)?){1,})(\\s*s\\b)?', 'ig');
      let m;
      while ((m = re.exec(text))) {
        const vals = nums(m[1]);
        if (vals.length < 2) continue;
        if (!take(m.index, m.index + m[0].length)) continue;
        const isSec = !!m[2] || /hold/.test(key) || (key.indexOf('handstand') >= 0 && /s\b/i.test(m[0]));
        add(key, vals.map(v => isSec ? { reps: null, seconds: v } : { reps: v, seconds: null }));
      }
    });

    aliasKeys.forEach(key => {
      const re = new RegExp('\\b' + escRe(key) + 's?\\s+(\\d+)\\s*[x×]\\s*(\\d+)(\\s*s\\b)?', 'ig');
      let m;
      while ((m = re.exec(text))) {
        const a = Number(m[1]), b = Number(m[2]);
        if (!a || !b) continue;
        if (!take(m.index, m.index + m[0].length)) continue;
        const isSec = !!m[3] || /hold/.test(key);
        let setsN = a, val = b;
        if (roundsN && roundsN === b && !isSec) { setsN = b; val = a; }
        const sets = [];
        for (let i = 0; i < setsN; i++) sets.push(isSec ? { reps: null, seconds: val } : { reps: val, seconds: null });
        add(key, sets);
      }
    });

    aliasKeys.forEach(key => {
      const re = new RegExp('\\b' + escRe(key) + 's?\\s+(\\d+(?:\\s*,\\s*\\d+)+)(?!\\s*kcal)', 'ig');
      let m;
      while ((m = re.exec(text))) {
        const vals = String(m[1]).split(',').map(x => Number(x.trim())).filter(v => isFinite(v) && v > 0);
        if (vals.length < 2) continue;
        if (!take(m.index, m.index + m[0].length)) continue;
        add(key, vals.map(v => ({ reps: v, seconds: null })));
      }
    });

    // Single-value finishers only: "decline finisher 40"
    aliasKeys.forEach(key => {
      if (key.indexOf('finisher') < 0) return;
      const re = new RegExp('\\b' + escRe(key) + 's?\\s+(\\d+)\\b', 'ig');
      let m;
      while ((m = re.exec(text))) {
        const v = Number(m[1]);
        if (!v) continue;
        if (!take(m.index, m.index + m[0].length)) continue;
        add(key, [{ reps: v, seconds: null }]);
      }
    });

    const exercises = mergeNamedSets(found);
    const vague = /all sets (done )?((at|to) )?(prescribed|target|planned)|done as prescribed|all as planned|finished all|prescribed numbers/i.test(text);
    const looksLikeSession = /set|rep|hold|prescribed|target|round|emom|done as|all as planned|progression/i.test(text);
    const isUnparsed = exercises.length === 0 && looksLikeSession;
    return { exercises, unparsed: isUnparsed, reason: isUnparsed ? (vague ? 'stated as prescribed/to target, no numbers' : 'no parseable set numbers') : '', raw: text };
  }

  function unparsedWorkouts(data) {
    const out = [];
    (data.workouts || []).forEach(w => {
      if (structuredSets(w).length) return;
      if (w.day === 'Other') return;
      const p = parseWorkoutNotes(w.notes || '');
      if ((w.notes || '').trim() && !p.exercises.length) {
        out.push({ date: w.date, day: w.day, notes: w.notes, reason: p.reason || 'no parseable set numbers' });
      }
    });
    return out;
  }

  function latestWeightKg(data, onOrBefore) {
    const w = (data.weight || []).filter(x => !onOrBefore || x.date <= onOrBefore).sort((a, b) => (a.date < b.date ? -1 : 1));
    return w.length ? w[w.length - 1].kg : null;
  }

  function activityMet(type, intensity) {
    const t = String(type || '').toLowerCase();
    let mets = ACTIVITY_METS.default;
    Object.keys(ACTIVITY_METS).forEach(k => {
      if (k !== 'default' && t.indexOf(k) >= 0) mets = ACTIVITY_METS[k];
    });
    const i = (intensity === 'low' || intensity === 'high') ? intensity : 'mod';
    return mets[i];
  }

  function estimateActivityKcal(activity, data) {
    if (activity.est_kcal != null && isFinite(Number(activity.est_kcal))) return Math.round(Number(activity.est_kcal));
    const kg = latestWeightKg(data, activity.date) || 75;
    const minutes = Number(activity.minutes) || 0;
    const met = activityMet(activity.type, activity.intensity);
    return Math.round(met * kg * (minutes / 60));
  }

  function dayActivityBurn(data, date) {
    const items = (data.activities || []).filter(a => a.date === date).map(a => {
      const kcal = estimateActivityKcal(a, data);
      return Object.assign({}, a, { kcal });
    });
    return { items, kcal: items.reduce((s, a) => s + a.kcal, 0) };
  }

  function nutritionRings(data, date) {
    const s = data.settings || DEFAULT_SETTINGS;
    const t = dayTotals(data, date);
    const burn = dayActivityBurn(data, date);
    const pLeft = round1(s.proteinTargetG - t.proteinG);
    const toMin = s.kcalTargetMin - t.kcal;
    const overMax = t.kcal - s.kcalTargetMax;
    let kcalStatus, kcalLeftLabel;
    if (t.kcal < s.kcalTargetMin) {
      kcalStatus = 'under';
      kcalLeftLabel = toMin + ' kcal left to min';
    } else if (t.kcal <= s.kcalTargetMax) {
      kcalStatus = 'in-range';
      kcalLeftLabel = 'In range (' + (s.kcalTargetMax - t.kcal) + ' kcal to max)';
    } else {
      kcalStatus = 'over';
      kcalLeftLabel = overMax + ' kcal over max';
    }
    return {
      proteinG: t.proteinG,
      proteinTarget: s.proteinTargetG,
      proteinLeft: pLeft,
      proteinHit: t.proteinG >= s.proteinTargetG,
      kcal: t.kcal,
      kcalMin: s.kcalTargetMin,
      kcalMax: s.kcalTargetMax,
      kcalStatus,
      kcalLeftLabel,
      burnKcal: burn.kcal,
      burnItems: burn.items,
      netKcal: t.kcal - burn.kcal
    };
  }

  function isTrainingDay(data, date) {
    return (data.workouts || []).some(w => w.date === date && /^Day\s\d/.test(w.day || ''));
  }

  // Rest days are explicit (data.restDays). A past day with no workout and no rest mark is "unmarked",
  // not counted as rest.
  function restTracker(data, today) {
    today = today || todayLocal();
    const ws = weekStart(today), we = addDays(ws, 6);
    const days = [];
    let restTaken = 0, trainTaken = 0, unmarked = 0;
    for (let i = 0; i < 7; i++) {
      const d = addDays(ws, i);
      const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][i];
      let status;
      if (isTrainingDay(data, d) && d <= today) { status = 'train'; trainTaken++; }
      else if (isRestDay(data, d) && d <= today) { status = 'rest'; restTaken++; }
      else if (d > today) status = 'future';
      else { status = 'unmarked'; unmarked++; }
      days.push({ date: d, dow, status, isToday: d === today, canToggle: d <= today && !isTrainingDay(data, d) });
    }
    // Training streak: consecutive training days ending today (or yesterday if nothing logged today yet).
    const trainEnding = end => { let n = 0, d = end; while (isTrainingDay(data, d) && n < 400) { n++; d = addDays(d, -1); } return n; };
    const trainStreak = isTrainingDay(data, today) ? trainEnding(today) : 0;
    const trainEndingYesterday = trainEnding(addDays(today, -1));
    // Explicit rest streak ending today (or yesterday if today isn't marked and isn't training).
    const restEnding = end => { let n = 0, d = end; while (isRestDay(data, d) && !isTrainingDay(data, d) && n < 400) { n++; d = addDays(d, -1); } return n; };
    const restStreak = isRestDay(data, today) ? restEnding(today) : (!isTrainingDay(data, today) ? restEnding(addDays(today, -1)) : 0);
    // Days since the last logged training or explicit rest (unmarked gap), today excluded.
    let unmarkedGap = 0, g = addDays(today, -1);
    while (!isTrainingDay(data, g) && !isRestDay(data, g) && unmarkedGap < 60) { unmarkedGap++; g = addDays(g, -1); }
    if (!data.workouts.length && !restDayDates(data).length) unmarkedGap = 0;

    const warnings = [];
    if (isRestDay(data, today) && !isTrainingDay(data, today)) {
      // rest day marked today: no nagging
    } else if (!isTrainingDay(data, today) && trainEndingYesterday >= 2) {
      warnings.push({ type: 'train', text: 'You have trained ' + trainEndingYesterday + ' days in a row. A session today would be a 3rd training day without a rest.' });
    } else if (trainStreak >= 3) {
      warnings.push({ type: 'train', text: 'You have trained ' + trainStreak + ' days in a row. Take a rest day soon.' });
    } else if (trainStreak === 2) {
      warnings.push({ type: 'train', text: 'Two training days in a row — rest tomorrow if you can.' });
    }
    if (restStreak > 2) {
      warnings.push({ type: 'rest', text: 'You have marked ' + restStreak + ' rest days in a row. Train today if you can.' });
    }
    return {
      weekStart: ws, weekEnd: we, today, days,
      restTaken, trainTaken, unmarked, restTarget: 2,
      trainStreak, restStreak, unmarkedGap, warnings,
      todayIsRest: isRestDay(data, today), todayIsTrain: isTrainingDay(data, today)
    };
  }

  function applyFavourite(fav, mult) {
    const m = Number(mult) || 1;
    const desc = fav.description || fav.label || fav.key;
    return {
      description: m === 1 ? desc : (m + ' × ' + desc),
      proteinG: round1((Number(fav.proteinG) || 0) * m),
      kcal: Math.round((Number(fav.kcal) || 0) * m),
      meal: fav.defaultMeal || null
    };
  }

  function findFavourite(settings, name) {
    const list = (settings && settings.favourites && settings.favourites.length) ? settings.favourites : DEFAULT_FAVOURITES;
    const q = String(name || '').trim().toLowerCase();
    return list.find(f => (f.key && f.key.toLowerCase() === q) || (f.label && f.label.toLowerCase() === q) || (f.description && f.description.toLowerCase() === q)) || null;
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
    workouts.forEach(w => workoutExercises(w).forEach(e => {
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
      workoutExercises(wk[i]).forEach(e => {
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

  // ---------- Insights (display-only; never written back to data) ----------
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function shortDate(s) {
    if (!isDate(s)) return String(s || '');
    return MONTHS[Number(s.slice(5, 7)) - 1] + ' ' + Number(s.slice(8, 10));
  }

  // Side markers only: (L), (R), (left), (right). Anything else in brackets is kept,
  // so "Assisted pistol squats (more assistance) (L)" stays distinct from "Assisted pistol squats".
  function baseExerciseName(name) {
    const raw = String(name || '').trim();
    const stripped = raw.replace(/\s*\(\s*(l|r|left|right)\s*\)\s*$/i, '').trim();
    return canonicalExercise(stripped || raw);
  }

  function setUnitOf(s) {
    if (!s) return null;
    if (typeof s.seconds === 'number' && s.reps == null) return 's';
    if (typeof s.reps === 'number') return 'reps';
    return null;
  }

  // Split +N kg written in the exercise name into a load, so "+10 kg" and "+15 kg" share one chart.
  function splitLoad(name) {
    const m = /^(.*?)\s*\+\s*(\d+(?:\.\d+)?)\s*kg\b\s*(.*)$/i.exec(String(name || ''));
    if (!m) return { name: String(name || '').trim(), loadKg: null };
    const rest = (m[1] + ' ' + m[3]).replace(/\s+/g, ' ').trim();
    return { name: rest || String(name).trim(), loadKg: Number(m[2]) };
  }

  // All exercises of a workout with base name, unit and added load.
  function workoutExerciseRows(w) {
    return workoutExercises(w).map(e => {
      const sl = splitLoad(baseExerciseName(e.name));
      const sets = (e.sets || []).filter(s => setUnitOf(s));
      const unit = sets.some(s => setUnitOf(s) === 's') && !sets.some(s => setUnitOf(s) === 'reps') ? 's' : 'reps';
      let load = sl.loadKg;
      sets.forEach(s => { if (s.weight_kg != null && isFinite(Number(s.weight_kg))) load = Math.max(load || 0, Number(s.weight_kg)); });
      const vals = sets.map(setValue).filter(v => v > 0);
      return { name: baseExerciseName(sl.name), loggedName: e.name, unit, loadKg: load, sets: vals };
    }).filter(r => r.name && r.sets.length);
  }

  function exerciseBaseNames(data) {
    const count = {};
    (data.workouts || []).forEach(w => workoutExerciseRows(w).forEach(r => { count[r.name] = (count[r.name] || 0) + 1; }));
    return Object.keys(count).sort((a, b) => count[b] - count[a] || (a < b ? -1 : 1));
  }

  // Per-date progress for one base exercise: best set, total, best added load.
  function exerciseTrend(data, name) {
    const want = baseExerciseName(splitLoad(name).name);
    const byDate = {};
    (data.workouts || []).forEach(w => workoutExerciseRows(w).forEach(r => {
      if (r.name !== want) return;
      const cur = byDate[w.date] || { date: w.date, best: 0, total: 0, unit: r.unit, loadKg: null, sets: 0 };
      cur.best = Math.max(cur.best, Math.max.apply(null, r.sets));
      cur.total += r.sets.reduce((a, b) => a + b, 0);
      cur.sets += r.sets.length;
      if (r.loadKg != null) cur.loadKg = Math.max(cur.loadKg || 0, r.loadKg);
      byDate[w.date] = cur;
    }));
    return Object.values(byDate).sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  // Personal bests per base exercise (+ unit). A record only counts as a PR if an earlier session exists.
  function personalBests(data, today) {
    today = today || todayLocal();
    const ws = weekStart(today), we = addDays(ws, 6);
    const map = {};
    (data.workouts || []).slice().sort((a, b) => (a.date < b.date ? -1 : 1)).forEach(w => workoutExerciseRows(w).forEach(r => {
      const key = r.name + '|' + r.unit;
      const cur = map[key] || { name: r.name, unit: r.unit, sessions: [], best: 0, bestDate: null, bestLoadKg: null, loadDate: null };
      const best = Math.max.apply(null, r.sets);
      cur.sessions.push({ date: w.date, best, loadKg: r.loadKg });
      if (best > cur.best) { cur.best = best; cur.bestDate = w.date; }
      if (r.loadKg != null && (cur.bestLoadKg == null || r.loadKg > cur.bestLoadKg)) { cur.bestLoadKg = r.loadKg; cur.loadDate = w.date; }
      map[key] = cur;
    }));
    return Object.values(map).map(x => {
      const earlier = x.sessions.filter(s => s.date < x.bestDate);
      const prevBest = earlier.length ? Math.max.apply(null, earlier.map(s => s.best)) : null;
      const loadsBefore = x.sessions.filter(s => s.date < x.loadDate && s.loadKg != null);
      return {
        name: x.name, unit: x.unit, best: x.best, bestDate: x.bestDate, sessions: x.sessions.length,
        previousBest: prevBest,
        isRecord: prevBest != null && x.best > prevBest,
        newThisWeek: prevBest != null && x.best > prevBest && inRange(x.bestDate, ws, we),
        bestLoadKg: x.bestLoadKg, loadDate: x.loadDate,
        newLoadThisWeek: x.bestLoadKg != null && loadsBefore.length > 0 && inRange(x.loadDate, ws, we) &&
          x.bestLoadKg > Math.max.apply(null, loadsBefore.map(s => s.loadKg))
      };
    }).sort((a, b) => b.sessions - a.sessions || (a.name < b.name ? -1 : 1));
  }

  // Day-by-day nutrition for the last `days` days (oldest first). Unlogged days have logged=false.
  function nutritionTrend(data, endDate, days) {
    days = days || 14;
    endDate = endDate || todayLocal();
    const st = data.settings || DEFAULT_SETTINGS;
    const out = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = addDays(endDate, -i);
      const t = dayTotals(data, d);
      out.push({
        date: d, logged: t.items.length > 0, items: t.items.length,
        proteinG: t.proteinG, kcal: t.kcal,
        proteinHit: t.items.length > 0 && t.proteinG >= st.proteinTargetG,
        kcalStatus: !t.items.length ? 'none' : t.kcal < st.kcalTargetMin ? 'under' : t.kcal <= st.kcalTargetMax ? 'in-range' : 'over'
      });
    }
    const logged = out.filter(x => x.logged);
    const avg = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
    return {
      days: out,
      loggedDays: logged.length,
      avgProteinG: logged.length ? round1(avg(logged.map(x => x.proteinG))) : null,
      avgKcal: logged.length ? Math.round(avg(logged.map(x => x.kcal))) : null,
      proteinDaysHit: logged.filter(x => x.proteinHit).length,
      kcalDaysInRange: logged.filter(x => x.kcalStatus === 'in-range').length,
      proteinTarget: st.proteinTargetG, kcalMin: st.kcalTargetMin, kcalMax: st.kcalTargetMax
    };
  }

  // Most recent distinct foods (by description + macros), newest first.
  function recentFoods(data, limit) {
    limit = limit || 8;
    const seen = new Set(), out = [];
    const food = (data.food || []).slice().reverse(); // stable: later-logged first within a date
    food.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    for (const f of food) {
      const desc = String(f.description || '').trim();
      if (!desc) continue;
      const key = desc.toLowerCase().replace(/\s+/g, ' ') + '|' + (Number(f.proteinG) || 0) + '|' + (Number(f.kcal) || 0);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ description: desc, proteinG: Number(f.proteinG) || 0, kcal: Number(f.kcal) || 0, meal: f.meal || '', date: f.date });
      if (out.length >= limit) break;
    }
    return out;
  }

  // Latest workout on an earlier date with the same plan day that has exercises (structured or parsed from notes).
  function previousSession(data, day, beforeDate, exclude) {
    const ws = (data.workouts || []).filter(w => w !== exclude && w.day === day && (!beforeDate || w.date < beforeDate));
    for (let i = ws.length - 1; i >= 0; i--) {
      const ex = workoutExercises(ws[i]);
      if (ex.length) return { date: ws[i].date, day: ws[i].day, exercises: ex };
    }
    return null;
  }

  // Plain-text weekly report for sharing / copying.
  function weeklyReportText(rawData, anyDateInWeek) {
    const data = normalize(rawData);
    const r = weeklyReport(data, anyDateInWeek);
    const st = data.settings;
    const lines = [];
    lines.push('💪 Weekly report: ' + shortDate(r.weekStart) + ' → ' + shortDate(r.weekEnd) + ', ' + r.weekEnd.slice(0, 4));
    lines.push('');
    lines.push('🏋️ Sessions: ' + r.sessions + '/' + r.planned + (r.totalMin ? ' · ' + r.totalMin + ' min' : '') + (r.avgRpe ? ' · avg RPE ' + r.avgRpe : ''));
    if (r.daysDone.length) lines.push('   Done: ' + r.daysDone.join(', '));
    const wk = data.workouts.filter(w => inRange(w.date, r.weekStart, r.weekEnd));
    wk.forEach(w => {
      const exs = workoutExercises(w).map(e => e.name + ' ' + (e.sets || []).map(s => setValue(s) + (typeof s.seconds === 'number' && s.reps == null ? 's' : '') + (s.weight_kg != null ? ' (+' + s.weight_kg + ' kg)' : '')).join('/')).join('; ');
      lines.push('   • ' + shortDate(w.date) + ' ' + (w.day || '') + (exs ? ': ' + exs : ''));
    });
    const rest = restDayDates(data).filter(d => inRange(d, r.weekStart, r.weekEnd));
    lines.push('💤 Rest days marked: ' + rest.length + (rest.length ? ' (' + rest.map(shortDate).join(', ') + ')' : ''));
    lines.push('');
    const n = r.nutrition;
    if (n.daysLogged) {
      lines.push('🍗 Nutrition (' + n.daysLogged + '/7 days logged)');
      lines.push('   Avg protein: ' + n.avgProteinG + ' g (target ' + st.proteinTargetG + ' g, hit ' + n.proteinDaysHit + '/' + n.daysLogged + ' days)');
      lines.push('   Avg calories: ' + n.avgKcal + ' kcal (target ' + st.kcalTargetMin + '–' + st.kcalTargetMax + ')');
    } else lines.push('🍗 Nutrition: no food logged');
    const wc = r.weight.change;
    if (r.weight.end) lines.push('⚖️ Weight: ' + r.weight.end.kg + ' kg' + (wc !== null ? ' (' + (wc > 0 ? '+' : '') + wc + ' kg vs before this week)' : ''));
    if (r.highlights.length) { lines.push(''); lines.push('🏆 Highlights'); r.highlights.forEach(x => lines.push('   • ' + x)); }
    if (r.suggestions.length) { lines.push(''); lines.push('🎯 Suggestions'); r.suggestions.forEach(x => lines.push('   • ' + x)); }
    return lines.join('\n');
  }


  // ---------- Sync operations (offline queue) ----------
  // An op is plain JSON: { id, message, changes: [...] } so it can be stored locally and replayed later.
  // change types:
  //   { type:'append',  coll, entry }                 add entry
  //   { type:'remove',  coll, entry }                 remove ONE entry equal to `entry` (user-initiated edit/delete/undo)
  //   { type:'replace', coll, original, entry }       user-initiated edit: swap original for entry
  //   { type:'settings', patch }                      shallow-merge into settings
  const SYNC_COLLS = ['workouts', 'food', 'weight', 'activities', 'restDays'];
  function newOpId() {
    try { if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID(); } catch (e) { /* */ }
    return 'op-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
  function cloneJson(x) { return JSON.parse(JSON.stringify(x)); }
  function makeOp(changes, message) {
    return { id: newOpId(), message: message || 'Update data.json', changes: changes || [], createdAt: new Date().toISOString() };
  }
  function isSynced(data, opId) {
    return !!(data && Array.isArray(data.syncLog) && data.syncLog.indexOf(opId) >= 0);
  }
  function findEqualIndex(arr, entry) {
    const k = JSON.stringify(entry);
    return arr.findIndex(x => JSON.stringify(x) === k);
  }
  // Apply one op to data (mutates and returns data). If the op id is already in data.syncLog it is skipped,
  // which makes replaying safe (no duplicates) even if a previous save succeeded but its response was lost.
  function applyOp(data, op) {
    if (!op || isSynced(data, op.id)) return data;
    (op.changes || []).forEach(c => {
      if (c.type === 'settings') { data.settings = Object.assign({}, data.settings || {}, c.patch || {}); return; }
      if (SYNC_COLLS.indexOf(c.coll) < 0) return;
      if (!Array.isArray(data[c.coll])) data[c.coll] = [];
      const arr = data[c.coll];
      if (c.type === 'append') {
        arr.push(cloneJson(c.entry));
      } else if (c.type === 'remove') {
        const i = findEqualIndex(arr, c.entry);
        if (i >= 0) arr.splice(i, 1);
      } else if (c.type === 'replace') {
        const i = findEqualIndex(arr, c.original);
        if (i >= 0) arr.splice(i, 1, cloneJson(c.entry));
        else arr.push(cloneJson(c.entry)); // original was changed elsewhere: keep both rather than lose the edit
      }
    });
    if (op.id) {
      if (!Array.isArray(data.syncLog)) data.syncLog = [];
      data.syncLog.push(op.id);
    }
    return sortData(data);
  }
  function applyOps(data, ops) {
    (ops || []).forEach(op => applyOp(data, op));
    return data;
  }
  // Drop pending ops that the server copy already contains.
  function prunePending(data, pending) {
    return (pending || []).filter(op => !isSynced(data, op.id));
  }
  function isNetworkError(e) {
    if (!e) return false;
    if (e.status) return e.status >= 500 || e.status === 429;
    return true; // fetch TypeError (offline, DNS, CORS-blocked network failure)
  }

  // Turn a user action expressed as a function into a replayable op by diffing before/after snapshots.
  // Removed + added pairs in the same collection become a 'replace' (edit).
  function diffToChanges(before, after) {
    const changes = [];
    SYNC_COLLS.forEach(coll => {
      const b = Array.isArray(before[coll]) ? before[coll] : [];
      const a = Array.isArray(after[coll]) ? after[coll] : [];
      const count = arr => { const m = new Map(); arr.forEach(x => { const k = JSON.stringify(x); m.set(k, (m.get(k) || { n: 0, v: x })); m.get(k).n++; }); return m; };
      const bc = count(b), ac = count(a);
      const removed = [], added = [];
      new Set([].concat(Array.from(bc.keys()), Array.from(ac.keys()))).forEach(k => {
        const bn = bc.has(k) ? bc.get(k).n : 0, an = ac.has(k) ? ac.get(k).n : 0;
        const v = bc.has(k) ? bc.get(k).v : ac.get(k).v;
        for (let i = 0; i < bn - an; i++) removed.push(v);
        for (let i = 0; i < an - bn; i++) added.push(v);
      });
      const pairs = Math.min(removed.length, added.length);
      for (let i = 0; i < pairs; i++) changes.push({ type: 'replace', coll, original: removed[i], entry: added[i] });
      for (let i = pairs; i < removed.length; i++) changes.push({ type: 'remove', coll, entry: removed[i] });
      for (let i = pairs; i < added.length; i++) changes.push({ type: 'append', coll, entry: added[i] });
    });
    const bs = JSON.stringify(before.settings || {}), as = JSON.stringify(after.settings || {});
    if (bs !== as) {
      const patch = {};
      Object.keys(after.settings || {}).forEach(k => { if (JSON.stringify(after.settings[k]) !== JSON.stringify((before.settings || {})[k])) patch[k] = after.settings[k]; });
      changes.push({ type: 'settings', patch });
    }
    return changes;
  }


  // ---------- Explicit rest days ----------
  function restDayDates(data) {
    return (data.restDays || []).map(r => (typeof r === 'string' ? r : r && r.date)).filter(isDate);
  }
  function isRestDay(data, date) {
    return restDayDates(data).indexOf(date) >= 0;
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
    PLAN, DAYS, PLANNED_PER_WEEK, FOOD_PRESETS, MEALS, DEFAULT_SETTINGS, DEFAULT_FAVOURITES, ACTIVITY_METS, FEATURED_PROGRESS,
    applyPreset, applyFavourite, findFavourite, todayLocal, addDays, weekStart, isDate, round1,
    emptyData, normalize, validate, sortData, sameEntry,
    dayTotals, weightSeries, weightSeriesBySource, weightSource, workoutsPerWeek, exerciseNames, exerciseProgress, featuredProgress, setValue, setUnit,
    weekStreak, logStreak, proteinStreak, weeklyReport, volumeByExercise,
    parseWorkoutNotes, unparsedWorkouts, workoutExercises, canonicalExercise, structuredSets,
    estimateActivityKcal, dayActivityBurn, nutritionRings, restTracker, isTrainingDay, latestWeightKg, activityMet,
    b64encode, b64decode, GitHubStore,
    shortDate, baseExerciseName, splitLoad, workoutExerciseRows, exerciseBaseNames, exerciseTrend, personalBests,
    nutritionTrend, recentFoods, previousSession,
    newOpId, makeOp, applyOp, applyOps, prunePending, isSynced, isNetworkError, cloneJson,
    restDayDates, isRestDay, weeklyReportText, diffToChanges, SYNC_COLLS
  };
  if (typeof module === 'object' && module.exports) module.exports = L; else root.FitLogic = L;
})(typeof window !== 'undefined' ? window : globalThis);
