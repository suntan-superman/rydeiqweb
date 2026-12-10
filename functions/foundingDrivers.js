const admin = require('firebase-admin');
const {https} = require('firebase-functions');
const crypto = require('crypto');
const {isAccountAdmin} = require('./testWorkspace');

const db = () => admin.firestore();
const error = (code, message) => { throw new https.HttpsError(code, message); };
const experienceOptions = ['Uber','Lyft','Taxi','Limousine or black car','Medical transportation','Other transportation service','Former rideshare driver','No previous experience'];
const statuses = ['New','Contacted','Interested','Pilot candidate','Future market','Not interested','Testing candidate','Transportation partner prospect','Archived','Unsubscribed'];
const classifications=['Independent rideshare driver','Taxi operator','Limousine or black car operator','Other transportation business','Prospective new driver','Other or unknown'];
const {defaults,validCampaign,target}=require('./recruitmentCampaigns');
async function campaign(slug){if(!/^[a-z][a-z0-9-]{1,39}$/.test(slug||''))return null;const saved=await db().collection('foundingDriverCampaigns').doc(slug).get();return saved.exists?saved.data():defaults.find(row=>row.slug===slug)||null;}
const clean = (value, max = 160) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const stamp = value => value?.toDate?.().toISOString() || null;
const collection = () => db().collection('foundingDriverInterest');

async function submit(data, context) {
  if(data.action==='resolveCampaign'){
    const value=await campaign(data.slug);
    return value?.active&&validCampaign(value)?{active:true,target:target(value)}:{active:false};
  }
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
  const selected=await campaign(clean(data.campaignId,40));
  const attribution={source:clean(data.source,80)||'website',utmSource:selected?.active?selected.source:clean(data.utmSource,80),utmMedium:selected?.active?selected.medium:clean(data.utmMedium,80),utmCampaign:selected?.active?selected.campaign:clean(data.utmCampaign,80),utmContent:selected?.active?selected.content:clean(data.utmContent,80),campaignId:selected?.active?selected.slug:'',landingPage:clean(data.landingPage,200),referringPage:clean(data.referringPage,200).split('?')[0].split('#')[0]};
  return db().runTransaction(async tx=>{
    const [existing, counter]=await Promise.all([tx.get(ref),tx.get(limit)]);
    if ((counter.get('count')||0)>=8) error('resource-exhausted','Please try again tomorrow.');
    if (existing.exists) {
      // Acquisition and original consent remain immutable on duplicate submissions.
      tx.update(ref,{latestAttribution:attribution,latestInteractionAt:admin.firestore.Timestamp.now()});
      tx.set(limit,{count:(counter.get('count')||0)+1,day,updatedAt:admin.firestore.Timestamp.now()},{merge:true});
      return {received:true,alreadyRegistered:true};
    }
    if ((counter.get('count')||0)>=8) error('resource-exhausted','Please try again tomorrow.');
    const now=admin.firestore.Timestamp.now();
    tx.set(ref,{name,email,city,state,experience,phone,years:clean(data.years,20),
      commercialProvider: data.commercialProvider===true,businessOwner:data.businessOwner===true,
      businessName:clean(data.businessName),businessType:clean(data.businessType,40),
      frustration:clean(data.frustration,1000),testingInterest:data.testingInterest===true,
      consent:{acceptedAt:now,version:'founding-driver-2026-12-07'},
      attribution,latestAttribution:attribution,latestInteractionAt:now,
      status:'New',archived:false,isSynthetic:false,notes:'',createdAt:now,updatedAt:now});
    tx.set(limit,{count:(counter.get('count')||0)+1,day,updatedAt:now},{merge:true});
    return {received:true};
  });
}

async function manage(data, auth) {
  if (!auth || !(await isAccountAdmin(auth))) error('permission-denied','Administrator access required.');
  if(data.action==='campaignList'){
    const snap=await db().collection('foundingDriverCampaigns').limit(100).get();
    const rows=new Map(defaults.map(row=>[row.slug,row]));snap.docs.forEach(doc=>rows.set(doc.id,{...doc.data(),createdAt:stamp(doc.get('createdAt'))}));
    return {campaigns:[...rows.values()].map(row=>({...row,url:'https://anyryde.com/'+row.slug,target:target(row)})),truncated:snap.size===100};
  }
  if(data.action==='campaignSave'){
    const value=data.campaign;
    if(!validCampaign(value))error('invalid-argument','Enter a unique campaign slug, required campaign fields and an approved internal destination.');
    const ref=db().collection('foundingDriverCampaigns').doc(value.slug);
    await db().runTransaction(async tx=>{const saved=await tx.get(ref);if(data.isNew&&(saved.exists||defaults.some(row=>row.slug===value.slug)))error('already-exists','This slug is already in use.');
      if(value.slug==='tim'&&value.active&&!saved.get('active')&&data.confirmCreator!==true)error('failed-precondition','Explicit owner authorization is required before publishing the Tim Dobbs campaign.');
      tx.set(ref,{...Object.fromEntries(['slug','name','source','medium','campaign','content','creator','active','destination','notes'].map(key=>[key,value[key]])),createdAt:saved.get('createdAt')||admin.firestore.FieldValue.serverTimestamp(),updatedAt:admin.firestore.FieldValue.serverTimestamp(),updatedBy:auth.uid});
      tx.create(db().collection('foundingDriverCampaignAudit').doc(),{slug:value.slug,actor:auth.uid,active:value.active,at:admin.firestore.FieldValue.serverTimestamp()});});
    return {saved:true};
  }
  if (data.action==='list') {
    const snap=await collection().orderBy('createdAt','desc').limit(1000).get();
    return {records:snap.docs.map(doc=>({id:doc.id,...doc.data(),createdAt:stamp(doc.get('createdAt')),
      communicationOptOut:doc.get('communicationOptOut')===true||doc.get('status')==='Unsubscribed',
      updatedAt:stamp(doc.get('updatedAt')),consent:{...doc.get('consent'),acceptedAt:stamp(doc.get('consent.acceptedAt'))}})),truncated:snap.size===1000};
  }
  if (data.action==='update') {
    if((data.classification!==undefined&&!classifications.includes(data.classification))||(data.followUpDate!==undefined&&data.followUpDate!==''&&!/^\d{4}-\d{2}-\d{2}$/.test(data.followUpDate))||(data.testingInterest!==undefined&&typeof data.testingInterest!=='boolean'))error('invalid-argument','Invalid prospect classification or follow-up date.');
    if (!/^[a-f0-9]{64}$/.test(data.id||'') || (data.status!==undefined&&!statuses.includes(data.status)) || (data.notes!==undefined&&(typeof data.notes!=='string'||data.notes.length>3000)) || (data.archived!==undefined&&typeof data.archived!=='boolean') || (data.isSynthetic!==undefined&&typeof data.isSynthetic!=='boolean'))
      error('invalid-argument','Invalid registration update.');
    const ref=collection().doc(data.id), snap=await ref.get();
    if (!snap.exists) error('not-found','Registration not found.');
    const changes={updatedAt:admin.firestore.FieldValue.serverTimestamp(),updatedBy:auth.uid};
    if(data.status!==undefined) changes.status=data.status;
    if(data.status==='Unsubscribed'||snap.get('status')==='Unsubscribed')changes.communicationOptOut=true;
    if(data.notes!==undefined) changes.notes=data.notes.trim();
    if(data.archived!==undefined) changes.archived=data.archived;
    if(data.isSynthetic!==undefined) changes.isSynthetic=data.isSynthetic;
    for(const key of ['classification','followUpDate','testingInterest'])if(data[key]!==undefined)changes[key]=data[key];
    await ref.update(changes);
    return {saved:true};
  }
  error('invalid-argument','Unknown action.');
}
module.exports={submit: https.onCall(submit),manage,experienceOptions,statuses};
