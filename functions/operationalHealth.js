const admin = require('firebase-admin');
const { https } = require('firebase-functions');

const root = () => admin.firestore().doc('integrationTests/standard');
const ms = value => typeof value === 'number' ? value : value?.toMillis?.() || 0;
const id = value => typeof value === 'string' && /^[\w-]{1,128}$/.test(value);
const fail = (code, message) => { throw new https.HttpsError(code, message); };
const cache = { at: 0, value: null };
const LIMITS = { rides: 100, reservations: 100, presence: 100, transactions: 100, webhooks: 30, push: 50, alerts: 100 };
const fuelCacheQuery=()=>admin.firestore().collection('vehicleEconomicsCache').orderBy('__name__').startAt('localFuel_').endAt('localFuel_\uf8ff').limit(10).get();

function classify({ rides, presence, transactions, push }, now = Date.now()) {
  const exceptions = [];
  const add = (type, severity, service, recordId, message, area) =>
    exceptions.push({ key: `${type}:${recordId}`, type, severity, service, recordId, message, area });
  for (const ride of rides) {
    const age = now - ms(ride.updatedAt || ride.closedAt || ride.awardedAt || ride.createdAt);
    if (ride.status === 'completed' && age > 15 * 60000 && ride.stripeIntentId && ride.paymentState !== 'stripe_test_captured')
      add('missing_settlement', 'critical', 'Payments', ride.id, 'Completed Stripe test ride has not reached captured payment state.', 'Rides');
    if (['awarded', 'en_route', 'arrived'].includes(ride.status) && age > 90 * 60000)
      add('ride_stalled', 'warning', 'Transportation', ride.id, `Ride remains ${ride.status} after 90 minutes.`, 'Rides');
    if (ride.reservation && ['replacement_required', 'intervention_required'].includes(ride.reservation?.monitor?.status || ride.status))
      add('reservation_intervention', 'warning', 'Reservations', ride.id, 'Scheduled reservation needs administrator attention.', 'Reservations');
  }
  for (const row of transactions) {
    if (['failed', 'capture_failed', 'authorization_failed'].includes(row.status))
      add('payment_failed', 'critical', 'Payments', row.rideId || row.id, `Stripe test transaction: ${row.status}.`, 'Rides');
    if (row.status === 'refund_pending')
      add('refund_pending', 'warning', 'Payments', row.rideId || row.id, 'Refund has not reconciled.', 'Rides');
  }
  for (const row of presence) if (row.online && now - ms(row.updatedAt) > 5 * 60000)
    add('stale_presence', 'warning', 'Driver locations', row.id, 'Online driver location is older than five minutes.', 'Drivers');
  for (const row of push) if (row.status === 'failed')
    add('push_failed', 'warning', 'Expo notifications', row.id, row.error || 'Push submission failed.', 'Communications');
  return exceptions;
}

async function functionMetrics(now, threshold) {
  try {
    const credential = admin.app().options.credential;
    const token = await credential.getAccessToken();
    const read = async type => {
      const params = new URLSearchParams({
        filter: `metric.type="cloudfunctions.googleapis.com/function/${type}" AND resource.labels.function_name="webWorkspace"`,
        'interval.startTime': new Date(now - 30 * 60000).toISOString(),
        'interval.endTime': new Date(now).toISOString(), view: 'FULL', pageSize: '100',
      });
      const response = await fetch(`https://monitoring.googleapis.com/v3/projects/ryde-9d4bf/timeSeries?${params}`, {
        headers: { Authorization: `Bearer ${token.access_token}` }, signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { code: `HTTP ${response.status}` });
      return (await response.json()).timeSeries || [];
    };
    const [series, durations] = await Promise.all([read('execution_count'), read('execution_times')]);
    if (!series.length) return { state: 'unverified', detail: 'No webWorkspace execution series in the last 30 minutes' };
    const buckets = [0,0,0,0,0,0], errors = [0,0,0,0,0,0];
    for (const line of series) for (const point of line.points || []) {
      const age = now - Date.parse(point.interval?.endTime || '');
      const bucket = Math.floor(age / (5 * 60000));
      if (bucket < 0 || bucket >= 6) continue;
      const count = Number(point.value?.int64Value || 0);
      buckets[bucket] += count;
      if (line.metric?.labels?.status !== 'ok') errors[bucket] += count;
    }
    const baseline = buckets.slice(1).reduce((a,b) => a+b, 0) / 5;
    let durationCount = 0, durationNanoseconds = 0;
    for (const line of durations) for (const point of line.points || []) {
      const distribution = point.value?.distributionValue;
      durationCount += Number(distribution?.count || 0);
      durationNanoseconds += Number(distribution?.mean || 0) * Number(distribution?.count || 0);
    }
    const averageLatencyMs = durationCount ? Math.round(durationNanoseconds / durationCount / 1e6) : null;
    const trigger = Math.max(threshold.minimumCalls, baseline * threshold.baselineMultiplier);
    const spike = buckets[0] >= trigger;
    return { state: spike || errors[0] > 0 ? 'degraded' : 'healthy', detail: `${buckets[0]} calls and ${errors[0]} errors in the latest five-minute bucket; prior five-bucket average ${baseline.toFixed(1)}`, buckets, errors, spike, baseline, trigger, averageLatencyMs };
  } catch (error) { return { state: 'unavailable', detail: `Cloud Monitoring query unavailable (${error.code || error.name || 'unknown'})` }; }
}

async function checkInvocationSpike(now = Date.now()) {
  const store = root();
  const saved = (await store.collection('operationalConfig').doc('invocationSpike').get()).data() || {};
  const threshold = { minimumCalls: Number.isInteger(saved.minimumCalls) ? saved.minimumCalls : 100,
    baselineMultiplier: Number.isFinite(saved.baselineMultiplier) ? saved.baselineMultiplier : 5 };
  const metrics = await functionMetrics(now, threshold);
  if (!metrics.spike) return metrics;
  const ref = store.collection('operationalAlerts').doc('invocation_spike_webWorkspace');
  const bucket = Math.floor(now / (5 * 60000));
  await admin.firestore().runTransaction(async tx => {
    const alert = await tx.get(ref), previous = alert.data();
    if (previous?.lastBucket === bucket) return;
    tx.set(ref, { key: ref.id, type: 'invocation_spike', service: 'webWorkspace', severity: 'critical',
      message: `${metrics.buckets[0]} invocations in five minutes; threshold ${Math.ceil(metrics.trigger)}.`,
      status: 'active', count: (previous?.count || 0) + 1, lastBucket: bucket,
      firstAt: previous?.firstAt || admin.firestore.FieldValue.serverTimestamp(),
      latestAt: admin.firestore.FieldValue.serverTimestamp(), area: 'System Health', recordId: null }, { merge: true });
  });
  return metrics;
}

async function snapshot(workspace) {
  const now = Date.now();
  if (cache.value && now - cache.at < 60000) return cache.value;
  const store = root();
  const thresholdDoc = await store.collection('operationalConfig').doc('invocationSpike').get();
  const stored = thresholdDoc.data() || {};
  const threshold = { minimumCalls: Number.isInteger(stored.minimumCalls) ? stored.minimumCalls : 100,
    baselineMultiplier: Number.isFinite(stored.baselineMultiplier) ? stored.baselineMultiplier : 5 };
  const results = await Promise.allSettled([
    store.collection('rideRequests').orderBy('createdAt', 'desc').limit(LIMITS.rides).get(),
    store.collection('stripeTestTransactions').orderBy('createdAt', 'desc').limit(LIMITS.transactions).get(),
    store.collection('stripeTestWebhookEvents').orderBy('createdAt', 'desc').limit(LIMITS.webhooks).get(),
    admin.firestore().collection('opsDriverPresence').limit(LIMITS.presence).get(),
    admin.firestore().collection('opsNotificationEvents').orderBy('createdAt', 'desc').limit(LIMITS.push).get(),
    store.collection('rideRequests').where('reservation.pickupAtMs', '>=', now - 3600000).where('reservation.pickupAtMs', '<=', now + 25 * 3600000).limit(LIMITS.reservations).get(),
    fuelCacheQuery(),
  ]);
  const rows = index => results[index].status === 'fulfilled' ? results[index].value.docs.map(d => ({ id: d.id, ...d.data() })) : [];
  const sources = ['rides', 'transactions', 'webhooks', 'presence', 'push', 'reservations', 'fuel'];
  const unavailable = results.flatMap((r, i) => r.status === 'rejected' ? [sources[i]] : []);
  const [rides, transactions, webhooks, presence, push, reservations] = [0,1,2,3,4,5].map(rows);
  const metrics = await checkInvocationSpike(now);
  const exceptions = classify({ rides: [...new Map([...rides, ...reservations].map(r => [r.id, r])).values()], transactions, presence, push }, now);
  await Promise.allSettled(exceptions.slice(0, 30).map(async item => {
    const ref = store.collection('operationalAlerts').doc(item.key);
    try { await ref.create({ ...item, status: 'active', count: 1, firstAt: admin.firestore.FieldValue.serverTimestamp(), latestAt: admin.firestore.FieldValue.serverTimestamp() }); }
    catch (error) { if (error.code !== 6 && error.code !== 'already-exists') throw error; }
  }));
  const fuel = results[6].status === 'fulfilled' ? results[6].value.docs.map(d => d.data()).sort((a,b) => ms(b.retrievedAt) - ms(a.retrievedAt))[0] : null;
  const services = [
    { name: 'Stripe sandbox webhooks', state: unavailable.includes('webhooks') ? 'unavailable' : webhooks.length && now - ms(webhooks[0].createdAt) > 24 * 3600000 ? 'stale' : webhooks.length ? 'healthy' : 'unverified', detail: webhooks.length ? `${webhooks.length} recent signed events recorded; last ${new Date(ms(webhooks[0].createdAt)).toISOString()}` : 'No webhook event in the sampled records' },
    { name: 'Stripe test payments', state: unavailable.includes('transactions') ? 'unavailable' : transactions.some(t => /failed/.test(t.status)) ? 'degraded' : transactions.length ? 'healthy' : 'unverified', detail: `${transactions.length} recent transaction records` },
    { name: 'Driver locations', state: unavailable.includes('presence') ? 'unavailable' : exceptions.some(e => e.type === 'stale_presence') ? 'degraded' : presence.length ? 'healthy' : 'unverified', detail: `${presence.length} reporting positions sampled` },
    { name: 'Expo push submissions', state: unavailable.includes('push') ? 'unavailable' : push.some(p => p.status === 'failed') ? 'degraded' : push.length ? 'healthy' : 'unverified', detail: `${push.length} recent events sampled; receipt delivery is not verified` },
    { name: 'Bakersfield fuel prices', state: unavailable.includes('fuel') ? 'unavailable' : fuel?.status === 'failed' ? 'degraded' : fuel?.retrievedAt && now - ms(fuel.retrievedAt) > 72 * 3600000 ? 'stale' : fuel?.retrievedAt ? 'healthy' : 'unverified', detail: fuel?.retrievedAt ? `Last refreshed ${new Date(ms(fuel.retrievedAt)).toISOString()}` : 'No cached fuel sample' },
    { name: 'webWorkspace invocation volume and errors', ...metrics },
    { name: 'webWorkspace response time', state: metrics.averageLatencyMs != null ? 'healthy' : metrics.state === 'unavailable' ? 'unavailable' : 'unverified', detail: metrics.averageLatencyMs != null ? `${metrics.averageLatencyMs} ms mean over observed executions` : 'No execution time sample in the last 30 minutes' },
    ...['Firebase usage', 'Google Maps errors', 'Twilio voice errors', 'EPA lookup failures', 'Scheduled function executions'].map(name => ({ name, state: 'unavailable', detail: 'Metric is not yet connected to this workspace' })),
  ];
  const alerts = (await store.collection('operationalAlerts').orderBy('latestAt', 'desc').limit(LIMITS.alerts).get()).docs.map(d => ({ id: d.id, ...d.data() }));
  const recordLabels=Object.fromEntries([...rides.map(row=>[row.id,[row.pickup,row.dropoff].filter(Boolean).join(' → ')||null]),...presence.map(row=>[row.id,row.driverName||null])]);
  const value = { recordLabels,observedAt: now, limits: LIMITS, unavailable, services, exceptions, alerts, metrics, threshold, samples: { rides: rides.length, transactions: transactions.length, webhooks: webhooks.length, push: push.length, presence: presence.length } };
  cache.at = now; cache.value = value;
  return value;
}

async function handle(input, context, workspace) {
  if (input.op === 'systemHealth') return snapshot(workspace);
  if (input.op === 'systemHealthThreshold') {
    const minimumCalls = Number(input.minimumCalls), baselineMultiplier = Number(input.baselineMultiplier);
    if (!Number.isInteger(minimumCalls) || minimumCalls < 20 || minimumCalls > 100000 || !Number.isFinite(baselineMultiplier) || baselineMultiplier < 2 || baselineMultiplier > 100)
      fail('invalid-argument', 'Choose a minimum of 20 to 100,000 calls and a baseline multiplier of 2 to 100.');
    await root().collection('operationalConfig').doc('invocationSpike').set({minimumCalls,baselineMultiplier,updatedBy:context.auth.uid,updatedAt:admin.firestore.FieldValue.serverTimestamp()});
    cache.at = 0;
    return { ok: true };
  }
  if (!['systemHealthAcknowledge', 'systemHealthResolve'].includes(input.op) || !id(input.alertId)) fail('invalid-argument', 'Invalid health alert action.');
  const ref = root().collection('operationalAlerts').doc(input.alertId);
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  if (note.length > 500 || (input.op === 'systemHealthResolve' && !note)) fail('invalid-argument', 'Provide a brief resolution note.');
  await workspace.db.runTransaction(async tx => {
    const saved = await tx.get(ref);
    if (!saved.exists) fail('not-found', 'Alert not found.');
    tx.update(ref, { status: input.op === 'systemHealthResolve' ? 'resolved' : 'acknowledged', note, actor: context.auth.uid, statusAt: admin.firestore.FieldValue.serverTimestamp() });
  });
  cache.at = 0;
  return { ok: true };
}

module.exports = { handle, classify, checkInvocationSpike, fuelCacheQuery, LIMITS };
