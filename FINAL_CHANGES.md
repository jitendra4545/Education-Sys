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
