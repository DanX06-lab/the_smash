const FALLBACK_COURT_ART = '/assets/court-fallback.svg';

let venueState = null;
let selectedDay = null;
let activeReviewFilter = 'all';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function attachImageWithFallback(img, srcUrl) {
  img.referrerPolicy = 'no-referrer';
  img.src = srcUrl;
  img.addEventListener(
    'error',
    () => {
      if (!img.dataset.fallbackApplied) {
        img.dataset.fallbackApplied = '1';
        img.src = FALLBACK_COURT_ART;
      }
    },
    { once: true }
  );
}

function formatHourShort(h24) {
  if (h24 === 12) return '12p';
  if (h24 > 12) return `${h24 - 12}p`;
  return `${h24}a`;
}

function updateIstClock() {
  const clockEl = document.getElementById('ist-clock');
  if (!clockEl) return;
  const formatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  }).format(new Date());
  clockEl.textContent = `${formatted} IST`;
}

function renderTelemetry(data) {
  const { liveStatus, syncTelemetry, sourceShareUrl } = data;
  const pill = document.getElementById('live-status-pill');
  const statusText = document.getElementById('live-status-text');
  const countdownEl = document.getElementById('live-countdown');
  const modeLabel = document.getElementById('sync-mode-label');
  const sourceLink = document.getElementById('source-share-link');
  const footerSource = document.getElementById('footer-source-link');
  const footerSync = document.getElementById('footer-last-sync');

  pill.className = `status-pill ${liveStatus.isOpenNow ? 'is-open' : 'is-closed'}`;
  statusText.textContent = liveStatus.statusLabel;
  countdownEl.textContent = liveStatus.countdownText;

  sourceLink.href = sourceShareUrl;
  footerSource.href = sourceShareUrl;

  if (syncTelemetry.probeOk) {
    const latency = syncTelemetry.probeLatencyMs ? ` · ${syncTelemetry.probeLatencyMs}ms` : '';
    modeLabel.textContent = `${syncTelemetry.dataSourceMode}${latency}`;
  } else {
    modeLabel.textContent = syncTelemetry.dataSourceMode;
  }

  footerSync.textContent = `Last synced: ${syncTelemetry.syncedAtIst}`;
}

function renderHero(data) {
  const { venue, liveStatus } = data;
  document.getElementById('hero-description').textContent = venue.ownerDescription;
  document.getElementById('hero-rating').textContent = venue.ratings.google.score.toFixed(1);
  document.getElementById('hero-review-count').textContent = venue.ratings.google.totalReviews;
  document.getElementById('hero-book-btn').href = venue.contact.bookingUrl;
  document.getElementById('nav-book-btn').href = venue.contact.bookingUrl;

  document.getElementById('hero-coords').textContent =
    `${venue.address.lat.toFixed(4)}° N, ${venue.address.lng.toFixed(4)}° E`;

  const heroPhoto = document.getElementById('hero-photo');
  const mainPhoto = venue.photos[0];
  attachImageWithFallback(heroPhoto, `/api/photo/${encodeURIComponent(mainPhoto.id)}`);

  document.getElementById('hero-crowd-pct').textContent = liveStatus.isOpenNow
    ? `${liveStatus.crowdPct}% busy`
    : 'Closed';
  document.getElementById('hero-crowd-fill').style.width = `${liveStatus.crowdPct}%`;
  document.getElementById('hero-crowd-label').textContent = liveStatus.crowdLabel;
  document.getElementById('hero-peak-hint').textContent = liveStatus.todayPeakSummary;
}

function renderHighlights(venue) {
  const grid = document.getElementById('highlights-grid');
  grid.replaceChildren();

  venue.highlights.forEach((item, idx) => {
    const card = el('article', 'highlight-card');
    card.appendChild(el('span', 'highlight-index', `0${idx + 1}`));
    card.appendChild(el('h3', '', item.title));
    card.appendChild(el('p', '', item.detail));
    grid.appendChild(card);
  });

  const chipsWrap = document.getElementById('topic-chips');
  chipsWrap.replaceChildren();
  venue.topicChips.forEach((chip) => {
    const badge = el('span', 'topic-chip');
    badge.appendChild(document.createTextNode(chip.label));
    badge.appendChild(el('strong', '', chip.count));
    chipsWrap.appendChild(badge);
  });
}

function renderPricing(venue) {
  const grid = document.getElementById('pricing-grid');
  grid.replaceChildren();

  venue.pricingGuide.forEach((tier) => {
    const card = el('article', 'price-card');
    card.appendChild(el('span', 'price-tag', tier.tag));
    card.appendChild(el('h3', '', tier.tier));
    card.appendChild(el('div', 'price-rate', tier.rate));
    card.appendChild(el('p', '', tier.note));
    grid.appendChild(card);
  });
}

function renderCrowdChart(dayName) {
  if (!venueState) return;
  selectedDay = dayName;
  const { venue, liveStatus } = venueState;
  const dayData = venue.popularTimes[dayName] || venue.popularTimes.Monday;
  const isToday = dayName === liveStatus.weekday;

  document.getElementById('crowd-day-heading').textContent = isToday
    ? `Today (${dayName}) Busyness`
    : `${dayName} Busyness`;
  document.getElementById('crowd-peak-summary').textContent = dayData.peakSummary;

  const tabsWrap = document.getElementById('day-tabs');
  tabsWrap.querySelectorAll('.day-tab').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.day === dayName);
  });

  const barsWrap = document.getElementById('popular-bars');
  barsWrap.replaceChildren();

  for (let h = 6; h <= 23; h++) {
    const val = Number(dayData.hours[String(h)] || 0);
    const col = el('div', 'bar-col');

    const fill = el('div', 'bar-fill');
    fill.style.height = `${Math.max(8, val)}%`;
    fill.title = `${formatHourShort(h)}: ${val}% typical crowd`;

    if (isToday && h === liveStatus.hour24) {
      fill.classList.add('is-current');
    } else if (val >= 75) {
      fill.classList.add('is-peak');
    }

    const label = el('span', 'bar-label', h % 2 === 0 ? formatHourShort(h) : '');
    col.appendChild(fill);
    col.appendChild(label);
    barsWrap.appendChild(col);
  }
}

function renderScheduleAndPlatforms(data) {
  const { venue, liveStatus } = data;
  const tabsWrap = document.getElementById('day-tabs');
  tabsWrap.replaceChildren();

  venue.hours.schedule.forEach((row) => {
    const btn = el('button', 'day-tab', row.short);
    btn.type = 'button';
    btn.dataset.day = row.day;
    btn.addEventListener('click', () => renderCrowdChart(row.day));
    tabsWrap.appendChild(btn);
  });

  renderCrowdChart(selectedDay || liveStatus.weekday);

  const list = document.getElementById('weekly-hours-list');
  list.replaceChildren();
  venue.hours.schedule.forEach((row) => {
    const li = el('li', row.day === liveStatus.weekday ? 'is-today' : '');
    li.appendChild(el('span', '', row.day === liveStatus.weekday ? `${row.day} (Today)` : row.day));
    li.appendChild(el('span', 'mono', row.hours));
    list.appendChild(li);
  });

  const platformsWrap = document.getElementById('platform-ratings');
  platformsWrap.replaceChildren();
  venue.ratings.platforms.forEach((p) => {
    const pill = el('span', 'platform-pill');
    pill.appendChild(document.createTextNode(`${p.name}: `));
    pill.appendChild(el('strong', '', `${p.score}/${p.scale}`));
    pill.appendChild(document.createTextNode(` (${p.countLabel})`));
    platformsWrap.appendChild(pill);
  });
}

function openLightbox(photo, imgSrc) {
  const box = document.getElementById('lightbox');
  const img = document.getElementById('lightbox-img');
  attachImageWithFallback(img, imgSrc);
  img.alt = photo.title;
  document.getElementById('lightbox-title').textContent = photo.title;
  document.getElementById('lightbox-desc').textContent = photo.caption;
  box.hidden = false;
}

function renderGallery(venue) {
  const grid = document.getElementById('gallery-grid');
  grid.replaceChildren();

  venue.photos.forEach((photo) => {
    const card = el('article', 'gallery-card');
    card.tabIndex = 0;

    const img = document.createElement('img');
    img.alt = photo.title;
    img.loading = 'lazy';
    const proxiedUrl = `/api/photo/${encodeURIComponent(photo.id)}`;
    attachImageWithFallback(img, proxiedUrl);

    const cap = el('div', 'gallery-caption');
    cap.appendChild(el('h4', '', photo.title));
    cap.appendChild(el('p', '', photo.caption));

    card.appendChild(img);
    card.appendChild(cap);

    const trigger = () => openLightbox(photo, proxiedUrl);
    card.addEventListener('click', trigger);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        trigger();
      }
    });

    grid.appendChild(card);
  });
}

function renderReviews(venue) {
  const g = venue.ratings.google;
  document.getElementById('reviews-big-score').textContent = g.score.toFixed(1);
  document.getElementById('reviews-total-count').textContent = g.totalReviews;
  document.getElementById('reviews-summary-inline').textContent =
    `${g.score.toFixed(1)}★ (${g.totalReviews} reviews)`;

  const barsWrap = document.getElementById('rating-bars');
  barsWrap.replaceChildren();
  g.breakdown.forEach((row) => {
    const pct = Math.round((row.count / Math.max(1, g.totalReviews)) * 100);
    const r = el('div', 'rating-bar-row');
    r.appendChild(el('span', 'mono', `${row.stars} ★`));

    const track = el('div', 'rating-track');
    const fill = el('div', 'rating-fill');
    fill.style.width = `${pct}%`;
    track.appendChild(fill);

    r.appendChild(track);
    r.appendChild(el('span', 'mono muted', row.count));
    barsWrap.appendChild(r);
  });

  renderReviewCards(venue.reviews);
}

function renderReviewCards(reviews) {
  const grid = document.getElementById('reviews-grid');
  grid.replaceChildren();

  const filtered = reviews.filter((r) => {
    if (activeReviewFilter === 'pickleball') return r.sport === 'pickleball';
    if (activeReviewFilter === 'badminton') return r.sport === 'badminton';
    if (activeReviewFilter === 'owner') return Boolean(r.ownerReply);
    return true;
  });

  filtered.forEach((rev) => {
    const card = el('article', 'review-card');

    const head = el('div', 'review-head');
    const authorWrap = el('div');
    authorWrap.appendChild(el('div', 'review-author', rev.author));
    authorWrap.appendChild(el('div', 'review-meta', `${rev.badge} · ${rev.dateLabel}`));

    const stars = el('div', 'review-stars', '★'.repeat(rev.rating) + '☆'.repeat(5 - rev.rating));
    head.appendChild(authorWrap);
    head.appendChild(stars);

    card.appendChild(head);
    card.appendChild(el('p', 'review-text', `"${rev.text}"`));

    if (rev.ownerReply) {
      const reply = el('div', 'owner-reply');
      reply.appendChild(el('strong', '', `Response from The Smash · ${rev.ownerReply.dateLabel}`));
      reply.appendChild(document.createTextNode(rev.ownerReply.text));
      card.appendChild(reply);
    }

    grid.appendChild(card);
  });
}

function renderLocation(data) {
  const { venue, googleMapsUrl } = data;
  document.getElementById('full-address').textContent = venue.address.full;
  document.getElementById('open-maps-link').href = googleMapsUrl;
}

async function loadVenueData(forceRefresh = false) {
  const syncBtn = document.getElementById('sync-live-btn');
  if (forceRefresh) syncBtn.classList.add('is-syncing');

  try {
    const endpoint = forceRefresh ? '/api/venue-live?refresh=1' : '/api/venue-live';
    const res = await fetch(endpoint);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    venueState = data;

    renderTelemetry(data);
    renderHero(data);
    renderHighlights(data.venue);
    renderPricing(data.venue);
    renderScheduleAndPlatforms(data);
    renderGallery(data.venue);
    renderReviews(data.venue);
    renderLocation(data);
  } catch (err) {
    const statusText = document.getElementById('live-status-text');
    statusText.textContent = 'Sync unavailable — retry';
    console.error('Failed to load live venue data:', err);
  } finally {
    syncBtn.classList.remove('is-syncing');
  }
}

function initInteractions() {
  document.getElementById('sync-live-btn').addEventListener('click', () => loadVenueData(true));

  const mobileBtn = document.getElementById('mobile-menu-btn');
  const mobileDrawer = document.getElementById('mobile-drawer');
  mobileBtn.addEventListener('click', () => {
    const isHidden = mobileDrawer.hidden;
    mobileDrawer.hidden = !isHidden;
    mobileBtn.setAttribute('aria-expanded', String(isHidden));
  });
  mobileDrawer.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
      mobileDrawer.hidden = true;
      mobileBtn.setAttribute('aria-expanded', 'false');
    });
  });

  document.querySelectorAll('.filter-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeReviewFilter = btn.dataset.filter;
      document.querySelectorAll('.filter-chip').forEach((c) => c.classList.remove('is-active'));
      btn.classList.add('is-active');
      if (venueState) renderReviewCards(venueState.venue.reviews);
    });
  });

  const lightbox = document.getElementById('lightbox');
  const closeBox = () => {
    lightbox.hidden = true;
  };
  document.getElementById('lightbox-close').addEventListener('click', closeBox);
  lightbox.addEventListener('click', (e) => {
    if (e.target === lightbox) closeBox();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !lightbox.hidden) closeBox();
  });

  const copyBtn = document.getElementById('copy-address-btn');
  copyBtn.addEventListener('click', async () => {
    const addr = document.getElementById('full-address').textContent;
    try {
      await navigator.clipboard.writeText(addr);
      copyBtn.textContent = 'Copied!';
      setTimeout(() => {
        copyBtn.textContent = 'Copy';
      }, 1800);
    } catch {
      copyBtn.textContent = 'Copy manually';
    }
  });

  const form = document.getElementById('inquiry-form');
  const feedback = document.getElementById('inquiry-feedback');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    feedback.className = 'inquiry-feedback';
    feedback.textContent = 'Submitting inquiry…';

    const payload = Object.fromEntries(new FormData(form).entries());
    try {
      const res = await fetch('/api/inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Unable to submit');
      }
      feedback.className = 'inquiry-feedback is-ok';
      feedback.textContent = json.message;
      form.reset();
    } catch (err) {
      feedback.className = 'inquiry-feedback is-err';
      feedback.textContent = err.message;
    }
  });
}

updateIstClock();
setInterval(updateIstClock, 1000);
initInteractions();
loadVenueData(false);
