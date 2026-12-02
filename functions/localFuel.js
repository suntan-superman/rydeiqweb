const admin = require('firebase-admin');

const ACTOR = 'clearpath~gasbuddy-fuel-prices-scraper';
const GRADES = {
  regular_gas: 'regular',
  midgrade_gas: 'midgrade',
  premium_gas: 'premium',
  diesel: 'diesel',
};
const HOUR = 3600000;
const TTL = 24 * HOUR;
const FAILURE_COOLDOWN = HOUR;
const MAX_PRICE_AGE = 72 * HOUR;
const MIN_STATIONS = 3;
const DAILY_RUN_CAP = Number(process.env.APIFY_DAILY_RUN_CAP) || 10;

// ~0.1 degree (about 7 miles) market cells keep Apify usage bounded.
const marketKey = (lat, lng) =>
  [lat, lng].map((v) => (Math.round(v * 10) / 10).toFixed(1)).join('_');

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

function summarize(stations, now = Date.now()) {
  const byGrade = {};
  for (const station of Array.isArray(stations) ? stations : []) {
    for (const p of station?.prices || []) {
      const grade = GRADES[p.fuelType];
      const report = p.credit?.price != null ? p.credit : p.cash;
      const price = Number(report?.price);
      const at = Date.parse(report?.postedAt);
      if (
        !grade ||
        p.unit !== 'dollars_per_gallon' ||
        !Number.isFinite(price) ||
        price <= 0.5 ||
        price >= 20 ||
        !Number.isFinite(at) ||
        at > now + HOUR ||
        now - at > MAX_PRICE_AGE
      )
        continue;
      (byGrade[grade] ||= []).push({ price, at });
    }
  }
  const prices = {};
  for (const [grade, rows] of Object.entries(byGrade)) {
    if (rows.length < MIN_STATIONS) continue;
    const observed = new Date(median(rows.map((r) => r.at)))
      .toISOString()
      .slice(0, 10);
    prices[grade] = {
      value: Math.round(median(rows.map((r) => r.price)) * 1000) / 1000,
      observed,
      retrievedAt: now,
      market: 'Local',
      scope: 'local',
      grade,
      unit: 'USD/gallon',
      stations: rows.length,
      source: `GasBuddy via Apify local median (${rows.length} stations) · ${grade}`,
    };
  }
  return prices;
}

const WAIT_SECONDS = 8;
const PENDING_RETRY = 2 * 60000;
const PENDING_EXPIRY = 15 * 60000;

async function apify(path, options = {}) {
  const token = process.env.APIFY_ANYRYDE_TOKEN;
  if (!token) throw new Error('Local fuel provider not configured');
  const response = await fetch('https://api.apify.com/v2' + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout((WAIT_SECONDS + 4) * 1000),
  });
  if (!response.ok) throw new Error(`Local fuel provider error ${response.status}`);
  return response.json();
}

// Waits at most ~8s. Returns { items } when finished or { runId } when the run is still going.
async function runActor(lat, lng, resumeRunId) {
  let run = (
    resumeRunId
      ? await apify(`/actor-runs/${resumeRunId}?waitForFinish=${WAIT_SECONDS}`)
      : await apify(`/acts/${ACTOR}/runs?waitForFinish=${WAIT_SECONDS}&maxTotalChargeUsd=0.10`, {
          method: 'POST',
          body: JSON.stringify({
            locations: [`${lat.toFixed(4)}, ${lng.toFixed(4)}`],
            radiusMiles: 8,
            maxItems: 40,
            maxPriceAgeHours: MAX_PRICE_AGE / HOUR,
            includeStationDetails: false,
          }),
        })
  ).data;
  if (['READY', 'RUNNING'].includes(run?.status)) return { runId: run.id };
  if (run?.status !== 'SUCCEEDED') throw new Error('Local fuel run ended: ' + run?.status);
  return { items: await apify(`/datasets/${run.defaultDatasetId}/items?limit=40&clean=true`) };
}
// Returns { grade: priceRow } for the pickup market, or null when unavailable.
// Never throws, so callers can fall back to the statewide price.
async function getLocalFuelPrices(point, db = admin.firestore(), now = Date.now()) {
  const lat = Number(point?.latitude);
  const lng = Number(point?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    return null;
  const ref = db.doc('vehicleEconomicsCache/localFuel_' + marketKey(lat, lng));
  const usage = db.doc(
    'vehicleEconomicsCache/localFuelUsage_' + new Date(now).toISOString().slice(0, 10),
  );
  try {
    const fresh = (data) =>
      data?.prices && Object.keys(data.prices).length && now - data.retrievedAt < TTL;
    const first = (await ref.get()).data();
    if (fresh(first)) {
      console.log('Local fuel: cache hit', marketKey(lat, lng));
      return first.prices;
    }
    let resume = null;
    const claimed = await db.runTransaction(async (tx) => {
      const [saved, used] = await Promise.all([tx.get(ref), tx.get(usage)]);
      if (fresh(saved.data())) return false;
      const pending = saved.get('pendingRunId');
      const startedAt = saved.get('pendingStartedAt') || 0;
      if (pending && now - startedAt < PENDING_EXPIRY) {
        if (now - (saved.get('attemptAt') || 0) < PENDING_RETRY) return false;
        resume = pending;
        tx.set(ref, { attemptAt: now }, { merge: true });
        return true;
      }
      if (now - (saved.get('attemptAt') || 0) < FAILURE_COOLDOWN) return false;
      if ((used.get('runs') || 0) >= DAILY_RUN_CAP) return false;
      tx.set(ref, { attemptAt: now }, { merge: true });
      tx.set(usage, { runs: (used.get('runs') || 0) + 1 }, { merge: true });
      return true;
    });
    if (claimed) {
      try {
        const out = await runActor(lat, lng, resume);
        if (out.runId) {
          await ref.set(
            { pendingRunId: out.runId, attemptAt: now, ...(resume ? {} : { pendingStartedAt: now }) },
            { merge: true },
          );
        } else {
          const prices = summarize(out.items, now);
          if (!Object.keys(prices).length) throw new Error('No usable local prices');
          await ref.set(
            { prices, retrievedAt: now, status: 'success', pendingRunId: admin.firestore.FieldValue.delete() },
            { merge: true },
          );
          console.log('Local fuel: refreshed', marketKey(lat, lng), Object.keys(prices).join(','));
          return prices;
        }
        console.log('Local fuel: run pending', marketKey(lat, lng));
      } catch (e) {
        console.warn('Local fuel refresh failed:', e.message);
        await ref.set(
          { status: 'failed', failureAt: now, pendingRunId: admin.firestore.FieldValue.delete(), attemptAt: now },
          { merge: true },
        );
      }
    }
    const saved = (await ref.get()).data();
    return saved?.prices && now - saved.retrievedAt < MAX_PRICE_AGE ? saved.prices : null;
  } catch {
    return null;
  }
}

const mergePrices = (statewide = {}, local = null) => ({ ...statewide, ...(local || {}) });

module.exports = { getLocalFuelPrices, mergePrices, summarize, marketKey };
