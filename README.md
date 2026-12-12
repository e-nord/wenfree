# wenfree

A shared "when's everyone free?" calendar. Create an event, share the link,
and everyone marks the days they're available; the calendar shows a heatmap
of overlap so you can pick a date.

No accounts: access works through capability links (an invite link for the
group, a personal link per person, an admin link for the organizer), with
keys kept in the URL fragment. See [SECURITY.md](SECURITY.md).

- `backend/`: FastAPI + SQLite API (`DB_PATH` sets the database file).
- `frontend/`: React + Vite + Tailwind UI, served under `/wenfree/`. In
  production it's a static build behind unprivileged nginx, which also
  proxies `/wenfree/api` to the backend; in development the Vite dev server
  does the proxying.
- `docs/`: the original implementation plan.

## Running locally

```
docker compose up --build
```

Then open <http://localhost:5173/wenfree/>. The backend is on
<http://localhost:8000>, and the SQLite database is kept in the
`wenfree-data` Docker volume. Source directories are mounted into the
containers, so edits reload live. To try the production frontend image
instead, run `docker compose --profile prod up --build` and open
<http://localhost:8080/wenfree/>.

Without Docker:

```
cd backend && pip install -r requirements.txt && DB_PATH=../data/wenfree.db uvicorn main:app --reload
cd frontend && npm install && npm run dev
```

### Tests and checks

```
cd backend && pip install -r requirements-dev.txt && python -m pytest
cd frontend && npm ci && npm run lint && npm run build && npm test
```

CI (`.github/workflows/ci.yml`) runs these plus Trivy and gitleaks scans of
the dependencies, built images, Dockerfiles, Kubernetes manifests and git
history. Dependabot keeps dependencies, base images and actions up to date.

### Settings

| Variable | Where | Default | Purpose |
| --- | --- | --- | --- |
| `DB_PATH` | backend | `/data/wenfree.db` in the image | SQLite database file |
| `CORS_ORIGINS` | backend | empty (CORS off) | Comma-separated origins allowed to call the API cross-origin; not needed when using the frontend's proxy |
| `REAL_IP_HEADER` | backend | `X-Real-IP` | Header with the client address (set by the frontend's nginx). Empty: use the TCP peer |
| `EVENT_TTL_DAYS` | backend | `180` | Delete events with no activity (joins, saved days, organizer changes) for this long |
| `EMPTY_EVENT_TTL_DAYS` | backend | `14` | Delete events nobody joined after this long |
| `CLEANUP_INTERVAL_SECONDS` | backend | `3600` | How often the cleanup runs |
| `CREATE_PASSCODES` | backend | empty (anyone can create) | Comma-separated passcodes; when set, creating a calendar requires one of them (joining by link never does). Use long random values and supply them from a secret |
| `MAX_EVENTS_TOTAL` | backend | `2000` | Creating more returns 503 |
| `MAX_PARTICIPANTS_PER_EVENT` | backend | `100` | People per event |
| `MAX_DAYS_PER_PARTICIPANT` | backend | `800` | Marked days per person |
| `MAX_STREAMS` / `MAX_STREAMS_PER_IP` | backend | `150` / `10` | Open live-update streams in total / per client (keep `MAX_STREAMS` below uvicorn's `--limit-concurrency 200`) |
| `SSE_HEARTBEAT_SECONDS` / `SSE_RECHECK_SECONDS` / `SSE_MAX_SECONDS` | backend | `25` / `60` / `1800` | Stream heartbeat, key re-check interval, and maximum stream lifetime (clients reconnect) |
| `RATE_CREATE_EVENT` | backend | `5/600,20/86400` | Event creations per client: `count/seconds`, comma-separated; `off` disables |
| `RATE_JOIN` / `RATE_JOIN_PER_EVENT` | backend | `20/600` / `60/3600` | Joins per client / per event |
| `RATE_AVAILABILITY` | backend | `60/60` | Saves per participant |
| `RATE_OWNER_ACTIONS` | backend | `60/600` | Organizer changes per client |
| `RATE_AUTH_FAILURES` | backend | `60/600` | Failed key lookups per client before 429 |
| `WENFREE_API_UPSTREAM` | frontend image (nginx) | `http://backend:8000` | Backend base URL that `/wenfree/api` is proxied to |
| `TRUSTED_PROXY_CIDRS` | frontend image (nginx) | empty | Comma-separated addresses of proxies in front of nginx whose `X-Forwarded-For` is trusted (your ingress controller / pod CIDR). Empty: use the TCP peer |
| `VITE_API_PROXY_TARGET` | frontend dev server | `http://localhost:8000` | Same, for `npm run dev` |
| `VITE_ALLOWED_HOSTS` | frontend dev server | `localhost` | Comma-separated hostnames the dev server answers to (IP addresses are always allowed) |

## Deploying

`k8s/` is a generic Kustomize template (namespace, PVC, backend and frontend
Deployments and Services, a NetworkPolicy, and an Ingress). Both containers run as non-root
with a read-only root filesystem. Set your image names, tags, namespace and
hostname in `k8s/kustomization.yaml` and `k8s/wenfree.yaml`, or use the
directory as a base for an overlay of your own, then:

```
docker build -t <registry>/wenfree-backend:<tag> ./backend
docker build -t <registry>/wenfree-frontend:<tag> ./frontend
kubectl apply -k k8s/
```

Access control is in the app, so no basic-auth or auth proxy is needed in
front. Serve it over HTTPS only, keep the backend reachable only from the
frontend, and set `TRUSTED_PROXY_CIDRS`; a coarse rate limit at the ingress
is a good extra layer. See [SECURITY.md](SECURITY.md).

The database schema is versioned (`PRAGMA user_version`). Databases from
before in-app auth aren't migrated: the backend refuses to start on one, so
start from a fresh database file.

Operator commands, inside the backend container:

```
python -m admin_cli list            # events, people, last activity (no keys)
python -m admin_cli delete <id>     # delete an event and everything in it
```
