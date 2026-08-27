# Final additions

## Cloudinary
- School registration logo uploads through the Express API.
- School Admin logo and principal signature uploads through the Express API.
- Student document uploads through the Express API.
- MongoDB stores Cloudinary secure URLs/public IDs, not base64 file payloads.
- Student document deletion also removes the Cloudinary asset when a public ID is available.
- Cloudinary credentials remain backend-only.
- Receipt/report-card PDF generation fetches Cloudinary images and embeds the school logo/signature in the generated PDF.

## Calendar
- Calendar navigation is visible to Administrator, School Admin and Teacher.
- Administrator can create global events for every school or target a specific school.
- School Admin can create/edit/delete its own holidays/events/exams/meetings/reminders.
- Teacher can view school and global events but cannot modify them.
- Month navigation, multi-day display and upcoming event list are included.
- Calendar records are stored in MongoDB and subscription/access rules are enforced server-side.

## Final sidebar usability adjustment

- The sidebar shell remains fixed to the viewport.
- The navigation list now scrolls independently when there are more modules than fit vertically.
- Settings, Privacy, sync status, user profile, and Logout remain pinned and visible at the bottom.
- Mobile sidebar navigation supports touch scrolling.

## Bulk school onboarding import
- School Admin can now bulk-import existing Students and Teachers instead of entering records one by one.
- Import is available from both the Students and Teachers modules without changing the approved UI.
- Supported uploads: `.xlsx`, `.xls`, and `.csv`.
- The in-app **Excel format** download creates one workbook with `Instructions`, `Students`, and `Teachers` sheets.
- Separate Student CSV and Teacher CSV templates are also downloadable in-app.
- Excel workbooks can import students and teachers together in one operation; CSV files auto-detect whether they contain students or teachers.
- The import preview shows detected sheets, row counts, sample rows, validation errors/warnings, and duplicate counts before saving.
- School Admin chooses whether matching records are skipped or updated.
- Student matching uses Admission No. Teacher matching uses Employee ID or Email.
- New teachers with no password in the spreadsheet receive a generated temporary password. After import, School Admin can download a CSV containing generated teacher login credentials.
- Student annual fees remain fully flexible per row. Fee plan, fee start month, installment mode, and custom planned installment can all be migrated.
- Invalid rows are not converted into records; valid rows can still be imported.
- The completed import persists through the existing Redux/API/MongoDB workflow and creates an Audit entry.
- Bulk import requires an online connection at the final save step so newly created teacher login accounts are synchronized securely with the backend.

## Administrator revenue analytics

- Administrator Overview now totals all manually recorded school `subscriptionPayments`.
- `Payments received` includes both onboarding and subscription/renewal payments.
- `Renewal revenue` and `Onboarding received` are shown separately.
- Added a rolling 12-month platform revenue bar chart.
- Added onboarding-vs-renewal revenue donut chart.
- Added school-access status donut chart.
- School Network rows now show the total platform payment received from each school.
- All figures update automatically from the same billing records used by Schools -> Billing.

## School Admin Analytics

A new School Admin-only `Analytics` navigation item provides:

- Academic-year selector.
- Student count for the selected academic year.
- Attendance percentage and Present/Absent/Late/Leave composition.
- Monthly attendance bar chart.
- Academic average calculated from saved marks.
- Exam-by-exam performance bar chart.
- Fee collection total and monthly collection bar chart.
- Year-over-year grouped comparison of attendance and academic performance.

Analytics are derived from existing attendance, marks, exams, students and payment records; there is no duplicate analytics data store.

## Scale, caching and abuse protection

- Added optional Redis cache-aside storage for school state, Administrator state, calendars and short-lived school subscription metadata.
- Added cache TTL jitter and Redis single-flight locks to reduce cache stampedes on popular keys.
- Added immediate cache invalidation after relevant school/workspace/calendar writes.
- Added bounded in-process fallback caching for development or temporary Redis outages.
- Added Redis-backed distributed API/login/write/upload rate limiting when Redis is configured.
- Added separate account and network login throttles and a password-reset limiter.
- Added MongoDB connection-pool configuration and compound indexes for tenant/role/calendar/subscription queries.
- Replaced the single large workspace document as the primary storage path with partitioned `WorkspaceSection` documents per school (`students`, `teachers`, `attendance`, `payments`, `marks`, etc.). Existing workspaces are lazily migrated and can be proactively migrated with `npm run migrate:workspaces`.
- Section checksums prevent unchanged school modules from being rewritten on every Redux state save.
- Administrator tenant updates are diffed so saving one school's billing/configuration no longer rewrites every school sent by the frontend state.
- School Admin writes no longer resynchronize all login accounts unless teacher records actually changed.
- Added Express response compression and Nginx gzip.
- Added HPP protection, structured Pino request logging, request IDs, strong ETags, liveness/readiness probes, graceful shutdown, and an Administrator-only `/api/system/stats` operations endpoint.
- Included Redis in both Docker Compose files as an ephemeral LRU cache; MongoDB remains the source of truth.
- Added `SCALING.md` and a configurable k6 smoke/load-test script.


## EduPro login and subscription UX final pass
- Expired/pending/suspended school users now authenticate successfully, then see a blocking EduPro Team renewal/contact modal.
- Operational school APIs remain server-protected until Administrator restores access.
- Added manual support contact (`SUPPORT_PHONE` / `VITE_SUPPORT_PHONE`, demo default +91 90000 00000).
- Added `Check access again` so renewed schools can restore access without entering credentials again.
- Invalid password/login failures now display a dedicated popup instead of disappearing into a toast.
- Rebuilt the public login page into an EduPro product landing/sign-in experience with service highlights and subtle motion.
- Existing school-management modules and workflows were otherwise left unchanged.

## Subscription plans, student caps, and billing cycles
- Added Administrator-controlled subscription plans: Starter, Growth, Pro, and Custom.
- Default editable example pricing is included only as a starting point:
  - Starter: 200 students — Monthly ₹1,999 / Quarterly ₹5,499 / Half-Yearly ₹9,999 / Yearly ₹17,999.
  - Growth: 500 students — Monthly ₹3,999 / Quarterly ₹10,999 / Half-Yearly ₹19,999 / Yearly ₹35,999.
  - Pro: 1,000 students — Monthly ₹6,999 / Quarterly ₹18,999 / Half-Yearly ₹34,999 / Yearly ₹64,999.
  - Custom: Administrator chooses both the student cap and pricing.
- Subscription fee remains manually editable by Administrator, so these prices can be changed per school without code changes.
- Added Monthly, Quarterly, Half-Yearly, Yearly, and Custom subscription tenure calculations.
- Student caps are enforced in both the UI and backend. School Admin cannot add or bulk-import active students past the assigned plan limit.
- Administrator cannot downgrade a school below its current active-student usage.
- Student register now shows current plan usage (for example 184 / 200).
- Administrator school/billing screens show plan name, student cap, billing cycle, configured price, and current usage.
- Existing pre-plan school records fall back to Growth / 500 students for backward compatibility until Administrator explicitly changes their plan.

## Final UI polish pass

- Kept all existing EduPro functionality and business logic unchanged.
- Made the public/home/login experience explicitly viewport-scrollable on desktop and mobile.
- Added subtle, accessibility-aware transitions for pages, panels, cards, buttons, tables, charts, navigation and dialogs.
- Improved focus states for form controls.
- Made all dialogs viewport-safe with their own scrolling for long content.
- Student profile/history dialogs now render through a React portal directly into `document.body`, so opening a student near the bottom of a long list displays the dialog in the current viewport instead of being tied to the list's DOM/scroll position.
- Added `prefers-reduced-motion` handling so motion can be disabled automatically for users who request it.

## Final viewport popup + login responsiveness pass

- Applied viewport-fixed behavior to every existing `.backdrop` dialog, including student profiles, fee payment, receipts, teacher forms, attendance/history, marks, reports, calendar, billing, settings, search, notifications, import, privacy, login errors and subscription access dialogs.
- Removed transform-based entrance animations from parent page/surface containers because transformed ancestors can cause fixed dialogs to anchor to long scrolled content instead of the current viewport. The visual fade animation remains.
- Long dialogs now scroll internally and keep their header/close control and footer actions reachable.
- Mobile dialogs use the available dynamic viewport height and touch scrolling.
- Login/public homepage now uses natural page height and responsive single-column layout on tablet/mobile, with responsive service cards, typography, proof items and form sizing.
- No data, permissions, APIs, subscription logic, fees, attendance, academics or other business functionality was changed.

## Final responsive login + credential continuity pass
- Replaced the large marketing-heavy login with a compact two-column sign-in page.
- On tablet/mobile the sign-in form is rendered first and the supporting product copy follows below it.
- Removed the pre-filled Administrator email so School Admin/Teacher users do not accidentally submit the wrong account.
- Login email is trimmed and normalized before submission.
- Added clearer inactive-account vs invalid-credential responses.
- Existing MongoDB password hashes remain unchanged across code deployments; README now documents how to keep the same database/API environment when deploying a new build.

## Global API request-state UX
- Every request routed through `frontend/src/lib/api.ts` now reports its lifecycle globally.
- GET/read calls show a compact loading status without blocking navigation.
- POST/PUT/PATCH/DELETE/upload calls show a loading status and temporarily guard the viewport against duplicate submissions.
- Mutation completions show a short success confirmation; failures show the returned API/network error.
- Requests have a 30-second frontend timeout by default (`VITE_API_TIMEOUT_MS`) so a stalled network cannot leave the UI loading forever.
- Uploads use the same lifecycle handling as JSON API calls.
- Existing feature-specific toasts and business logic are unchanged.

## Production V1 hardening additions (August 2026)

The existing EduPro/EduFlow workflows were preserved. This release adds the following isolated production features without replacing the current student, attendance, marks, fee-payment, receipt, report-card, subscription, or role-permission flows:

1. Secure Email/OTP password recovery using a short-lived, hashed one-time code and a generic response that does not reveal whether an email is registered.
2. Critical automated server tests for password policy, tenant isolation, teacher-owned writes, subscription access, renewal thresholds, optional fees, and timetable conflict/validation rules.
3. School Admin class/section timetable management with teacher and class/section overlap protection.
4. Teacher **My Timetable** view, server-filtered to the logged-in teacher.
5. Optional one-time admission fee using the existing installment/payment/receipt pipeline.
6. Optional academic-year vehicle/transport fee using the existing installment/payment/receipt pipeline.
7. Subscription expiry banner with **Renew now** action for active subscriptions inside the final 30 days.
8. Automated email renewal reminders exactly at 30, 15, 7, and 1 day before access expiry; reminder keys are persisted to prevent duplicate sends.
9. Operational monitoring for API 5xx responses, MongoDB/Redis health, process-level failures, email/reminder failures, plus Administrator system-health visibility.
10. Webhook and/or email alert destinations can be configured without adding another runtime npm dependency.

### Required production configuration for these additions

- `RESEND_API_KEY` — email delivery provider API key.
- `EMAIL_FROM` — verified sender, for example `EduPro <no-reply@yourdomain.com>`.
- `OTP_SECRET` — separate long random secret; do not reuse a sample value.
- Configure at least one of `ALERT_WEBHOOK_URL` or `ALERT_EMAIL` for external operational alerts.
- Keep `SUPPORT_PHONE` set to the actual renewal/support number shown by EduPro.

### Verification commands

```bash
npm ci --prefix server
npm ci --prefix frontend
npm test
npm run build
```

The included critical test suite can be run with `npm test` from the project root.

### Password recovery hardening details

- OTPs are generated cryptographically, stored only as HMAC hashes, expire automatically, and are single-use.
- Recovery requests use generic responses to avoid account enumeration.
- Route/IP rate limiting plus a per-account resend cooldown reduce OTP abuse.
- Incorrect OTP attempts are capped.
- Successful password reset/change increments the account password version, invalidating previously issued JWT sessions.

## Administrator Sales CRM + Welcome / Subscription Receipts

- Added Administrator-only School Sales CRM persisted in MongoDB.
- Added LEAD, CONTACTED, MEETING SCHEDULED, DEMO COMPLETED, TRIAL, FOLLOW-UP, WON, LOST, and RENEWAL stages.
- LOST stage requires a structured lost-sale reason.
- Added follow-up date, estimated students, source, contact details, notes and lead filtering.
- Added pipeline-by-stage and lost-reason summaries.
- New school registration automatically links a matching prospect and marks it WON.
- Added automatic EduPro welcome-certificate PDF generation when an institution is registered, plus re-download from the institution table/onboarding modal.
- Added automatic EduPro onboarding/subscription payment receipt PDF generation when Administrator records payment, plus receipt re-download from billing history.
- Added Administrator founder/authorized-signatory name and signature upload; the saved signature is printed on welcome certificates and platform payment receipts.
- Founder signature settings are Administrator-only and do not appear in School Admin/Teacher state.
- Added sales CRM validation test; critical test suite now contains 11 passing tests.

## Administrator + school analytics and 12-hour session hardening (27 Aug 2026)

- Added Administrator **Analytics** navigation with a protected aggregate endpoint (`GET /api/system/admin-analytics`).
- Administrator can see schools with recorded payments, billing-current schools, onboarding/renewal pending schools, expected pending amounts, total platform revenue, latest payment and access expiry.
- Added school-level aggregate performance drill-down: active students/teachers, attendance %, academic average, school fee collection, monthly attendance, monthly academic activity, monthly fee collection and admissions.
- Platform Administrator still receives no individual student/teacher/payment records; the backend returns aggregate metrics only.
- School Admin Analytics now includes an academic-year + month selector and a focused monthly snapshot for attendance, school fee collection, academic average and admissions.
- JWT login lifetime is fixed at 12 hours. The frontend schedules logout from the token `exp` value and also reacts to authenticated API/upload `401` responses by clearing local auth and returning to Login.
- App bootstrap now clears stale local sessions when the backend reports an expired/invalid token.
- Critical backend regression suite expanded to 13 tests, including platform billing-state and aggregate school-performance rules.
