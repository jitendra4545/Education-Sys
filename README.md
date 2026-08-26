# EduFlow School OS — production-oriented full-stack build

EduFlow keeps the approved v0 UI/UX while using a real development stack:

- Frontend: React + TypeScript + Vite
- State: Redux Toolkit + React Redux
- Backend: Node.js + Express
- Database: MongoDB + Mongoose
- Authentication: JWT + bcrypt password hashing
- Installable web app: network-only service worker with no operational offline cache or sync queue

## Role model

### Administrator
The platform-level **Administrator** manages school tenants only:

- Register school
- Edit school metadata
- Create/update School Admin access
- Activate/deactivate school
- View aggregate school/student/teacher counts

The Administrator does **not** receive student, teacher, fee, salary, attendance, marks, document, or other school workspace records from the API.

### School Admin
Each School Admin manages their own school:

- Students and documents
- Teachers and credentials
- Teacher salaries
- Attendance and history
- Fees, flexible installments, partial/custom payments and receipts
- Exams, subjects, marks and report cards
- Reports, audit, notifications, settings and sync status

### Teacher
Teachers have restricted academic access only. Server-side writes are limited to the teacher's own attendance/marks plus sync metadata. Finance, salary, teacher management and school configuration are protected.

## Initial Administrator account

On first API startup, EduFlow automatically ensures a single Administrator exists in MongoDB.

Default local credentials:

- Email: `administrator@eduflow.app`
- Password: `EduFlow@2026!`

The password is **never stored as plain text in MongoDB**; it is bcrypt-hashed before saving. After the first login, open **Settings → Account security** and change the bootstrap password.

For deployment, override both values in `server/.env`:

```env
ADMIN_EMAIL=your-admin@yourdomain.com
ADMIN_PASSWORD=use-a-long-unique-password
```

If the database already exists and you intentionally want to reset the Administrator credentials to the values in `.env`, run:

```bash
npm run seed:admin
```

## No production demo dependency

The production startup path creates only the Administrator account on an empty database. It does not automatically add a sample school, students, teachers or payments.

An optional sample seed is retained only for local testing. It requires:

```env
ALLOW_SAMPLE_SEED=true
```

Then run:

```bash
npm run seed:sample
```

Do not enable sample seeding on a production database.

## Flexible fee behavior

- New students start with a blank/zero annual fee until the school enters the real amount.
- Annual fee is fully flexible.
- Plan: Monthly, Half-Yearly or Yearly.
- Planned installment calculation can be Auto or Custom.
- Custom installment amounts are supported; the final installment reconciles to the exact annual fee.
- Actual payments accept any valid partial/custom amount up to the remaining installment balance.
- Installment states: Upcoming, Pending, Partial, Paid, Overdue.

## Security improvements in this build

- Platform role renamed from Super Admin to Administrator.
- Administrator API payload is tenant metadata + aggregate counts only.
- Administrator cannot overwrite school workspaces.
- School Admin and teacher passwords are hashed in `User`; temporary plaintext passwords are not returned by the API.
- Fresh login requires the API/database; browser-local data is not accepted as an authentication source.
- Operational workflows require a live backend connection; failed writes remain unsaved and the UI asks the user to reconnect.
- Helmet security headers.
- Login/reset rate limiting.
- JWT secret validation in production.
- CORS origin allow-list from environment.
- Password reset is disabled by default until verified email/OTP recovery is configured. Authenticated users can change their own password from Settings.
- Unique school code and user email constraints.

## Fixed application shell

On desktop the sidebar and top header remain fixed. Only the page content area scrolls. On mobile the sidebar remains an off-canvas fixed panel.

## Local setup

### 1. Start MongoDB

```bash
docker compose up -d mongo
```

### 2. Configure environment

```bash
cp server/.env.example server/.env
cp frontend/.env.example frontend/.env
```

For any real deployment, change `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `CLIENT_ORIGIN`.

### 3. Install dependencies

```bash
npm install
npm run install:all
```

### 4. Start frontend + API

```bash
npm run dev
```

Frontend: `http://localhost:5173`
API: `http://localhost:5000`

## Production build

Build the frontend:

```bash
npm run build
```

Start the API with `NODE_ENV=production` and your production environment variables:

```bash
npm run start:api
```

Serve `frontend/dist` using your static hosting/CDN and point `VITE_API_URL` at the deployed API.

## Before onboarding real schools

The code is structured for deployment, but a real school launch should still include infrastructure work outside this ZIP: HTTPS/domain configuration, managed MongoDB with backups, managed Redis for shared cache/rate limiting, Cloudinary production configuration, transactional email/OTP password recovery, monitoring/log aggregation, automated backups, CI/CD, and end-to-end automated tests.

## One-command Docker deployment

A production-oriented Docker composition is included. It runs:

- `web`: built React app served by Nginx
- `api`: Express API
- `mongo`: MongoDB with a persistent volume
- `redis`: ephemeral shared cache + distributed rate-limit store
- `/api` is reverse-proxied through the same web origin

Create the deployment environment file:

```bash
cp .env.production.example .env
```

At minimum, change `JWT_SECRET` and ideally change the default Administrator password before exposing the deployment publicly.

Start the stack:

```bash
docker compose -f docker-compose.production.yml up --build -d
```

Open:

```text
http://localhost:8080
```

The initial Administrator account is created automatically on the first API startup using the `ADMIN_*` environment values.

## Administrator-controlled onboarding and subscription access

School service access is now controlled entirely by the EduFlow **Administrator**.

For every school the Administrator can configure:

- Manual onboarding fee
- Whether onboarding payment has been received
- Free access days granted after onboarding
- Recurring subscription cycle: Monthly, Yearly or Custom
- Recurring subscription fee
- Custom tenure days when Custom is selected
- Manual access start date
- Manual access end date
- Manual onboarding/subscription payment method and reference
- Complete platform billing/payment history

### Access rules

1. Registering a school creates the School Admin account, but does **not** automatically enable service.
2. Until onboarding payment is recorded, School Admin and Teacher login returns a payment-required state.
3. Recording onboarding can grant an Administrator-defined free-access period.
4. Recurring payments are recorded manually. The Administrator chooses the amount and exact access-from/access-until dates. Monthly/Yearly/Custom helpers only provide editable defaults.
5. After the access end date, School Admin and Teacher login is blocked until the Administrator records/extends the subscription.
6. The backend enforces this rule; editing browser state cannot restore access.
7. Administrator login is never affected by a school subscription.

The school register shows the current service status and exact access window for every tenant.

## Privacy Policy & Service Terms

The login screen includes an in-app Privacy Policy & Service Terms link. New school registration requires confirmation that the school is authorized to provide student/staff information and accepts the policy template.

A static copy is also available at:

```text
/privacy.html
```

The included policy is a product template. Before public rollout, replace/add your legal entity name, contact details, jurisdiction-specific legal bases, retention periods, subprocessors and statutory disclosures, and obtain legal review appropriate to the deployment location.

## Receipt and report-card printing/sharing

The Fee Receipt and Student Report Card actions no longer call `window.print()` on the main dashboard.

- **Print** creates a dedicated print window containing only the selected receipt/report card.
- **Download PDF** generates only that selected document.
- **Share** shares the generated PDF file when the device/browser supports file sharing, with a text/copy fallback.
- WhatsApp continues to use a concise record-specific message because browsers cannot reliably auto-attach a generated local PDF to WhatsApp Web.

This avoids accidentally printing or sharing the surrounding EduFlow page.

## School branding and official PDFs

- The Administrator can upload a school logo while registering or editing a school.
- The School Admin can update the school logo, principal/authorized signatory name, and principal signature from **Settings**.
- Logo/signature uploads are stored with the school record in this build (recommended image size under 1.5 MB).
- Fee receipts, admission receipts, report-card PDF downloads, print views, and file-share PDFs use the school branding when configured.
- Uploaded logos, signatures, and student documents are already stored in Cloudinary; keep Cloudinary credentials backend-only and configure production upload limits/backups as needed.
- The UI includes subtle transitions and modal/page animations, with `prefers-reduced-motion` support for accessibility.


## Cloudinary file storage

EduFlow now uploads school logos, principal signatures and student documents through the Express API to Cloudinary. MongoDB stores the returned secure URL and Cloudinary public ID; binary files are not embedded in school/workspace documents.

Create a Cloudinary account and set these server environment variables:

```env
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret
```

Never expose `CLOUDINARY_API_SECRET` in the React/Vite frontend. Uploads are signed server-side. Supported demo upload types are JPG, PNG, WEBP and PDF up to 8 MB.

## Shared Calendar

A Calendar module is available to Administrator, School Admin and Teacher:

- Administrator: view every calendar event and create global events for all schools or target one school.
- School Admin: create/edit/delete holidays, exams, meetings, reminders and events for their school.
- Teacher: read the school calendar and global platform events.
- Month navigation, multi-day events and upcoming-event list are included.

Calendar events are stored in MongoDB and protected by the same authentication/subscription middleware as the rest of EduFlow.

## Bulk import for new school onboarding

A School Admin can migrate an existing school from Excel/CSV without manually creating every student and teacher.

Open **Students** or **Teachers** and choose **Import Excel / CSV**.

The import dialog provides three downloadable formats:

1. **Excel format** – recommended for initial onboarding. It contains `Instructions`, `Students`, and `Teachers` sheets and can migrate both entities in one upload.
2. **Student CSV** – for student-only migrations.
3. **Teacher CSV** – for teacher-only migrations.

### Student columns

Required:
- `Admission No`
- `Student Name`
- `Class`
- `Section`

Supported optional fields include DOB, gender, roll number, admission date, parent details, address, fee plan, annual fee, fee start month, installment mode, custom installment amount, and status.

`Annual Fee` is not hardcoded; every row can contain a different yearly fee.

### Teacher columns

Required:
- `Employee ID`
- `Teacher Name`
- `Email`

Optional fields include temporary password, phone, joining date, subjects, assigned classes, monthly salary, and status. Multiple subjects/classes can be separated using semicolons.

If a new teacher has no temporary password, EduFlow generates one during import. After the import completes, download the generated teacher-credentials CSV from the success panel.

### Safety behavior

- The file is parsed and previewed before records are saved.
- Invalid rows are reported with row numbers.
- Duplicate handling can be set to **Skip existing records** or **Update matching records**.
- Students match on Admission No.
- Teachers match on Employee ID or Email.
- The final save requires an online connection because teacher accounts are synchronized with backend authentication.
- Imported data follows the same Redux → Express API → MongoDB persistence path as records created manually.

### Analytics

The Administrator dashboard aggregates onboarding and renewal payments directly from each school's subscription payment history. Recording a payment in the school Billing modal immediately contributes to platform revenue totals and charts.

School Admins have a dedicated Analytics module for academic-year attendance, academic performance and fee-collection trends. These analytics are calculated from the existing operational records in MongoDB/Redux state and do not require separate data entry.

## Performance, caching and scale safeguards

This version adds a production scaling layer without changing the React/Redux UI or existing school workflows:

- Redis cache-aside for hot school/application reads.
- Distributed Redis-backed rate limits across multiple API replicas.
- Cache invalidation on writes plus short TTLs and stampede protection.
- MongoDB workspace partitioning by school/module instead of relying on one ever-growing school document.
- Changed-section checksums so unchanged modules are not rewritten.
- MongoDB connection pooling and compound indexes.
- Express/Nginx compression.
- Structured request logs, request IDs, health/readiness probes and graceful shutdown.
- Administrator-only `/api/system/stats` for Mongo/Redis/cache/process status.

Redis is optional locally. If `REDIS_URL` is absent, EduFlow uses a bounded per-process memory cache/rate-limiter fallback. For multiple API processes or real multi-school traffic, configure Redis so cache and rate-limit state is shared.

The local Docker stack now includes Redis:

```bash
docker compose up -d mongo redis
```

For existing deployments created by an older EduFlow build, migrate the old single-document workspace data before a larger rollout:

```bash
npm run migrate:workspaces
```

See `SCALING.md` for cache TTLs, rate-limit environment variables, the k6 smoke test, and scaling notes for a 100-school / ~50,000-student target.

## EduPro login & manual renewal experience

The public sign-in page now doubles as a lightweight EduPro product landing page with service highlights and subtle motion.

School Admin and Teacher accounts whose school is pending onboarding, expired, scheduled, or suspended can authenticate successfully, but the application shows a blocking service-access modal. Operational school APIs remain protected by `requireActiveSchool`, so authentication does not bypass subscription enforcement.

The access modal shows the school, previous access end date, configured renewal amount/cycle, and the manual EduPro Team support number. After the Administrator updates the school's access dates, the user can select **Check access again** without entering credentials again.

Configure the support number with:

```env
# backend
SUPPORT_PHONE=+91 90000 00000

# frontend
VITE_SUPPORT_PHONE=+91 90000 00000
```

Replace the demo number before public deployment.

## Subscription plans and student caps
EduPro supports Starter (200 students), Growth (500), Pro (1,000), and Custom plans. The Administrator selects the plan when registering or editing a school and can change it later from Schools → Billing & Access.

Billing cycles supported: Monthly, Quarterly, Half-Yearly, Yearly, and Custom tenure. Example prices are prefilled for convenience but remain fully editable per school; there is no hard-coded requirement to charge those amounts.

The student cap is enforced server-side as well as in the School Admin UI. Adding a student or importing an Excel/CSV file that would exceed the active-student cap is rejected. Archived students do not count against the active cap. A plan cannot be downgraded below a school's current active-student usage.

## Existing logins after deploying a new build

A new EduPro code build does **not** intentionally reset School Admin or Teacher passwords. User password hashes live in MongoDB's `users` collection and are preserved when school/teacher records are edited with the password field left blank.

If an account that worked before suddenly reports invalid credentials after a deployment, verify these deployment settings first:

1. The new backend uses the **same `MONGODB_URI` and database name** as the previous backend. Pointing a new deployment at another Atlas database creates a different user store.
2. The frontend `VITE_API_URL` points to the intended live backend, not `localhost` or an old backend deployment.
3. The account email has not been changed. EduPro normalizes login emails to lowercase and trims spaces.
4. The account is still active. Inactive accounts now show a distinct `Account inactive` message instead of looking like a bad password.
5. Do not run sample seed commands against production. Seed scripts are for explicit local/demo setup only.

Administrator bootstrap startup also preserves the existing Administrator password unless a deliberate password-reset command/path is used.
