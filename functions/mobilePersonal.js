const { https } = require('firebase-functions');
const deny = message => { throw new https.HttpsError('permission-denied', message); };

// A name or matching email is useful in the admin directory, but is not an ownership grant.
async function linkedProfile(db, collection, uid, identity = {}) {
  const coll = db.collection(collection);
  const direct = await coll.doc(uid).get();
  if (direct.exists) return direct;
  const fields = collection === 'drivers' || collection === 'driverApplications' ? ['userId','uid','driverId'] : ['uid','userId'];
  const matches = await Promise.all(fields.map(field => coll.where(field, '==', uid).limit(2).get()));
  const unique = new Map(matches.flatMap(s => s.docs).map(d => [d.id,d]));
  if (unique.size > 1) throw new https.HttpsError('failed-precondition','Multiple linked profiles require administrative review.');
  if (unique.size) {
    const match = unique.values().next().value;
    if (fields.some(field=>typeof match.get(field)==='string' && match.get(field) && match.get(field)!==uid))
      throw new https.HttpsError('failed-precondition','Conflicting account identifiers require profile review.');
    return match;
  }
  const email = identity.email;
  if (typeof email !== 'string' || !email) return direct;
  const emailFields=['email','personalInfo.email','personal_info.email'];
  const found=await Promise.all(emailFields.map(field=>coll.where(field,'==',email).limit(2).get()));
  const candidates=new Map(found.flatMap(s=>s.docs).map(d=>[d.id,d]));
  if (!candidates.size) return direct;
  // Email-only matches never establish authority over an existing profile or its financial records.
  // Keep the normal interface available and prevent a second profile from being created.
  return { ref:direct.ref, exists:false, data:()=>undefined, linkPending:true };
}
const text = v => typeof v === 'string' ? v : '';
const address = v => text(v) || text(v?.address) || text(v?.description);
const stamp = v => v?.toMillis?.() ?? (typeof v === 'number' ? v : Date.parse(v) || 0);

async function personalRows(db, uid, role, section) {
  const rides = section === 'history';
  const fields = role === 'rider'
    ? (rides ? ['riderId','userId','riderInfo.id'] : ['riderId','userId'])
    : (rides ? ['driverId','acceptedDriver.driverId','acceptedBid.driverId'] : ['driverId','driver_id']);
  const names = rides ? ['rideRequests','rides'] : role === 'driver' ? ['earnings'] : ['payments'];
  const snapshots = await Promise.all(names.flatMap(name => fields.map(field => db.collection(name).where(field,'==',uid).get())));
  const result = new Map();
  for (const snap of snapshots) for (const doc of snap.docs) {
    // Primary participant identifiers take precedence over historical fallback fields.
    const owner = fields.map(k=>doc.get(k)).find(v=>typeof v==='string' && v.length);
    if (owner !== uid) continue;
    const d=doc.data();
    const id=rides ? text(d.rideRequestId)||text(d.requestId)||text(d.rideId)||doc.id : doc.id;
    const row=rides ? {
      id,status:text(d.status)||'Status not recorded',pickup:address(d.pickup),dropoff:address(d.dropoff),
      time:stamp(d.createdAt||d.timestamp),historical:true,
    } : {id,rideId:text(d.rideId)||doc.id,amountCents:Number.isSafeInteger(d.amountCents)?d.amountCents:null,
      time:stamp(d.settledAt||d.createdAt||d.timestamp),status:text(d.status)||text(d.paymentState),simulated:d.simulated===true};
    result.set(id,row);
  }
  return [...result.values()].sort((a,b)=>b.time-a.time);
}
function personalRequest(input,auth){
  if(!['driver','rider'].includes(input.role)||!['history','settlements'].includes(input.section)||
    Object.keys(input).some(k=>!['op','role','section'].includes(k)))deny('Only your own account records may be requested.');
  return personalRows(require('firebase-admin').firestore(),auth.uid,input.role,input.section);
}
module.exports={linkedProfile,personalRequest};
