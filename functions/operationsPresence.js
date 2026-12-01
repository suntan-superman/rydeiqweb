const admin = require('firebase-admin');
const { https } = require('firebase-functions');

const fail = (code, message) => { throw new https.HttpsError(code, message); };
const valid = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

async function handle(input, context, workspace) {
  const uid = context.auth?.uid;
  if (!uid) fail('unauthenticated', 'Sign in required.');
  const db = workspace.profileDb;
  if (input.op !== 'driverPresence') fail('invalid-argument', 'Unknown operation.');
  if (!valid(input.latitude, -90, 90) || !valid(input.longitude, -180, 180) ||
      Object.keys(input).some(key => !['op', 'latitude', 'longitude', 'heading'].includes(key)))
    fail('invalid-argument', 'Valid coordinates required.');
  if (input.heading != null && !valid(input.heading, 0, 360)) fail('invalid-argument', 'Invalid heading.');
  const member = workspace.fixtureRole ? null : await workspace.db.doc('members/' + uid).get();
  if ((workspace.fixtureRole || member?.get('role')) !== 'driver') fail('permission-denied', 'Driver access required.');
  const [profile, active] = await Promise.all([
    db.doc('driverDiscovery/' + uid).get(),
    workspace.db.doc('standardActiveDrivers/' + uid).get(),
  ]);
  if (!profile.exists || profile.get('online') !== true) {
    await admin.firestore().doc('opsDriverPresence/' + uid).delete();
    return { online: false };
  }
  const rideId = active.get('rideId') || null;
  const ride = rideId ? await workspace.db.doc('rideRequests/' + rideId).get() : null;
  await admin.firestore().doc('opsDriverPresence/' + uid).set({
    latitude: input.latitude,
    longitude: input.longitude,
    heading: input.heading ?? null,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    online: true,
    eligible: profile.get('eligible') === true,
    vehicleId: profile.get('vehicleId') || null,
    vehicleLabel: profile.get('publicVehicleLabel') || null,
    driverName: profile.get('publicName') || null,
    rideId: ride?.exists ? rideId : null,
    rideStatus: ride?.get('status') || null,
  });
  return { online: true };
}

module.exports = { handle };
