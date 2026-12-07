# TableGift: How to Run & Project Status

This guide covers how to start the app, what works today, what doesn't, and what to build next.

---

## 1. How to run the app

### Requirements
- **Docker Desktop** (Linux containers). Nothing else is needed for the Docker setup.
- Optional, for development without Docker: **Node.js 22** + npm.

### Step 1: Start Docker
```powershell
docker desktop start
docker desktop status      # wait until it says "running"
```

### Step 2: Start the whole stack
```powershell
cd "c:\laragon\www\the real project\Scan me"
docker compose up -d --build
```
The first build takes about 10 minutes. Later builds are faster.

### Step 3: Check that everything is up
```powershell
docker compose ps
```
`db`, `gateway` and `app` should say **healthy**. `rest`, `auth` and `jobs` should say **Up**.

### Step 4: Open the app

| What | URL | Login |
|---|---|---|
| Home page (table QR codes) | http://localhost:3000 | none |
| Staff / Admin login | http://localhost:3000/staff/login | `Staff` / `1234` or `Admin` / `admin1234` |
| Staff order board | http://localhost:3000/staff/board | Staff or Admin |
| Voucher redemption | http://localhost:3000/staff/redeem | Staff or Admin |
| Admin dashboard | http://localhost:3000/admin | Admin |
| Admin tables & QR codes | http://localhost:3000/admin/tables | Admin |
| Dev Mock Outbox (inspect OTPs & mock messages) | http://localhost:3000/dev/outbox | none (when `ENABLE_DEV_OUTBOX=true`) |
| Health check | http://localhost:3000/api/health | none |
| Supabase API gateway | http://localhost:54321 | API keys |
| Postgres database | `localhost:54322` | user `postgres`, password `postgres` |

> [!TIP]
> To browse the database, open **HeidiSQL** (it comes with Laragon). Choose "PostgreSQL", host `127.0.0.1`, port `54322`, user `postgres`, password `postgres`.

### Everyday commands
```powershell
docker compose logs -f app jobs                      # follow logs
docker compose exec app npm run jobs dispatch-messages   # run a job by hand
docker compose up -d --build app jobs                # rebuild after code changes
docker compose down                                  # stop (data is kept)
docker compose down -v                               # stop AND wipe the database (re-seeds on next start)
docker desktop stop                                  # stop Docker itself
```

### Test on a real phone (scan the QR code)
QR codes contain `NEXT_PUBLIC_APP_URL`, which defaults to `http://localhost:3000`. A phone can't reach `localhost` on your PC, so:
1. Find your PC's LAN IP: run `ipconfig` and look for something like `192.168.1.25`.
2. Create a file named `.env` in the project root (Docker Compose reads `.env`, **not** `.env.local`):
   ```env
   NEXT_PUBLIC_APP_URL=http://192.168.1.25:3000
   ```
3. Rebuild: `docker compose up -d --build app jobs`
4. Allow port **3000** through Windows Firewall, connect the phone to the same Wi-Fi, and scan the QR code on the home page.

### Run without Docker (development mode)
```powershell
docker compose up -d db rest auth gateway   # database + API only
npm install
# put these in .env.local (the keys are the dev keys from docker-compose.yml):
#   SUPABASE_URL=http://localhost:54321
#   SUPABASE_ANON_KEY=...
#   SUPABASE_SERVICE_ROLE_KEY=...
npm run dev                                  # http://localhost:3000 with hot reload
```

### Quality checks
```powershell
npm run lint; npm run typecheck; npm test; npm run build
```
Current result: 156/156 unit tests pass, typecheck is clean, the build succeeds, and lint shows warnings only.

---

## 2. What works today

| Area | Status |
|---|---|
| Docker stack (Postgres, PostgREST, GoTrue, Nginx gateway, app, jobs worker) | ✅ Works |
| Database migrations + seed (restaurant `casa`, 6 tables, 16 menu items, Staff/Admin) | ✅ Applied automatically on the first start |
| Home page with live, signed table QR codes | ✅ Works |
| QR landing → gift screen → menu (`/r/casa/t/<token>`) | ✅ Works |
| Menu (en/ar/fr, RTL Arabic, allergens, cart, server-side pricing) | ✅ Works |
| AI waiter chat | ✅ Works with the **mock** AI (canned answers) |
| Placing orders + staff board (refreshes every 2.5 s) + status changes | ✅ Works |
| Staff/Admin PIN login | ✅ Works |
| Admin pages (Tables, Menu, Customers, Vouchers, Referrals, Feedback, Messages, Analytics, Settings, Audit) | ✅ Real UIs + login guards |
| Dev Mock Outbox (`/dev/outbox`) | ✅ Inspect mock OTPs, WhatsApp, SMS, and emails |
| Staff redemption (`/staff/redeem`) with camera QR scanner + manual code | ✅ Works (BarcodeDetector + manual fallback) |
| Background jobs (queue, dispatch, escalation, expire, activate, birthday, retention) | ✅ Run in the `jobs` container |
| Feedback page + Google review button | ✅ Works |
| Unit tests (voucher rules, OTP, pricing, send guards, etc.) | ✅ 156 passing |

---

## 3. Remaining production checklist

All local/mock blockers and missing admin screens have been fixed. Before deploying to real customers:

1. **Turn off dev/demo toggles** in `.env`:
   - `ENABLE_DEV_OUTBOX=false`
   - `SHOW_DEMO_QR=false`
2. **Connect real providers** in `.env`:
   - AI: `AI_PROVIDER=anthropic`, `ANTHROPIC_API_KEY=...`
   - WhatsApp: `WHATSAPP_PROVIDER=cloud` + `WHATSAPP_*` (Meta Business account + approved templates; see [WHATSAPP_TEMPLATES.md](docs/WHATSAPP_TEMPLATES.md))
   - SMS: `SMS_PROVIDER=http` + `SMS_API_KEY`, `SMS_ENDPOINT`
   - Email: `EMAIL_PROVIDER=resend` + `RESEND_API_KEY`
   - Rate limiting: `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`
3. **Replace all dev secrets and demo PINs:**
   - `TABLE_TOKEN_SECRET`, `WALLET_LINK_SECRET`, `OTP_PEPPER`, `IP_HASH_SALT`, `SESSION_SECRET`, `JOB_SECRET`
   - `POSTGRES_PASSWORD`, `SUPABASE_JWT_SECRET`, and regenerate `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY`
   - Demo PINs `1234` / `admin1234`
4. **Harden infrastructure & legal:**
   - Put the app behind HTTPS with a real domain (required for the WhatsApp webhook `/api/webhooks/whatsapp`)
   - Do not expose ports `54321` / `54322` publicly
   - Have the placeholder privacy policy & terms reviewed (see [COMPLIANCE_CHECKLIST.md](docs/COMPLIANCE_CHECKLIST.md))
   - Optional: add `supabase/realtime` if you prefer WebSocket push over the 2.5s polling fallback on `/staff/board`.

---

## 5. Troubleshooting

| Problem | Fix |
|---|---|
| `failed to connect to the docker API ... dockerDesktopLinuxEngine` | Docker isn't running. Run `docker desktop start` and wait. |
| A container is `unhealthy` or keeps restarting | Run `docker compose logs <service>`. If the database was half-initialized, run `docker compose down -v` and then `docker compose up -d`. |
| Port 3000 / 54321 / 54322 already in use | Stop Laragon's services or other apps using those ports, or change the `ports:` in `docker-compose.yml`. |
| Code changes don't show up | Run `docker compose up -d --build app jobs`. |
| A new SQL migration isn't applied | Init scripts only run on an **empty** database. Either `docker compose down -v` (wipes data) or apply it by hand: `docker compose exec -T db psql -U supabase_admin -d postgres -f /opt/supabase-init/migrations/<file>.sql` |
| Phone can't open the scanned QR link | See "Test on a real phone" above (LAN IP + firewall). |
| "Please ask your waiter for help" after scanning | The table token was rotated, the table is inactive, or `TABLE_TOKEN_SECRET` changed. Get a new QR code from the home page or Admin → Tables. |
