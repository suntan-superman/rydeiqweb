const admin = require('firebase-admin');
const {https} = require('firebase-functions');
const crypto = require('crypto');
const {isAccountAdmin} = require('./testWorkspace');

const db = () => admin.firestore();
const error = (code, message) => { throw new https.HttpsError(code, message); };
const experienceOptions = ['Uber','Lyft','Taxi','Limousine or black car','Medical transportation','Other transportation service','Former rideshare driver','No previous experience'];
const statuses = ['New','Contacted','Testing candidate','Transportation partner prospect','Archived','Unsubscribed'];
const clean = (value, max = 160) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const stamp = value => value?.toDate?.().toISOString() || null;
const collection = () => db().collection('foundingDriverInterest');

async function submit(data, context) {
  if (clean(data.website, 100)) return {received:true}; // Honeypot.
  const name=clean(data.name), email=clean(data.email).toLowerCase(), city=clean(data.city), state=clean(data.state,2).toUpperCase();
  const experience=Array.isArray(data.experience) ? [...new Set(data.experience)] : [];
  if (name.length < 2 || !emailPattern.test(email) || !city || !/^[A-Z]{2}$/.test(state) ||
      !experience.length || experience.some(x=>!experienceOptions.includes(x)) || data.consent !== true)
    error('invalid-argument','Complete the required fields and consent checkbox.');
  if (experience.includes('No previous experience') && experience.length > 1)
    error('invalid-argument','Select either no previous experience or your applicable experience.');
  const phone=clean(data.phone,30);
  if (phone && !/^\+?[\d ()-]{7,25}$/.test(phone)) error('invalid-argument','Enter a valid telephone number.');
  const id=crypto.createHash('sha256').update(email).digest('hex');
  const ip=clean(context.rawRequest?.ip || context.rawRequest?.headers?.['x-forwarded-for'] || '',100).split(',')[0];
  const day=new Date().toISOString().slice(0,10);
  const ipId=crypto.createHash('sha256').update(day+':'+ip).digest('hex');
  const ref=collection().doc(id), limit=db().collection('foundingDriverRateLimits').doc(ipId);
  return db().runTransaction(async tx=>{
    const [existing, counter]=await Promise.all([tx.get(ref),tx.get(limit)]);
    if (existing.exists) return {received:true,alreadyRegistered:true};
    if ((counter.get('count')||0)>=8) error('resource-exhausted','Please try again tomorrow.');
    const now=admin.firestore.Timestamp.now();
    tx.set(ref,{name,email,city,state,experience,phone,years:clean(data.years,20),
      commercialProvider: data.commercialProvider===true,businessOwner:data.businessOwner===true,
      businessName:clean(data.businessName),businessType:clean(data.businessType,40),
      frustration:clean(data.frustration,1000),testingInterest:data.testingInterest===true,
      consent:{acceptedAt:now,version:'founding-driver-2026-12-07'},
      attribution:{source:clean(data.source,80)||'website',utmSource:clean(data.utmSource,80),utmMedium:clean(data.utmMedium,80),utmCampaign:clean(data.utmCampaign,80),utmContent:clean(data.utmContent,80),landingPage:clean(data.landingPage,200)},
      status:'New',archived:false,isSynthetic:false,notes:'',createdAt:now,updatedAt:now});
    tx.set(limit,{count:(counter.get('count')||0)+1,day,updatedAt:now},{merge:true});
    return {received:true};
  });
}

async function manage(data, auth) {
  if (!auth || !(await isAccountAdmin(auth))) error('permission-denied','Administrator access required.');
  if (data.action==='list') {
    const snap=await collection().orderBy('createdAt','desc').limit(1000).get();
    return {records:snap.docs.map(doc=>({id:doc.id,...doc.data(),createdAt:stamp(doc.get('createdAt')),
      updatedAt:stamp(doc.get('updatedAt')),consent:{...doc.get('consent'),acceptedAt:stamp(doc.get('consent.acceptedAt'))}})),truncated:snap.size===1000};
  }
  if (data.action==='update') {
    if (!/^[a-f0-9]{64}$/.test(data.id||'') || (data.status!==undefined&&!statuses.includes(data.status)) || (data.notes!==undefined&&(typeof data.notes!=='string'||data.notes.length>3000)) || (data.archived!==undefined&&typeof data.archived!=='boolean') || (data.isSynthetic!==undefined&&typeof data.isSynthetic!=='boolean'))
      error('invalid-argument','Invalid registration update.');
    const ref=collection().doc(data.id), snap=await ref.get();
    if (!snap.exists) error('not-found','Registration not found.');
    const changes={updatedAt:admin.firestore.FieldValue.serverTimestamp(),updatedBy:auth.uid};
    if(data.status!==undefined) changes.status=data.status;
    if(data.notes!==undefined) changes.notes=data.notes.trim();
    if(data.archived!==undefined) changes.archived=data.archived;
    if(data.isSynthetic!==undefined) changes.isSynthetic=data.isSynthetic;
    await ref.update(changes);
    return {saved:true};
  }
  error('invalid-argument','Unknown action.');
}
module.exports={submit: https.onCall(submit),manage,experienceOptions,statuses};
