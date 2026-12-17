# FocusFlow

FocusFlow is a local dashboard for logging time, running focus timers, tracking tasks, and reviewing activity trends.

## Start it

Double-click `run_project.bat`. On the first launch it installs the project’s locked dependencies, starts both parts of the app, and opens the dashboard in your browser.

Keep the two small command windows open while using FocusFlow; closing either one stops that part of the app. Your tracker data is stored locally in `backend/tracker_v2.db`.

## Verification for developers

From `frontend`, run `npm run lint` and `npm run build`.

From `backend`, run `npm test`.
