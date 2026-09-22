# EduPro — Daily Work release

This release includes the previous automatic Sunday/Indian-holiday calendar and institution-neutral updates, plus the four requested daily-work features and responsive UI improvements.

## 1. Direct record search

Use the search icon in the top bar. Select a result to open that exact student profile, teacher profile or fee receipt. Platform administrators can open the selected institution and its billing details. Teacher profiles include an action to open that teacher's editor. Search follows the existing role and institution boundaries; Teacher users cannot search fee receipts.

## 2. My Day dashboard

The Overview page now starts with My Day. Institution admins see attendance completion, pending registers, fee follow-ups due and today's timetable. Teachers see assigned-group attendance tasks and their timetable. Actions open the relevant register or workspace. Platform administrators get institution onboarding/access review tasks without receiving student finance data.

Dates use the device's local calendar date. Holidays pause attendance reminders. If a group has an active-year timetable, unscheduled days do not create attendance tasks. Groups without a timetable use non-holiday Monday–Saturday as the default. If the calendar cannot be checked, missing-attendance reminders pause and a retry is offered. Special-class registers remain available on holidays.

## 3. Attendance completion and drafts

Open Attendance to see completion cards for the selected date: Not started, Draft, Incomplete, Submitted, Holiday, Not scheduled, or Check calendar. Cards show how many students have been marked, responsible teachers and submission details. Click a card to open its register; filter for groups needing attention, drafts or submitted registers.

Save draft stores a partially completed register on the server. Submit attendance requires every eligible student to be marked. Drafts are separate from submitted attendance and never count toward attendance statistics, absences or reports. Existing submitted registers continue to work. Students admitted after the selected date are excluded from that date's roster.

Teachers can save their own drafts and cannot overwrite another teacher's submitted register. Admins retain correction access. Completion currently uses the institution's existing daily group attendance model; it does not add subject-period attendance or change existing academic reports.

## 4. Fee follow-ups

Institution admins have a new Fee Follow-ups navigation item. Views include Due now, Overdue, Upcoming, Promised, Settled / closed and All. Search by student, phone or responsible staff.

For each installment, record the contact outcome, note, responsible staff, next follow-up and optional promised payment date. Contact history is retained. Record payment opens the student's existing payment form; choose the installment there. Partial or full payments automatically update follow-up balances. Fully paid installments move out of active follow-ups while retaining their history. Closing a follow-up does not cancel or waive the outstanding fee. Archived students do not create new due tasks, while existing contact history remains available.

Follow-ups are internal records. This release does not send automatic SMS, WhatsApp messages or emails.

## Responsive UI

The public sign-in home page, My Day, completion cards, follow-up cards, dialogs and navigation adapt to desktop, tablet and mobile widths. Changes include flexible grids, scrollable navigation, locally scrollable tables, mobile form layouts, visible keyboard focus, clearer spacing and reduced-motion support.

## Update and run

Deploy both frontend and API changes together. Keep your existing environment configuration. The new attendanceDrafts and feeFollowUps workspace sections initialize as empty for existing institutions; no destructive migration is required. Existing stored role names, IDs and collection names remain unchanged. Teacher-specific cached state now includes teacher identity so private drafts and personal timetables cannot be reused across teacher accounts.

From the project root:

```sh
npm install
npm run install:all
npm run verify
npm run dev
```

For production, follow the original deployment instructions. The optional CALENDARIFIC_API_KEY remains a server-only variable; see UPDATE_NOTES.md for holiday configuration. No new production dependency is required for this release.

The ZIP contains source, configuration, lockfiles, tests and documentation. Installed node_modules, generated dist output and Git history are omitted; install dependencies on your own operating system.

## Verification and limits

- 31 automated tests passed: 26 server tests and 5 frontend workflow tests.
- TypeScript checking and the Vite production build passed.
- Workflow tests cover exact record search, role/tenant boundaries, holiday handling, incomplete/draft/submitted attendance, fee promises, partial payments, settlement, validation and workspace persistence through an isolated model store.
- Browser checks use synthetic records and mocked API responses, without connecting to production services. Responsive home/dashboard views were checked at 1440px, 820px and 390px, with phone-size attendance and follow-up checks.
- Browser workflow checks passed for direct student/teacher/receipt lookup, saving and restoring attendance drafts, submitting attendance, logging and restoring fee promises, recording full payment and seeing settlement, and hiding fee follow-ups from Teacher navigation. No browser runtime errors were observed.
- The production database, email, uploads and live Calendarific service were not exercised. Existing large-bundle and duplicate-schema-index warnings remain.
