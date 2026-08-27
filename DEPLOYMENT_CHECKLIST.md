# EduFlow deployment checklist

1. Configure production environment variables. Never deploy the example JWT secret or bootstrap password unchanged.
2. Use HTTPS for the public domain.
3. Use a managed MongoDB deployment with backups, restricted network access and monitoring.
4. Configure a managed Redis service (`REDIS_URL`) for shared cache/rate limiting when running production traffic or more than one API process.
5. Run `npm install` in `frontend/` and `server/`, then run the frontend production build before release.
6. Change the bootstrap Administrator password immediately after the first production login.
7. Configure Cloudinary for school logos, principal signatures and student documents. MongoDB stores Cloudinary URLs/public IDs rather than the uploaded binary files.
8. Upload a school logo and principal signature and verify one receipt and one report-card PDF before onboarding a school.
9. For an existing database upgraded from an older EduFlow build, run `npm run migrate:workspaces` before a high-traffic launch. Lazy migration also exists, but proactive migration is easier to observe.
10. Verify `/api/health/ready` returns HTTP 200 and, as Administrator, review `/api/system/stats` for MongoDB/Redis/cache status.
11. Run the included `load-test/k6-smoke.js` against a staging deployment with realistic school data before promising a capacity/SLA.
12. Review rate-limit and cache TTL environment values for your actual hosting plan.
13. Verify Administrator global calendar, School Admin school calendar and Teacher read-only calendar permissions.
14. Verify logo, principal-signature and student-document upload/delete flows.
15. Review the Privacy Policy/Service Terms for your jurisdiction before accepting real school/student data.

## Cloudinary secrets

- [ ] `CLOUDINARY_CLOUD_NAME`
- [ ] `CLOUDINARY_API_KEY`
- [ ] `CLOUDINARY_API_SECRET`

Keep all three backend-side. Never expose the API secret through Vite/browser environment variables.

## Redis defaults in Docker

The bundled production Compose file runs Redis as an ephemeral cache with a 256 MB memory limit and `allkeys-lru` eviction. Cache loss is safe because MongoDB is the source of truth.

## Login / subscription UX
- [ ] Replace demo `SUPPORT_PHONE` and `VITE_SUPPORT_PHONE` with the real EduPro support number.
- [ ] Test invalid email/password and confirm the login error popup appears.
- [ ] Test an expired School Admin and Teacher account: credentials should authenticate, then the blocking EduPro renewal/contact modal should appear.
- [ ] Confirm expired users cannot load `/api/state`, calendar operations, or uploads until access is renewed.
- [ ] Renew the school from Administrator billing, then use **Check access again** and confirm the workspace unlocks.

### Subscription-plan rollout
- Review the example Starter/Growth/Pro prices before public launch; they are placeholders and can be changed per school by Administrator.
- Existing schools created before plan caps default to Growth / 500 students until you explicitly assign another plan.
- Verify each existing school's current active student count before downgrading its cap.
- Test add-student and Excel/CSV import at the cap boundary before production rollout.

## Production V1 security, timetable, renewal and monitoring

- [ ] Configure a verified email sender and set `RESEND_API_KEY` + `EMAIL_FROM`.
- [ ] Generate and set a unique long `OTP_SECRET` (separate from `JWT_SECRET`).
- [ ] Test Forgot Password end-to-end: request OTP, wrong OTP, expired OTP, correct OTP, new login.
- [ ] Confirm repeated OTP attempts are rate-limited and the UI never reveals whether an email exists.
- [ ] Run `npm test` and require all critical tests to pass before deployment.
- [ ] Run a clean frontend production build (`npm ci --prefix frontend && npm run build`).
- [ ] As School Admin, create timetable periods and confirm overlapping teacher/class periods are rejected.
- [ ] As Teacher, confirm **My Timetable** contains only the logged-in teacher's periods and cannot be edited.
- [ ] Admit one student with no optional fees and confirm the old fee flow is unchanged.
- [ ] Admit one student with an Admission Fee and confirm it appears once in pending fees and the receipt.
- [ ] Admit one transport student and confirm the Vehicle/Transport Fee appears for the academic year.
- [ ] Set a staging school expiry to 30, 15, 7 and 1 days away and verify the banner/reminder behavior.
- [ ] Configure at least one external alert destination: `ALERT_WEBHOOK_URL` or `ALERT_EMAIL`.
- [ ] Trigger a controlled staging 5xx error and confirm the operational alert destination receives it.
- [ ] Verify the Administrator dashboard shows MongoDB, Redis, Email/OTP and alert configuration health.
- [ ] Enable production MongoDB backups and complete at least one restore drill before onboarding schools.
- [ ] After a successful password reset, verify an older JWT/session can no longer access an authenticated API route.
- [ ] Verify repeated OTP resend requests inside `PASSWORD_OTP_RESEND_SECONDS` do not generate repeated emails.
