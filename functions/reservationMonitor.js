const admin = require('firebase-admin');
const reservations = require('./reservations');
const { sendEvent } = require('./notificationDelivery');
const root = () => admin.firestore().doc('integrationTests/standard');

async function checkpoint(doc, name, message, recipients) {
  const event = root().collection('reservationEvents').doc(`${doc.id}_${name}`);
  const fresh = await doc.ref.get();
  if (fresh.get('status') !== 'confirmed' || !fresh.get('reservation')) return;
  try {
    await event.create({ rideId: doc.id, type: name, description: message,
      attemptedAt: admin.firestore.FieldValue.serverTimestamp(), delivery: 'attempting' });
  } catch (error) {
    if (error.code === 6 || error.code === 'already-exists') return;
    throw error;
  }
  const results = await Promise.allSettled(recipients.map(([uid, role, title, body]) =>
    sendEvent(`reservation:${doc.id}:${name}:${role}`, uid, role, title, body,
      { type: 'ride', rideId: doc.id })));
  await event.update({ delivery: recipients.length===0 ? 'recorded' :
    results.some(r => r.status === 'fulfilled' && r.value) ? 'submitted' : 'unavailable',
    completedAt: admin.firestore.FieldValue.serverTimestamp() });
}

async function monitorOne(doc, now) {
  const ride = doc.data(), r = ride.reservation;
  if (!r || ride.status !== 'confirmed') return;
  if (r.replacement?.phase==='bidding' && r.replacement.expiresAt <= now) {
    await admin.firestore().runTransaction(async tx=>{
      const current=await tx.get(doc.ref);
      if (current.get('status')==='confirmed' &&
          current.get('reservation.replacement.phase')==='bidding' &&
          current.get('reservation.replacement.expiresAt')<=now)
        tx.update(doc.ref,{'reservation.replacement.phase':'no_candidates'});
    });
  }
  const [driver, canonical, presence, assignedRides] = await Promise.all([
    root().collection('driverDiscovery').doc(ride.driverId).get(),
    admin.firestore().doc('driverDiscovery/' + ride.driverId).get(),
    admin.firestore().doc('opsDriverPresence/' + ride.driverId).get(),
    root().collection('rideRequests').where('driverId', '==', ride.driverId).limit(100).get(),
  ]);
  const existingAccount = driver.get('existingAccount') === true;
  const verified = existingAccount && driver.exists ? await admin.firestore().runTransaction(tx =>
    require('./testWorkspace').currentDriver(tx,driver)).catch(() => null) : true;
  const context = {
    driverEligible: driver.exists ? verified === null ? null : driver.get('eligible') === true &&
      (!existingAccount || verified === true) : false,
    vehicleEligible: driver.exists && !!driver.get('vehicleId') &&
      (!existingAccount || (canonical.exists && canonical.get('vehicleId') === driver.get('vehicleId'))),
    conflict: reservations.conflicts({id:doc.id,...ride},
      assignedRides.docs.map(other => ({id:other.id,...other.data()})), r.policy),
    approachMinutes: Number.isFinite(r.approachMinutes) ? r.approachMinutes : null,
  };
  // Current location is useful only near pickup. It is never treated as a future departure point.
  if (r.pickupAtMs - now <= 30 * 60000) {
    const observed = presence.get('updatedAt')?.toMillis?.();
    context.locationFresh = !!observed && now - observed < 5 * 60000;
  }
  const assessment = reservations.readiness(ride, context, now);
  const before = r.monitor || {};
  if (before.status !== assessment.status ||
      before.driverReconfirmation !== assessment.driverReconfirmation ||
      before.paymentReadiness !== assessment.paymentReadiness ||
      JSON.stringify(before.unavailable || []) !== JSON.stringify(assessment.unavailable) ||
      JSON.stringify(before.reasons || []) !== JSON.stringify(assessment.reasons)) {
    await doc.ref.update({ 'reservation.monitor': { ...assessment, assessedAtMs: now } });
    if (assessment.status !== 'ready') await checkpoint(doc, `risk_${assessment.status}_${r.confirmedAtMs || 0}`,
      assessment.reasons.join(' '), []);
  }
  const due = reservations.checkpointPlan(ride, now);
  for (const item of due) {
    if (item.name === 'advance') await checkpoint(doc, 'advance', 'Upcoming pickup reminder', [
      [ride.riderId, 'rider', 'Upcoming reservation', 'Review your scheduled pickup in AnyRyde.'],
      [ride.driverId, 'driver', 'Upcoming reservation', 'Review your scheduled pickup in AnyRyde.'],
    ]);
    if (item.name === 'reconfirm' && !r.confirmedByDriver) await checkpoint(doc, 'reconfirm', 'Driver reconfirmation requested', [
      [ride.driverId, 'driver', 'Please confirm your reservation', 'Open Schedule and confirm your availability.'],
    ]);
    if (item.name === 'departure' && r.confirmedByDriver) await checkpoint(doc, 'departure', 'Departure reminder', [
      [ride.driverId, 'driver', 'Scheduled pickup approaching', 'Review your route and departure time in AnyRyde.'],
    ]);
    if (item.name === 'escalation' && assessment.status !== 'ready')
      await checkpoint(doc, 'escalation', 'Operations attention required: '+assessment.reasons.join(' '), []);
  }
}

async function process() {
  const now = Date.now();
  let cursor;
  // The pickup timestamp is indexed by Firestore. Only the next 25 hours are inspected.
  for (let page = 0; page < 10; page++) {
    let query = root().collection('rideRequests')
      .where('reservation.pickupAtMs', '>=', now - 3600000)
      .where('reservation.pickupAtMs', '<=', now + 25 * 3600000)
      .orderBy('reservation.pickupAtMs').limit(100);
    if (cursor) query = query.startAfter(cursor);
    const batch = await query.get();
    const upcoming = batch.docs.filter(d => d.get('status') === 'confirmed');
    for (let offset=0; offset<upcoming.length; offset+=10) {
      const results=await Promise.allSettled(upcoming.slice(offset,offset+10).map(d => monitorOne(d, now)));
      for (const result of results) if (result.status==='rejected')
        console.warn('Reservation monitoring failed', {code:result.reason?.code || 'unknown'});
    }
    if (batch.size < 100) break;
    cursor = batch.docs.at(-1);
  }
  let authorizationFailure;
  try { await require('./stripeTest').authorizeDueReservations(); }
  catch (error) { authorizationFailure=error; }
  await require('./reputation').releaseDue();
  // Reuse the existing schedule after transportation work. Monitoring cannot block it.
  try { await require('./operationalHealth').checkInvocationSpike(); }
  catch (error) { console.warn('Invocation health check unavailable', { code: error.code || 'unknown' }); }
  if (authorizationFailure) throw authorizationFailure;
  return null;
}

module.exports = { process, monitorOne };
