# Railway Deployment Guide

`space-sync` can be deployed directly to Railway without a VPS. Railway handles HTTPS termination, reverse proxying, and per-service deployments, so `deploy/docker-compose.vps.yml` and `deploy/Caddyfile` are not used.

## Architecture

```mermaid
flowchart LR
  subgraph Railway["Railway Project (*.railway.internal)"]
    API["server (NestJS, 1 replica)\npreDeploy: prisma migrate deploy\nhealth: /api/v1/health/ready"]
    PG[("PostgreSQL")]
    RD[("Redis (private)")]
    VOL[("Volume\n/app/private-documents")]
    WEB["mobile-web (optional, nginx:8080)\nhealth: /"]
    API --> PG
    API --> RD
    API --> VOL
  end
  Client["Android APK / Browser"] -->|HTTPS| API
  Client -->|HTTPS| WEB
```

Config-as-Code files are included for both services:
- `server/railway.json` — builds `server/Dockerfile`, runs `./node_modules/.bin/prisma migrate deploy` in `preDeployCommand`, probes `/api/v1/health/ready`, and pins `numReplicas` to `1`.
- `mobile/railway.json` — optional static web app service building `mobile/Dockerfile.web` and probing `/`.

## 1. Provision Databases

1. **PostgreSQL:** Add a Railway PostgreSQL service to the project. Keep it private unless you temporarily need external access.
2. **Redis:** Add a Railway Redis service to the project and keep it **private** (do **not** enable a public TCP proxy).
   - `server` uses dual-stack `ioredis` (`family: 0`) so it resolves Railway's internal `*.railway.internal` hostnames over IPv6/IPv4 automatically.
   - To match the hardening in `docker-compose.vps.yml`, verify your Redis service uses persistence (`--appendonly yes`) and `--maxmemory-policy noeviction` so rate-limit/revocation keys are not silently evicted under memory pressure.

## 2. Deploy the API (`server`)

1. Create a service connected to this repository and set **Root Directory** to `server`. Railway will automatically pick up `server/railway.json`.
2. Attach a **Railway Volume** mounted at `/app/private-documents`.
   - Keep **1 replica** (`numReplicas: 1` is set in `server/railway.json`) because Railway Volumes cannot be attached to multiple replicas simultaneously.
   - Because `server/Dockerfile` runs as non-root `USER node` and Railway mounts Volumes as `root` by default, set **`RAILWAY_RUN_UID=0`** on the `server` service. In production, the API verifies at startup that `DOCUMENT_STORAGE_DIR` is writable and fails fast with a clear error if not.
3. Configure the environment variables below before the first production deploy (note that `NODE_ENV=production` intentionally refuses to start without `REDIS_URL`).

| Variable | Required | Example / Default | Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `production` | Enables production validation and fail-fast checks. |
| `DATABASE_URL` | Yes | `${{Postgres.DATABASE_URL}}` | Used by both `preDeployCommand` migrations and the API. |
| `REDIS_URL` | Yes | `${{Redis.REDIS_URL}}` | Private Railway Redis URL. |
| `JWT_SECRET` | Yes | *(>= 32 random chars)* | Signing secret for JWTs and web CSRF tokens. |
| `JWT_EXPIRES_IN` | No | `15m` | Short-lived access token TTL. |
| `REFRESH_TOKEN_TTL_DAYS` | No | `14` | Mobile refresh token TTL (`1`–`90`). |
| `DOCUMENT_STORAGE_DIR` | Yes | `/app/private-documents` | Must match the mounted Railway Volume path. |
| `RAILWAY_RUN_UID` | Yes* | `0` | Required when using a Railway Volume with the non-root Dockerfile. |
| `TRUST_PROXY` | Yes | `1` | Ensures rate limiting uses the real client IP behind Railway's proxy. |
| `WEB_SESSION_COOKIE_SECURE` | No | `true` | Defaults to `true` in production. |
| `WEB_SESSION_TTL_SECONDS` | No | `3600` | Web session cookie TTL (`60`–`86400`). |
| `CORS_ORIGIN` | Web only | `https://app.example.com` | Comma-separated explicit origins; `*` is rejected. |
| `CAMPUS_TIMEZONE` | No | `Asia/Jakarta` | Valid IANA timezone. |
| `ADMIN_SETUP_TOKEN` | Optional | *(>= 16 random chars)* | One-time in-app first-admin setup; remove after setup. |
| `ALLOWED_EMAIL_DOMAINS` | Optional | `campus.ac.id` | Comma-separated registration domain allowlist. |
| `REGISTRATION_SMTP_URL` | For student signup | `smtps://smtp.example.test:465` | SMTP connection URL. Encode any username and password in the URL. |
| `REGISTRATION_EMAIL_FROM` | For student signup | `registration@example.test` | Sender address authorized by the SMTP provider. |
| `REGISTRATION_CODE_SECRET` | For student signup | *(32 or more random characters)* | Secret used to store verification codes securely. Set the same value across replicas. |
| `THROTTLER_FAIL_OPEN_READS` | No | `false` | If `true`, `GET` throttling falls back to memory during Redis outages. |
| `CHECK_IN_QR_SECRET` | Optional | *(>= 32 random chars)* | Required if `CHECK_IN_QR_REQUIRED=true`. |
| `CHECK_IN_QR_REQUIRED` | No | `false` | Enforces dynamic QR check-in. |
| `WAITLIST_ENABLED` | No | `false` | Enables waitlist queue/offers. |
| `EXPO_ACCESS_TOKEN` | Optional | | Expo push notification access token. |

*(Railway injects `PORT` automatically; `server` binds to `0.0.0.0:$PORT`.)*

> [!NOTE]
> `preDeployCommand` executes in a separate container on Railway's private network **without** Volumes mounted. Running Prisma migrations there is safe because migrations only connect to `DATABASE_URL` and never touch `DOCUMENT_STORAGE_DIR`.

## 3. Deploy the Web App (`mobile-web`, Optional)

If you only ship the Android APK, you can skip this service.

1. Create a second service connected to this repository and set **Root Directory** to `mobile`. Railway will pick up `mobile/railway.json`.
2. Set the following variables:
   - `PORT=8080` (matches `mobile/nginx.web.conf`)
   - `EXPO_PUBLIC_API_URL=https://<your-api-domain>/api/v1` (baked into the static Expo web build at build time)
3. Add the web app's origin to `CORS_ORIGIN` on the `server` service.

### Important: Web Session Cookies & Domains

`server` issues web sessions using `__Host-space_sync_session` with `HttpOnly`, `Secure`, and `SameSite=Lax`. Because `up.railway.app` is on the Public Suffix List, `web-xxx.up.railway.app` and `api-xxx.up.railway.app` are treated as **cross-site** by browsers and the cookie will not be sent on `fetch` requests.

For production web logins, configure a **custom domain** (same site, e.g. `app.example.com` and `api.example.com`, or reverse-proxy `/api` under the same origin).

## 4. Post-Deploy Verification

1. **Pre-deploy migration logs:** Confirm `./node_modules/.bin/prisma migrate deploy` succeeds with exit code `0`.
2. **Healthcheck:**
   ```bash
   curl -fsS https://<your-api-domain>/api/v1/health/ready
   ```
   Expected response:
   ```json
   {"status":"ok","database":"reachable","redis":"reachable"}
   ```
3. **Startup logs:** Confirm there are no Redis connection errors and no `DOCUMENT_STORAGE_DIR` writability errors.
4. **Volume persistence:** Upload a permission document (PDF/image) on a test booking, trigger a redeploy of `server`, and verify the document can still be downloaded afterward.
5. **Rollout & monitoring:** Follow [security-rollout.md](./security-rollout.md) for load testing, Android APK rollout, and log monitoring.
