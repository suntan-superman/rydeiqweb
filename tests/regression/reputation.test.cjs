// Reused backend regression coverage; canonical source selected without editing mobile apps.
const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');

const docs=new Map();
const timestamp=ms=>({toMillis:()=>ms});
const snapshot=path=>({id:path.split('/').at(-1),ref:doc(path),exists:docs.has(path),
  get:key=>docs.get(path)?.[key],data:()=>docs.get(path)});
function doc(path){return {path,id:path.split('/').at(-1),get:async()=>snapshot(path),
  collection:name=>collection(path+'/'+name)};}
let automaticId=0;
function collection(path){return {doc:id=>doc(path+'/'+(id||`auto-${++automaticId}`))};}
const firestore=()=>({doc,runTransaction:async callback=>callback({get:async ref=>snapshot(ref.path),
  create:(ref,value)=>{assert.equal(docs.has(ref.path),false);docs.set(ref.path,value);},
  update:(ref,value)=>docs.set(ref.path,{...docs.get(ref.path),...value}),
  set:(ref,value)=>docs.set(ref.path,{...docs.get(ref.path),...value})})});
firestore.FieldValue={serverTimestamp:()=>timestamp(Date.now())};
class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
const original=Module._load;
Module._load=function(request,parent,isMain){
  if(request==='firebase-admin')return {firestore};
  if(request==='firebase-functions')return {https:{HttpsError}};
  if(request==='./testWorkspace'&&parent.filename.endsWith('reputation.js'))return {isAccountAdmin:async auth=>auth.uid==='admin'};
  return original.call(this,request,parent,isMain);
};
const reputation=require(require('node:path').join(require('./backend-fixture.cjs').root,'reputation'));
Module._load=original;
const base='integrationTests/standard/';
const rideId='rating-test';
const auth=uid=>({uid});

test('completed ride ratings are private until both participants submit',async()=>{
  docs.set(base+'rideRequests/'+rideId,{riderId:'rider',driverId:'driver',status:'completed',
    completedAt:timestamp(Date.now()-60000),simulated:true});
  const first=await reputation.handle({op:'ratingSubmit',rideId,stars:5,tags:['professional']},auth('rider'));
  assert.equal(first.submitted,true);
  assert.equal(docs.get(base+'rideRatings/'+rideId+'_rider').released,false);
  assert.equal(docs.has(base+'reputation/driver_driver'),false);
  await assert.rejects(reputation.handle({op:'ratingSubmit',rideId,stars:1},auth('rider')),{code:'already-exists'});
  await assert.rejects(reputation.handle({op:'ratingSubmit',rideId,stars:5},auth('outsider')),{code:'permission-denied'});
  await reputation.handle({op:'ratingSubmit',rideId,stars:4,tags:['respectful']},auth('driver'));
  assert.equal(docs.get(base+'rideRatings/'+rideId+'_rider').released,true);
  assert.equal(docs.get(base+'rideRatings/'+rideId+'_driver').released,true);
  assert.deepEqual(docs.get(base+'reputation/driver_driver').count,1);
  assert.deepEqual(docs.get(base+'reputation/rider_rider').total,4);
});

test('ratings reject incomplete and expired rides',async()=>{
  docs.set(base+'rideRequests/incomplete',{riderId:'rider',driverId:'driver',status:'cancelled',completedAt:timestamp(Date.now())});
  docs.set(base+'rideRequests/expired',{riderId:'rider',driverId:'driver',status:'completed',completedAt:timestamp(Date.now()-8*86400000)});
  await assert.rejects(reputation.handle({op:'ratingSubmit',rideId:'incomplete',stars:5},auth('rider')),{code:'failed-precondition'});
  await assert.rejects(reputation.handle({op:'ratingSubmit',rideId:'expired',stars:5},auth('rider')),{code:'failed-precondition'});
});

test('single rating publishes only after the seven-day window',async()=>{
  const id='single-rating',completed=Date.now()-6*86400000;
  docs.set(base+'rideRequests/'+id,{riderId:'rider2',driverId:'driver2',status:'completed',completedAt:timestamp(completed),simulated:true});
  await reputation.handle({op:'ratingSubmit',rideId:id,stars:3},auth('rider2'));
  assert.equal(docs.get(base+'rideRatings/'+id+'_rider').released,false);
  await reputation.publish(id,completed+7*86400000+1);
  assert.equal(docs.get(base+'rideRatings/'+id+'_rider').released,true);
  assert.equal(docs.get(base+'reputation/driver_driver2').count,1);
});

test('moderation excludes and restores an aggregate with audit',async()=>{
  await reputation.handle({op:'ratingModerate',rideId,authorRole:'rider',excluded:true,reason:'Abusive content'},auth('admin'));
  assert.equal(docs.get(base+'reputation/driver_driver').count,0);
  await reputation.handle({op:'ratingModerate',rideId,authorRole:'rider',excluded:false,reason:'Review corrected'},auth('admin'));
  assert.equal(docs.get(base+'reputation/driver_driver').count,1);
  await assert.rejects(reputation.handle({op:'ratingModerate',rideId,authorRole:'driver',excluded:true,reason:'No'},auth('rider')),{code:'permission-denied'});
});
