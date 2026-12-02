const admin = require('firebase-admin');
const { HttpsError } = require('firebase-functions').https;
const { FieldValue } = require('firebase-admin/firestore');

const fail = (message) => { throw new HttpsError('invalid-argument', message); };
const clean = (value, max) => {
  if (value == null) return '';
  if (typeof value !== 'string' || value.trim().length > max) fail('Invalid passenger information.');
  return value.trim();
};
const image = (value) => {
  if (!value) return null;
  if (typeof value !== 'string' || value.length > 131072 || !/^\/9j\/[A-Za-z0-9+/]+=*$/.test(value))
    fail('Choose a JPEG photograph under 100 KB.');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length < 20 || bytes[bytes.length - 2] !== 255 || bytes[bytes.length - 1] !== 217)
    fail('Invalid passenger photograph.');
  return value;
};
const fields = (input) => {
  const firstName = clean(input.firstName, 80), lastName = clean(input.lastName, 80);
  if (!firstName || !lastName) fail('Enter the passenger’s first and last name.');
  const phone = clean(input.phone, 40);
  if (phone && !/^\+?[\d\s().-]{7,40}$/.test(phone)) fail('Enter a valid passenger phone number.');
  return { firstName, lastName, name: `${firstName} ${lastName}`, phone,
    relationship: clean(input.relationship, 80), instructions: clean(input.instructions, 500),
    photo: image(input.photo) };
};
const ref = (uid) => admin.firestore().collection('accountPassengers').doc(uid).collection('entries');
const identifier = (value) => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) fail('Invalid passenger reference.');
  return value;
};
async function handle(input, auth) {
  const collection = ref(auth.uid);
  if (input.op === 'passengerList') {
    const rows = await collection.limit(30).get();
    return rows.docs.map(doc => ({ id: doc.id, ...doc.data(), photo: doc.get('photo') ? `data:image/jpeg;base64,${doc.get('photo')}` : null }));
  }
  if (input.op === 'passengerSave') {
    const passenger = fields(input.passenger || {});
    const target = input.id ? collection.doc(identifier(input.id)) : collection.doc();
    if (input.id && !(await target.get()).exists) throw new HttpsError('not-found', 'Passenger not found.');
    await target.set({ ...passenger, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { id: target.id };
  }
  if (input.op === 'passengerRemove') {
    const target = collection.doc(identifier(input.id));
    if (!(await target.get()).exists) throw new HttpsError('not-found', 'Passenger not found.');
    await target.delete();
    return { ok: true };
  }
  if (input.op === 'pickupPolicy') {
    const policy = await admin.firestore().doc('appConfig/pickupPolicy').get();
    return { thresholdFeet: policy.get('thresholdFeet') || 500, pinRequired: policy.get('pinRequired') === true };
  }
  fail('Unknown passenger operation.');
}
async function selected(input, auth, tx) {
  const choice = input || { kind: 'self' };
  const kind = choice.kind || 'self';
  if (!['self', 'saved', 'guest'].includes(kind)) fail('Select who will be picked up.');
  const db = admin.firestore();
  const [user, preferences, portrait] = await Promise.all([
    tx.get(db.doc('users/' + auth.uid)), tx.get(db.doc('accountPreferences/' + auth.uid)),
    kind === 'self' ? tx.get(db.doc('accountPortraits/' + auth.uid)) : Promise.resolve(null),
  ]);
  const booking = { uid: auth.uid, name: preferences.get('displayName') || user.get('webApplication.fields.name') ||
    user.get('displayName') || auth.token.name || auth.token.email || 'Booking account',
    phone: user.get('phoneNumber') || user.get('webApplication.fields.phone') || auth.token.phone_number || '',
    email: auth.token.email || '' };
  let passenger;
  if (kind === 'self') {
    passenger = { kind, name: booking.name, phone: booking.phone, instructions: '',
      photo: portrait?.get('image') || null };
  } else if (kind === 'saved') {
    const snap = await tx.get(ref(auth.uid).doc(identifier(choice.id)));
    if (!snap.exists) throw new HttpsError('not-found', 'Saved passenger not found.');
    passenger = { ...snap.data(), kind, id: snap.id };
    delete passenger.updatedAt;
  } else {
    passenger = { ...fields(choice), kind };
  }
  return { booking, passenger, saveGuest: kind === 'guest' && choice.save === true };
}
module.exports = { handle, selected };
