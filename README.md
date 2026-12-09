# Two Travel 2.0 — monorepo

Everything for the new two.travel site lives here, in one repo with one folder per part:

| Folder | What's in it |
|---|---|
| [`backend/`](backend/) | The API (TypeScript + Fastify + Postgres/Drizzle + Stripe), its tests and the current staging screens it serves. See [`backend/README.md`](backend/README.md). |
| [`frontend/`](frontend/) | The public website (new page templates from the Figma "Two Travel Website 2.0"). See [`frontend/README.md`](frontend/README.md). |
| [`docs/`](docs/) | Shared docs. Weekly dev recaps are in [`docs/recaps/`](docs/recaps/). |

## Working on it

```bash
# API
cd backend
npm install
npm run dev        # http://localhost:3000
npm test
```

- CI (`.github/workflows/ci.yml`) runs from `backend/`.
- Render staging (`render.yaml`) builds the Docker image with `rootDir: backend`, and only redeploys when something under `backend/` changes.

## Branches

Work on a branch and open a pull request into `main`; CI has to pass before merging.
