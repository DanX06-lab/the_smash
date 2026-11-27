import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASELINE_PATH = path.join(__dirname, '..', 'data', 'venue-baseline.json');

const CACHE_TTL_MS = 5 * 60 * 1000;
let cachedPayload = null;
let cachedAtMs = 0;

/**
 * Computes real-time Kolkata (IST) open/closed status and popular-times crowd level.
 */
export function computeKolkataLiveStatus(venue) {
  const now = new Date();
  const istParts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(now);

  const partMap = Object.fromEntries(istParts.map((p) => [p.type, p.value]));
  const weekday = partMap.weekday || 'Monday';
  const hour24 = Number(partMap.hour === '24' ? '0' : partMap.hour);
  const minute = Number(partMap.minute || '0');
  const currentMinutes = hour24 * 60 + minute;

  const openMinutes = venue.hours.openHour24 * 60 + venue.hours.openMinute;
  const closeMinutes = venue.hours.closeHour24 * 60 + venue.hours.closeMinute;
  const isOpenNow = currentMinutes >= openMinutes && currentMinutes < closeMinutes;

  let countdownText = '';
  if (isOpenNow) {
    const minsLeft = closeMinutes - currentMinutes;
    const h = Math.floor(minsLeft / 60);
    const m = minsLeft % 60;
    countdownText = h > 0 ? `Closes in ${h}h ${m}m` : `Closes in ${m}m`;
  } else {
    const minsUntilOpen =
      currentMinutes < openMinutes
        ? openMinutes - currentMinutes
        : 24 * 60 - currentMinutes + openMinutes;
    const h = Math.floor(minsUntilOpen / 60);
    const m = minsUntilOpen % 60;
    countdownText = h > 0 ? `Opens in ${h}h ${m}m` : `Opens in ${m}m`;
  }

  const dayCurve = venue.popularTimes?.[weekday] || venue.popularTimes?.Monday;
  const crowdPct = dayCurve?.hours?.[String(hour24)] ?? 0;

  let crowdLabel = 'Closed Right Now';
  let crowdTone = 'closed';
  if (isOpenNow) {
    if (crowdPct >= 80) {
      crowdLabel = 'Peak Hours · Usually Very Busy';
      crowdTone = 'peak';
    } else if (crowdPct >= 50) {
      crowdLabel = 'Moderately Busy · Active Play';
      crowdTone = 'busy';
    } else if (crowdPct >= 25) {
      crowdLabel = 'Steady · Good Availability';
      crowdTone = 'steady';
    } else {
      crowdLabel = 'Quiet Hours · Easy Court Access';
      crowdTone = 'quiet';
    }
  }

  const formattedIstTime = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  }).format(now);

  const formattedIstDate = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  }).format(now);

  return {
    timezone: 'Asia/Kolkata (IST)',
    localTime: formattedIstTime,
    localDate: formattedIstDate,
    weekday,
    hour24,
    isOpenNow,
    statusLabel: isOpenNow ? 'Open Now · Closes 11:30 PM' : 'Closed · Opens 6:00 AM',
    countdownText,
    crowdPct: isOpenNow ? crowdPct : 0,
    crowdLabel,
    crowdTone,
    todayPeakSummary: dayCurve?.peakSummary || '8–9 PM: Usually busiest'
  };
}

/**
 * Follows redirects from the share.google link without assuming a static target,
 * and parses any exposed OpenGraph/meta or Place metadata from the response.
 */
async function probeShareGoogleLink(shareUrl) {
  const started = Date.now();
  const hops = [];
  let currentUrl = shareUrl;
  let finalHtml = '';
  let lastStatus = null;

  try {
    for (let i = 0; i < 6; i++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);

      const res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept-Language': 'en-IN,en;q=0.9'
        }
      });
      clearTimeout(timer);

      lastStatus = res.status;
      hops.push({ url: currentUrl, status: res.status });

      const location = res.headers.get('location');
      if (location && res.status >= 300 && res.status < 400) {
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      const text = await res.text();
      finalHtml = text;

      const metaRefresh = text.match(
        /<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=([^"'>\s]+)/i
      );
      if (metaRefresh?.[1]) {
        currentUrl = new URL(metaRefresh[1].replace(/&amp;/g, '&'), currentUrl).toString();
        continue;
      }

      break;
    }

    const titleMatch = finalHtml.match(/<title[^>]*>([^<]+)<\/title>/i);
    const ogTitleMatch = finalHtml.match(
      /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
    );
    const ogDescMatch = finalHtml.match(
      /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i
    );
    const kgmidMatch = currentUrl.match(/kgmid=([^&]+)/i) || finalHtml.match(/\/g\/[a-z0-9]+/i);
    const ratingMatch = finalHtml.match(/([1-5]\.\d)\s*\((\d{1,5})\)/);

    return {
      ok: true,
      mode: 'live-share-link-probe',
      sourceUrl: shareUrl,
      resolvedUrl: currentUrl,
      httpStatus: lastStatus,
      hops,
      latencyMs: Date.now() - started,
      extracted: {
        title: ogTitleMatch?.[1] || titleMatch?.[1] || null,
        description: ogDescMatch?.[1] || null,
        kgmid: kgmidMatch?.[1] || kgmidMatch?.[0] || null,
        liveRating: ratingMatch ? Number(ratingMatch[1]) : null,
        liveReviewCount: ratingMatch ? Number(ratingMatch[2]) : null
      }
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'verified-baseline-fallback',
      sourceUrl: shareUrl,
      resolvedUrl: null,
      httpStatus: lastStatus,
      hops,
      latencyMs: Date.now() - started,
      error: err.name === 'AbortError' ? 'Request timed out' : err.message
    };
  }
}

/**
 * Optional live sync via Google Places API (New) when GOOGLE_PLACES_API_KEY is set.
 */
async function fetchGooglePlacesLive(apiKey, venue) {
  if (!apiKey) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);

    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.nationalPhoneNumber,places.googleMapsUri,places.currentOpeningHours,places.regularOpeningHours,places.reviews'
      },
      body: JSON.stringify({
        textQuery: `${venue.name}, ${venue.address.street}, ${venue.address.city}`,
        locationBias: {
          circle: {
            center: { latitude: venue.address.lat, longitude: venue.address.lng },
            radius: 500.0
          }
        },
        maxResultCount: 1
      })
    });
    clearTimeout(timer);

    if (!res.ok) return { ok: false, status: res.status };
    const json = await res.json();
    const place = json.places?.[0];
    if (!place) return { ok: false, status: 404 };

    return {
      ok: true,
      name: place.displayName?.text,
      address: place.formattedAddress,
      rating: place.rating,
      userRatingCount: place.userRatingCount,
      phone: place.nationalPhoneNumber,
      googleMapsUri: place.googleMapsUri,
      openNow: place.currentOpeningHours?.openNow,
      weekdayDescriptions: place.regularOpeningHours?.weekdayDescriptions,
      reviews: (place.reviews || []).map((r) => ({
        author: r.authorAttribution?.displayName || 'Google Reviewer',
        badge: 'Google Live Review',
        rating: r.rating || 5,
        dateLabel: r.relativePublishTimeDescription || 'Recent',
        sport: /pickle/i.test(r.text?.text || '') ? 'pickleball' : 'badminton',
        text: r.text?.text || ''
      }))
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function getLiveVenueData({
  forceRefresh = false,
  shareUrl = process.env.SOURCE_SHARE_URL || 'https://share.google/sTMUJQR3x8wkCKUmE',
  placesApiKey = process.env.GOOGLE_PLACES_API_KEY || ''
} = {}) {
  const nowMs = Date.now();
  if (!forceRefresh && cachedPayload && nowMs - cachedAtMs < CACHE_TTL_MS) {
    return {
      ...cachedPayload,
      liveStatus: computeKolkataLiveStatus(cachedPayload.venue),
      syncTelemetry: {
        ...cachedPayload.syncTelemetry,
        cacheHit: true
      }
    };
  }

  const rawBaseline = await fs.readFile(BASELINE_PATH, 'utf8');
  const baseline = JSON.parse(rawBaseline);
  const venue = structuredClone(baseline.venue);

  const [probe, placesLive] = await Promise.all([
    probeShareGoogleLink(shareUrl),
    fetchGooglePlacesLive(placesApiKey, venue)
  ]);

  let dataSourceMode = probe.ok
    ? 'Live share.google Probe + Verified Profile'
    : 'Verified Snapshot (Offline / Sandbox Mode)';

  if (probe.ok && probe.extracted?.liveRating && probe.extracted?.liveReviewCount) {
    venue.ratings.google.score = probe.extracted.liveRating;
    venue.ratings.google.totalReviews = probe.extracted.liveReviewCount;
  }

  if (placesLive?.ok) {
    dataSourceMode = 'Google Places API (Live) + share.google Probe';
    if (placesLive.rating) venue.ratings.google.score = placesLive.rating;
    if (placesLive.userRatingCount) venue.ratings.google.totalReviews = placesLive.userRatingCount;
    if (placesLive.reviews?.length) {
      const existingAuthors = new Set(placesLive.reviews.map((r) => r.author.toLowerCase()));
      const mergedReviews = [
        ...placesLive.reviews,
        ...venue.reviews.filter((r) => !existingAuthors.has(r.author.toLowerCase()))
      ];
      venue.reviews = mergedReviews;
    }
  }

  const liveStatus = computeKolkataLiveStatus(venue);
  if (placesLive?.ok && typeof placesLive.openNow === 'boolean') {
    liveStatus.isOpenNow = placesLive.openNow;
    liveStatus.statusLabel = placesLive.openNow
      ? 'Open Now · Closes 11:30 PM'
      : 'Closed · Opens 6:00 AM';
  }

  const payload = {
    sourceShareUrl: shareUrl,
    resolvedKnowledgeUrl: probe.resolvedUrl || baseline.resolvedKnowledgeUrl,
    googleMapsUrl: placesLive?.googleMapsUri || baseline.googleMapsUrl,
    venue,
    liveStatus,
    syncTelemetry: {
      syncedAtIso: new Date().toISOString(),
      syncedAtIst: `${liveStatus.localDate}, ${liveStatus.localTime} IST`,
      dataSourceMode,
      cacheHit: false,
      probeOk: probe.ok,
      probeHttpStatus: probe.httpStatus,
      probeLatencyMs: probe.latencyMs,
      probeResolvedUrl: probe.resolvedUrl,
      probeError: probe.error || null,
      placesApiConnected: Boolean(placesLive?.ok)
    }
  };

  cachedPayload = payload;
  cachedAtMs = Date.now();
  return payload;
}
