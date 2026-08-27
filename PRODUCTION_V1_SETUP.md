# EduPro Production V1 — setup and go-live gate

This build preserves the existing EduPro/EduFlow application and adds the requested Production V1 features: secure Email/OTP recovery, critical automated tests, class/section timetable, teacher timetable, optional admission and vehicle/transport fees, 30/15/7/1-day renewal reminders, expiry banner with Renew now, and monitoring/error alerts.

## Production-only configuration

Set strong real values in your deployment environment; never commit secrets into the repository.

```env
NODE_ENV=production
JWT_SECRET=<long-random-secret>
OTP_SECRET=<different-long-random-secret>
RESEND_API_KEY=<resend-api-key>
EMAIL_FROM="EduPro <no-reply@your-verified-domain.com>"
PASSWORD_OTP_TTL_MINUTES=10
PASSWORD_OTP_MAX_ATTEMPTS=6
PASSWORD_OTP_RESEND_SECONDS=60
SUBSCRIPTION_REMINDER_INTERVAL_MS=21600000
SUPPORT_PHONE=<your-real-support-number>

# Configure at least one external monitoring destination:
ALERT_WEBHOOK_URL=<https-webhook-url>
ALERT_WEBHOOK_FORMAT=generic
# and/or
ALERT_EMAIL=<developer-operations-email>
```

The sender domain/address must be verified with the configured email provider before OTP and renewal mail can be delivered.

## Clean verification before every production release

```bash
npm ci --prefix server
npm ci --prefix frontend
npm test
npm run build
```

Then start the API against a staging MongoDB/Redis configuration and complete these smoke checks:

1. School Admin and Teacher existing logins still work.
2. Forgot Password sends an OTP, rejects wrong/expired OTPs, accepts the valid OTP once, and invalidates the old login session.
3. School Admin can create/edit/delete timetable periods; overlapping teacher or class/section periods are blocked.
4. Teacher sees only **My Timetable** and cannot change timetable data.
5. A student admitted without optional fees follows the original fee flow unchanged.
6. A student with Admission Fee gets that charge once; a transport student gets the academic-year Vehicle/Transport Fee; both can be paid with the existing payment/receipt flow.
7. Staging subscriptions at 30, 15, 7 and 1 day remaining display the expiry banner and send one reminder per threshold.
8. Administrator **Production monitoring** reports MongoDB, Redis, Email/OTP and alert-destination status.
9. Trigger a controlled staging server error and confirm an external alert arrives.
10. Confirm daily database backups and perform a restore drill before onboarding production schools.

## Compatibility notes

- Existing student, teacher, attendance, marks, ranking, payments, receipts, report cards, subscriptions, audit and role-permission flows are retained.
- Timetable is an additional workspace section with backward-compatible empty defaults for existing schools.
- Admission and vehicle fee fields are optional, default to zero, and reuse the existing installment/payment/receipt records rather than creating a parallel accounting system.
- Teachers do not receive school financial records; the new optional fee amounts are also removed from the teacher-visible student state.
- Successful password changes/resets increment `passwordVersion`; previously issued JWTs are rejected afterward.
- Renewal reminder keys are stored on the school record so the same 30/15/7/1-day reminder is not sent repeatedly by the scheduler.

## Administrator sales CRM and platform receipts

Production V1 now also includes an Administrator-only School Sales CRM with these stages:

`LEAD -> CONTACTED -> MEETING SCHEDULED -> DEMO COMPLETED -> TRIAL -> FOLLOW-UP -> WON / LOST -> RENEWAL`

A LOST record requires one of the configured reasons: Too expensive, Already uses software, Not interested, Needs parent app, Needs WhatsApp, Owner unavailable, or Follow up later. Sales leads are stored in MongoDB in their own platform collection and are never returned to School Admin or Teacher state.

When a newly registered institution matches an existing lead by institution name, public email, or phone number, that lead is automatically linked and moved to WON.

### Founder signature and platform document branding

In **Administrator -> Sales CRM -> EduPro receipt signature**, upload the founder/authorized-signatory signature image and save the signatory name. Cloudinary must be configured for the signature upload. The saved signature is used for:

- the welcome certificate automatically generated when a new school/institution is registered;
- onboarding payment receipts;
- subscription/renewal payment receipts;
- receipt re-downloads from Administrator billing history.

If a database signature is not configured, the frontend can use the optional build-time fallback variables below. These values are public document-branding values, not secrets:

```env
VITE_EDUPRO_FOUNDER_NAME=EduPro Founder
VITE_EDUPRO_FOUNDER_SIGNATURE_URL=https://...
VITE_EDUPRO_BUSINESS_ADDRESS=Cuttack, Odisha, India
VITE_EDUPRO_LOGO_URL=https://...
```

A real signature image cannot be invented by the application; upload the founder's actual authorized signature before issuing official receipts.

## Analytics and session behavior

- Administrator Analytics uses `GET /api/system/admin-analytics` and is restricted to the platform Administrator role.
- School performance shown to the Administrator is aggregate-only; individual school workspace records are not returned to the Administrator client.
- Authentication sessions expire after 12 hours. Users are automatically returned to the Login screen at token expiry or on an authenticated `401` response.
