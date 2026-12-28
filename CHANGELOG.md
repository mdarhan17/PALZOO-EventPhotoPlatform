# Changelog

## 0.2.0
- Security: sign-up codes work only in the browser that asked for them, so nobody can swap in their own password under an unconfirmed email
- ZIP download of a whole event, one album, or picked files
- Find yourself in several events with one selfie
- Video moments you can jump to, and highlight reels you approve before guests see them
- Fixed: blur detection measured contrast instead of sharpness, so blurred photos were never flagged and quality scores were wrong
- QR poster and image downloads no longer fail after 15 minutes on the page

Upgrading from 0.1.0: run `npm ci`. Then run `npm run recheck -w backend` once to correct the blur flags and quality scores of photos already uploaded. Anyone partway through signing up has to start again. Videos uploaded earlier get their moments the first time a reel is made.

## 0.1.0
First version.
