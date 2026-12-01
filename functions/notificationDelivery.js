const admin = require('firebase-admin');
const functions = require('firebase-functions');
const { createHash } = require('node:crypto');

const db = () => admin.firestore();
const fail = (code, message) => { throw new functions.https.HttpsError(code, message); };
const validToken = token => typeof token === 'string' && /^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]{20,}\]$/.test(token);
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(value);
const eventId = value => createHash('sha256').update(value).digest('hex');

async function register(input, context, workspace) {
  const uid = context.auth?.uid;
  if (!uid) fail('unauthenticated', 'Sign in required.');
  const { action, deviceId, token, appRole, platform } = input;
  if (!validId(deviceId) || !['driver', 'rider'].includes(appRole) || !['ios', 'android'].includes(platform) ||
      !['register', 'unregister'].includes(action) ||
      Object.keys(input).some(key => !['op', 'action', 'deviceId', 'token', 'appRole', 'platform'].includes(key)))
    fail('invalid-argument', 'Invalid notification registration.');
  if (appRole === 'driver' && workspace.role !== 'driver' &&
      !(await db().doc(`driverApplications/${uid}`).get()).exists)
    fail('permission-denied', 'A driver account is required.');
  const ref = db().doc(`opsPushTokens/${uid}/devices/${deviceId}`);
  if (action === 'unregister') {
    const current = await ref.get();
    if (current.exists && (!token || current.get('token') === token)) await ref.delete();
    return { registered: false };
  }
  if (!validToken(token)) fail('invalid-argument', 'Invalid Expo push token.');
  await ref.set({ token, appRole, platform, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  return { registered: true };
}

async function sendEvent(key, uid, appRole, title, body, data = {}, requestSound = false) {
  if (!validId(uid)) return false;
  const event = db().doc('opsNotificationEvents/' + eventId(key));
  try {
    await event.create({ key, uid, appRole, createdAt: admin.firestore.FieldValue.serverTimestamp() });
  } catch (error) {
    if (error.code === 6 || error.code === 'already-exists') return false;
    throw error;
  }
  const devices = await db().collection(`opsPushTokens/${uid}/devices`).where('appRole', '==', appRole).limit(20).get();
  if (devices.empty) { await event.update({ status: 'no-devices' }); return false; }
  let activeDevices = devices.docs.filter(doc => validToken(doc.get('token')));
  const receiptIds = activeDevices.map(doc => doc.get('lastTicketId')).filter(Boolean);
  if (receiptIds.length) {
    try {
      const receiptResponse = await fetch('https://exp.host/--/api/v2/push/getReceipts', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: receiptIds }), signal: AbortSignal.timeout(10000),
      });
      if (receiptResponse.ok) {
        const receiptData = (await receiptResponse.json()).data || {};
        const invalid = activeDevices.filter(doc => receiptData[doc.get('lastTicketId')]?.details?.error === 'DeviceNotRegistered');
        await Promise.all(invalid.map(doc => doc.ref.delete()));
        activeDevices = activeDevices.filter(doc => !invalid.includes(doc));
      }
    } catch (error) { console.warn('Push receipt check deferred', error.message); }
  }
  const messages = activeDevices.map(doc => ({
    to: doc.get('token'), title, body, data: { ...data, eventId: event.id },
    channelId: requestSound ? 'ride-requests' : 'ride-updates',
    sound: requestSound ? 'anyryde-request.wav' : 'default',
    priority: 'high',
  }));
  if (!messages.length) { await event.update({ status: 'no-valid-devices' }); return false; }
  try {
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-encoding': 'gzip, deflate' },
      body: JSON.stringify(messages), signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw Error(`Expo push service returned ${response.status}`);
    const payload = await response.json();
    const tickets = Array.isArray(payload.data) ? payload.data : [payload.data];
    await Promise.all(activeDevices.map(async (doc, index) => {
      const ticket = tickets[index];
      if (ticket?.details?.error === 'DeviceNotRegistered') await doc.ref.delete();
      else if (ticket?.id) await doc.ref.update({ lastTicketId: ticket.id });
    }));
    await event.update({ status: 'submitted', deviceCount: messages.length });
    return true;
  } catch (error) {
    console.warn('Push delivery failed', { event: event.id, message: error.message });
    await event.update({ status: 'failed', error: String(error.message).slice(0, 160) });
    return false;
  }
}

async function invitation(snapshot, context) {
  const { uid, rideId } = context.params;
  const [profile, ride] = await Promise.all([
    db().doc(`integrationTests/standard/driverDiscovery/${uid}`).get(),
    db().doc(`integrationTests/standard/rideRequests/${rideId}`).get(),
  ]);
  if (!profile.exists || profile.get('online') !== true || profile.get('eligible') !== true ||
      !ride.exists || ride.get('status') !== 'bidding' || ride.get('expiresAt') <= Date.now() ||
      !ride.get('invitedDrivers')?.includes(uid)) return null;
  return sendEvent(`invite:${uid}:${rideId}`, uid, 'driver', 'New ride request',
    `${snapshot.get('pickupArea') || 'Pickup area available'} · Review before ${new Date(ride.get('expiresAt')).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' })}`,
    { type: 'request', rideId }, true);
}

async function rideChanged(change, context) {
  const before = change.before.data(), after = change.after.data(), rideId = context.params.rideId;
  if (!after || !before) return null;
  const sends = [];
  if (after.status === 'bidding') {
    for (const [driverId, bid] of Object.entries(after.bids || {})) {
      if (bid?.revision && bid.revision !== before.bids?.[driverId]?.revision)
        sends.push(sendEvent(`offer:${rideId}:${driverId}:${bid.revision}`, after.riderId, 'rider',
          'New driver offer', 'A driver has offered a fare for your ride.', { type: 'offer', rideId }));
    }
  }
  if (after.status !== before.status) {
    if (after.status === 'awarded') {
      sends.push(sendEvent(`assigned:${rideId}`, after.riderId, 'rider', 'Driver assigned', 'Your selected driver is on the way.', { type: 'ride', rideId }));
      sends.push(sendEvent(`accepted:${rideId}:${after.driverId}`, after.driverId, 'driver', 'Your bid was accepted', 'Open AnyRyde to review your awarded ride.', { type: 'ride', rideId }));
      for (const driverId of Object.keys(after.bids || {})) if (driverId !== after.driverId)
        sends.push(sendEvent(`not-selected:${rideId}:${driverId}`, driverId, 'driver', 'Bid not selected', 'The rider selected another offer.', { type: 'bid', rideId }));
    }
    const riderStages = { en_route: 'Driver approaching', arrived: 'Driver arrived', in_progress: 'Ride started', completed: 'Ride completed', cancelled: 'Ride cancelled' };
    if (riderStages[after.status]) sends.push(sendEvent(`rider:${rideId}:${after.status}`, after.riderId, 'rider',
      riderStages[after.status], 'Open AnyRyde for the latest ride status.', { type: 'ride', rideId }));
    if (after.status === 'cancelled' && after.driverId)
      sends.push(sendEvent(`driver:${rideId}:cancelled`, after.driverId, 'driver', 'Ride cancelled', 'This ride is no longer active.', { type: 'ride', rideId }));
    if (after.status === 'cancelled' && !after.driverId)
      for (const driverId of Object.keys(after.bids || {}))
        sends.push(sendEvent(`bid:${rideId}:${driverId}:cancelled`, driverId, 'driver', 'Ride request cancelled',
          'This request is no longer open for bids.', { type: 'bid', rideId }));
  }
  return Promise.allSettled(sends);
}

async function reviewChanged(change, context) {
  const before = change.before.data(), after = change.after.data();
  const oldStatus = before?.webApplication?.status || before?.approvalStatus?.status || before?.status;
  const newStatus = after?.webApplication?.status || after?.approvalStatus?.status || after?.status;
  if (!newStatus || newStatus === oldStatus || !['approved', 'rejected', 'suspended', 'active'].includes(newStatus)) return null;
  return sendEvent(`review:${context.params.uid}:${newStatus}:${change.after.updateTime.toMillis()}`,
    context.params.uid, 'driver', 'Application review updated', 'Open your account to review the decision.', { type: 'account' });
}

module.exports = { register, sendEvent, invitation, rideChanged, reviewChanged };
