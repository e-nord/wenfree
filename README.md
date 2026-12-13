# wenfree

A shared "when's everyone free?" calendar. Name your plan, send the link to
the group, and everyone taps the days they're free. The calendar shades each
day by how many people can make it, so the best dates stand out.

![A group calendar: people across the top, the month shaded by how many are free, and the best days listed alongside](docs/screenshots/calendar.png)

## What it does

- **A heatmap of the group's free days.** Each day shows how many people are
  free, as a shade and a count. Days that work for everyone turn gold with a
  star. **Best days so far** lists the top upcoming dates.
- **Who's free on a given day.** Tap a day to see who can make it and who
  hasn't marked it yet.
- **One person's days.** Tap a name in **People** to see only that person's
  days, for example to check who's blocking a weekend.
- **Live.** Changes from everyone else show up as they save, with no reload.
- **Works on a phone.** The layout is built for a phone first, has a dark
  mode, and can be used with a keyboard and a screen reader. On desktop you
  can also click and drag to mark a run of days.
- **No accounts.** Access works through capability links: an invite link for
  the group, a personal link for each person, and an admin link for the
  organizer. Keys stay in the URL fragment, so they never reach server logs.
  See [SECURITY.md](SECURITY.md).
- **The organizer** can rename the calendar, stop new people joining, set
  the invite link to expire, replace links, remove people, or delete the
  calendar. Inactive calendars are deleted automatically.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/one-person.png" alt="The calendar showing only Priya's days, with a bar to switch back to everyone"></td>
    <td width="50%"><img src="docs/screenshots/calendar-dark.png" alt="The same calendar in dark mode"></td>
  </tr>
  <tr>
    <td align="center">One person's days</td>
    <td align="center">Dark mode</td>
  </tr>
</table>

<table>
  <tr>
    <td width="25%"><img src="docs/screenshots/phone.png" alt="The calendar on a phone"></td>
    <td width="25%"><img src="docs/screenshots/phone-one-person.png" alt="One person's days on a phone"></td>
    <td width="50%"><img src="docs/screenshots/home.png" alt="The start page: name your plan and create a calendar"></td>
  </tr>
  <tr>
    <td align="center">On a phone</td>
    <td align="center">One person, on a phone</td>
    <td align="center">Starting a calendar</td>
  </tr>
</table>

The people and plans in the screenshots are made up.

## How it's built

- `backend/`: a FastAPI + SQLite API (`DB_PATH` sets the database file).
  Live updates use server-sent events.
- `frontend/`: a React + Vite + Tailwind UI, served under `/wenfree/`. In
  production it's a static build behind unprivileged nginx, which also
  proxies `/wenfree/api` to the backend. In development the Vite dev server
  does the proxying.
- `k8s/`: a Kustomize template for deploying it (see [Deploying](#deploying)).
- `docs/`: the original implementation plan, and the screenshots above.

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
