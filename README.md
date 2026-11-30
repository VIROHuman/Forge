# ForgeAI

The agent that builds agents. React control-room at the repo root; Node factory in `server/`.

## How to run

```bash
# frontend (mock API by default unless .env says otherwise)
npm install
cp .env.example .env   # optional
npm run dev            # http://localhost:5173

# backend
cd server
cp .env.example .env
npm install
npm start              # http://localhost:8080/api
npm test
```

From the repo root: `npm run server`, `npm run test:server`, `npm run secret-scan`.

Landing page is `/`. **Enter workspace** opens `/app` (dashboard). Guided new run is `/app/new`.

The UI talks to the live API only (`VITE_API_URL=http://localhost:8080/api`). There is no mock mode.

## Configuration & Security

User authentication is **out of scope**. The public API is hardened with anonymous per-browser scoping, not accounts.

### Anonymous scoping (not login)

- The browser generates a UUID on first visit, stores it in `localStorage`, and sends `X-Client-Id` on every request.
- User-created runs, agents, sessions, and artifacts are tagged with that id. Other clients receive **404** (not 403) for those resources.
- `GET /api/runs` and `GET /api/stats` return the caller’s runs **plus public demos**.
- Demo runs (`isDemo`) are **read-only** for everyone.
- Resetting workspace identity in Settings mints a new id; previous runs will appear missing in that browser.
- Limits: anyone who copies your client id can see those runs. This is abuse reduction, not authentication. Do not treat it as multi-tenant security for sensitive data.

### Frontend env (`VITE_*` is public)

| Variable | Purpose |
| --- | --- |
| `VITE_API_URL` | API base, e.g. `http://localhost:8080/api` |
| `VITE_APP_NAME` | Product name |

Never put API keys or database URLs in `VITE_*` variables; they are inlined into the bundle.

### Server env

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | `development` / `test` / `production` |
| `PORT` | API port (default 8080) |
| `DATABASE_URL` | Neon pooled Postgres. Optional locally (in-memory fallback). |
| `LLM_BASE_URL` | Gemini API root (`https://generativelanguage.googleapis.com/v1beta`) |
| `LLM_API_KEY` | Gemini API key (required; never logged; no mock fallback) |
| `GEN_MODEL` / `JUDGE_MODEL` | Default `gemini-3.1-flash-lite` |
| `EMBED_MODEL` | Default `gemini-embedding-2` |
| `FRONTEND_ORIGIN` | Comma-separated CORS allow-list. Not `*` in production. |
| `RATE_LIMIT_*` | General and LLM-spend windows/max |
| `MAX_UPLOAD_MB` / `MAX_FILES_PER_RUN` | Upload caps |
| `MAX_CONCURRENT_RUNS` | Global and per-client live jobs |
| `MAX_BUDGET_TOKENS` / `MAX_BUDGET_SECONDS` | Clamps user budgets |
| `MAX_SSE_PER_CLIENT` | Live event connections |
| `TRUST_PROXY` | Set `true` on Render |
| `API_KEY` | Optional. When set, `X-API-Key` (timing-safe) grants admin/CLI access. The browser UI never sends this. |
| `ARTIFACTS_DIR` | Run files (not public) |

The process **fails at boot** if env is invalid. Secret values are not printed.

### What is protected

Helmet, disabled `X-Powered-By`, CORS allow-list, rate limits (stricter on `POST /runs`, chat, regression), JSON body 100kb, upload type/size/magic-byte checks, randomized stored filenames, client-id scoping, budget clamps, SSRF allow-list for `http_api` (Open-Meteo HTTPS only, no private IPs, no redirects), calculator without `eval`, parameterized SQL, redacted logs, `Cache-Control: no-store` on API data, 429 `{error:{code:'rate_limited',message}}` plus `Retry-After`.

### Explicitly out of scope

- User accounts, sessions, OAuth, SSO
- Per-document ACLs beyond client id
- Hiding demo artifacts (they are committed and public)

### Local vs deploy

- **Local:** Vite on 5173, API on 8080, Neon `DATABASE_URL`, Gemini `LLM_API_KEY`. The process will not start without both.
- **API (Render):** `TRUST_PROXY=true`, set `FRONTEND_ORIGIN` to the real frontend origin(s), Neon pooled `DATABASE_URL`, hosted LLM.
- **Frontend (Vercel / Render static):** set `VITE_API_URL` to the public API `/api` URL and `VITE_USE_MOCK=false`. Rebuild after env changes.

### Rotation checklist

1. Rotate `LLM_API_KEY` and Neon credentials at the provider.
2. Rotate optional `API_KEY`.
3. Confirm `.env` is not in git (`npm run secret-scan`).
4. If a key was ever committed, treat it as public and rotate immediately.
5. Redeploy so running processes drop the old values.

## Backend notes

See `server/README.md` for the factory pipeline, CLI (`forge`, `chat`, demos), and design decisions.
