// Run only via emulators:exec from the AnyRyde workspace root.
const assert = require('node:assert/strict');
const { initializeApp, deleteApp } = require('firebase/app');
const { getFirestore, connectFirestoreEmulator, doc, getDoc, getDocs, collection, setDoc, updateDoc, deleteDoc, serverTimestamp } = require('firebase/firestore');
const { getStorage, connectStorageEmulator, ref, uploadBytes, getMetadata } = require('firebase/storage');

const projectId = 'demo-anyryde-ar01';
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18280');
assert.equal(process.env.FIREBASE_STORAGE_EMULATOR_HOST, '127.0.0.1:19199');
const apps = [];
function client(uid) {
  const app = initializeApp({ projectId, apiKey: 'demo', storageBucket: projectId + '.appspot.com' }, uid || 'anonymous');
  apps.push(app);
  const db = getFirestore(app), storage = getStorage(app);
  const options = uid ? { mockUserToken: { sub: uid } } : {};
  connectFirestoreEmulator(db, '127.0.0.1', 18280, options);
  connectStorageEmulator(storage, '127.0.0.1', 19199, options);
  return { db, storage };
}
async function seed(path, fields) {
  const root = 'http://127.0.0.1:18280/v1/projects/' + projectId + '/databases/(default)/documents/';
  const response = await fetch(root + path, {method:'PATCH', headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({fields})});
  assert.equal(response.status, 200, 'seed ' + path);
}
async function main() {
  const rider = client('rider'), driver = client('driver'), other = client('other'), anon = client(null);
  await seed('rideRequests/r1', {riderId:{stringValue:'rider'},driverId:{stringValue:'driver'}});
  await seed('organizations/a/members/driver', {role:{stringValue:'dispatcher'},active:{booleanValue:true}});
  await seed('medicalAppointments/a1', {organizationId:{stringValue:'a'}});
  await seed('organizations/a/availability/s1', {occupied:{booleanValue:true}});
  await seed('driverDiscovery/driver', {eligible:{booleanValue:true}});
  await seed('driverDiscovery/other/offers/r1', {pickupZone:{stringValue:'north'}});
  await seed('rideRequests/legacy', {userId:{stringValue:'rider'}});
  await seed('rideRequests/conflict', {userId:{stringValue:'other'},riderId:{stringValue:'rider'}});
  await seed('medicalAppointments/b1', {organizationId:{stringValue:'b'}});
  await seed('notifications/n1', {userId:{stringValue:'driver'},type:{stringValue:'medical_ride_request'}});
  await seed('driverDiscovery/driver/offers/r1', {pickupZone:{stringValue:'north'}});
  const read = (who,path) => getDoc(doc(who.db,path));
  const write = (who,path,fields) => setDoc(doc(who.db,path),fields);
  const file = (who,path,type) => uploadBytes(ref(who.storage,path),new Uint8Array([1]),{contentType:type});
  const checks = [
    ['create own profile',true,()=>write(rider,'users/rider',{displayName:'Rider'})],
    ['own profile',true,()=>read(rider,'users/rider')],
    ['anonymous',false,()=>read(anon,'users/rider')],
    ['other profile',false,()=>read(other,'users/rider')],
    ['user directory',false,()=>getDocs(collection(rider.db,'users'))],
    ['applications directory',false,()=>getDocs(collection(driver.db,'driverApplications'))],
    ['new draft',true,()=>write(driver,'driverApplications/driver',{status:'pending'})],
    ['draft contact edit',true,()=>updateDoc(doc(driver.db,'driverApplications/driver'),{displayName:'Driver'})],
    ['approval change',false,()=>updateDoc(doc(driver.db,'driverApplications/driver'),{status:'approved'})],
    ['bid eligibility change',false,()=>write(driver,'bid_eligibility/driver',{driver_id:'driver'})],
    ['ride participant',true,()=>read(rider,'rideRequests/r1')],
    ['assigned driver',true,()=>read(driver,'rideRequests/r1')],
    ['other itinerary',false,()=>read(other,'rideRequests/r1')],
    ['eligible discovery',true,()=>read(driver,'driverDiscovery/driver/offers/r1')],
    ['other discovery',false,()=>read(other,'driverDiscovery/driver/offers/r1')],
    ['dispatcher',true,()=>read(driver,'medicalAppointments/a1')],
    ['foreign appointment',false,()=>read(other,'medicalAppointments/a1')],
    ['availability projection',true,()=>read(driver,'organizations/a/availability/s1')],
    ...['status','acceptedBid','payment'].map(field=>['protected '+field,false,()=>updateDoc(doc(rider.db,'rideRequests/r1'),{[field]:'changed'})]),
    ['unapproved discovery',false,()=>read(other,'driverDiscovery/other/offers/r1')],
    ['self granting discovery',false,()=>write(other,'driverDiscovery/other',{eligible:true})],
    ['dispatcher from another organization',false,()=>read(driver,'medicalAppointments/b1')],
    ['protected medical notification payload',false,()=>read(driver,'notifications/n1')],
    ['self granting membership',false,()=>write(other,'organizations/a/members/other',{active:true,role:'dispatcher'})],
    ['legacy rider owner',true,()=>read(rider,'rideRequests/legacy')],
    ['obsolete conflicting owner',false,()=>read(other,'rideRequests/conflict')],
    ['incomplete request',false,()=>write(rider,'rideRequests/incomplete',{riderId:'rider',status:'pending',serviceType:'standard',createdAt:serverTimestamp()})],
    ['pending standard request',true,()=>write(rider,'rideRequests/new',{riderId:'rider',status:'pending',serviceType:'standard',pickup:'A',dropoff:'B',createdAt:serverTimestamp()})],
    ['forged request owner',false,()=>write(other,'rideRequests/forged',{riderId:'rider',status:'pending',serviceType:'standard',createdAt:serverTimestamp()})],
    ['candidate deleting ride',false,()=>deleteDoc(doc(other.db,'rideRequests/r1'))],
    ['changing global fare configuration',false,()=>write(driver,'fareConfiguration/default',{fee:0})],
    ['changing own cooldown',false,()=>write(driver,'driver_cooldowns/driver',{active:false})],
    ['own preferences',true,()=>write(rider,'users/rider/preferences/alerts',{enabled:true})],
    ['other preferences',false,()=>read(other,'users/rider/preferences/alerts')],
    ['own image',true,()=>file(driver,'drivers/driver/documents/photo','image/png')],
    ['own document download',true,()=>getMetadata(ref(driver.storage,'drivers/driver/documents/photo'))],
    ['oversize document',false,()=>uploadBytes(ref(driver.storage,'drivers/driver/documents/oversize'),new Uint8Array(5*1024*1024+1),{contentType:'image/png'})],
    ['other file',false,()=>getMetadata(ref(other.storage,'drivers/driver/documents/photo'))],
    ['wrong content type',false,()=>file(driver,'drivers/driver/documents/text','text/plain')],
    ['foreign upload',false,()=>file(other,'drivers/driver/documents/other','image/png')],
    ['medical file deferred',false,()=>file(driver,'organizations/a/patient.pdf','application/pdf')],
  ];
  for (const [label,allowed,run] of checks) {
    if (allowed) await run();
    else await assert.rejects(run, e => ['permission-denied','storage/unauthorized','storage/unauthenticated'].includes(e.code), label);
    console.log('PASS',label);
  }
  console.log(checks.length+' checks passed');
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>Promise.all(apps.map(deleteApp)));
