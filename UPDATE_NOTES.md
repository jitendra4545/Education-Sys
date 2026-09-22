# Institution calendar update

## What changed

- Every Sunday is automatically shown as a holiday.
- Republic Day (26 January), Independence Day (15 August), and Gandhi Jayanti (2 October) are built in for every calendar year.
- Optional Calendarific integration adds nationwide Indian public holidays. It runs on the API server, caches successful responses for 24 hours, times out after 6 seconds, and retries failures after a 5-minute cooldown. Defaults still work without an API key or during provider failures.
- Regional and observance-only entries are excluded from automatic imports. Institution administrators can continue adding regional holidays, events, exams, meetings and reminders through the existing calendar.
- Default entries are identified as automatic and read-only. Existing manually created events remain editable and deletable with the same permissions. Automatic entries are computed, so no database migration or repeated insertion is needed.
- Duplicate manual holidays with the same title and start date take precedence over automatic copies. Different events on a holiday remain visible.
- Calendar styling highlights holidays, includes clear sync status and accessible month buttons, and uses a short animation that respects reduced-motion settings. Month navigation ignores stale responses.
- User-facing wording uses Institution / Institution Admin across navigation, onboarding, dashboards, forms, reports, error messages and app metadata.
- Institution registration and settings support School, College, Institute, Coaching Centre, Tuition Centre and Other. Existing configurable Class/Course/Batch and Section/Division/Group labels remain available.

## Enable additional public holidays

1. Create a Calendarific API key: https://calendarific.com/api-documentation
2. Add `CALENDARIFIC_API_KEY=your_key` to the server's existing environment (normally `server/.env`, or your hosting provider's API environment settings).
3. Restart the API server. For Docker production, put the key in the Compose environment / deployment `.env`; `docker-compose.production.yml` passes it through to the API.
4. Open the Calendar. A successful provider response shows that nationwide public holidays are up to date.

Do not use a `VITE_` variable for this key: it must remain server-side.

The provider is queried with `country=IN&type=national`; only records marked `National holiday` and applicable to `All` locations are displayed. State and institution-specific closures should still be added by the institution admin. API classifications are not a determination that a date is legally compulsory for every institution. India's official portal distinguishes central and state holiday calendars: https://www.india.gov.in/calendar

## Run the project

Use the original setup documentation and existing environment configuration. From the project root:

```sh
npm install
npm run install:all
npm run verify
npm run dev
```

The source ZIP excludes installed `node_modules`, generated build output and Git history. Reinstall dependencies on your own operating system. Package manifests, lockfiles and the original application configuration are included. No new runtime library is required by this update. Use a supported Node.js release with built-in fetch and AbortSignal.timeout (Node 20+).

## Compatibility

Database collections, IDs, API fields such as `schoolId`, the stored `School Admin` role, authorization rules, and internal navigation keys are retained for compatibility with existing records and sessions. Only the displayed role name is Institution Admin. Existing school types remain valid; no migration is needed.

Attendance, fees, subscriptions, student and teacher records, authentication, exports, billing and tenant isolation were not redesigned. Holidays only annotate the calendar; they do not block attendance entry or alter fees or timetable schedules.

The calendar GET response retains `events` and adds `holidayStatus`. Automatic events carry `isDefault` and `source`. Date ranges are validated and limited to 367 days, covering the existing monthly calendar and full-year requests; an omitted range uses the current year for defaults while retaining the original manual-event query behavior.

## Verification

- 22 tests passed: all 13 original backend tests plus 9 new holiday/calendar/institution tests.
- New tests cover leap years, year boundaries, stable default IDs, date-range validation, provider failures, filtering and caching, duplicate handling, institution type validation, and HTTP calendar CRUD/authentication/tenant permissions with an isolated mock data store.
- TypeScript checking and the Vite production build passed.
- Build retains the existing large-bundle warning. Mongoose reports an existing duplicate-index warning.
- Live Calendarific credentials, production MongoDB/Redis, third-party uploads/email and visual browser behavior were not exercised. Provider responses were tested with controlled fixtures; no production data was changed.
