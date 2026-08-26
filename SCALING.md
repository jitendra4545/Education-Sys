# EduFlow scaling and protection layer

This build keeps the existing React/Redux product behavior and adds backend infrastructure intended for a multi-school pilot and early production rollout.

## What was added

### 1. Redis cache-aside layer

- Redis is used when `REDIS_URL` is configured.
- School state reads are cached for a short TTL (default 30 seconds).
- Administrator state is cached for 15 seconds.
- Calendar queries are cached for 60 seconds.
- School subscription documents are cached briefly, while access expiry is recalculated against the current clock on every request.
- Writes invalidate the relevant keys immediately.
- Cache TTLs include jitter.
- Popular cache misses use a Redis lock so multiple API processes do not stampede MongoDB at the same time.
- If Redis is unavailable or omitted, EduFlow falls back to a bounded in-process cache. This is useful for local development but Redis should be used when multiple API instances are deployed.

### 2. Distributed rate limiting

When Redis is available, API rate limits are shared across API instances.

Defaults:

- API: 600 requests/minute/IP
- State/calendar writes: 180 requests/minute/authenticated user
- Login: 80 attempts/15 minutes/network plus 12 failed attempts/15 minutes/account
- Password reset: 10/hour/IP
- Uploads: 120/15 minutes/user

All values are environment-configurable.

### 3. MongoDB workspace partitioning

Older builds stored an entire school workspace in a single MongoDB document. That becomes risky as attendance, marks, payments and audit history grow because MongoDB documents have a finite document size.

The compatibility API is unchanged, but storage is now partitioned into independent documents by school and section:

- students
- teachers
- attendance
- payments
- exams
- subjects
- marks
- salaries
- audit
- notifications
- notifications

Only sections whose checksum changed are written back to MongoDB. Existing single-document workspaces are lazily migrated automatically, or can be migrated ahead of deployment with:

```bash
npm run migrate:workspaces
```

### 4. MongoDB query optimization

The build includes compound indexes for common tenant, role, calendar and subscription queries and configurable MongoDB connection pooling.

Default pool: 5-50 connections per API process.

### 5. Payload and HTTP efficiency

- Express JSON responses are compressed.
- Nginx gzip is enabled for static/text assets.
- Static hashed frontend assets retain long browser caching.
- The service worker is network-only and does not cache the application shell or operational/API data.
- Strong ETags are enabled.

### 6. Security and operational safeguards

- Helmet security headers
- HPP query-parameter pollution protection
- CORS allowlist
- JWT authentication and server-side role checks
- Upload MIME/size restrictions
- Cloudinary file storage
- Request IDs
- Structured Pino HTTP logs without authorization headers
- Liveness and readiness endpoints
- Graceful SIGTERM/SIGINT shutdown
- Administrator-only `/api/system/stats` endpoint for process/cache/Redis/Mongo status

## Redis sizing

The included Docker deployment uses Redis as an ephemeral cache with a 256 MB memory ceiling and `allkeys-lru` eviction. Redis is not the source of truth; MongoDB remains authoritative, so cache eviction or Redis restart does not lose school data.

For managed hosting, set `REDIS_URL` to Redis Cloud, Upstash Redis, Render Redis/Key Value, or another compatible managed Redis service.

## Target scale

100 schools x 500 students is about 50,000 students. The school-scoped data model means a normal School Admin/Teacher request reads only that school's data, not all 50,000 students. Redis, workspace partitioning, compression, indexes and connection pooling are intended to make that scale practical for an early production deployment.

However, concurrency and data history matter more than the raw student count. Before promising a specific capacity/SLA, load-test the exact hosting plan and realistic attendance/marks history.

## Smoke load test

A k6 script is included at `load-test/k6-smoke.js`.

Example:

```bash
k6 run -e BASE_URL=https://your-domain.example \
  -e LOGIN_EMAIL=school@example.com \
  -e LOGIN_PASSWORD='your-password' \
  -e VUS=30 \
  load-test/k6-smoke.js
```

Do not run aggressive load tests against a free-tier production service without checking provider limits.

## Recommended production services

- Frontend/CDN: Vercel, Cloudflare Pages, or the included Nginx container
- API: an always-on Node host/container platform
- MongoDB: MongoDB Atlas with backups
- Cache/rate-limit store: managed Redis
- Files: Cloudinary

For multiple API replicas, Redis is important because an in-memory cache/rate limiter is isolated to one process.
