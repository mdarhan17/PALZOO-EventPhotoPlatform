# PALZOO

Every moment. One place. Event photos and videos behind one QR code, with consent-based face search.

- [What works, what is partial, what is not built](docs/STATUS.md)
- [Architecture and trade-offs](docs/ARCHITECTURE.md)
- [Design system](docs/DESIGN.md)
- [Privacy and biometrics](docs/PRIVACY.md)
- [Deploying](docs/DEPLOY.md)
- API reference: http://localhost:4000/api/docs while the API runs

## Run it

You need Node 20+, Python 3.11+, ffmpeg and MongoDB (local or Atlas). Redis is optional in development.

```bash
npm ci
cp backend/.env.example backend/.env      # set MONGODB_URI if it isn't local
npm run seed                              # WIPES that database, then builds the demo
npm run dev                               # API on 4000, web on 5173
```

In a second terminal, for face search:

```bash
cd ai-service
python -m venv .venv && source .venv/bin/activate    # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python scripts/download_models.py                    # add --search for search by description
uvicorn app.main:app --port 8000
```

Open http://localhost:5173. Without the AI service everything else works, and face search says it is unavailable.

## Demo accounts

Password for all: `palzoo-demo`

| Role | Email |
| --- | --- |
| Super admin | admin@palzoo.demo |
| Organisation owner | owner@palzoo.demo |
| Event manager | manager@palzoo.demo |
| Photographer | photographer@palzoo.demo |
| Client (reviews edits) | client@palzoo.demo |
| Guest | guest@palzoo.demo |

The seed prints a guest QR link too. Demo photos are illustrations, so face search finds nothing in them: upload real photos of someone, approve them, then try a selfie. New sign-ups need a code; without SMTP it is printed in the API console.

To test on a phone, set `WEB_ORIGIN` in backend/.env to an HTTPS address that reaches your machine. Phone browsers only allow the camera over HTTPS.

## Test

```bash
npm run typecheck
npm test                                  # downloads a MongoDB binary on first run
cd ai-service && pip install -r requirements-dev.txt && python -m pytest -q tests
```

Set `TEST_MONGODB_URI` to use your own MongoDB server, and `TEST_AI_URL=http://127.0.0.1:8000` to include real face matching. `npx tsx test/s3.check.ts` in backend checks the S3 driver against any S3-compatible endpoint.

## Everything in containers

```bash
docker compose -f infrastructure/docker-compose.yml up --build      # http://localhost:8080
```

## Layout

```
frontend/        React, Vite, Tailwind. src/components (ui, brand, media, shell), pages, hooks, stores
backend/         Express. routes/table.ts lists every endpoint; controllers, services, models, storage, middleware
ai-service/      FastAPI. Face models, CLIP adapter, Gemini captions
shared/          Zod schemas, types and the illustrated scenes, used by both sides
infrastructure/  Docker, nginx, S3 policies
docs/
```
