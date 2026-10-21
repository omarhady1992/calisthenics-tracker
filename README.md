# Calisthenics Tracker

Personal, mobile-first tracker for workouts, food and body weight, with dashboard charts and weekly reports.

- Static site (no build): `index.html`, `logic.js`, `app.js`, `style.css`, Chart.js from CDN.
- **No personal data lives in this repo.** All data is in a private repo (`fitness-data/data.json`), read and written through the GitHub Contents API with a fine-grained token kept only in your browser's localStorage.

## Token setup
GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token →
Repository access: *Only select repositories* → `fitness-data` → Permissions: **Contents: Read and write** → Generate, then paste into the app.
