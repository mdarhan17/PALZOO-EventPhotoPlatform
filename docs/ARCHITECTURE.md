# Architecture

```
Browser ──/api──> Express ──> MongoDB
   │                 │  └──> Redis (BullMQ) ──> worker: sharp, ffmpeg ──> AI service (FastAPI)
   │                 └──> Socket.io: live wall, notifications
   └── presigned PUT, 8 MB parts ──> S3 (private) ──> CloudFront signed GET
```

## Decisions worth knowing

**One gate.** `services/access.ts` answers "who is this person inside this event, and what may they do?" Every event endpoint and socket room calls it. Media queries start from `mediaScope()`, which always carries the organisation and event ids. The tests try every sensitive endpoint as a rival studio.

**One route table.** `routes/table.ts` drives routing, validation, rate limits and the OpenAPI document.

**Guests are not users.** A scan creates an event participant and a signed cookie for that event only. Replacing a QR code ends every session that came through it.

**Uploads skip the API.** The browser sends parts straight to storage. Completion asks storage which parts exist rather than trusting the browser, then the worker checks the file's real type from its bytes.

**Face models: YuNet (MIT) and SFace (Apache 2.0), not InsightFace.** InsightFace's code is MIT, but its pretrained models are for non-commercial research. The trade-off is accuracy on small or turned faces. `FaceEngine` in `ai-service/app/faces.py` is the place to plug in a licensed model. After changing models, templates must be rebuilt: switch face search off and on for each event.

**Matching runs in Node.** Comparing one 128-number template with an event's faces is cheap up to tens of thousands. Beyond that, move it to Atlas Vector Search or a vector index; that means templates can't stay encrypted in the same way, so decide deliberately.

**A sign-up is not an account.** It stays in `PendingSignup` until the browser that started it enters its own code. A second sign-up with the same email can't replace the first one's password.

**ZIPs stream through the API**, one original at a time and uncompressed, so memory stays flat. They do use API bandwidth; single downloads still go straight to storage. If one file can't be read the connection is cut, so nobody gets a ZIP that is quietly missing photos.

**Highlights are measured, not understood.** `services/highlights.ts` compares each stretch of a video with the rest of it. `services/reel.ts` spreads picks across the event and builds a 720p film from previews. A finished reel enters the approval queue. If a source photo is deleted later, delete the reel too: it keeps its own copy.

**Keyset pagination** on (capturedAt, _id), so page 200 costs the same as page 1.

**Without Redis** jobs run inside the API process and are lost if it restarts. Use Redis in production, with `RUN_WORKER_IN_API=false` and `npm run worker` separately. Live events cross processes over Redis pub/sub, so a separate worker can still update the live wall. Rate limits are kept in memory per process: add `rate-limit-redis` before running several API copies.

## Data

Collections and indexes are in `backend/src/models/index.ts`. Expired sessions, codes, templates, matches and share links are removed by TTL indexes.

| Data | Kept until |
| --- | --- |
| Selfie image | Never stored |
| Selfie template, matches | Chosen period (1 to 90 days), or deleted on request |
| Event face templates | Event closes, is deleted, or face search is turned off |
| Originals and copies | Deleted by the organiser, with the event, or with the studio |
| Audit log | Not removed automatically: set your own policy |
