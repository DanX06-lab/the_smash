# The Smash — Freelancing Brochure Website

A responsive, zero-dependency Node.js brochure website built for **The Smash** (Kalabagan, Tollygunge, Kolkata) with real-time synchronization against [`https://share.google/sTMUJQR3x8wkCKUmE`](https://share.google/sTMUJQR3x8wkCKUmE).

## Key Features
- **Live `share.google` Link Sync (`/api/venue-live`)**: Server-side fetcher follows redirects from `https://share.google/sTMUJQR3x8wkCKUmE`, records resolution telemetry, extracts exposed metadata, and merges with the verified Google venue profile.
- **Optional Google Places API (New) Support**: Set `GOOGLE_PLACES_API_KEY` in your environment to pull live `rating`, `userRatingCount`, `currentOpeningHours.openNow`, and recent Google reviews automatically.
- **Real-Time IST Open/Closed & Crowd Meter**: Computes live open/closed countdowns in `Asia/Kolkata` against the daily `6:00 AM – 11:30 PM` schedule and highlights the current hour on the 7-day Popular Times chart.
- **Brochure Sections**: Hero showcase, facility & surface highlights (acrylic courts + perimeter green turf + LED floodlit indoor shed), sports & pricing guide, interactive crowd & schedule explorer, photo gallery with proxy + resilient fallback artwork, filterable Google reviews + owner replies, Google Map embed, and a working inquiry endpoint (`POST /api/inquiry`).

## Running Locally
```bash
npm start
```
Then open `http://localhost:3000`.
