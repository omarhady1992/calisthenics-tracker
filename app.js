/* UI for the calisthenics tracker. Data logic lives in logic.js (window.FitLogic). */
(function () {
  'use strict';
  const L = window.FitLogic;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CFG_KEY = 'fitTracker.cfg', CACHE_KEY = 'fitTracker.cache';

  let cfg = null, store = null, data = L.emptyData();
  const editing = { workout: null, food: null, weight: null, activity: null };
  const charts = {};

  // ---------- status / messages ----------
  function status(text, cls) { const s = $('status'); s.textContent = text || ''; s.className = 'status ' + (cls || ''); }
  function msg(id, text, cls) { const m = $(id); m.textContent = text || ''; m.className = 'msg ' + (cls || ''); if (cls === 'ok') setTimeout(() => { if (m.textContent === text) m.textContent = ''; }, 3500); }
  function errText(e) {
    if (e.status === 401) return 'Token rejected (401). Check it hasn\'t expired.';
    if (e.status === 403) return 'Forbidden (403). The token needs Contents: Read and write on this repo.';
    if (e.status === 404) return 'Repo or file not found (404). Check owner/repo and that the token has access to it.';
    return e.message || String(e);
  }

  // ---------- persistence (with offline queue) ----------
  const PENDING_KEY = 'fitTracker.pending';
  let baseData = L.emptyData();   // last copy confirmed on GitHub
  let pending = [];               // ops not yet confirmed on GitHub
  let syncing = false;
  function loadPending() { try { const p = JSON.parse(localStorage.getItem(PENDING_KEY)); return Array.isArray(p) ? p : []; } catch (e) { return []; } }
  function savePending() { try { localStorage.setItem(PENDING_KEY, JSON.stringify(pending)); } catch (e) { /* storage full */ } }
  function cacheBase() { try { localStorage.setItem(CACHE_KEY, JSON.stringify(baseData)); } catch (e) { /* */ } }
  // Displayed data = server copy + pending ops (ops already on the server are skipped via syncLog).
  function rebuildData() {
    pending = L.prunePending(baseData, pending);
    savePending();
    data = L.applyOps(L.cloneJson(baseData), pending);
  }
  function updatePendingBar() {
    const bar = $('pendingBar'); if (!bar) return;
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (!pending.length) { bar.hidden = true; document.body.classList.remove('has-pending'); return; }
    bar.hidden = false; document.body.classList.add('has-pending');
    bar.innerHTML = '<span>⏳ ' + pending.length + ' change' + (pending.length === 1 ? '' : 's') + ' saved on this device, waiting to sync' + (offline ? ' (offline)' : '') + '</span>' +
      '<button type="button" id="pendingSyncBtn">Sync now</button>';
    const b = $('pendingSyncBtn'); if (b) b.onclick = () => syncPending(true);
  }
  // Apply an op: locally right away, then try to push the queue to GitHub.
  async function commitOp(op, msgId, okText) {
    pending.push(op);
    savePending();
    rebuildData();
    renderAll();
    updatePendingBar();
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      status('Saved offline', '');
      if (msgId) msg(msgId, 'Saved on this device. It will sync when you are back online.', 'ok');
      return { ok: true, synced: false, op };
    }
    status('Saving…');
    const r = await syncPending(false);
    if (r.synced) {
      status('Saved ✓', 'ok');
      if (msgId) msg(msgId, okText || 'Saved ✓', 'ok');
    } else if (r.network) {
      status('Saved offline', '');
      if (msgId) msg(msgId, 'Saved on this device. It will sync when you are back online.', 'ok');
    } else {
      status('Saved on device, sync failed', 'err');
      if (msgId) msg(msgId, 'Saved on this device, but sync failed: ' + r.error, 'err');
    }
    return { ok: true, synced: r.synced, op };
  }
  // Backwards-compatible wrapper: existing forms pass a function that edits a draft.
  async function mutate(fn, message, msgId, okText) {
    const draft = L.cloneJson(data);
    let res;
    try { res = fn(draft); } catch (e) { if (msgId) msg(msgId, e.message || String(e), 'err'); else alert(e.message || String(e)); return false; }
    const after = res || draft;
    const changes = L.diffToChanges(data, after);
    if (!changes.length) { if (msgId) msg(msgId, 'Nothing changed.', ''); return true; }
    const r = await commitOp(L.makeOp(changes, message), msgId, okText);
    return r.ok;
  }
  // Push pending ops one by one. Each op is written together with its id in data.syncLog, so if the
  // response is lost and we retry, the reload shows the id and the op is not applied twice.
  async function syncPending(manual) {
    if (syncing) return { synced: false, busy: true };
    if (!pending.length) { updatePendingBar(); return { synced: true }; }
    syncing = true;
    try {
      while (pending.length) {
        const op = pending[0];
        let done = false;
        for (let attempt = 0; attempt < 4 && !done; attempt++) {
          const r = await store.load();
          baseData = r.data; cacheBase();
          if (L.isSynced(baseData, op.id)) { pending.shift(); savePending(); done = true; break; }
          const next = L.applyOp(L.cloneJson(baseData), op);
          try {
            await store.save(next, op.message, r.sha);
            baseData = next; cacheBase();
            pending.shift(); savePending();
            done = true;
          } catch (e) {
            if ((e.status === 409 || e.status === 422) && attempt < 3) { await new Promise(res => setTimeout(res, 300 * (attempt + 1))); continue; }
            throw e;
          }
        }
      }
      rebuildData(); renderAll(); updatePendingBar();
      if (manual) status('Synced ✓', 'ok');
      return { synced: true };
    } catch (e) {
      rebuildData(); renderAll(); updatePendingBar();
      return { synced: false, network: L.isNetworkError(e), error: errText(e) };
    } finally { syncing = false; }
  }
  async function reload() {
    if (syncing) return false;
    status('Loading…');
    try {
      const r = await store.load();
      baseData = L.sortData(r.data); cacheBase();
      rebuildData();
      if (pending.length) {
        const s = await syncPending(false);
        if (!s.synced) { status(pending.length + ' change' + (pending.length === 1 ? '' : 's') + ' waiting to sync', ''); renderAll(); return true; }
      }
      status(r.missing ? 'data.json not found; it will be created on first save' : 'Synced ✓', r.missing ? '' : 'ok');
      renderAll();
      updatePendingBar();
      return true;
    } catch (e) {
      // Offline: keep showing the cached copy plus pending changes.
      rebuildData(); renderAll(); updatePendingBar();
      status(L.isNetworkError(e) ? (pending.length ? 'Offline · ' + pending.length + ' waiting to sync' : 'Offline · showing saved copy') : errText(e), L.isNetworkError(e) ? '' : 'err');
      return false;
    }
  }

  function removeEntry(arr, original) {
    const i = arr.findIndex(x => L.sameEntry(x, original));
    if (i < 0) throw new Error('That entry changed on another device. Reload and try again.');
    arr.splice(i, 1);
    return i;
  }

  // ---------- setup ----------
  function loadCfg() { try { return JSON.parse(localStorage.getItem(CFG_KEY)); } catch (e) { return null; } }
  function startApp() {
    store = new L.GitHubStore(cfg);
    $('setup').hidden = true; $('app').hidden = false; $('tabs').hidden = false;
    $('connInfo').textContent = 'Connected to ' + cfg.owner + '/' + cfg.repo + '/' + cfg.path + '. Token stored only in this browser.';
    try { const c = JSON.parse(localStorage.getItem(CACHE_KEY)); if (c) baseData = L.normalize(c); } catch (e) { /* ignore */ }
    pending = loadPending();
    rebuildData();
    updatePendingBar();
    renderAll();
    reload();
  }
  $('setupForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const c = { token: $('tokToken').value.trim(), owner: $('tokOwner').value.trim(), repo: $('tokRepo').value.trim(), path: $('tokPath').value.trim() || 'data.json' };
    msg('setupMsg', 'Checking…');
    try {
      const s = new L.GitHubStore(c);
      try { await s._req('GET', 'https://api.github.com/repos/' + encodeURIComponent(c.owner) + '/' + encodeURIComponent(c.repo)); }
      catch (e2) { if (e2.status === 404) { msg('setupMsg', 'This token can\'t see ' + c.owner + '/' + c.repo + '. Edit the token on GitHub: Repository access must be "Only select repositories" with fitness-data picked, and Contents set to Read and write.', 'err'); return; } throw e2; }
      await s.load();
      cfg = c; localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
      msg('setupMsg', 'Connected ✓', 'ok');
      startApp();
    } catch (e) { msg('setupMsg', errText(e), 'err'); }
  });
  $('logoutBtn').addEventListener('click', () => {
    if (pending.length && !confirm(pending.length + ' change' + (pending.length === 1 ? ' has' : 's have') + ' not synced to GitHub yet. If you forget the token now, ' + (pending.length === 1 ? 'it' : 'they') + ' will stay on this device and sync after you reconnect. Continue?')) return;
    if (!confirm('Remove the token and cached data from this browser?')) return;
    localStorage.removeItem(CFG_KEY); localStorage.removeItem(CACHE_KEY); location.reload();
  });
  $('reloadBtn').addEventListener('click', reload);

  // ---------- tabs ----------
  function show(v) {
    document.querySelectorAll('.view').forEach(s => { if (s.id !== 'setup') s.hidden = s.id !== 'v-' + v; });
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    window.scrollTo(0, 0);
    if (location.hash !== '#' + v) history.replaceState(null, '', '#' + v);
    if (v === 'dash') renderDash();
  }
  $('tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) show(b.dataset.v); });

  function prefillTimedSet(name, seconds) {
    const wrap = $('wExercises');
    if (!wrap || !name || !seconds) return { ok: false, reason: 'no-form' };
    const match = window.TimerEngine && window.TimerEngine.namesMatch
      ? (a, b) => window.TimerEngine.namesMatch(a, b)
      : (a, b) => (a || '').toLowerCase() === (b || '').toLowerCase();
    const blocks = [...wrap.querySelectorAll('.ex')];
    const block = blocks.find(div => match((div.querySelector('.ex-name') || {}).value, name));
    if (!block) return { ok: false, reason: 'no-match', name };
    const type = block.querySelector('.ex-type');
    if (type && type.value !== 'seconds') type.value = 'seconds';
    let inputs = [...block.querySelectorAll('.set .set-val')];
    let input = inputs.find(i => i.value === '');
    if (!input) {
      const add = block.querySelector('.add-set');
      if (add) {
        add.click();
        inputs = [...block.querySelectorAll('.set .set-val')];
        input = inputs[inputs.length - 1];
      }
    }
    if (!input || input.value !== '') return { ok: false, reason: 'no-slot', name };
    input.value = String(seconds);
    const setNo = inputs.indexOf(input) + 1;
    return { ok: true, name: (block.querySelector('.ex-name') || {}).value || name, seconds, set: setNo };
  }
  document.addEventListener('tracker:prefill-set', e => {
    const d = e.detail || {};
    const result = prefillTimedSet(d.name, d.seconds);
    try { document.dispatchEvent(new CustomEvent('tracker:prefill-result', { detail: result })); } catch (err) { /* */ }
  });
  if ($('goMidday')) $('goMidday').addEventListener('click', () => {
    show('workout');
    if ($('timersCard') && $('timersCard').tagName === 'DETAILS') $('timersCard').open = true;
    if (window.Timers && window.Timers.setMode) window.Timers.setMode('midday');
    else if (window._timers && window._timers.setMode) window._timers.setMode('midday');
  });

  // ---------- workout form ----------
  const daySel = $('wDay');
  L.DAYS.forEach(d => daySel.add(new Option(d === 'Day 4 EMOM' ? 'Day 4 EMOM (20 min)' : d, d)));

  function lastSetsFor(name) {
    for (let i = data.workouts.length - 1; i >= 0; i--) {
      const e = (data.workouts[i].exercises || []).find(x => x.name === name);
      if (e) return e.sets || [];
    }
    return [];
  }
  function exBlock(ex) {
    // ex: {name, type, sets:[{reps,seconds}], plan}
    const div = document.createElement('div'); div.className = 'ex';
    const p = ex.plan;
    div.innerHTML =
      '<div class="ex-head"><textarea class="ex-name" rows="1" placeholder="Exercise name">' + esc(ex.name) + '</textarea>' +
      '<select class="ex-type"><option value="reps">reps</option><option value="seconds">sec</option></select>' +
      '<button type="button" class="x" title="Remove exercise">✕</button></div>' +
      (p ? '<div class="ex-meta">Target: ' + p.sets + ' × ' + (p.target != null ? (p.low ? p.low + '–' : '') + p.target + (p.type === 'seconds' ? 's' : '') : (p.note || 'max')) + (p.perSide ? ' per side' : '') + (p.note && p.target != null ? ' · ' + esc(p.note) : '') + '</div>' : '') +
      '<div class="sets"></div><div class="ex-btns"><button type="button" class="ghost add-set">+ set</button><button type="button" class="ghost rm-set">− set</button></div>';
    div.querySelector('.ex-type').value = ex.type;
    const nameEl = div.querySelector('.ex-name');
    const fitName = () => { nameEl.style.height = 'auto'; nameEl.style.height = (nameEl.scrollHeight + 2) + 'px'; };
    nameEl.addEventListener('input', fitName);
    requestAnimationFrame(fitName);
    if (window.ResizeObserver) { let w = -1; new ResizeObserver(() => { if (nameEl.clientWidth !== w) { w = nameEl.clientWidth; fitName(); } }).observe(nameEl); }
    const setsEl = div.querySelector('.sets');
    const last = lastSetsFor(ex.name);
    const addSet = (val, idx) => {
      const s = document.createElement('div'); s.className = 'set';
      const lastV = last[idx] ? L.setValue(last[idx]) : null;
      const ph = p && p.target != null ? p.target : (lastV != null ? lastV : '');
      const v = (val && typeof val === 'object') ? L.setValue(val) : val;
      const kg = (val && typeof val === 'object' && val.weight_kg != null && isFinite(Number(val.weight_kg))) ? Number(val.weight_kg) : null;
      const lastKg = last[idx] && last[idx].weight_kg != null ? Number(last[idx].weight_kg) : null;
      s.innerHTML = '<input class="set-val" type="number" min="0" inputmode="numeric" placeholder="' + esc(ph) + '" value="' + (v != null ? esc(v) : '') + '">' +
        '<input class="set-kg" type="number" min="0" step="0.5" inputmode="decimal" placeholder="' + (lastKg != null ? '+' + esc(lastKg) : '+kg') + '" title="Added weight (kg), optional" aria-label="Added weight kg" value="' + (kg != null ? esc(kg) : '') + '"><small>' + (ex.plan && ex.plan.emom ? 'R' : 'S') + (idx + 1) + (lastV != null ? ' · last ' + lastV : '') + '</small>';
      setsEl.appendChild(s);
    };
    ex.sets.forEach((s, i) => addSet(s, i));
    div.querySelector('.add-set').onclick = () => addSet(null, setsEl.children.length);
    div.querySelector('.rm-set').onclick = () => { if (setsEl.lastChild) setsEl.removeChild(setsEl.lastChild); };
    div.querySelector('.x').onclick = () => div.remove();
    return div;
  }
  function prefill(day) {
    const plan = L.PLAN[day];
    const wrap = $('wExercises'); wrap.innerHTML = '';
    plan.exercises.forEach(e => wrap.appendChild(exBlock({ name: e.name, type: e.type, sets: new Array(e.sets).fill(null), plan: Object.assign({ emom: !!plan.emom }, e) })));
    $('wDur').value = plan.durationMin;
    $('wPlanNote').textContent = plan.emom ? 'Every minute on the minute, 5 rounds: one exercise per minute, rest the remainder. Log reps per round.' :
      day === 'Other' ? 'Add any exercises you did.' : 'Rest 60–90 s between sets. Leave a set blank to skip it. Per-side exercises: log reps per side.';
  }
  daySel.addEventListener('change', () => prefill(daySel.value));
  $('wAddEx').addEventListener('click', () => $('wExercises').appendChild(exBlock({ name: '', type: 'reps', sets: [null, null, null] })));
  function collectWorkout() {
    const exercises = [];
    $('wExercises').querySelectorAll('.ex').forEach(div => {
      const name = div.querySelector('.ex-name').value.trim();
      const type = div.querySelector('.ex-type').value;
      const sets = [];
      div.querySelectorAll('.set').forEach(sd => {
        const i = sd.querySelector('.set-val'), k = sd.querySelector('.set-kg');
        if (!i || i.value === '') return;
        const v = Number(i.value); if (!isFinite(v) || v < 0) return;
        const row = type === 'seconds' ? { reps: null, seconds: v } : { reps: v, seconds: null };
        if (k && k.value !== '') { const kv = Number(k.value); if (isFinite(kv) && kv > 0) row.weight_kg = kv; }
        sets.push(row);
      });
      if (name && sets.length) exercises.push({ name, sets });
    });
    const rpe = Number($('wRpe').value);
    const sets = exercises.map(e => {
      const row = { exercise: e.name };
      const unit = L.setUnit(e.sets);
      const vals = (e.sets || []).map(L.setValue);
      if (unit === 's') row.seconds = vals; else row.reps = vals;
      row.sets = vals.length;
      return row;
    });
    return {
      date: $('wDate').value, day: daySel.value, exercises, sets,
      durationMin: Number($('wDur').value) || 0,
      rpe: rpe >= 1 && rpe <= 10 ? rpe : null,
      notes: $('wNotes').value.trim()
    };
  }
  function resetWorkout() {
    editing.workout = null; $('wTitle').textContent = 'Log workout'; $('wCancel').hidden = true;
    $('wDate').value = L.todayLocal(); daySel.value = suggestDay(); prefill(daySel.value);
    $('wRpe').value = ''; $('wNotes').value = '';
    updateRepeatRow();
  }
  $('wCancel').addEventListener('click', resetWorkout);
  $('wForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const w = collectWorkout();
    if (!w.exercises.length) { msg('wMsg', 'Enter at least one set.', 'err'); return; }
    const orig = editing.workout;
    const ok = await mutate(d => { if (orig) removeEntry(d.workouts, orig); d.workouts.push(w); },
      (orig ? 'Edit' : 'Log') + ' workout ' + w.date + ' ' + w.day, 'wMsg', 'Workout saved ✓ Nice work!');
    if (ok) resetWorkout();
  });
  function editWorkout(w) {
    editing.workout = w; show('workout');
    $('wTitle').textContent = 'Edit workout'; $('wCancel').hidden = false;
    $('wDate').value = w.date; daySel.value = L.PLAN[w.day] ? w.day : 'Other';
    const wrap = $('wExercises'); wrap.innerHTML = '';
    const planDay = L.PLAN[daySel.value];
    (w.exercises || []).forEach(e => {
      const pe = planDay.exercises.find(x => x.name === e.name);
      wrap.appendChild(exBlock({ name: e.name, type: L.setUnit(e.sets) === 's' ? 'seconds' : 'reps', sets: (e.sets || []).slice(), plan: pe ? Object.assign({ emom: !!planDay.emom }, pe) : null }));
    });
    $('wDur').value = w.durationMin || ''; $('wRpe').value = w.rpe || ''; $('wNotes').value = w.notes || '';
    updateRepeatRow();
  }
  function suggestDay() {
    const ws = L.weekStart(L.todayLocal());
    const done = new Set(data.workouts.filter(w => w.date >= ws).map(w => w.day));
    return ['Day 1 Pull', 'Day 2 Push', 'Day 3 Legs', 'Day 4 EMOM', 'Day 5 Skills'].find(d => !done.has(d)) || 'Day 1 Pull';
  }

  // ---------- repeat last session of the same plan day ----------
  function updateRepeatRow() {
    const row = $('wRepeatRow'); if (!row) return;
    const day = daySel.value;
    const prev = editing.workout ? null : L.previousSession(data, day, $('wDate').value || L.todayLocal());
    row.hidden = !prev;
    if (prev) {
      $('wRepeatDay').textContent = day + ' (' + L.shortDate(prev.date) + ')';
      $('wRepeatNote').textContent = 'Loads the exercises and sets you logged last time, so you only change what improved.';
    }
  }
  function repeatLastSession() {
    const day = daySel.value;
    const prev = L.previousSession(data, day, $('wDate').value || L.todayLocal(), editing.workout);
    if (!prev) { msg('wMsg', 'No earlier ' + day + ' session found.', 'err'); return; }
    const filled = [...$('wExercises').querySelectorAll('.set .set-val')].some(i => i.value !== '');
    if (filled && !confirm('Replace the exercises and sets currently on the form with your ' + L.shortDate(prev.date) + ' session?')) return;
    const wrap = $('wExercises'); wrap.innerHTML = '';
    const planDay = L.PLAN[day] || { exercises: [] };
    prev.exercises.forEach(e => {
      const pe = planDay.exercises.find(x => x.name === e.name);
      const sets = (e.sets || []).slice();
      wrap.appendChild(exBlock({ name: e.name, type: L.setUnit(e.sets) === 's' ? 'seconds' : 'reps', sets: sets.length ? sets : [null], plan: pe ? Object.assign({ emom: !!planDay.emom }, pe) : null }));
    });
    msg('wMsg', 'Loaded ' + day + ' from ' + L.shortDate(prev.date) + '. Adjust any set, then save.', 'ok');
  }
  $('wRepeat').addEventListener('click', repeatLastSession);
  daySel.addEventListener('change', updateRepeatRow);
  $('wDate').addEventListener('change', updateRepeatRow);

  // ---------- food form ----------
  L.MEALS.forEach(m => $('fMeal').add(new Option(m, m)));
  function renderFavourites() {
    const box = $('fFavourites'); if (!box) return;
    box.innerHTML = '';
    const list = (data.settings && data.settings.favourites && data.settings.favourites.length)
      ? data.settings.favourites : L.DEFAULT_FAVOURITES;
    list.forEach(p => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'chip fav';
      const est = p.estimate ? ' (est.)' : '';
      b.textContent = p.label + ' · ' + p.proteinG + 'g' + est;
      b.title = p.proteinG + ' g protein, ' + p.kcal + ' kcal' + (p.estimate ? ' — estimate' : '');
      b.onclick = () => {
        const r = L.applyFavourite(p, $('fMult').value);
        if (foodTapMode === 'log' && !editing.food) {
          const meal = L.MEALS.find(x => x.toLowerCase() === String(r.meal || '').toLowerCase()) || $('fMeal').value || defaultMeal();
          quickLogFood({ description: r.description, proteinG: r.proteinG, kcal: r.kcal, meal });
          return;
        }
        $('fDesc').value = r.description; $('fProt').value = r.proteinG; $('fKcal').value = r.kcal;
        if (r.meal && !editing.food) $('fMeal').value = r.meal;
      };
      box.appendChild(b);
    });
  }
  renderFavourites();
  L.FOOD_PRESETS.forEach(p => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip';
    b.textContent = p.label + ' · ' + p.proteinG + 'g'; b.title = p.proteinG + ' g protein, ' + p.kcal + ' kcal';
    b.onclick = () => {
      const r = L.applyPreset(p, $('fMult').value);
      if (foodTapMode === 'log' && !editing.food) { quickLogFood({ description: r.description, proteinG: r.proteinG, kcal: r.kcal, meal: $('fMeal').value || defaultMeal() }); return; }
      $('fDesc').value = r.description; $('fProt').value = r.proteinG; $('fKcal').value = r.kcal;
    };
    $('fPresets').appendChild(b);
  });
  function defaultMeal() { const h = new Date().getHours(); return h < 11 ? 'Breakfast' : h < 16 ? 'Lunch' : h < 19 ? 'Snack' : 'Dinner'; }
  function resetFood(keepDate) {
    editing.food = null; $('fTitle').textContent = 'Log food'; $('fCancel').hidden = true;
    if (!keepDate) $('fDate').value = L.todayLocal();
    $('fMeal').value = defaultMeal(); $('fDesc').value = ''; $('fProt').value = ''; $('fKcal').value = ''; $('fMult').value = 1;
    renderFoodDay();
  }
  $('fCancel').addEventListener('click', () => resetFood());
  $('fDate').addEventListener('change', renderFoodDay);
  $('fForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = { date: $('fDate').value, meal: $('fMeal').value, description: $('fDesc').value.trim(), proteinG: L.round1(Number($('fProt').value) || 0), kcal: Math.round(Number($('fKcal').value) || 0) };
    const orig = editing.food;
    const ok = await mutate(d => { if (orig) removeEntry(d.food, orig); d.food.push(f); }, (orig ? 'Edit' : 'Log') + ' food ' + f.date + ' ' + f.meal, 'fMsg');
    if (ok) resetFood(true);
  });
  function editFood(f) {
    editing.food = f; show('food'); $('fTitle').textContent = 'Edit food'; $('fCancel').hidden = false;
    $('fDate').value = f.date; $('fMeal').value = f.meal; $('fDesc').value = f.description; $('fProt').value = f.proteinG; $('fKcal').value = f.kcal;
    renderFoodDay();
  }
  function renderFoodDay() {
    const d = $('fDate').value || L.todayLocal();
    const t = L.dayTotals(data, d), s = data.settings;
    $('fDayTitle').textContent = (d === L.todayLocal() ? 'Today' : d) + ': ' + t.proteinG + ' / ' + s.proteinTargetG + ' g protein · ' + t.kcal + ' kcal';
    $('fDayList').innerHTML = t.items.length ? '' : '<p class="muted">Nothing logged for this day yet.</p>';
    t.items.forEach(f => $('fDayList').appendChild(itemRow(f.meal + ': ' + f.description, f.proteinG + ' g protein · ' + f.kcal + ' kcal', () => editFood(f), () => del('food', f))));
  }

  // ---------- recent foods (one tap fills the food form) ----------
  function renderRecentFoods() {
    const box = $('fRecent'); if (!box) return;
    const list = L.recentFoods(data, 8);
    box.innerHTML = '';
    $('fRecentLbl').hidden = !list.length; box.hidden = !list.length;
    list.forEach(f => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'chip recent';
      const short = f.description.length > 34 ? f.description.slice(0, 32).trim() + '…' : f.description;
      b.textContent = short + ' · ' + f.proteinG + 'g / ' + f.kcal + ' kcal';
      b.title = f.description + ' — ' + f.proteinG + ' g protein, ' + f.kcal + ' kcal (logged ' + f.date + ')';
      b.onclick = () => {
        const m = Number($('fMult').value) || 1;
        if (foodTapMode === 'log' && !editing.food) {
          const meal = L.MEALS.find(x => x.toLowerCase() === String(f.meal || '').toLowerCase()) || $('fMeal').value || defaultMeal();
          quickLogFood({ description: m === 1 ? f.description : (m + ' × ' + f.description), proteinG: L.round1(f.proteinG * m), kcal: Math.round(f.kcal * m), meal });
          return;
        }
        $('fDesc').value = m === 1 ? f.description : (m + ' × ' + f.description);
        $('fProt').value = L.round1(f.proteinG * m);
        $('fKcal').value = Math.round(f.kcal * m);
        const meal = L.MEALS.find(x => x.toLowerCase() === String(f.meal || '').toLowerCase());
        if (meal && !editing.food) $('fMeal').value = meal;
      };
      box.appendChild(b);
    });
  }

  // ---------- one-tap food logging with undo ----------
  const TAP_KEY = 'fitTracker.foodTapMode';
  let foodTapMode = 'log';
  try { foodTapMode = localStorage.getItem(TAP_KEY) === 'fill' ? 'fill' : 'log'; } catch (e) { /* */ }
  function renderTapMode() {
    document.querySelectorAll('#fTapMode .chip').forEach(c => c.classList.toggle('on', c.dataset.mode === foodTapMode));
  }
  $('fTapMode').addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    foodTapMode = b.dataset.mode === 'fill' ? 'fill' : 'log';
    try { localStorage.setItem(TAP_KEY, foodTapMode); } catch (err) { /* */ }
    renderTapMode();
  });
  renderTapMode();

  let undoState = null, undoTimer = null;
  function showUndo(text, entry) {
    undoState = { entry };
    $('undoText').textContent = text;
    $('undoToast').hidden = false; document.body.classList.add('has-toast');
    clearTimeout(undoTimer);
    undoTimer = setTimeout(hideUndo, 10000);
  }
  function hideUndo() { $('undoToast').hidden = true; document.body.classList.remove('has-toast'); undoState = null; clearTimeout(undoTimer); }
  $('undoBtn').addEventListener('click', async () => {
    if (!undoState) return;
    const entry = undoState.entry;
    hideUndo();
    // Undo removes only the entry this one-tap just added (matched exactly, including its logId).
    await mutate(d => {
      const i = d.food.findIndex(x => x && entry.logId && x.logId === entry.logId);
      if (i < 0) throw new Error('That entry is no longer there.');
      d.food.splice(i, 1);
    }, 'Undo one-tap food ' + entry.date, 'fMsg', 'Undone ✓');
  });

  let lastQuickLog = 0;
  async function quickLogFood(item) {
    const now = Date.now();
    if (now - lastQuickLog < 1200) return; // ignore accidental double taps
    lastQuickLog = now;
    const entry = {
      date: $('fDate').value || L.todayLocal(),
      meal: item.meal || $('fMeal').value || defaultMeal(),
      description: item.description,
      proteinG: L.round1(Number(item.proteinG) || 0),
      kcal: Math.round(Number(item.kcal) || 0),
      logId: L.newOpId()
    };
    const r = await commitOp(L.makeOp([{ type: 'append', coll: 'food', entry }], 'Log food ' + entry.date + ' ' + entry.meal + ' (one tap)'), 'fMsg');
    if (r.ok) {
      const t = L.dayTotals(data, entry.date);
      showUndo('Logged ' + entry.description.slice(0, 40) + (entry.description.length > 40 ? '…' : '') + ' · ' + entry.proteinG + ' g / ' + entry.kcal + ' kcal' + (r.synced ? '' : ' (offline)'), entry);
    }
  }

  // ---------- weight form ----------
  function resetWeight() {
    editing.weight = null; $('kTitle').textContent = 'Log weight'; $('kCancel').hidden = true;
    $('kDate').value = L.todayLocal(); $('kKg').value = ''; $('kSource').value = 'home'; $('kNotes').value = '';
  }
  $('kCancel').addEventListener('click', resetWeight);
  $('kForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const k = { date: $('kDate').value, kg: L.round1(Number($('kKg').value)), source: $('kSource').value || 'home' };
    const notes = $('kNotes').value.trim(); if (notes) k.notes = notes;
    const orig = editing.weight;
    const ok = await mutate(d => {
      if (orig) removeEntry(d.weight, orig);
      d.weight = d.weight.filter(x => !(x.date === k.date && L.weightSource(x) === k.source));
      d.weight.push(k);
    }, 'Log weight ' + k.date + ' ' + k.kg + ' kg (' + k.source + ')', 'kMsg');
    if (ok) resetWeight();
  });
  function editWeight(k) {
    editing.weight = k; show('weight'); $('kTitle').textContent = 'Edit weight'; $('kCancel').hidden = false;
    $('kDate').value = k.date; $('kKg').value = k.kg; $('kSource').value = L.weightSource(k); $('kNotes').value = k.notes || '';
  }

  // ---------- activity form ----------
  function activityPreview() {
    const draft = { date: $('aDate').value || L.todayLocal(), type: $('aType').value || 'activity', minutes: Number($('aMin').value) || 0, intensity: $('aInt').value, est_kcal: $('aKcal').value === '' ? null : Number($('aKcal').value) };
    const kcal = L.estimateActivityKcal(draft, data);
    const kg = L.latestWeightKg(data, draft.date);
    const met = L.activityMet(draft.type, draft.intensity);
    const over = $('aKcal').value !== '';
    $('aEst').textContent = draft.minutes
      ? ((over ? 'Using override: ' : 'Estimate: ') + kcal + ' kcal' + (kg ? ' · ' + met + ' MET × ' + kg + ' kg × ' + (draft.minutes / 60).toFixed(2) + ' h' : ''))
      : 'Enter minutes to see an estimate (MET × latest weight).';
  }
  ['aType','aMin','aInt','aKcal','aDate'].forEach(id => { const el = $(id); if (el) el.addEventListener('input', activityPreview); if (el) el.addEventListener('change', activityPreview); });
  function resetActivity(keepDate) {
    editing.activity = null; $('aTitle').textContent = 'Log extra activity'; $('aCancel').hidden = true;
    if (!keepDate) $('aDate').value = L.todayLocal();
    $('aType').value = ''; $('aMin').value = ''; $('aInt').value = 'mod'; $('aKcal').value = '';
    activityPreview();
  }
  $('aCancel').addEventListener('click', () => resetActivity());
  $('aForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const a = { date: $('aDate').value, type: $('aType').value.trim(), minutes: Number($('aMin').value) || 0, intensity: $('aInt').value || 'mod' };
    if ($('aKcal').value !== '') a.est_kcal = Math.round(Number($('aKcal').value));
    const orig = editing.activity;
    const ok = await mutate(d => {
      if (!Array.isArray(d.activities)) d.activities = [];
      if (orig) removeEntry(d.activities, orig);
      d.activities.push(a);
    }, (orig ? 'Edit' : 'Log') + ' activity ' + a.date + ' ' + a.type, 'aMsg');
    if (ok) resetActivity(true);
  });
  function editActivity(a) {
    editing.activity = a; show('weight');
    $('aTitle').textContent = 'Edit activity'; $('aCancel').hidden = false;
    $('aDate').value = a.date; $('aType').value = a.type || ''; $('aMin').value = a.minutes || '';
    $('aInt').value = a.intensity || 'mod'; $('aKcal').value = a.est_kcal != null ? a.est_kcal : '';
    activityPreview();
  }

  // ---------- settings / import-export ----------
  $('sForm').addEventListener('submit', ev => {
    ev.preventDefault();
    const s = { proteinTargetG: Number($('sProt').value), kcalTargetMin: Number($('sKmin').value), kcalTargetMax: Number($('sKmax').value), heightCm: Number($('sHeight').value) }; // favourites and other settings keys are preserved via Object.assign
    mutate(d => { Object.assign(d.settings, s); }, 'Update settings', 'sMsg');
  });
  $('exportBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'fitness-data-' + L.todayLocal() + '.json';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  $('importFile').addEventListener('change', async ev => {
    const file = ev.target.files[0]; ev.target.value = ''; if (!file) return;
    let incoming;
    try { incoming = JSON.parse(await file.text()); } catch (e) { msg('ioMsg', 'Not valid JSON.', 'err'); return; }
    const errs = L.validate(incoming);
    if (errs.length) { msg('ioMsg', 'Invalid file: ' + errs.slice(0, 3).join('; '), 'err'); return; }
    const n = L.normalize(incoming);
    if (!confirm('Replace ALL data with this file? (' + n.workouts.length + ' workouts, ' + n.food.length + ' food, ' + n.weight.length + ' weigh-ins)')) return;
    mutate(() => n, 'Import data.json', 'ioMsg', 'Imported ✓');
  });

  // ---------- history ----------
  let hFilter = 'all';
  $('hFilter').addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    hFilter = b.dataset.k; document.querySelectorAll('#hFilter .chip').forEach(c => c.classList.toggle('on', c === b)); renderHistory();
  });
  function itemRow(title, sub, onEdit, onDel) {
    const d = document.createElement('div'); d.className = 'item';
    d.innerHTML = '<div><div class="t">' + esc(title) + '</div><div class="s">' + esc(sub) + '</div></div><div class="acts"><button type="button" title="Edit">✏️</button><button type="button" title="Delete">🗑</button></div>';
    const [e, x] = d.querySelectorAll('button');
    if (onEdit) e.onclick = onEdit; else e.remove();
    if (onDel) x.onclick = onDel; else x.remove();
    return d;
  }
  function del(kind, entry) {
    if (!confirm('Delete this ' + (kind === 'workouts' ? 'workout' : kind === 'food' ? 'food entry' : kind === 'activities' ? 'activity' : 'weigh-in') + ' (' + entry.date + ')?')) return;
    mutate(d => { removeEntry(d[kind], entry); }, 'Delete ' + kind + ' entry ' + entry.date);
  }
  // ---------- history (grouped by day, searchable, paged) ----------
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  let hDaysShown = 14;
  const mealLabel = m => { const x = L.MEALS.find(y => y.toLowerCase() === String(m || '').trim().toLowerCase()); return x || m || ''; };
  function dayHeading(date) {
    const dow = DOW[new Date(date + 'T00:00:00Z').getUTCDay()];
    return (date === L.todayLocal() ? 'Today · ' : '') + dow + ' ' + L.shortDate(date);
  }
  function setsText(sets) {
    return (sets || []).map(s => L.setValue(s) + (typeof s.seconds === 'number' && s.reps == null ? 's' : '') + (s && s.weight_kg != null ? ' (+' + s.weight_kg + 'kg)' : '')).join('/');
  }
  function workoutRow(w) {
    const d = document.createElement('div'); d.className = 'item';
    const exs = (w.exercises || []).length ? w.exercises : L.workoutExercises(w);
    const fromNotes = !(w.exercises || []).length && exs.length;
    const exLine = exs.map(e => e.name + ' ' + setsText(e.sets)).join(' · ');
    const meta = (w.durationMin ? w.durationMin + ' min' : '') + (w.rpe ? (w.durationMin ? ' · ' : '') + 'RPE ' + w.rpe : '');
    d.innerHTML = '<div><div class="t">🏋️ ' + esc(w.day) + (meta ? ' <span class="muted">· ' + esc(meta) + '</span>' : '') + '</div>' +
      (exLine ? '<div class="s">' + esc(exLine) + (fromNotes ? ' <span class="muted">(from notes)</span>' : '') + '</div>' : '') +
      (w.notes ? '<details class="note"><summary>Notes</summary><div class="s note-body">' + esc(w.notes) + '</div></details>' : '') +
      '</div><div class="acts"><button type="button" title="Edit">✏️</button><button type="button" title="Delete">🗑</button></div>';
    const [e, x] = d.querySelectorAll('.acts button'); e.onclick = () => editWorkout(w); x.onclick = () => del('workouts', w);
    return d;
  }
  function renderHistory() {
    const q = ($('hSearch') && $('hSearch').value || '').trim().toLowerCase();
    const items = [];
    if (hFilter === 'all' || hFilter === 'workouts') data.workouts.forEach(w => items.push({ date: w.date, k: 0,
      text: [w.day, w.notes].concat((w.exercises || []).map(e => e.name)).join(' '), row: () => workoutRow(w) }));
    if (hFilter === 'all' || hFilter === 'food') data.food.forEach(f => items.push({ date: f.date, k: 1,
      text: (f.meal || '') + ' ' + (f.description || ''), row: () => itemRow('🍗 ' + mealLabel(f.meal) + ': ' + f.description, f.proteinG + ' g protein · ' + f.kcal + ' kcal', () => editFood(f), () => del('food', f)) }));
    if (hFilter === 'all' || hFilter === 'weight') data.weight.forEach(k => items.push({ date: k.date, k: 2,
      text: 'weight ' + k.kg + ' ' + (k.notes || ''), row: () => itemRow('⚖️ ' + k.kg + ' kg', (L.weightSource(k) === 'clinic' ? 'Camp clinic' : 'Home') + (k.notes ? ' · ' + k.notes : ''), () => editWeight(k), () => del('weight', k)) }));
    if (hFilter === 'all' || hFilter === 'rest') (data.restDays || []).forEach(r => { const dt = typeof r === 'string' ? r : r && r.date; if (!L.isDate(dt)) return; items.push({ date: dt, k: 4,
      text: 'rest day', row: () => itemRow('💤 Rest day', 'Marked rest day', null, () => toggleRestDay(dt)) }); });
    if (hFilter === 'all' || hFilter === 'activities') (data.activities || []).forEach(a => items.push({ date: a.date, k: 3,
      text: 'activity ' + (a.type || ''), row: () => itemRow('🏃 ' + a.type, (a.minutes || 0) + ' min · ' + (a.intensity || 'mod') + ' · ' + L.estimateActivityKcal(a, data) + ' kcal', () => editActivity(a), () => del('activities', a)) }));
    const shown = q ? items.filter(i => (i.text + ' ' + i.date).toLowerCase().indexOf(q) >= 0) : items;
    shown.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.k - b.k));
    const dates = Array.from(new Set(shown.map(i => i.date)));
    const visibleDates = q ? dates : dates.slice(0, hDaysShown);
    const list = $('hList'); list.innerHTML = shown.length ? '' : '<p class="muted">' + (q ? 'No matches for “' + esc(q) + '”.' : 'Nothing logged yet.') + '</p>';
    const st = data.settings;
    visibleDates.forEach(date => {
      const head = document.createElement('div'); head.className = 'day-head';
      const t = L.dayTotals(data, date);
      const bits = [];
      if (t.items.length) bits.push(t.proteinG + '/' + st.proteinTargetG + ' g protein · ' + t.kcal + ' kcal');
      head.innerHTML = '<b>' + esc(dayHeading(date)) + '</b>' + (bits.length ? '<span class="muted">' + esc(bits.join(' · ')) + '</span>' : '');
      list.appendChild(head);
      shown.filter(i => i.date === date).forEach(i => list.appendChild(i.row()));
    });
    const more = $('hMore');
    const hidden = dates.length - visibleDates.length;
    more.hidden = !(hidden > 0);
    more.textContent = 'Show older entries (' + hidden + ' more day' + (hidden === 1 ? '' : 's') + ')';
    if (q && shown.length) list.insertAdjacentHTML('afterbegin', '<p class="muted">' + shown.length + ' match' + (shown.length === 1 ? '' : 'es') + ' on ' + dates.length + ' day' + (dates.length === 1 ? '' : 's') + '.</p>');
  }
  $('hMore').addEventListener('click', () => { hDaysShown += 14; renderHistory(); });
  $('hSearch').addEventListener('input', renderHistory);

  // ---------- dashboard ----------
  function chart(key, canvasId, config) {
    if (typeof Chart === 'undefined') return;
    if (charts[key]) charts[key].destroy();
    charts[key] = new Chart($(canvasId), config);
  }
  const gridOpts = { grid: { color: '#263047' }, ticks: { color: '#8b95ad' } };
  function svgRing(pct, color, main, sub) {
    const r = 42, c = 2 * Math.PI * r;
    const p = Math.max(0, Math.min(1, pct));
    const dash = (p * c).toFixed(1);
    return '<svg viewBox="0 0 112 112" aria-hidden="true"><circle cx="56" cy="56" r="' + r + '" fill="none" stroke="#0e1426" stroke-width="10"/>' +
      '<circle cx="56" cy="56" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="10" stroke-linecap="round" stroke-dasharray="' + dash + ' ' + c.toFixed(1) + '" transform="rotate(-90 56 56)"/>' +
      '<text class="rval" x="56" y="54" text-anchor="middle">' + esc(main) + '</text>' +
      '<text class="rsub" x="56" y="70" text-anchor="middle">' + esc(sub) + '</text></svg>';
  }
  function renderRest() {
    const r = L.restTracker(data, L.todayLocal());
    $('restWarn').innerHTML = r.warnings.map(w => '<div class="warn-banner">' + esc(w.text) + '</div>').join('');
    const icon = st => st === 'train' ? '🏋️' : st === 'rest' ? '💤' : '·';
    $('restWeek').innerHTML = r.days.map(d => '<' + (d.canToggle ? 'button type="button"' : 'span') + ' class="' + d.status + (d.isToday ? ' today' : '') + '" data-date="' + d.date + '"' +
      (d.canToggle ? ' aria-pressed="' + (d.status === 'rest') + '" title="' + (d.status === 'rest' ? 'Unmark rest day' : 'Mark as rest day') + '"' : '') + '>' +
      d.dow + '<br>' + icon(d.status) + '</' + (d.canToggle ? 'button' : 'span') + '>').join('');
    const left = Math.max(0, r.restTarget - r.restTaken);
    const unmarkedPast = r.days.filter(d => d.status === 'unmarked' && !d.isToday).length;
    $('restSummary').textContent = r.restTaken + ' / ' + r.restTarget + ' rest days marked this week (Sun–Sat, Cairo).' +
      (unmarkedPast ? ' ' + unmarkedPast + ' earlier day' + (unmarkedPast === 1 ? '' : 's') + ' not marked.' : '') +
      (r.restTaken > r.restTarget ? ' That is more rest than the 2-day target.' : (left ? ' ' + left + ' more to reach the target.' : ' Target hit.'));
    const tb = $('restTodayBtn');
    if (tb) {
      tb.hidden = r.todayIsTrain;
      tb.textContent = r.todayIsRest ? '↩ Unmark today as rest day' : '💤 Mark today as rest day';
    }
  }
  function toggleRestDay(date) {
    if (!L.isDate(date) || date > L.todayLocal()) return;
    if (L.isTrainingDay(data, date)) { return; }
    const marked = L.isRestDay(data, date);
    const change = marked ? { type: 'remove', coll: 'restDays', entry: (data.restDays || []).find(x => (typeof x === 'string' ? x : x && x.date) === date) } : { type: 'append', coll: 'restDays', entry: { date } };
    commitOp(L.makeOp([change], (marked ? 'Unmark' : 'Mark') + ' rest day ' + date));
  }
  $('restWeek').addEventListener('click', e => { const b = e.target.closest('button[data-date]'); if (b) toggleRestDay(b.dataset.date); });
  $('restTodayBtn').addEventListener('click', () => toggleRestDay(L.todayLocal()));
  function lineChart(key, canvasId, emptyId, labels, datasets, emptyText) {
    $(emptyId).textContent = labels.length ? '' : emptyText;
    chart(key, canvasId, { type: 'line', data: { labels, datasets },
      options: { plugins: { legend: { labels: { color: '#e8ecf5', boxWidth: 10, font: { size: 10 } } } }, scales: { x: gridOpts, y: Object.assign({ beginAtZero: true }, gridOpts) } } });
  }
  function renderDash() {
    const today = L.todayLocal(), s = data.settings, rings = L.nutritionRings(data, today);
    $('dProt').textContent = rings.proteinG + ' / ' + rings.proteinTarget + ' g';
    $('dProtLeft').textContent = rings.proteinHit ? ('Target hit · +' + Math.abs(rings.proteinLeft) + ' g extra') : (rings.proteinLeft + ' g left');
    $('dProtRing').innerHTML = svgRing(rings.proteinG / rings.proteinTarget, rings.proteinHit ? '#22c55e' : '#3b82f6', rings.proteinG + 'g', rings.proteinHit ? 'done' : rings.proteinLeft + ' left');
    if ($('dProtBar')) $('dProtBar').style.width = Math.min(100, rings.proteinG / rings.proteinTarget * 100) + '%';

    $('dKcal').textContent = rings.kcal + ' kcal';
    $('dKcalLbl').textContent = 'Calories today (target ' + rings.kcalMin + '–' + rings.kcalMax + ')';
    let kcalExtra = rings.kcalLeftLabel;
    if (rings.burnKcal) kcalExtra += ' · burn ' + rings.burnKcal + ' kcal' + (rings.burnItems.length ? ' (' + rings.burnItems.map(a => a.type).join(', ') + ')' : '') + ' · net ' + rings.netKcal;
    $('dKcalLeft').textContent = kcalExtra;
    const kcalColor = rings.kcalStatus === 'over' ? '#f59e0b' : (rings.kcalStatus === 'in-range' ? '#22c55e' : '#3b82f6');
    $('dKcalRing').innerHTML = svgRing(rings.kcal / rings.kcalMax, kcalColor, String(rings.kcal), rings.kcalStatus === 'in-range' ? 'in range' : (rings.kcalStatus === 'over' ? 'over' : rings.kcalMin - rings.kcal + ' left'));
    if ($('dKcalBar')) {
      $('dKcalBar').style.width = Math.min(100, rings.kcal / rings.kcalMax * 100) + '%';
      $('dKcalBar').classList.toggle('over', rings.kcal > rings.kcalMax);
    }

    const bySrc = L.weightSeriesBySource(data);
    const home = bySrc.home, clinic = bySrc.clinic;
    if (home.length || clinic.length) {
      const primary = home.length ? home[home.length - 1] : clinic[clinic.length - 1];
      $('dWeight').textContent = primary.avg7 + ' kg';
      const bmi = s.heightCm ? L.round1(primary.avg7 / Math.pow(s.heightCm / 100, 2)) : null;
      const bits = [];
      if (home.length) bits.push('Home last ' + home[home.length - 1].kg + ' kg (' + home[home.length - 1].date + ')');
      if (clinic.length) bits.push('Clinic last ' + clinic[clinic.length - 1].kg + ' kg (' + clinic[clinic.length - 1].date + ')');
      $('dWeightSub').textContent = bits.join(' · ') + (bmi ? ' · BMI ' + bmi : '');
    } else { $('dWeight').textContent = '–'; $('dWeightSub').textContent = 'No weigh-ins yet'; }
    const wpw = L.workoutsPerWeek(data, today, 8);
    $('dWeek').textContent = wpw[wpw.length - 1].count + ' / ' + L.PLANNED_PER_WEEK + ' sessions';
    $('dStreak').textContent = '🔥 ' + L.weekStreak(data, today) + ' wk streak · ' + L.logStreak(data, today) + ' day log streak · ' + L.proteinStreak(data, today) + ' day protein streak';

    renderRest();
    renderPBs();
    renderNutritionTrend();

    const next = suggestDay(), doneToday = data.workouts.some(w => w.date === today && /^Day\s\d/.test(w.day || ''));
    const plan = L.PLAN[next] || { exercises: [] };
    $('nextUp').innerHTML = doneToday ? '<b>✅ Trained today.</b> Log your meals and hit ' + s.proteinTargetG + ' g protein.' :
      '<b>Next up: ' + esc(next) + '</b><div class="muted">' + plan.exercises.map(e => esc(e.name) + ' ' + e.sets + '×' + (e.target != null ? e.target + (e.type === 'seconds' ? 's' : '') : 'max')).join(' · ') + '</div><button class="primary" id="goLog" style="margin-top:8px">Log this workout</button>';
    const g = $('goLog'); if (g) g.onclick = () => { show('workout'); daySel.value = next; prefill(next); };

    // Weight chart: union of dates, series only on their own dates (nulls so lines don't mix)
    const allDates = Array.from(new Set(home.concat(clinic).map(x => x.date))).sort();
    const mapSeries = (series, field) => {
      const m = {}; series.forEach(x => { m[x.date] = x[field]; });
      return allDates.map(d => (m[d] != null ? m[d] : null));
    };
    $('cWeightEmpty').textContent = allDates.length < 1 ? 'Log a few weigh-ins to see the trend.' : (allDates.length < 2 ? 'Log another weigh-in to see the trend.' : '');
    const wSets = [];
    if (home.length) {
      wSets.push({ label: 'Home', data: mapSeries(home, 'kg'), borderColor: '#3b82f6', backgroundColor: '#3b82f6', pointRadius: 3, tension: 0.2, spanGaps: false });
      wSets.push({ label: 'Home 7-day avg', data: mapSeries(home, 'avg7'), borderColor: '#93c5fd', backgroundColor: '#93c5fd', pointRadius: 0, borderWidth: 3, borderDash: [5, 4], tension: 0.3, spanGaps: true });
    }
    if (clinic.length) {
      wSets.push({ label: 'Camp clinic', data: mapSeries(clinic, 'kg'), borderColor: '#f59e0b', backgroundColor: '#f59e0b', pointRadius: 3, tension: 0.2, spanGaps: false });
      wSets.push({ label: 'Clinic 7-day avg', data: mapSeries(clinic, 'avg7'), borderColor: '#fcd34d', backgroundColor: '#fcd34d', pointRadius: 0, borderWidth: 3, borderDash: [5, 4], tension: 0.3, spanGaps: true });
    }
    chart('w', 'cWeight', { type: 'line', data: { labels: allDates.map(x => x.slice(5)), datasets: wSets },
      options: { plugins: { legend: { labels: { color: '#e8ecf5', boxWidth: 10, font: { size: 10 } } } }, scales: { x: gridOpts, y: gridOpts } } });

    const featured = L.featuredProgress(data);
    const featMap = { dips: ['cDips', 'cDipsEmpty', 'dips'], planche: ['cPlanche', 'cPlancheEmpty', 'planche'], handstand: ['cHS', 'cHSEmpty', 'hs'], emom: ['cEmom', 'cEmomEmpty', 'emom'] };
    featured.forEach(f => {
      const ids = featMap[f.key]; if (!ids) return;
      const unit = f.unit === 's' ? 's' : 'reps';
      const datasets = f.emom
        ? [{ label: 'Total EMOM reps', data: f.points.map(x => x.total), borderColor: '#a78bfa', backgroundColor: '#a78bfa', tension: 0.2, pointRadius: 3 }]
        : [
            { label: 'Best set (' + unit + ')', data: f.points.map(x => x.best), borderColor: '#f59e0b', backgroundColor: '#f59e0b', tension: 0.2, pointRadius: 3 },
            { label: 'Total (' + unit + ')', data: f.points.map(x => x.total), borderColor: '#22c55e', backgroundColor: '#22c55e', tension: 0.2, pointRadius: 2 }
          ];
      lineChart(ids[2], ids[0], ids[1], f.points.map(x => x.date.slice(5)), datasets, 'No parsed ' + f.label.toLowerCase() + ' sets yet.');
    });

    chart('wk', 'cWeeks', { type: 'bar', data: { labels: wpw.map(x => x.weekStart.slice(5)), datasets: [{ label: 'Sessions', data: wpw.map(x => x.count), backgroundColor: wpw.map(x => x.count >= L.PLANNED_PER_WEEK ? '#22c55e' : '#3b82f6') }] },
      options: { plugins: { legend: { display: false } }, scales: { x: gridOpts, y: Object.assign({ beginAtZero: true, suggestedMax: 5, ticks: { stepSize: 1, color: '#8b95ad' } }, { grid: gridOpts.grid }) } } });

    const sel = $('exSel'), names = L.exerciseBaseNames(data), cur = sel.value;
    sel.innerHTML = names.length ? names.map(n => '<option>' + esc(n) + '</option>').join('') : '<option value="">No workouts yet</option>';
    if (names.indexOf(cur) >= 0) sel.value = cur;
    renderExChart();
  }
  function renderExChart() {
    const name = $('exSel').value, p = name ? L.exerciseTrend(data, name) : [];
    const unit = p.length ? p[0].unit : 'reps';
    $('cExEmpty').textContent = p.length ? '' : 'Log workouts to see progress per exercise.';
    // Mark sessions that set a new best (first session is the baseline, not a PR).
    let runBest = -1;
    const ptColors = p.map((x, i) => { const pr = i > 0 && x.best > runBest; runBest = Math.max(runBest, x.best); return pr ? '#ef4444' : '#f59e0b'; });
    const ptRadius = p.map((x, i) => (ptColors[i] === '#ef4444' ? 6 : 3));
    const datasets = [
      { label: 'Best set (' + unit + ')', data: p.map(x => x.best), borderColor: '#f59e0b', backgroundColor: '#f59e0b', tension: 0.2, pointBackgroundColor: ptColors, pointBorderColor: ptColors, pointRadius: ptRadius },
      { label: 'Total (' + unit + ')', data: p.map(x => x.total), borderColor: '#22c55e', backgroundColor: '#22c55e', tension: 0.2, pointRadius: 2 }
    ];
    const hasLoad = p.some(x => x.loadKg != null);
    if (hasLoad) datasets.push({ label: 'Added load (kg)', data: p.map(x => x.loadKg != null ? x.loadKg : 0), borderColor: '#a78bfa', backgroundColor: '#a78bfa', borderDash: [4, 3], tension: 0, pointRadius: 3, yAxisID: 'yLoad', stepped: true });
    const scales = { x: gridOpts, y: Object.assign({ beginAtZero: true }, gridOpts) };
    if (hasLoad) scales.yLoad = { position: 'right', beginAtZero: true, grid: { drawOnChartArea: false }, ticks: { color: '#a78bfa' }, title: { display: true, text: 'kg', color: '#a78bfa' } };
    chart('ex', 'cEx', { type: 'line', data: { labels: p.map(x => x.date.slice(5)), datasets },
      options: { plugins: { legend: { labels: { color: '#e8ecf5', boxWidth: 10, font: { size: 10 } } } }, scales } });
    // Summary line: first → latest best, all-time best
    const info = $('cExInfo');
    if (p.length) {
      const first = p[0], last = p[p.length - 1];
      const bestIdx = p.reduce((bi, x, i) => (x.best > p[bi].best ? i : bi), 0);
      const u = unit === 's' ? ' s' : '';
      let txt = p.length > 1
        ? 'Best set: ' + first.best + u + ' (' + L.shortDate(first.date) + ') → ' + last.best + u + ' (' + L.shortDate(last.date) + '). All-time best ' + p[bestIdx].best + u + ' on ' + L.shortDate(p[bestIdx].date) + '.'
        : 'One session so far: best set ' + first.best + u + ' (' + L.shortDate(first.date) + ').';
      if (hasLoad) {
        const loads = p.filter(x => x.loadKg != null);
        txt += ' Added load up to +' + Math.max.apply(null, loads.map(x => x.loadKg)) + ' kg.';
      }
      if (ptColors.indexOf('#ef4444') >= 0) txt += ' Red dots = new best.';
      info.textContent = txt;
    } else info.textContent = '';
  }
  $('exSel').addEventListener('change', renderExChart);

  // ---------- weekly report ----------
  function renderReport() {
    const r = L.weeklyReport(data, $('rDate').value || L.todayLocal()), s = data.settings;
    $('rDate').value = r.weekStart;
    const ch = (v, unit) => v === null ? '–' : '<span class="' + (v > 0 ? 'up' : v < 0 ? 'down' : '') + '">' + (v > 0 ? '+' : '') + v + (unit || '') + '</span>';
    const wc = r.weight.change;
    let h = '<h2>Week ' + r.weekStart + ' → ' + r.weekEnd + '</h2><div class="rgrid">' +
      '<div>Sessions<b>' + r.sessions + ' / ' + r.planned + '</b><span class="muted">' + r.totalMin + ' min' + (r.avgRpe ? ' · RPE ' + r.avgRpe : '') + '</span></div>' +
      '<div>Weight change<b>' + (wc === null ? '–' : (wc > 0 ? '+' : '') + wc + ' kg') + '</b><span class="muted">' + (r.weight.end ? 'now ' + r.weight.end.kg + ' kg' : 'no weigh-in') + '</span></div>' +
      '<div>Avg protein<b>' + (r.nutrition.avgProteinG == null ? '–' : r.nutrition.avgProteinG + ' g') + '</b><span class="muted">target ' + s.proteinTargetG + ' g · hit ' + r.nutrition.proteinDaysHit + '/' + r.nutrition.daysLogged + ' days</span></div>' +
      '<div>Avg calories<b>' + (r.nutrition.avgKcal == null ? '–' : r.nutrition.avgKcal) + '</b><span class="muted">target ' + s.kcalTargetMin + '–' + s.kcalTargetMax + ' · ' + r.nutrition.daysLogged + '/7 days logged</span></div></div>';
    if (r.daysDone.length) h += '<p class="muted">Done: ' + r.daysDone.map(esc).join(', ') + '</p>';
    if (r.volume.length) {
      h += '<h3>Volume per exercise</h3><table><tr><th>Exercise</th><th class="num">This wk</th><th class="num">Prev</th><th class="num">Δ</th></tr>' +
        r.volume.map(v => '<tr><td>' + esc(v.name) + '</td><td class="num">' + v.current + (v.unit === 's' ? 's' : '') + '</td><td class="num">' + v.previous + (v.unit === 's' ? 's' : '') + '</td><td class="num">' + ch(v.change) + (v.changePct !== null ? ' <span class="muted">(' + (v.changePct > 0 ? '+' : '') + v.changePct + '%)</span>' : '') + '</td></tr>').join('') + '</table>';
    }
    if (r.highlights.length) h += '<h3>🏆 Highlights</h3><ul class="hl">' + r.highlights.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    if (r.suggestions.length) h += '<h3>🎯 Suggestions</h3><ul class="hl">' + r.suggestions.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    $('rOut').innerHTML = h;
  }
  $('rDate').addEventListener('change', renderReport);
  $('rPrev').addEventListener('click', () => { $('rDate').value = L.addDays(L.weekStart($('rDate').value || L.todayLocal()), -7); renderReport(); });
  $('rNext').addEventListener('click', () => { $('rDate').value = L.addDays(L.weekStart($('rDate').value || L.todayLocal()), 7); renderReport(); });

  // ---------- insights: personal bests, 14-day nutrition, exercise trend ----------
  const fmtVal = (v, unit) => v + (unit === 's' ? ' s' : '');
  let pbShowAll = false;
  function renderPBs() {
    const today = L.todayLocal();
    const all = L.personalBests(data, today);
    const week = all.filter(x => x.newThisWeek || x.newLoadThisWeek);
    const weekItems = [];
    week.forEach(x => {
      if (x.newThisWeek) weekItems.push('<li>' + esc(x.name) + ': <b>' + fmtVal(x.best, x.unit) + '</b>' + (x.previousBest != null ? ' <span class="pb-was">(was ' + fmtVal(x.previousBest, x.unit) + ')</span>' : '') + '</li>');
      if (x.newLoadThisWeek) weekItems.push('<li>' + esc(x.name) + ': <b>+' + x.bestLoadKg + ' kg</b> added load</li>');
    });
    $('pbWeek').innerHTML = weekItems.length ? '<div class="ok-banner"><b>🎉 New this week</b><ul class="pb-week">' + weekItems.join('') + '</ul></div>' : '';
    const regular = all.filter(x => x.sessions >= 2);
    const list = pbShowAll ? all : regular.slice(0, 8);
    $('pbList').innerHTML = list.length ? list.map(x =>
      '<div class="pb-row"><div class="pb-name">' + esc(x.name) + (x.newThisWeek || x.newLoadThisWeek ? ' <span class="pb-badge">NEW</span>' : '') + '</div>' +
      '<div class="pb-val">' + fmtVal(x.best, x.unit) + (x.bestLoadKg != null ? '<small class="muted pb-load">+' + x.bestLoadKg + ' kg' + (x.loadDate && x.loadDate !== x.bestDate ? ' · ' + esc(L.shortDate(x.loadDate)) : '') + '</small>' : '') + '</div>' +
      '<div class="pb-date muted">' + esc(L.shortDate(x.bestDate)) + '</div></div>'
    ).join('') : '<p class="muted">Log a few workouts to see your best sets.</p>';
    const more = $('pbMore');
    more.hidden = !(all.length > list.length || pbShowAll);
    more.textContent = pbShowAll ? 'Show fewer' : 'Show all ' + all.length + ' exercises';
  }
  $('pbMore').addEventListener('click', () => { pbShowAll = !pbShowAll; renderPBs(); });

  const targetLine = (label, value, n, color) => ({
    type: 'line', label, data: new Array(n).fill(value), borderColor: color, backgroundColor: color,
    borderDash: [5, 4], borderWidth: 2, pointRadius: 0, tension: 0
  });
  function renderNutritionTrend() {
    const t = L.nutritionTrend(data, L.todayLocal(), 14);
    const labels = t.days.map(x => x.date.slice(5));
    const pColor = x => !x.logged ? 'rgba(0,0,0,0)' : x.proteinHit ? '#22c55e' : '#3b82f6';
    const kColor = x => !x.logged ? 'rgba(0,0,0,0)' : x.kcalStatus === 'in-range' ? '#22c55e' : x.kcalStatus === 'over' ? '#f59e0b' : '#3b82f6';
    $('nutriSummary').innerHTML = t.loggedDays
      ? '<div><span class="muted">Avg protein</span><b>' + t.avgProteinG + ' g</b><span class="muted">target ' + t.proteinTarget + ' g · hit ' + t.proteinDaysHit + '/' + t.loggedDays + ' days</span></div>' +
        '<div><span class="muted">Avg calories</span><b>' + t.avgKcal + '</b><span class="muted">target ' + t.kcalMin + '–' + t.kcalMax + ' · in range ' + t.kcalDaysInRange + '/' + t.loggedDays + ' days</span></div>'
      : '<p class="muted">No food logged in the last 14 days.</p>';
    const baseOpts = { responsive: true, plugins: { legend: { labels: { color: '#e8ecf5', boxWidth: 10, font: { size: 10 } } } }, scales: { x: gridOpts, y: Object.assign({ beginAtZero: true }, gridOpts) } };
    chart('p14', 'cProt14', { type: 'bar', data: { labels, datasets: [
      { label: 'Protein (g)', data: t.days.map(x => x.logged ? x.proteinG : null), backgroundColor: t.days.map(pColor) },
      targetLine('Target ' + t.proteinTarget + ' g', t.proteinTarget, labels.length, '#86efac')
    ] }, options: baseOpts });
    chart('k14', 'cKcal14', { type: 'bar', data: { labels, datasets: [
      { label: 'kcal (green = in range)', data: t.days.map(x => x.logged ? x.kcal : null), backgroundColor: t.days.map(kColor) },
      targetLine('Min ' + t.kcalMin, t.kcalMin, labels.length, '#86efac'),
      targetLine('Max ' + t.kcalMax, t.kcalMax, labels.length, '#fcd34d')
    ] }, options: baseOpts });
  }

  // ---------- share / copy weekly report ----------
  function currentReportText() { return L.weeklyReportText(data, $('rDate').value || L.todayLocal()); }
  async function copyText(text) {
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch (e) { /* fall through */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.top = '0'; ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select(); ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }
  function showReportTextFallback(text) {
    let box = $('rTextBox');
    if (!box) {
      box = document.createElement('textarea');
      box.id = 'rTextBox'; box.rows = 12; box.readOnly = true; box.className = 'report-text';
      $('rShareMsg').insertAdjacentElement('afterend', box);
    }
    box.value = text; box.hidden = false;
    box.focus(); box.select();
  }
  $('rCopy').addEventListener('click', async () => {
    const text = currentReportText();
    const ok = await copyText(text);
    if (ok) msg('rShareMsg', 'Report copied ✓', 'ok');
    else { showReportTextFallback(text); msg('rShareMsg', 'Could not copy automatically. Select the text below and copy it.', ''); }
  });
  $('rShare').addEventListener('click', async () => {
    const text = currentReportText();
    if (navigator.share) {
      try { await navigator.share({ title: 'Weekly calisthenics report', text }); msg('rShareMsg', '', ''); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const ok = await copyText(text);
    if (ok) msg('rShareMsg', 'Sharing is not available here, so the report was copied ✓', 'ok');
    else { showReportTextFallback(text); msg('rShareMsg', 'Sharing is not available here. Select the text below and copy it.', ''); }
  });

  // ---------- render all ----------
  function renderAll() {
    const s = data.settings;
    $('sProt').value = s.proteinTargetG; $('sKmin').value = s.kcalTargetMin; $('sKmax').value = s.kcalTargetMax; $('sHeight').value = s.heightCm;
    renderFavourites(); renderRecentFoods(); renderHistory(); renderFoodDay(); renderReport(); updateRepeatRow();
    if (!$('v-dash').hidden) renderDash();
  }

  // ---------- boot ----------
  $('wDate').value = $('fDate').value = $('kDate').value = L.todayLocal();
  if (window.Emom && $('emomTimer')) window.Emom.bind($('emomTimer'));
  if (window.Timers && $('timersCard')) window._timers = window.Timers.bind($('timersCard'));
  resetWorkout(); resetFood(); resetWeight(); resetActivity();
  cfg = loadCfg();
  if (cfg && cfg.token) {
    startApp();
    const v = location.hash.slice(1); if (v && $('v-' + v)) show(v); else show('dash');
  } else { $('setup').hidden = false; }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && store) reload(); });
  window.addEventListener('online', () => { if (store) reload(); });
  window.addEventListener('offline', () => { updatePendingBar(); status(pending.length ? 'Offline · ' + pending.length + ' waiting to sync' : 'Offline', ''); });
})();
