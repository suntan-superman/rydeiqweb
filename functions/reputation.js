const admin = require('firebase-admin');
const functions = require('firebase-functions');
const {isAccountAdmin} = require('./testWorkspace');
const root = () => admin.firestore().doc('integrationTests/standard');
const error = (code,message) => {throw new functions.https.HttpsError(code,message);};
const DAY = 86400000;
const positive = {
  rider:['professional','clean_vehicle','safe_driving','friendly','on_time','good_communication'],
  driver:['ready_at_pickup','respectful','good_communication','accurate_pickup','considerate'],
};
const negative = {
  rider:['late_arrival','vehicle_cleanliness','driving_concern','communication_concern','unprofessional'],
  driver:['late_to_pickup','incorrect_pickup','disrespectful','communication_concern','passenger_behavior'],
};
const rideKey = value => typeof value==='string' && /^[\w-]{1,128}$/.test(value);
const aggregateRef = (role,uid) => root().collection('reputation').doc(`${role}_${uid}`);
const ratingRef = (rideId,role) => root().collection('rideRatings').doc(`${rideId}_${role}`);
function publicSummary(doc){
  const count=doc?.get?.('count')||0, total=doc?.get?.('total')||0;
  return {rating:count?Math.round(total/count*10)/10:null,ratingCount:count};
}
async function publish(rideId, now=Date.now()){
  const db=admin.firestore(), rideRef=root().collection('rideRequests').doc(rideId);
  return db.runTransaction(async tx=>{
    const [ride,riderRating,driverRating]=await Promise.all([
      tx.get(rideRef),tx.get(ratingRef(rideId,'rider')),tx.get(ratingRef(rideId,'driver')),
    ]);
    if(ride.get('status')!=='completed')return false;
    const end=ride.get('completedAt')?.toMillis?.()+7*DAY;
    if(!end || (now<end && !(riderRating.exists&&driverRating.exists)))return false;
    const eligible=[riderRating,driverRating].filter(s=>s.exists&&!s.get('released'));
    const aggregates=await Promise.all(eligible.map(s=>tx.get(aggregateRef(s.get('targetRole'),s.get('targetId')))));
    eligible.forEach((s,i)=>{
      tx.update(s.ref,{released:true,releasedAt:admin.firestore.FieldValue.serverTimestamp()});
      if(s.get('excluded'))return;
      const summary=aggregates[i];
      tx.set(summary.ref,{count:(summary.get('count')||0)+1,total:(summary.get('total')||0)+s.get('stars'),
        updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
    });
    return eligible.length>0;
  });
}
async function submit(input,auth){
  if(!rideKey(input.rideId)||!Number.isInteger(input.stars)||input.stars<1||input.stars>5)
    error('invalid-argument','Choose one to five stars for a completed ride.');
  const comment=String(input.comment||'').trim();
  if(comment.length>1000)error('invalid-argument','Feedback is too long.');
  const rideRef=root().collection('rideRequests').doc(input.rideId);
  const result=await admin.firestore().runTransaction(async tx=>{
    const ride=await tx.get(rideRef);
    if(!ride.exists)error('not-found','Ride unavailable.');
    const role=ride.get('riderId')===auth.uid?'rider':ride.get('driverId')===auth.uid?'driver':null;
    if(!role)error('permission-denied','Ride participants only.');
    if(ride.get('status')!=='completed')error('failed-precondition','Ratings are available after completed rides.');
    const completed=ride.get('completedAt')?.toMillis?.();
    if(!completed||Date.now()>completed+7*DAY)error('failed-precondition','The seven-day rating window has closed.');
    const tags=Array.isArray(input.tags)?input.tags:[];
    const permitted=input.stars>=4?positive[role]:negative[role];
    if(tags.length>5||tags.some(t=>!permitted.includes(t))||new Set(tags).size!==tags.length)
      error('invalid-argument','Choose supported feedback tags.');
    const ref=ratingRef(input.rideId,role);
    if((await tx.get(ref)).exists)error('already-exists','You already rated this ride.');
    const targetRole=role==='rider'?'driver':'rider';
    const targetId=ride.get(targetRole+'Id');
    tx.create(ref,{rideId:input.rideId,authorId:auth.uid,authorRole:role,targetId,targetRole,
      stars:input.stars,tags,comment,submittedAt:admin.firestore.FieldValue.serverTimestamp(),
      releaseAtMs:completed+7*DAY,released:false,excluded:false,
      bookingHolderId:ride.get('financiallyResponsibleUid')||ride.get('riderId'),
      bookedForOther:ride.get('passenger')?.kind!=='self'&&!!ride.get('passenger'),
      simulated:ride.get('simulated')===true,stripeTest:!!ride.get('stripeIntentId')});
    return {role};
  });
  await publish(input.rideId);
  return {submitted:true,...result};
}
async function own(input,auth){
  const mode=input.role==='driver'?'driver':'rider';
  const [aggregate,ratings,rides,cancellations]=await Promise.all([
    aggregateRef(mode,auth.uid).get(),
    root().collection('rideRatings').where('authorId','==',auth.uid).limit(500).get(),
    root().collection('rideRequests').where(mode+'Id','==',auth.uid).limit(1000).get(),
    root().collection('rideCancellations').where('actorId','==',auth.uid).limit(500).get(),
  ]);
  const now=Date.now(), windows=[30,90,null].map(days=>{
    const since=days?now-days*DAY:0;
    const relevant=rides.docs.filter(d=>{
      const r=d.data(),at=r.awardedAt?.toMillis?.()||r.createdAt?.toMillis?.()||0;
      return at>=since && (mode==='rider'||!!r.driverId);
    });
    const awarded=relevant.filter(d=>!!d.get('driverId')).length;
    const completed=relevant.filter(d=>d.get('status')==='completed').length;
    const ownRideIds=new Set(relevant.map(d=>d.id));
    const attributed=cancellations.docs.filter(d=>d.get('attributable')===true&&
      d.get('actorRole')===mode&&d.get('createdAt')?.toMillis?.()>=since&&ownRideIds.has(d.get('rideId'))).length;
    const late=cancellations.docs.filter(d=>d.get('actorRole')===mode&&d.get('driverAwarded')&&
      d.get('createdAt')?.toMillis?.()>=since&&ownRideIds.has(d.get('rideId'))&&d.get('driverApproaching')).length;
    const noShows=cancellations.docs.filter(d=>d.get('classification')==='confirmed_no_show'&&
      d.get('actorRole')===mode&&d.get('createdAt')?.toMillis?.()>=since&&ownRideIds.has(d.get('rideId'))).length;
    const reservations=relevant.filter(d=>!!d.get('reservation'));
    const fulfilled=reservations.filter(d=>d.get('status')==='completed').length;
    const eligible=completed+attributed;
    return {period:days?`${days}d`:'lifetime',awarded,completed,attributableCancellations:attributed,
      lateCancellations:late,confirmedNoShows:noShows,
      reservationFulfillmentRate:reservations.length>=20?fulfilled/reservations.length:null,
      cancellationRate:eligible>=20?attributed/eligible:null,
      completionRate:eligible>=20?completed/eligible:null,
      eligibleOutcomes:eligible,insufficientHistory:eligible<20};
  });
  return {...publicSummary(aggregate),windows,
    ratedRideIds:ratings.docs.map(d=>d.get('rideId')),
    pendingRatings:ratings.docs.filter(d=>!d.get('released')).length};
}
async function publicForRide(input,auth){
  if(!rideKey(input.rideId))error('invalid-argument','Invalid ride.');
  const ride=await root().collection('rideRequests').doc(input.rideId).get();
  if(!ride.exists||![ride.get('riderId'),ride.get('driverId'),...(ride.get('invitedDrivers')||[])].includes(auth.uid))
    error('permission-denied','Ride participants only.');
  const role=input.subjectRole==='rider'?'rider':'driver';
  const uid=role==='rider'?ride.get('riderId'):input.subjectId||ride.get('driverId');
  if(role==='driver'&&uid!==ride.get('driverId')&&!ride.get('bids')?.[uid])error('permission-denied','Driver is not on this ride.');
  const [aggregate,rides,cancellations]=await Promise.all([aggregateRef(role,uid).get(),
    root().collection('rideRequests').where(role+'Id','==',uid).limit(1000).get(),
    root().collection('rideCancellations').where('actorId','==',uid).limit(500).get()]);
  const completed=rides.docs.filter(d=>d.get('status')==='completed').length;
  const since=Date.now()-30*DAY;
  const recentCompleted=rides.docs.filter(d=>d.get('status')==='completed'&&
    d.get('completedAt')?.toMillis?.()>=since).length;
  const recentCancelled=cancellations.docs.filter(d=>d.get('actorRole')===role&&
    d.get('attributable')===true&&d.get('createdAt')?.toMillis?.()>=since).length;
  const eligible=recentCompleted+recentCancelled;
  return {...publicSummary(aggregate),completedRides:completed,
    recentCancellationRate:eligible>=20?recentCancelled/eligible:null,
    insufficientHistory:eligible<20};
}
async function moderate(input,auth){
  if(!(await isAccountAdmin(auth)))error('permission-denied','Administrator required.');
  if(!rideKey(input.rideId)||!['rider','driver'].includes(input.authorRole)||
    typeof input.reason!=='string'||input.reason.trim().length<3||input.reason.length>500)
    error('invalid-argument','Provide a rating and moderation reason.');
  const excluded=input.excluded===true,ref=ratingRef(input.rideId,input.authorRole);
  await admin.firestore().runTransaction(async tx=>{
    const rating=await tx.get(ref);
    if(!rating.exists)error('not-found','Rating unavailable.');
    if(rating.get('excluded')===excluded)return;
    const aggregate=await tx.get(aggregateRef(rating.get('targetRole'),rating.get('targetId')));
    if(rating.get('released')){
      const direction=excluded?-1:1;
      tx.set(aggregate.ref,{count:Math.max(0,(aggregate.get('count')||0)+direction),
        total:Math.max(0,(aggregate.get('total')||0)+direction*rating.get('stars'))},{merge:true});
    }
    tx.update(ref,{excluded,moderatedBy:auth.uid,moderationReason:input.reason.trim(),
      moderatedAt:admin.firestore.FieldValue.serverTimestamp()});
    tx.create(root().collection('ratingModeration').doc(),{ratingId:ref.id,excluded,reason:input.reason.trim(),
      actorId:auth.uid,createdAt:admin.firestore.FieldValue.serverTimestamp()});
  });
  return {excluded};
}
async function adminOverview(input,auth){
  if(!(await isAccountAdmin(auth)))error('permission-denied','Administrator required.');
  const [cancellations,ratings,rides,policy]=await Promise.all([
    root().collection('rideCancellations').orderBy('createdAt','desc').limit(500).get(),
    root().collection('rideRatings').orderBy('submittedAt','desc').limit(500).get(),
    root().collection('rideRequests').orderBy('createdAt','desc').limit(1000).get(),
    admin.firestore().doc('appConfig/reliabilityPolicy').get(),
  ]);
  const timestamp=value=>value?.toMillis?.()||null;
  const accountNames=await require('./adminDisplayNames').namesFor([...cancellations.docs.flatMap(d=>[d.get('actorId'),d.get('riderId'),d.get('driverId')]),...ratings.docs.flatMap(d=>[d.get('authorId'),d.get('targetId')]),...rides.docs.flatMap(d=>[d.get('riderId'),d.get('driverId')])]);
  return {accountNames,policy:{monitor:policy.get('monitor')??0.05,flag:policy.get('flag')??0.10,
      priority:policy.get('priority')??0.20,minimumEligible:policy.get('minimumEligible')??20},
    cancellations:cancellations.docs.map(d=>({id:d.id,...d.data(),createdAtMs:timestamp(d.get('createdAt')),
      createdAt:null,comment:d.get('comment')||''})),
    ratings:ratings.docs.map(d=>({id:d.id,...d.data(),submittedAtMs:timestamp(d.get('submittedAt')),
      submittedAt:null,releasedAt:null,moderatedAt:null})),
    rides:rides.docs.map(d=>({id:d.id,riderId:d.get('riderId'),driverId:d.get('driverId'),label:[d.get('pickup'),d.get('dropoff')].filter(Boolean).join(' → ')||null,
      status:d.get('status'),simulated:d.get('simulated'),stripeTest:!!d.get('stripeIntentId'),
      reservation:!!d.get('reservation'),awardedAtMs:timestamp(d.get('awardedAt')),
      completedAtMs:timestamp(d.get('completedAt'))})),
    truncated:{cancellations:cancellations.size>=500,ratings:ratings.size>=500,rides:rides.size>=1000}};
}
async function policySave(input,auth){
  if(!(await isAccountAdmin(auth)))error('permission-denied','Administrator required.');
  const p=input.policy||{};
  if(![p.monitor,p.flag,p.priority].every(v=>Number.isFinite(v)&&v>=0&&v<=1)||
    !(p.monitor<=p.flag&&p.flag<=p.priority)||!Number.isInteger(p.minimumEligible)||p.minimumEligible<1||p.minimumEligible>1000)
    error('invalid-argument','Review thresholds must be ordered percentages with a valid minimum history.');
  await admin.firestore().doc('appConfig/reliabilityPolicy').set({...p,updatedBy:auth.uid,
    updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
  return {saved:true};
}
async function reviewCancellation(input,auth){
  if(!(await isAccountAdmin(auth)))error('permission-denied','Administrator required.');
  if(!rideKey(input.id)||!['exempt','attributable','confirmed_no_show','dismissed'].includes(input.decision)||
    typeof input.note!=='string'||input.note.trim().length<3||input.note.length>500)
    error('invalid-argument','Choose a review decision and note.');
  const ref=root().collection('rideCancellations').doc(input.id);
  await admin.firestore().runTransaction(async tx=>{
    const event=await tx.get(ref);
    if(!event.exists)error('not-found','Cancellation unavailable.');
    tx.update(ref,{reviewStatus:'reviewed',reviewDecision:input.decision,
      attributable:input.decision==='attributable'||input.decision==='confirmed_no_show',
      classification:input.decision==='confirmed_no_show'?'confirmed_no_show':event.get('classification'),
      reviewedBy:auth.uid,reviewNote:input.note.trim(),reviewedAt:admin.firestore.FieldValue.serverTimestamp()});
    tx.create(root().collection('cancellationReviewHistory').doc(),{eventId:input.id,decision:input.decision,
      note:input.note.trim(),actorId:auth.uid,createdAt:admin.firestore.FieldValue.serverTimestamp()});
  });
  return {reviewed:true};
}
async function handle(input,auth){
  if(!auth)error('unauthenticated','Sign in first.');
  if(input.op==='ratingSubmit')return submit(input,auth);
  if(input.op==='ratingOwn')return own(input,auth);
  if(input.op==='ratingPublic')return publicForRide(input,auth);
  if(input.op==='ratingModerate')return moderate(input,auth);
  if(input.op==='ratingAdminOverview')return adminOverview(input,auth);
  if(input.op==='ratingPolicySave')return policySave(input,auth);
  if(input.op==='ratingCancellationReview')return reviewCancellation(input,auth);
  error('invalid-argument','Unknown reliability operation.');
}
async function releaseDue(){
  const now=Date.now();
  let cursor=null;
  for(let page=0;page<8;page++){
    let query=root().collection('rideRatings').where('released','==',false)
      .orderBy(admin.firestore.FieldPath.documentId()).limit(250);
    if(cursor)query=query.startAfter(cursor);
    const snap=await query.get();
    if(!snap.size)break;
    cursor=snap.docs[snap.docs.length-1];
    for(const item of snap.docs)if(item.get('releaseAtMs')<=now)await publish(item.get('rideId'),now);
    if(snap.size<250)break;
  }
}
module.exports={handle,publish,releaseDue,publicSummary};
