/* Shared workout timer engine: wall-clock timing, mobile beeps, wake lock. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TimerEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var HOLD_PRESETS = [
    { id: 'hs', name: 'Handstand wall hold', durationSec: 50, sets: 3, restSec: 60, logAs: 'Chest-to-wall handstand hold' },
    { id: 'hollow', name: 'Hollow hold', durationSec: 40, sets: 3, restSec: 60, logAs: 'Hollow body hold' },
    { id: 'false', name: 'False-grip hang', durationSec: 30, sets: 3, restSec: 60, logAs: 'False-grip hang' },
    { id: 'plank', name: 'Forearm plank', durationSec: 45, sets: 1, restSec: 60, logAs: 'Forearm plank' },
    { id: 'side', name: 'Side plank', durationSec: 30, sets: 2, restSec: 30, perSide: true, logAs: 'Side plank' },
    { id: 'chest', name: 'Doorway chest stretch', durationSec: 30, sets: 2, restSec: 10, logAs: 'Doorway chest stretch' },
    { id: 'custom', name: 'Custom hold', durationSec: 30, sets: 3, restSec: 60, custom: true }
  ];

  var REST_PRESETS = [45, 60, 75, 90];
  var PRACTICE_PRESETS = [
    { id: 'kickups', name: 'Handstand kick-up practice', durationSec: 300, logAs: 'Handstand kick-up practice' },
    { id: 'custom', name: 'Custom practice', durationSec: 180, custom: true }
  ];

  function clampInt(n, min, max, fallback) {
    n = Math.round(Number(n));
    if (!isFinite(n)) return fallback;
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }

  function formatClock(remainingSec, totalSec) {
    remainingSec = Math.max(0, Math.round(Number(remainingSec) || 0));
    var span = totalSec != null ? totalSec : remainingSec;
    if (span >= 60) {
      return Math.floor(remainingSec / 60) + ':' + String(remainingSec % 60).padStart(2, '0');
    }
    return String(remainingSec);
  }

  function normName(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  }

  var LOG_ALIASES = {
    handstandwallhold: 'Chest-to-wall handstand hold',
    chesttowallhandstandhold: 'Chest-to-wall handstand hold',
    handstandhold: 'Chest-to-wall handstand hold',
    hollowhold: 'Hollow body hold',
    hollowbodyhold: 'Hollow body hold',
    falsegriphang: 'False-grip hang',
    handstandkickuppractice: 'Handstand kick-up practice',
    forearmplank: 'Forearm plank',
    sideplank: 'Side plank',
    doorwaycheststretch: 'Doorway chest stretch'
  };

  function canonicalLogName(name) {
    var n = LOG_ALIASES[normName(name)];
    return n || name;
  }

  function namesMatch(a, b) {
    var na = normName(canonicalLogName(a));
    var nb = normName(canonicalLogName(b));
    if (!na || !nb) return false;
    if (na === nb) return true;
    if (na.length >= 8 && nb.length >= 8 && (na.indexOf(nb) >= 0 || nb.indexOf(na) >= 0)) return true;
    return false;
  }

  function findPreset(id) {
    for (var i = 0; i < HOLD_PRESETS.length; i++) if (HOLD_PRESETS[i].id === id) return HOLD_PRESETS[i];
    return HOLD_PRESETS[0];
  }

  function buildHoldSegments(opts) {
    opts = opts || {};
    var durationSec = clampInt(opts.durationSec, 1, 3600, 30);
    var sets = clampInt(opts.sets, 1, 20, 3);
    var restSec = clampInt(opts.restSec, 0, 600, 60);
    var leadMs = opts.leadMs == null ? 3000 : Math.max(0, Number(opts.leadMs) || 0);
    var name = opts.name || 'Hold';
    var logAs = opts.logAs || name;
    var perSide = !!opts.perSide;
    var segs = [];
    if (leadMs > 0) segs.push({ kind: 'lead', name: 'Get ready', durationMs: leadMs, cue: 'First up: ' + name });
    for (var i = 1; i <= sets; i++) {
      if (perSide) {
        segs.push({ kind: 'work', name: name, cue: 'Left side', side: 'left', set: i, sets: sets, durationMs: durationSec * 1000, logAs: logAs, logSeconds: durationSec });
        segs.push({ kind: 'work', name: name, cue: 'Right side', side: 'right', set: i, sets: sets, durationMs: durationSec * 1000, logAs: logAs, logSeconds: durationSec });
      } else {
        segs.push({ kind: 'work', name: name, cue: name, set: i, sets: sets, durationMs: durationSec * 1000, logAs: logAs, logSeconds: durationSec });
      }
      if (i < sets && restSec > 0) {
        segs.push({ kind: 'rest', name: 'Rest', cue: 'Rest, then set ' + (i + 1), set: i, sets: sets, durationMs: restSec * 1000 });
      }
    }
    return segs;
  }

  function buildCountdownSegments(opts) {
    opts = opts || {};
    var durationSec = clampInt(opts.durationSec, 1, 7200, 60);
    var leadMs = opts.leadMs == null ? 0 : Math.max(0, Number(opts.leadMs) || 0);
    var name = opts.name || 'Rest';
    var kind = opts.kind || 'rest';
    var segs = [];
    if (leadMs > 0) segs.push({ kind: 'lead', name: 'Get ready', durationMs: leadMs, cue: name });
    segs.push({
      kind: kind,
      name: name,
      cue: name,
      durationMs: durationSec * 1000,
      logAs: opts.logAs || null,
      logSeconds: opts.logAs ? durationSec : null
    });
    return segs;
  }

  function middaySegments() {
    var segs = [];
    segs.push({ kind: 'lead', name: 'Get ready', durationMs: 3000, cue: 'Midday posture + core' });

    function hold(name, sec, set, sets, side) {
      var cue = name;
      if (side) cue = name + ' · ' + (side === 'left' ? 'Left' : 'Right') + ' side';
      if (sets > 1 && !side) cue = name + ' · Set ' + set + '/' + sets;
      if (sets > 1 && side) cue = name + ' · Set ' + set + '/' + sets + ' · ' + (side === 'left' ? 'Left' : 'Right');
      segs.push({ kind: 'work', name: name, cue: cue, set: set, sets: sets, side: side || null, durationMs: sec * 1000 });
    }
    function reps(name, cue, sec) {
      segs.push({ kind: 'reps', name: name, cue: cue, durationMs: sec * 1000, awaitNext: true });
    }
    function rest(sec, cue) {
      segs.push({ kind: 'rest', name: 'Rest', cue: cue || 'Short rest', durationMs: sec * 1000 });
    }

    hold('Doorway chest stretch', 30, 1, 2);
    hold('Doorway chest stretch', 30, 2, 2);
    rest(8, 'Next: chin tucks');
    reps('Chin tucks', 'Chin tucks · 2×10, 2 s hold', 45);
    rest(8, 'Next: wall slides');
    reps('Wall slides', 'Wall slides · 2×10', 45);
    rest(8, 'Next: prone Y-T raises');
    reps('Prone Y-T raises', 'Prone Y-T raises · 2×8, floor or desk edge', 45);
    rest(8, 'Next: scap pull-ups (skip if no bar)');
    reps('Scap pull-ups', 'Scap pull-ups · 1×10, skip if no bar', 45);
    rest(15, 'Core next: dead bugs');
    reps('Dead bugs', 'Dead bugs · 2×10 per side, lower back down', 45);
    rest(8, 'Next: side plank');
    hold('Side plank', 30, 1, 2, 'left');
    hold('Side plank', 30, 1, 2, 'right');
    rest(10, 'Side plank set 2');
    hold('Side plank', 30, 2, 2, 'left');
    hold('Side plank', 30, 2, 2, 'right');
    rest(8, 'Next: bird dogs');
    reps('Bird dogs', 'Bird dogs · 2×8 per side, 2 s hold', 45);
    rest(8, 'Last: forearm plank');
    hold('Forearm plank', 45, 1, 1);
    return segs;
  }

  function sessionDuration(segments) {
    var t = 0;
    for (var i = 0; i < segments.length; i++) t += segments[i].durationMs;
    return t;
  }

  function segmentStarts(segments) {
    var starts = [], t = 0;
    for (var i = 0; i < segments.length; i++) {
      starts.push(t);
      t += segments[i].durationMs;
    }
    return starts;
  }

  function stateAt(elapsedMs, segments) {
    var t = Math.max(0, Number(elapsedMs) || 0);
    var total = sessionDuration(segments);
    var starts = segmentStarts(segments);
    if (!segments.length) {
      return { phase: 'done', done: true, remainingMs: 0, remainingSec: 0, progress: 1, elapsedMs: t, label: 'Done', segment: null, index: 0, totalMs: 0, segmentProgress: 1 };
    }
    if (t >= total) {
      var last = segments[segments.length - 1];
      return {
        phase: 'done',
        done: true,
        remainingMs: 0,
        remainingSec: 0,
        progress: 1,
        segmentProgress: 1,
        elapsedMs: t,
        totalMs: total,
        label: 'Done',
        cue: last.name + ' complete',
        name: last.name,
        segment: last,
        index: segments.length,
        set: last.set,
        sets: last.sets,
        side: last.side || null,
        step: segments.length + '/' + segments.length
      };
    }
    var idx = 0;
    for (var i = 0; i < segments.length; i++) {
      if (t < starts[i] + segments[i].durationMs) { idx = i; break; }
    }
    var seg = segments[idx];
    var into = t - starts[idx];
    var remMs = Math.max(0, seg.durationMs - into);
    var remSec = Math.max(1, Math.ceil(remMs / 1000));
    var label;
    if (seg.kind === 'lead') label = 'Get ready';
    else if (seg.kind === 'rest') label = 'Rest';
    else if (seg.side) label = (seg.set && seg.sets ? 'Set ' + seg.set + '/' + seg.sets + ' · ' : '') + (seg.side === 'left' ? 'Left' : 'Right');
    else if (seg.set && seg.sets) label = 'Set ' + seg.set + '/' + seg.sets;
    else label = seg.name;
    var next = segments[idx + 1] || null;
    return {
      phase: seg.kind,
      done: false,
      remainingMs: remMs,
      remainingSec: remSec,
      remainingTotalSec: Math.max(1, Math.ceil((total - t) / 1000)),
      progress: total ? t / total : 1,
      segmentProgress: seg.durationMs ? into / seg.durationMs : 1,
      elapsedMs: t,
      totalMs: total,
      label: label,
      cue: seg.cue || seg.name,
      name: seg.name,
      segment: seg,
      index: idx,
      next: next,
      set: seg.set,
      sets: seg.sets,
      side: seg.side || null,
      awaitNext: !!seg.awaitNext,
      step: (idx + 1) + '/' + segments.length
    };
  }

  /**
   * Beep events in (prevElapsedMs, nextElapsedMs].
   * countdown before work/reps/rest ends (if long enough) and during lead-in;
   * start (type 'minute') at the beginning of work/reps;
   * switch when one side hands off to the other;
   * end when a work/reps interval finishes (and a rest or another item follows);
   * final at the very end.
   */
  function beepsBetween(prevElapsedMs, nextElapsedMs, segments) {
    var events = [];
    var starts = segmentStarts(segments);
    var total = sessionDuration(segments);
    var i, k, t, seg, prev, next;
    for (i = 0; i < segments.length; i++) {
      seg = segments[i];
      t = starts[i];
      if (seg.kind === 'lead') {
        for (k = 3; k >= 1; k--) {
          var ct = t + seg.durationMs - k * 1000;
          if (ct >= t) events.push({ t: ct, type: 'countdown', sec: k });
        }
      } else {
        prev = segments[i - 1];
        next = segments[i + 1];
        var isSwitch = seg.kind === 'work' && prev && prev.kind === 'work' && seg.side && prev.side && seg.side !== prev.side;
        if ((seg.kind === 'work' || seg.kind === 'reps') && !isSwitch) {
          events.push({ t: t, type: 'minute', segment: seg });
        } else if (isSwitch) {
          events.push({ t: t, type: 'switch', segment: seg });
        }
        if (seg.durationMs >= 4000) {
          for (k = 3; k >= 1; k--) {
            events.push({ t: t + seg.durationMs - k * 1000, type: 'countdown', sec: k, segment: seg });
          }
        }
      }
    }
    events.push({ t: total, type: 'final', segment: segments[segments.length - 1] });
    // Work/reps end markers (for prefill). Skip mid-set side switches; final-log rides with the last interval.
    for (i = 0; i < segments.length; i++) {
      seg = segments[i];
      if (seg.kind !== 'work' && seg.kind !== 'reps') continue;
      var end = starts[i] + seg.durationMs;
      var nxt = segments[i + 1];
      var midSetSwitch = nxt && nxt.kind === 'work' && seg.kind === 'work' && seg.side && nxt.side && seg.side !== nxt.side && nxt.set === seg.set;
      if (midSetSwitch) continue;
      if (end < total) events.push({ t: end, type: 'end', segment: seg, logAs: seg.logAs, logSeconds: seg.logSeconds });
      else events.push({ t: end, type: 'final-log', segment: seg, logAs: seg.logAs, logSeconds: seg.logSeconds });
    }

    var out = [];
    for (i = 0; i < events.length; i++) {
      if (events[i].t > prevElapsedMs && events[i].t <= nextElapsedMs) out.push(events[i]);
    }
    out.sort(function (a, b) { return a.t - b.t || (a.type === 'final' || a.type === 'final-log' ? 1 : 0); });
    return out;
  }

  function catchUpBeeps(events, gapMs, thresholdMs) {
    if (!events || events.length <= 1) return events || [];
    if (gapMs == null || thresholdMs == null || gapMs <= thresholdMs) return events;
    var audible = [];
    var logs = [];
    for (var i = 0; i < events.length; i++) {
      if (events[i].type === 'end' || events[i].type === 'final-log') logs.push(events[i]);
      else audible.push(events[i]);
    }
    var kept = [];
    if (audible.length) {
      var last = audible[audible.length - 1];
      for (var j = audible.length - 1; j >= 0; j--) {
        if (audible[j].type === 'final') { last = audible[j]; break; }
      }
      kept.push(last);
    }
    return kept.concat(logs);
  }

  function toneFor(type) {
    if (type === 'countdown') return { freq: 880, duration: 0.25, volume: 0.85, vibrate: [80] };
    if (type === 'minute' || type === 'switch') return { freq: 1240, duration: 0.55, volume: 0.92, vibrate: [200, 80, 200] };
    if (type === 'end') return { freq: 990, duration: 0.45, volume: 0.9, vibrate: [180] };
    return { freq: 620, duration: 1.1, volume: 0.95, vibrate: [400, 100, 400, 100, 400] };
  }

  function getAudioContextClass() {
    if (typeof window === 'undefined') return null;
    return window.AudioContext || window.webkitAudioContext || null;
  }

  function createAudio(ctx) {
    return {
      ctx: ctx,
      play: function (freq, duration, volume) {
        if (!ctx) return;
        volume = volume == null ? 0.85 : volume;
        try {
          if (ctx.state === 'suspended') ctx.resume();
          var osc = ctx.createOscillator();
          var gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, ctx.currentTime);
          gain.gain.setValueAtTime(0.0001, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(volume, ctx.currentTime + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + Math.max(0.05, duration));
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(ctx.currentTime);
          osc.stop(ctx.currentTime + duration + 0.05);
        } catch (e) { /* audio unavailable */ }
      },
      prime: function () {
        if (!ctx) return;
        try {
          if (ctx.state === 'suspended') ctx.resume();
          var osc = ctx.createOscillator();
          var gain = ctx.createGain();
          gain.gain.value = 0.001;
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.05);
        } catch (e) { /* audio unavailable */ }
      },
      resume: function () {
        if (!ctx) return;
        try { if (ctx.state === 'suspended') ctx.resume(); } catch (e) { /* */ }
      }
    };
  }

  var sharedAudioObj = null;
  function sharedAudio() {
    if (sharedAudioObj) return sharedAudioObj;
    try {
      var C = getAudioContextClass();
      if (C) sharedAudioObj = createAudio(new C());
    } catch (e) { /* */ }
    return sharedAudioObj;
  }

  var soundOn = true;
  function isSoundOn() { return soundOn; }
  function setSoundOn(v) { soundOn = !!v; return soundOn; }

  var activeRunners = [];
  function stopOthers(except) {
    for (var i = 0; i < activeRunners.length; i++) {
      if (activeRunners[i] !== except && activeRunners[i].pause) activeRunners[i].pause();
    }
  }

  function playEvent(audio, ev) {
    if (ev.type === 'end' || ev.type === 'final-log') return; // prefill markers, not extra tones (final is separate)
    if (!soundOn) return;
    var tone = toneFor(ev.type === 'final-log' ? 'final' : ev.type);
    if (audio) audio.play(tone.freq, tone.duration, tone.volume);
    try {
      if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(tone.vibrate);
    } catch (e) { /* no vibration */ }
  }

  function createRunner(opts) {
    opts = opts || {};
    var nowFn = opts.now || function () { return Date.now(); };
    var audio = null;
    var wakeLock = null;
    var running = false;
    var startWall = 0;
    var elapsedOffset = 0;
    var lastElapsed = 0;
    var raf = 0;
    var intervalId = 0;
    var runner;

    function elapsedNow() {
      if (!running) return elapsedOffset;
      return elapsedOffset + (nowFn() - startWall);
    }

    function requestLock() {
      releaseLock();
      if (typeof navigator === 'undefined' || !navigator.wakeLock || !navigator.wakeLock.request) return;
      navigator.wakeLock.request('screen').then(function (lock) {
        wakeLock = lock;
        lock.addEventListener('release', function () { if (wakeLock === lock) wakeLock = null; });
      }).catch(function () { wakeLock = null; });
    }

    function releaseLock() {
      if (!wakeLock) return;
      try { wakeLock.release(); } catch (e) { /* */ }
      wakeLock = null;
    }

    function unlockAudio() {
      try {
        audio = sharedAudio();
        if (audio) { audio.resume(); audio.prime(); }
      } catch (e) { /* */ }
    }

    function tick() {
      var segs = opts.segments ? opts.segments() : [];
      var t = elapsedNow();
      var st = stateAt(t, segs);
      var gap = t - lastElapsed;
      var evs = catchUpBeeps(beepsBetween(lastElapsed, t, segs), gap, 1500);
      evs.forEach(function (ev) { playEvent(audio, ev); });
      lastElapsed = t;
      if (opts.onEvents) opts.onEvents(evs, st);
      if (opts.onRender) opts.onRender(st, running);
      if (st.done && running) stop(true);
    }

    function loop() {
      tick();
      if (running) {
        if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(loop);
      }
    }

    function start() {
      if (running) return;
      var segs = opts.segments ? opts.segments() : [];
      var st = stateAt(elapsedOffset, segs);
      if (st.done) {
        elapsedOffset = 0;
        lastElapsed = -1;
      }
      stopOthers(runner);
      unlockAudio();
      running = true;
      startWall = nowFn();
      if (lastElapsed < 0 || (elapsedOffset === 0 && lastElapsed === 0)) lastElapsed = -1;
      requestLock();
      tick();
      if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(loop);
      if (intervalId) clearInterval(intervalId);
      if (typeof setInterval === 'function') intervalId = setInterval(function () { if (running) tick(); }, 250);
    }

    function stop(done) {
      if (running) {
        elapsedOffset = elapsedNow();
        running = false;
      }
      if (raf && typeof cancelAnimationFrame === 'function') { cancelAnimationFrame(raf); raf = 0; }
      if (intervalId) { clearInterval(intervalId); intervalId = 0; }
      releaseLock();
      var segs = opts.segments ? opts.segments() : [];
      if (opts.onRender) opts.onRender(stateAt(elapsedOffset, segs), running);
    }

    function pause() { if (running) stop(false); }

    function reset() {
      running = false;
      elapsedOffset = 0;
      lastElapsed = 0;
      startWall = 0;
      if (raf && typeof cancelAnimationFrame === 'function') { cancelAnimationFrame(raf); raf = 0; }
      if (intervalId) { clearInterval(intervalId); intervalId = 0; }
      releaseLock();
      var segs = opts.segments ? opts.segments() : [];
      if (opts.onRender) opts.onRender(stateAt(0, segs), running);
    }

    function seekTo(ms, fireBoundary) {
      var segs = opts.segments ? opts.segments() : [];
      var total = sessionDuration(segs);
      ms = Math.max(0, Math.min(total, Number(ms) || 0));
      if (fireBoundary) lastElapsed = Math.max(-1, ms - 1);
      else lastElapsed = ms;
      elapsedOffset = ms;
      if (running) startWall = nowFn();
      tick();
    }

    /** Jump to just before the end of the current segment so end beeps and advance fire. */
    function skipToNext() {
      var segs = opts.segments ? opts.segments() : [];
      var st = stateAt(elapsedNow(), segs);
      if (st.done) return;
      var starts = segmentStarts(segs);
      var end = starts[st.index] + segs[st.index].durationMs;
      seekTo(end, true);
    }

    function onVis() {
      if (typeof document === 'undefined' || document.hidden) return;
      if (audio) audio.resume();
      if (running) { tick(); requestLock(); }
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);

    runner = {
      start: start,
      pause: pause,
      reset: reset,
      tick: tick,
      seekTo: seekTo,
      skipToNext: skipToNext,
      unlockAudio: unlockAudio,
      elapsedNow: elapsedNow,
      isRunning: function () { return running; },
      state: function () {
        return stateAt(elapsedNow(), opts.segments ? opts.segments() : []);
      }
    };
    activeRunners.push(runner);
    return runner;
  }

  return {
    HOLD_PRESETS: HOLD_PRESETS,
    REST_PRESETS: REST_PRESETS,
    PRACTICE_PRESETS: PRACTICE_PRESETS,
    formatClock: formatClock,
    clampInt: clampInt,
    canonicalLogName: canonicalLogName,
    namesMatch: namesMatch,
    findPreset: findPreset,
    buildHoldSegments: buildHoldSegments,
    buildCountdownSegments: buildCountdownSegments,
    middaySegments: middaySegments,
    sessionDuration: sessionDuration,
    segmentStarts: segmentStarts,
    stateAt: stateAt,
    beepsBetween: beepsBetween,
    catchUpBeeps: catchUpBeeps,
    toneFor: toneFor,
    createAudio: createAudio,
    sharedAudio: sharedAudio,
    isSoundOn: isSoundOn,
    setSoundOn: setSoundOn,
    playEvent: playEvent,
    createRunner: createRunner,
    stopOthers: stopOthers
  };
});
