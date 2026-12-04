# Calisthenics Tracker

Personal, mobile-first tracker for workouts, food and body weight, with dashboard charts and weekly reports.

- Static site (no build): `index.html`, `logic.js`, `app.js`, `style.css`, Chart.js from CDN.
- **No personal data lives in this repo.** All data is in a private repo (`fitness-data/data.json`), read and written through the GitHub Contents API with a fine-grained token kept only in your browser's localStorage.

## Token setup
GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token →
Repository access: *Only select repositories* → `fitness-data` → Permissions: **Contents: Read and write** → Generate, then paste into the app.

## Features

- Protein and calorie rings against targets (defaults: 140 g protein, 1,600–1,700 kcal), with extra-activity burn shown next to calories.
- Weight trend with a 7-day moving average; home and camp-clinic weigh-ins are separate series and never mixed.
- Progression charts for dips, pseudo planche, handstand hold time and EMOM reps (uses structured sets when present, otherwise best-effort parsing of workout notes).
- Rest-day tracker (Sunday week start, Africa/Cairo): target 2 rest days a week; warns before a 3rd training day in a row and when rest goes over 2 days.
- Timers on the Workout tab (EMOM, timed holds, rest, practice blocks, and the 10-minute midday posture + core session): wall-clock timing (stays accurate if the phone throttles the tab), 3-2-1 countdown beeps, a longer beep at the start and end of an interval, vibration where the phone allows it, and a screen wake lock while a timer runs. A finished hold can fill the next seconds box in the workout log when that exercise is already on the form.
- Food favourites (usual breakfast, Zero bar, egg, 200 g cottage cheese) and an extra-activity log.

Data stays in the private `fitness-data` repo. The `data.py` CLI there (and the trainer-bot copy) can log the new optional fields.

## Update 2026-12-04
- **Personal bests** card on Home: best set per exercise (left/right logged separately are merged for display only), "New this week" list, and added load (+kg written in the exercise name).
- **Last 14 days: protein & calories vs target** charts with averages and days on target.
- **Exercise progress** picker groups L/R and +kg variants; red dots mark new bests; added load gets its own axis.
- **Start from last session**: on the workout form, load the exercises and sets from your previous session of the same plan day, then adjust.
- **Recent foods** chips (horizontal scroll) fill the food form with a recently logged meal.
- **Timers** on the Workout tab are collapsed by default so the log form is at the top; "Start midday posture + core" opens them.
- **History** is grouped by day with that day's protein/kcal, has a search box, shows 14 days at a time, and tucks long workout notes under "Notes".
- Exercise names in the workout form wrap instead of being cut off.
- All changes are display-only or form helpers: the data.json schema is unchanged.
