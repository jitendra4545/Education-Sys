# EduFlow production online changes

This build was hardened around an online-only workflow.

- All standard dialogs are rendered through a document-body portal so Add Student, Add Teacher, Register School, payment, academic, settings and other dialogs stay above the sidebar and viewport stacking contexts.
- Operational state is no longer stored in the legacy localStorage database or IndexedDB snapshot. Startup removes those legacy stores and old EduFlow caches.
- The installable service worker is network-only; it does not intercept or cache app/API requests.
- Attendance, fees, registrations, teachers, marks, school configuration, subscription records, document links and bulk imports now wait for the server state write before reporting success.
- A global API activity layer shows loading, server-confirmed success and error feedback. Write requests also receive a temporary interaction guard to reduce duplicate submissions.
- When the browser is offline the operational workspace is blocked rather than queuing changes. If the backend cannot load live state, EduFlow shows a retry screen instead of opening cached operational data.
- Legacy syncQueue/synced fields were removed from frontend state, server workspace sections and seed data.

## Verification

Server JavaScript files pass `node --check`. The frontend TSX was syntax-parsed with the system TypeScript compiler. A full `npm run build` could not be completed in this sandbox because the uploaded `frontend/node_modules` contains empty/incomplete `@types` packages and dependency reinstallation timed out. Run `npm ci && npm run build` in CI/your deployment environment before release.

## Deployment hardening

- Backend production `npm start` now runs `node src/index.js`; `nodemon` is development-only.
- Frontend and backend Docker builds use `npm ci` for reproducible lockfile-based installs.
- Generated TypeScript build cache files are excluded from source control/release packaging.
