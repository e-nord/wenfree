# wenfree

A shared "when's everyone free?" calendar. Create an event, share the link,
and everyone marks the days they're available; the calendar shows a heatmap
of overlap so you can pick a date.

- `backend/`: FastAPI + SQLite API (`DB_PATH` sets the database file).
- `frontend/`: React + Vite + Tailwind UI, served under `/wenfree/`. It
  proxies `/wenfree/api` to the backend.
- `docs/`: the original implementation plan.

## Running locally

```
docker compose up --build
```

Then open <http://localhost:5173/wenfree/>. The backend is on
<http://localhost:8000>, and the SQLite database is kept in `./data/`. Source
directories are mounted into the containers, so edits reload live.

Without Docker:

```
cd backend && pip install -r requirements.txt && DB_PATH=../data/wenfree.db uvicorn main:app --reload
cd frontend && npm install && npm run dev
```

### Frontend settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_PROXY_TARGET` | `http://localhost:8000` | Where the frontend sends `/wenfree/api` requests |
| `VITE_ALLOWED_HOSTS` | `localhost` | Comma-separated hostnames the frontend answers to (IP addresses are always allowed) |

## Deploying

`k8s/` is a generic Kustomize template (namespace, PVC, backend and frontend
Deployments and Services, and an Ingress). Set your image names, namespace
and hostname in `k8s/kustomization.yaml` and `k8s/wenfree.yaml`, or use the
directory as a base for an overlay of your own, then:

```
docker build -t <registry>/wenfree-backend ./backend
docker build -t <registry>/wenfree-frontend ./frontend
kubectl apply -k k8s/
```

wenfree has no login of its own: anyone who can reach it can see and edit
every event. Put authentication in front of it (for example your ingress
controller's basic-auth) before exposing it to the internet.
