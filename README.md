# wenfree

A shared "when's everyone free?" calendar. Create an event, share the link,
and everyone marks the days they're available; the calendar shows a heatmap
of overlap so you can pick a date.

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
cd frontend && npm ci && npm run lint && npm run build
```

CI (`.github/workflows/ci.yml`) runs these plus Trivy and gitleaks scans of
the dependencies, built images, Dockerfiles, Kubernetes manifests and git
history. Dependabot keeps dependencies, base images and actions up to date.

### Settings

| Variable | Where | Default | Purpose |
| --- | --- | --- | --- |
| `DB_PATH` | backend | `/data/wenfree.db` in the image | SQLite database file |
| `CORS_ORIGINS` | backend | empty (CORS off) | Comma-separated origins allowed to call the API cross-origin; not needed when using the frontend's proxy |
| `WENFREE_API_UPSTREAM` | frontend image (nginx) | `http://backend:8000` | Backend base URL that `/wenfree/api` is proxied to |
| `VITE_API_PROXY_TARGET` | frontend dev server | `http://localhost:8000` | Same, for `npm run dev` |
| `VITE_ALLOWED_HOSTS` | frontend dev server | `localhost` | Comma-separated hostnames the dev server answers to (IP addresses are always allowed) |

## Deploying

`k8s/` is a generic Kustomize template (namespace, PVC, backend and frontend
Deployments and Services, and an Ingress). Both containers run as non-root
with a read-only root filesystem. Set your image names, tags, namespace and
hostname in `k8s/kustomization.yaml` and `k8s/wenfree.yaml`, or use the
directory as a base for an overlay of your own, then:

```
docker build -t <registry>/wenfree-backend:<tag> ./backend
docker build -t <registry>/wenfree-frontend:<tag> ./frontend
kubectl apply -k k8s/
```

wenfree has no login of its own: anyone who can reach it can create events,
and anyone with an event's link can see and edit it. Put authentication in
front of it (for example your ingress controller's basic-auth) before
exposing it to the internet. See [SECURITY.md](SECURITY.md).
