/* Hold, rest, practice and midday timers. Uses TimerEngine; does not change workout save flow. */
(function (root) {
  'use strict';
  if (!root.TimerEngine) return;
  var T = root.TimerEngine;

  function bind(card) {
    if (!card) return null;
    var $ = function (sel) { return card.querySelector(sel); };
    var $$ = function (sel) { return card.querySelectorAll(sel); };
    var mode = 'emom';
    var holdId = 'hs';
    var restSec = 60;
    var practiceId = 'kickups';
    var logNoteTimer;

    function currentSegments() {
      if (mode === 'hold') {
        var preset = T.findPreset(holdId);
        var durationSec = holdId === 'custom' ? T.clampInt($('#tmHoldSec') && $('#tmHoldSec').value, 1, 3600, 30) : preset.durationSec;
        var sets = T.clampInt($('#tmHoldSets') && $('#tmHoldSets').value, 1, 20, preset.sets);
        var gap = T.clampInt($('#tmHoldRest') && $('#tmHoldRest').value, 0, 600, preset.restSec);
        var name = holdId === 'custom' ? (($('#tmHoldName') && $('#tmHoldName').value.trim()) || 'Custom hold') : preset.name;
        return T.buildHoldSegments({
          name: name,
          durationSec: durationSec,
          sets: sets,
          restSec: gap,
          leadMs: 3000,
          perSide: !!preset.perSide,
          logAs: preset.logAs || name
        });
      }
      if (mode === 'rest') {
        var rs = T.clampInt($('#tmRestSec') && $('#tmRestSec').value, 1, 600, restSec);
        return T.buildCountdownSegments({ name: 'Rest', durationSec: rs, leadMs: 0, kind: 'rest' });
      }
      if (mode === 'practice') {
        var p = T.PRACTICE_PRESETS[0];
        for (var i = 0; i < T.PRACTICE_PRESETS.length; i++) if (T.PRACTICE_PRESETS[i].id === practiceId) p = T.PRACTICE_PRESETS[i];
        var dur = practiceId === 'custom' ? T.clampInt($('#tmPracticeMin') && (Number($('#tmPracticeMin').value) * 60), 10, 7200, 180) : p.durationSec;
        var pname = practiceId === 'custom' ? (($('#tmPracticeName') && $('#tmPracticeName').value.trim()) || 'Practice') : p.name;
        return T.buildCountdownSegments({
          name: pname,
          durationSec: dur,
          leadMs: 3000,
          kind: 'work',
          logAs: p.logAs || pname
        });
      }
      if (mode === 'midday') return T.middaySegments();
      return [];
    }

    function setLogNote(text) {
      var el = $('#tmLogNote');
      if (!el) return;
      el.textContent = text || '';
      if (logNoteTimer) clearTimeout(logNoteTimer);
      if (text) logNoteTimer = setTimeout(function () { el.textContent = ''; }, 4000);
    }

    function prefill(name, seconds) {
      if (!name || !seconds) return;
      var ev;
      try {
        ev = new CustomEvent('tracker:prefill-set', { detail: { name: name, seconds: seconds }, bubbles: true });
      } catch (e) {
        ev = document.createEvent('CustomEvent');
        ev.initCustomEvent('tracker:prefill-set', true, true, { name: name, seconds: seconds });
      }
      document.dispatchEvent(ev);
    }

    function render(st, running) {
      if (mode === 'emom') return;
      var status = $('#tmStatus');
      var clock = $('#tmClock');
      var cue = $('#tmCue');
      var meta = $('#tmMeta');
      var bar = $('#tmBar');
      var startBtn = $('#tmStart');
      var nextBtn = $('#tmNext');
      if (!st) st = runner.state();
      var segSec = st.segment ? Math.round(st.segment.durationMs / 1000) : st.remainingSec;
      if (status) status.textContent = st.done ? 'Done' : st.label;
      if (clock) {
        clock.textContent = st.done ? '✓' : T.formatClock(st.remainingSec, segSec);
        clock.classList.toggle('warn', st.phase === 'lead' || st.phase === 'rest');
        clock.classList.toggle('urgent', !st.done && st.phase !== 'lead' && st.remainingSec <= 3);
      }
      if (cue) {
        if (st.done) cue.textContent = mode === 'midday' ? 'Midday session complete' : (st.name ? st.name + ' complete' : 'Complete');
        else cue.textContent = st.cue || st.name || '';
      }
      if (meta) {
        if (st.done) meta.textContent = mode === 'midday' ? 'Nice work. Back to your day.' : '';
        else if (st.next) meta.textContent = 'Next: ' + (st.next.cue || st.next.name) + (st.remainingTotalSec ? ' · ' + T.formatClock(st.remainingTotalSec, st.remainingTotalSec) + ' left' : '');
        else meta.textContent = st.remainingTotalSec && st.remainingTotalSec !== st.remainingSec ? T.formatClock(st.remainingTotalSec, st.remainingTotalSec) + ' left' : (st.awaitNext ? 'Tap Next when the reps are done' : '');
      }
      if (bar) {
        var frac = st.done ? 1 : (st.phase === 'lead' || mode === 'midday' ? st.progress : st.segmentProgress);
        bar.style.width = Math.min(100, Math.max(0, (frac || 0) * 100)) + '%';
      }
      if (startBtn) startBtn.textContent = running ? 'Pause' : (runner.elapsedNow() > 0 && !st.done ? 'Resume' : 'Start');
      if (nextBtn) nextBtn.hidden = mode !== 'midday' || st.done || st.phase === 'lead';
      var disable = !!running;
      $$('#tmHoldControls input, #tmPracticeControls input').forEach(function (el) { el.disabled = disable; });
      $$('.tm-presets button, .tm-rest-presets button').forEach(function (el) { el.disabled = disable; });
      card.classList.toggle('running', !!running);
      card.classList.toggle('done', !!st.done);
    }

    var runner = T.createRunner({
      segments: currentSegments,
      onRender: render,
      onEvents: function (evs) {
        evs.forEach(function (ev) {
          if ((ev.type === 'end' || ev.type === 'final-log') && ev.logAs && ev.logSeconds) {
            prefill(ev.logAs, ev.logSeconds);
            setLogNote('Logged ' + ev.logSeconds + 's as the next set of ' + ev.logAs + '.');
          }
        });
      }
    });

    function showMode(next) {
      if (next === mode) return;
      if (runner.isRunning()) runner.pause();
      if (next !== 'emom' && root.Emom && typeof Event === 'function') {
        try { document.dispatchEvent(new CustomEvent('tracker:timer-start', { detail: { source: next } })); } catch (e) { /* */ }
      }
      mode = next;
      $$('#timerModes button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-mode') === mode); });
      var emomPane = $('#emomTimer') || document.getElementById('emomTimer');
      var other = $('#tmOther');
      if (emomPane) emomPane.hidden = mode !== 'emom';
      if (other) other.hidden = mode === 'emom';
      if (mode !== 'emom') {
        $('#tmHoldControls').hidden = mode !== 'hold';
        $('#tmRestControls').hidden = mode !== 'rest';
        $('#tmPracticeControls').hidden = mode !== 'practice';
        $('#tmMiddayIntro').hidden = mode !== 'midday';
        runner.reset();
        render(runner.state(), false);
      }
    }

    function syncHoldPreset() {
      var p = T.findPreset(holdId);
      $$('#tmHoldPresets button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-id') === holdId); });
      if ($('#tmHoldSec')) $('#tmHoldSec').value = String(p.durationSec);
      if ($('#tmHoldSets')) $('#tmHoldSets').value = String(p.sets);
      if ($('#tmHoldRest')) $('#tmHoldRest').value = String(p.restSec);
      var custom = $('#tmHoldCustom');
      if (custom) custom.hidden = holdId !== 'custom';
      if (!runner.isRunning()) { runner.reset(); render(runner.state(), false); }
    }

    function syncRestPreset() {
      $$('#tmRestPresets button').forEach(function (b) { b.classList.toggle('on', Number(b.getAttribute('data-sec')) === restSec); });
      if ($('#tmRestSec')) $('#tmRestSec').value = String(restSec);
      if (!runner.isRunning()) { runner.reset(); render(runner.state(), false); }
    }

    function syncPractice() {
      $$('#tmPracticePresets button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-id') === practiceId); });
      var custom = $('#tmPracticeCustom');
      if (custom) custom.hidden = practiceId !== 'custom';
      if (!runner.isRunning()) { runner.reset(); render(runner.state(), false); }
    }

    function syncSoundBtn(btn) {
      if (!btn) return;
      var on = T.isSoundOn();
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.textContent = on ? 'Beeps on' : 'Beeps off';
    }

    if ($('#timerModes')) {
      $('#timerModes').addEventListener('click', function (e) {
        var b = e.target.closest('button[data-mode]');
        if (b) showMode(b.getAttribute('data-mode'));
      });
    }
    if ($('#tmHoldPresets')) {
      $('#tmHoldPresets').addEventListener('click', function (e) {
        var b = e.target.closest('button[data-id]');
        if (!b || runner.isRunning()) return;
        holdId = b.getAttribute('data-id');
        syncHoldPreset();
      });
    }
    if ($('#tmRestPresets')) {
      $('#tmRestPresets').addEventListener('click', function (e) {
        var b = e.target.closest('button[data-sec]');
        if (!b || runner.isRunning()) return;
        restSec = Number(b.getAttribute('data-sec'));
        syncRestPreset();
      });
    }
    if ($('#tmPracticePresets')) {
      $('#tmPracticePresets').addEventListener('click', function (e) {
        var b = e.target.closest('button[data-id]');
        if (!b || runner.isRunning()) return;
        practiceId = b.getAttribute('data-id');
        syncPractice();
      });
    }
    ['tmHoldSec', 'tmHoldSets', 'tmHoldRest', 'tmRestSec', 'tmPracticeMin'].forEach(function (id) {
      var el = $('#' + id);
      if (el) el.addEventListener('change', function () {
        if (id === 'tmRestSec') restSec = T.clampInt(el.value, 1, 600, restSec);
        if (!runner.isRunning()) { runner.reset(); render(runner.state(), false); }
      });
    });

    if ($('#tmStart')) $('#tmStart').addEventListener('click', function () {
      if (runner.isRunning()) runner.pause();
      else {
        try { document.dispatchEvent(new CustomEvent('tracker:timer-start', { detail: { source: mode } })); } catch (e) { /* */ }
        runner.start();
      }
    });
    if ($('#tmReset')) $('#tmReset').addEventListener('click', function () { runner.reset(); });
    if ($('#tmNext')) $('#tmNext').addEventListener('click', function () {
      if (!runner.isRunning()) {
        try { document.dispatchEvent(new CustomEvent('tracker:timer-start', { detail: { source: mode } })); } catch (e) { /* */ }
        runner.start();
      }
      runner.skipToNext();
    });
    if ($('#tmSound')) {
      $('#tmSound').addEventListener('click', function () {
        T.setSoundOn(!T.isSoundOn());
        syncSoundBtn($('#tmSound'));
        var emomSound = document.getElementById('emomSound');
        if (emomSound) {
          emomSound.classList.toggle('on', T.isSoundOn());
          emomSound.setAttribute('aria-pressed', T.isSoundOn() ? 'true' : 'false');
          emomSound.textContent = T.isSoundOn() ? 'Beeps on' : 'Beeps off';
        }
        if (T.isSoundOn()) runner.unlockAudio();
      });
      syncSoundBtn($('#tmSound'));
    }

    document.addEventListener('tracker:prefill-result', function (e) {
      var d = e.detail || {};
      if (d.ok) setLogNote('Logged ' + d.seconds + 's as set ' + d.set + ' of ' + d.name + '.');
      else setLogNote('');
    });

    document.addEventListener('tracker:timer-start', function (e) {
      var src = e.detail && e.detail.source;
      if (src && src !== mode && runner.isRunning()) runner.pause();
      if (src && src !== 'emom' && src !== mode) { /* other */ }
    });

    syncHoldPreset();
    syncRestPreset();
    syncPractice();
    showMode('emom');

    return {
      setMode: function (m) { showMode(m); },
      start: function () { runner.start(); },
      runner: runner
    };
  }

  var api = { bind: bind, setMode: function (m) { if (api._ctl) api._ctl.setMode(m); } };
  var _bind = bind;
  api.bind = function (card) { api._ctl = _bind(card); return api._ctl; };
  root.Timers = api;
})(typeof self !== 'undefined' ? self : this);
