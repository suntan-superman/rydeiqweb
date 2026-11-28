const admin = require('firebase-admin');
const { https } = require('firebase-functions');

async function testWorkspace(auth, requireParticipant = true) {
  const firestore = admin.firestore();
  if (process.env.GCLOUD_PROJECT === 'demo-anyryde-ar02' && process.env.FIRESTORE_EMULATOR_HOST)
    return { db: firestore, profileDb: firestore, local: true };
  if (process.env.GCLOUD_PROJECT !== 'ryde-9d4bf')
    throw new https.HttpsError('failed-precondition', 'Unexpected Firebase project.');
  const root = firestore.doc('integrationTests/standard');
  const fixtureRole = auth.token.anyrydeTestRole;
  const role = fixtureRole || (await root.collection('members').doc(auth.uid).get()).get('role');
  if (requireParticipant && !['rider', 'driver', 'admin'].includes(role))
    throw new https.HttpsError('permission-denied', 'An administrator can enable simulated rides for this account.');
  const db = {
    collection: path => root.collection(path),
    doc: path => firestore.doc(root.path + '/' + path),
    runTransaction: callback => firestore.runTransaction(callback),
  };
  return { role, local: false, db, profileDb: fixtureRole ? db : firestore, fixtureRole };
}

async function isAccountAdmin(auth) {
  if (auth.token.admin === true) return true;
  const user = await admin.firestore().doc('users/' + auth.uid).get();
  return ['admin','super_admin'].includes(user.get('role'));
}

async function designate(email, role, actor) {
  if (typeof email !== 'string' || !['rider','driver','off'].includes(role))
    throw new https.HttpsError('invalid-argument', 'Supply an account email and a simulation role.');
  const user = await admin.auth().getUserByEmail(email.trim());
  if (user.disabled || user.customClaims?.anyrydeTestRole)
    throw new https.HttpsError('failed-precondition', 'Select an enabled existing account without a fixture role.');
  const db = admin.firestore(), uid = user.uid;
  const root = db.doc('integrationTests/standard');
  await db.runTransaction(async tx => {
    for (const name of ['standardActiveRiders','standardActiveDrivers']) {
      if ((await tx.get(root.collection(name).doc(uid))).exists)
        throw new https.HttpsError('failed-precondition', 'Finish the active test ride first.');
    }
    const ref = root.collection('driverDiscovery').doc(uid);
    if (role === 'driver') {
      const [profile, application] = await Promise.all([
        tx.get(db.doc('driverDiscovery/' + uid)), tx.get(db.doc('driverApplications/' + uid))
      ]);
      if (!verifiedDriver(profile, application) || !(await sourceApproved(tx, db, application)))
        throw new https.HttpsError('failed-precondition', 'A verified, approved driver and dispatch vehicle are required.');
      const projection = { existingAccount: true, online: false, eligible: true };
      for (const key of ['vehicleId','verifiedPassengerSeats','publicVehicleLabel','publicName','publicLicensePlate','verifiedRating','powertrain','efficiency','price','priceAsOfMs','wearCentsPerMile','pickupMiles','pickupMinutes']) {
        if (profile.get(key) != null) projection[key] = profile.get(key);
      }
      tx.set(ref, projection);
    } else tx.delete(ref);
    const member = root.collection('members').doc(uid);
    if (role === 'off') tx.delete(member);
    else tx.set(member, { role, updatedBy: actor, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  });
  return {role};
}

function verifiedDriver(profile, application) {
  if (profile.get('eligible') !== true || !profile.get('vehicleId')) return false;
  const states = ['webApplication.status','status','approvalStatus.status','applicationStatus'].map(k => application.get(k)).filter(Boolean);
  if (states.some(s => ['rejected','suspended'].includes(s)) || !['approved','active'].includes(states[0])) return false;
  const today = new Date().toISOString().slice(0,10);
  return ['licenseExpiry','insuranceExpiry','registrationExpiry'].every(k => {
    const expiry = application.get('webApplication.fields.' + k);
    return expiry == null || (typeof expiry === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(expiry) && expiry >= today);
  });
}

async function sourceApproved(tx, db, application) {
  const linked = application.get('dispatchSourceId');
  if (!linked || linked === application.id) return true;
  const source = await tx.get(db.doc('driverApplications/' + linked));
  return ['approved','active'].includes(source.get('webApplication.status'));
}

async function currentDriver(tx, profile) {
  if (!profile.get('existingAccount')) return true;
  const db = admin.firestore(), uid = profile.id;
  const [live, application, cooldown] = await Promise.all([
    tx.get(db.doc('driverDiscovery/' + uid)), tx.get(db.doc('driverApplications/' + uid)), tx.get(db.doc('driver_cooldowns/' + uid))
  ]);
  return verifiedDriver(live, application) && (await sourceApproved(tx, db, application)) && live.get('vehicleId') === profile.get('vehicleId') &&
    !(cooldown.get('until_ts')?.toMillis() > Date.now());
}
module.exports = { testWorkspace, isAccountAdmin, designate, currentDriver };
