/* EMOM timer: wall-clock timing, mobile beeps, wake lock. Feature-isolated from logging. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Emom = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var root = typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : {});

  var DEFAULTS = {
    rounds: 7,
    exercises: [
      'Explosive pull-ups',
      'Decline push-ups',
      'Jump squats',
      'Hanging leg raises'
    ],
    intervalMs: 60000,
    leadMs: 3000
  };

  function normalizeConfig(cfg) {
    cfg = cfg || {};
    var rounds = Math.round(Number(cfg.rounds));
    if (!isFinite(rounds) || rounds < 1) rounds = DEFAULTS.rounds;
    if (rounds > 20) rounds = 20;
    var exercises = (Array.isArray(cfg.exercises) && cfg.exercises.length)
      ? cfg.exercises.slice()
      : DEFAULTS.exercises.slice();
    var intervalMs = Number(cfg.intervalMs);
    if (!isFinite(intervalMs) || intervalMs < 1000) intervalMs = DEFAULTS.intervalMs;
    var leadMs = cfg.leadMs == null ? DEFAULTS.leadMs : Number(cfg.leadMs);
    if (!isFinite(leadMs) || leadMs < 0) leadMs = DEFAULTS.leadMs;
    var minutesTotal = rounds * exercises.length;
    return {
      rounds: rounds,
      exercises: exercises,
      intervalMs: intervalMs,
      leadMs: leadMs,
      minutesTotal: minutesTotal,
      totalWorkMs: minutesTotal * intervalMs
    };
  }

  /** Elapsed ms since Start (wall clock), including the lead-in as the first leadMs. */
  function stateAt(elapsedMs, cfg) {
    var c = cfg && cfg.minutesTotal != null ? cfg : normalizeConfig(cfg);
    var t = Math.max(0, Number(elapsedMs) || 0);

    if (t < c.leadMs) {
      var leadRem = c.leadMs - t;
      return {
        phase: 'lead',
        round: 1,
        rounds: c.rounds,
        minuteIndex: 0,
        exerciseIndex: 0,
        exercise: c.exercises[0],
        nextExercise: c.exercises[1] || null,
        remainingMs: leadRem,
        remainingSec: Math.max(1, Math.ceil(leadRem / 1000)),
        elapsedMs: t,
        progress: c.leadMs ? (1 - leadRem / c.leadMs) : 1,
        done: false,
        label: 'Get ready'
      };
    }

    var work = t - c.leadMs;
    if (work >= c.totalWorkMs) {
      return {
        phase: 'done',
        round: c.rounds,
        rounds: c.rounds,
        minuteIndex: c.minutesTotal,
        exerciseIndex: c.exercises.length - 1,
        exercise: c.exercises[c.exercises.length - 1],
        nextExercise: null,
        remainingMs: 0,
        remainingSec: 0,
        elapsedMs: t,
        progress: 1,
        done: true,
        label: 'Session complete'
      };
    }

    var minuteIndex = Math.floor(work / c.intervalMs);
    var into = work % c.intervalMs;
    var remMs = c.intervalMs - into;
    var exerciseIndex = minuteIndex % c.exercises.length;
    var round = Math.floor(minuteIndex / c.exercises.length) + 1;
    var lastMinute = minuteIndex === c.minutesTotal - 1;
    return {
      phase: 'work',
      round: round,
      rounds: c.rounds,
      minuteIndex: minuteIndex,
      exerciseIndex: exerciseIndex,
      exercise: c.exercises[exerciseIndex],
      nextExercise: lastMinute ? null : c.exercises[(exerciseIndex + 1) % c.exercises.length],
      remainingMs: remMs,
      remainingSec: Math.max(1, Math.ceil(remMs / 1000)),
      elapsedMs: t,
      progress: into / c.intervalMs,
      done: false,
      label: 'Round ' + round + '/' + c.rounds
    };
  }

  /**
   * Beep events in (prevElapsedMs, nextElapsedMs].
   * countdown = 3-2-1 before each minute (and during lead-in);
   * minute = start of a work minute; final = session end.
   */
  function beepsBetween(prevElapsedMs, nextElapsedMs, cfg) {
    var c = cfg && cfg.minutesTotal != null ? cfg : normalizeConfig(cfg);
    var events = [];
    var k, n, t;
    for (k = 3; k >= 1; k--) {
      t = c.leadMs - k * 1000;
      if (t >= 0) events.push({ t: t, type: 'countdown', sec: k });
    }
    for (n = 0; n < c.minutesTotal; n++) {
      events.push({ t: c.leadMs + n * c.intervalMs, type: 'minute', minute: n });
    }
    for (n = 1; n <= c.minutesTotal; n++) {
      for (k = 3; k >= 1; k--) {
        events.push({ t: c.leadMs + n * c.intervalMs - k * 1000, type: 'countdown', sec: k });
      }
    }
    events.push({ t: c.leadMs + c.totalWorkMs, type: 'final' });

    var out = [];
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      if (ev.t > prevElapsedMs && ev.t <= nextElapsedMs) out.push(ev);
    }
    out.sort(function (a, b) { return a.t - b.t; });
    return out;
  }

  /** If a long gap skipped many beeps (backgrounded tab), keep only the latest, preferring final. */
  function catchUpBeeps(events, gapMs, thresholdMs) {
    if (!events || events.length <= 1) return events || [];
    if (gapMs == null || thresholdMs == null || gapMs <= thresholdMs) return events;
    for (var i = events.length - 1; i >= 0; i--) {
      if (events[i].type === 'final') return [events[i]];
    }
    return [events[events.length - 1]];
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
          // A near-silent blip during the user gesture unlocks iOS/Android audio.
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

  function toneFor(type) {
    if (type === 'countdown') return { freq: 880, duration: 0.25, volume: 0.85, vibrate: [80] };
    if (type === 'minute') return { freq: 1240, duration: 0.55, volume: 0.92, vibrate: [200, 80, 200] };
    return { freq: 620, duration: 1.1, volume: 0.95, vibrate: [400, 100, 400, 100, 400] };
  }

  function bind(root) {
    if (!root) return null;
    var $ = function (sel) { return root.querySelector(sel); };
    var audio = null;
    var wakeLock = null;
    var running = false;
    var startWall = 0;
    var elapsedOffset = 0;
    var lastElapsed = 0;
    var raf = 0;
    var intervalId = 0;
    var soundOn = true;

    function cfg() {
      var roundsInput = $('#emomRounds');
      var rounds = roundsInput ? Number(roundsInput.value) : DEFAULTS.rounds;
      return normalizeConfig({ rounds: rounds });
    }

    function elapsedNow() {
      if (!running) return elapsedOffset;
      return elapsedOffset + (Date.now() - startWall);
    }

    function render(st) {
      var status = $('#emomStatus');
      var clock = $('#emomClock');
      var ex = $('#emomExercise');
      var meta = $('#emomMeta');
      var bar = $('#emomBar');
      var startBtn = $('#emomStart');
      var roundsInput = $('#emomRounds');
      if (status) status.textContent = st.label;
      if (clock) {
        clock.textContent = st.done ? '✓' : String(st.remainingSec);
        clock.classList.toggle('warn', st.phase === 'lead');
        clock.classList.toggle('urgent', !st.done && st.phase === 'work' && st.remainingSec <= 3);
      }
      if (ex) {
        if (st.phase === 'lead') ex.textContent = 'First up: ' + st.exercise;
        else if (st.done) ex.textContent = 'Log your reps';
        else ex.textContent = st.exercise;
      }
      if (meta) {
        if (st.phase === 'work' && st.nextExercise) meta.textContent = 'Next: ' + st.nextExercise + ' · minute ' + (st.minuteIndex + 1) + ' of ' + (st.rounds * (cfg().exercises.length));
        else if (st.phase === 'work') meta.textContent = 'Last minute · minute ' + (st.minuteIndex + 1) + ' of ' + (st.rounds * (cfg().exercises.length));
        else if (st.done) meta.textContent = st.rounds + ' rounds complete';
        else meta.textContent = '3-2-1, then the first minute starts';
      }
      if (bar) bar.style.width = Math.min(100, Math.max(0, st.progress * 100)) + '%';
      if (startBtn) startBtn.textContent = running ? 'Pause' : (elapsedOffset > 0 && !st.done ? 'Resume' : 'Start');
      if (roundsInput) roundsInput.disabled = running;
      root.classList.toggle('running', running);
      root.classList.toggle('done', st.done);
    }

    function playEvent(ev) {
      if (root.TimerEngine && !root.TimerEngine.isSoundOn()) return;
      if (!soundOn) return;
      var tone = toneFor(ev.type);
      if (audio) audio.play(tone.freq, tone.duration, tone.volume);
      try {
        if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(tone.vibrate);
      } catch (e) { /* no vibration */ }
    }

    function tick() {
      var c = cfg();
      var now = elapsedNow();
      var st = stateAt(now, c);
      var gap = now - lastElapsed;
      var evs = catchUpBeeps(beepsBetween(lastElapsed, now, c), gap, 1500);
      evs.forEach(playEvent);
      lastElapsed = now;
      render(st);
      if (st.done && running) stop(true);
    }

    function loop() {
      tick();
      if (running) raf = requestAnimationFrame(loop);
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
        if (root.TimerEngine && root.TimerEngine.sharedAudio) {
          audio = root.TimerEngine.sharedAudio();
        } else if (!audio) {
          var C = getAudioContextClass();
          if (C) audio = createAudio(new C());
        }
        if (audio) { audio.resume(); audio.prime(); }
      } catch (e) { /* audio unavailable */ }
    }

    function start() {
      if (running) return;
      try { document.dispatchEvent(new CustomEvent('tracker:timer-start', { detail: { source: 'emom' } })); } catch (eStart) { /* */ }
      if (root.TimerEngine && root.TimerEngine.stopOthers) root.TimerEngine.stopOthers(null);
      var st = stateAt(elapsedOffset, cfg());
      if (st.done) {
        elapsedOffset = 0;
        lastElapsed = -1;
      }
      unlockAudio();
      running = true;
      startWall = Date.now();
      if (lastElapsed < 0 || elapsedOffset === 0 && lastElapsed === 0) lastElapsed = -1;
      requestLock();
      tick(); // fires the first 3-beep during the tap
      raf = requestAnimationFrame(loop);
      if (intervalId) clearInterval(intervalId);
      intervalId = setInterval(function () { if (running) tick(); }, 250);
    }

    function stop(done) {
      if (running) {
        elapsedOffset = elapsedNow();
        running = false;
      }
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      if (intervalId) { clearInterval(intervalId); intervalId = 0; }
      releaseLock();
      render(stateAt(elapsedOffset, cfg()));
    }

    function pause() { if (running) stop(false); }

    function reset() {
      running = false;
      elapsedOffset = 0;
      lastElapsed = 0;
      startWall = 0;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      if (intervalId) { clearInterval(intervalId); intervalId = 0; }
      releaseLock();
      render(stateAt(0, cfg()));
    }

    function onVis() {
      if (typeof document === 'undefined') return;
      if (document.hidden) return;
      if (audio) audio.resume();
      if (running) {
        tick();
        requestLock();
      }
    }

    var startBtn = $('#emomStart');
    var resetBtn = $('#emomReset');
    var soundBtn = $('#emomSound');
    var roundsInput = $('#emomRounds');

    if (startBtn) startBtn.addEventListener('click', function () {
      if (running) pause();
      else start();
    });
    if (resetBtn) resetBtn.addEventListener('click', reset);
    if (soundBtn) {
      soundBtn.addEventListener('click', function () {
        soundOn = !soundOn;
        if (root.TimerEngine) root.TimerEngine.setSoundOn(soundOn);
        soundBtn.classList.toggle('on', soundOn);
        soundBtn.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
        soundBtn.textContent = soundOn ? 'Beeps on' : 'Beeps off';
        var tmSound = document.getElementById('tmSound');
        if (tmSound) {
          tmSound.classList.toggle('on', soundOn);
          tmSound.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
          tmSound.textContent = soundOn ? 'Beeps on' : 'Beeps off';
        }
        if (soundOn) unlockAudio();
      });
      soundBtn.classList.add('on');
      soundBtn.setAttribute('aria-pressed', 'true');
    }
    if (roundsInput) {
      roundsInput.value = String(DEFAULTS.rounds);
      roundsInput.addEventListener('change', function () {
        if (!running) render(stateAt(elapsedOffset, cfg()));
      });
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVis);
      document.addEventListener('tracker:timer-start', function (e) {
        var src = e.detail && e.detail.source;
        if (src && src !== 'emom' && running) pause();
      });
    }

    render(stateAt(0, cfg()));
    return { start: start, pause: pause, reset: reset, tick: tick, state: function () { return stateAt(elapsedNow(), cfg()); } };
  }

  return {
    DEFAULTS: DEFAULTS,
    normalizeConfig: normalizeConfig,
    stateAt: stateAt,
    beepsBetween: beepsBetween,
    catchUpBeeps: catchUpBeeps,
    toneFor: toneFor,
    bind: bind
  };
});
