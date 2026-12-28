# Status

"Verified" means it ran here, against real MongoDB, Redis, ffmpeg and the face models, through automated tests or a scripted browser session (Chromium, desktop and phone sizes; not Safari, Firefox or a physical phone).

## Built and verified

| Module | What |
| --- | --- |
| A Auth | Register, email code, sign in, refresh rotation with replay detection, codes tied to the browser that signed up, reset, profile, account deletion |
| B Events | Create, edit, delete, albums, categories, expiry, covers, passwords, photographers, invitations, permissions |
| C QR | Event and album codes, PDF poster, PNG, password, expiry, scan counts, replace and revoke (cuts off guests who used the code) |
| D Photographer | Assigned events, bulk multipart upload, pause, resume after closing the tab, retries, history, attribution |
| E Library | Masonry, full-screen viewer, filters, favourites, exact and near duplicates, blur, quality score, EXIF, video previews. Originals never rewritten. ZIP of an event, an album or picked files |
| F Face search | Consent, selfie, detection, encrypted templates, matching, confidence bands, "not me", group photos, expiry, deletion, alerts for new photos. One selfie across several events, each agreed separately |
| I Video | Poster, 720p preview, face matching on sampled frames (configurable), standout moments by movement and sound, highlight reels that wait for approval |
| J Memories | Vault across events, timeline, downloads, "on this day" |
| K Live wall | Socket.io stream, slideshow, approval first, full screen |
| L Sharing | Expiring links, collections, guestbook, photo requests, reports |
| M Client review | Submit, approve, turn down, ask for changes, new versions |
| N Admin | Platform, studio and event analytics, audit log, suspend a studio |

S3 multipart and signed URLs were tested against an S3 emulator, not AWS.

## Built, needs your keys or files, not verified here

- Search by description (module G): CLIP image-text embeddings. Run `download_models.py --search`. It matches what a picture shows ("dancing near the stage"). It does not resolve people or dates ("my photos from yesterday"): combine it with face search and the date filter.
- AI captions: needs `GEMINI_API_KEY`.
- CloudFront signed URLs, real SMTP, MongoDB Atlas.
- Docker images and the GitHub Actions workflow were written but not run.
- HEIC decoding depends on your ffmpeg build. If it fails, the original is kept and marked.

## Not built

- Highlights are found by measuring movement and sound. The app doesn't know a cake cutting from a dance, and reels have no music or titles
- Searching inside videos by description
- Smile and expression analysis (also a privacy decision), automatic categories, smart collections
- Automatic nudity detection. Moderation is by people: approval queue and reports
- Event chat, organisation billing and payments, print orders, photo booth, memory map
- Face clustering of people who haven't consented. Left out on purpose
- Anniversary reminders appear in the vault; they are not emailed
- Load testing. Pagination, indexes and lazy rendering are in place, but thousands of files per event has not been measured. ZIP and reels were tested with small events only, and an interrupted ZIP can't resume
