const {HttpsError}=require('firebase-functions').https;
const {FieldValue}=require('firebase-admin/firestore');
const {validate,qualification,active}=require('./feePolicy');
const {isAccountAdmin}=require('./testWorkspace');
const stamp=()=>FieldValue.serverTimestamp();
const denied=()=>{throw new HttpsError('permission-denied','Owner authorization required.');};
function summarize(rides, earnings, adjustments=[]) {
  const counts={requests:rides.length,offers:0,awards:0,completed:0,expired:0,riderCancelled:0,driverCancelled:0,grossCents:0,feesCents:0,payoutCents:0};
  const first=[],riders=new Map(),drivers=new Set(),tiers={},net=[],driving=[];
  for(const r of rides){
    counts.offers+=r.bidCount??Object.keys(r.bids||{}).length;
    if(r.acceptedBid)counts.awards++;
    if(r.status==='completed')counts.completed++;
    if(r.status==='expired')counts.expired++;
    if(r.status==='cancelled' && r.cancellationRole)counts[r.cancellationRole+'Cancelled']++;
    if(r.firstBidAt && r.createdAt)first.push((r.firstBidAt.toMillis()-r.createdAt.toMillis())/1000);
    if(r.riderId)riders.set(r.riderId,(riders.get(r.riderId)||0)+1);
    for(const uid of Object.keys(r.bids||{}))drivers.add(uid);
  }
  for(const e of earnings){
    counts.grossCents+=e.grossCents;counts.feesCents+=e.deductionCents;counts.payoutCents+=e.amountCents;
    const tier=e.estimate?.fee?.tier||'Legacy';tiers[tier]=(tiers[tier]||0)+1;
    if(Number.isFinite(e.estimate?.estimatedNetCents))net.push(e.estimate.estimatedNetCents);
    if(Number.isFinite(e.activeSeconds))driving.push(e.activeSeconds);
  }
  first.sort((a,b)=>a-b);
  const avg=a=>a.length?a.reduce((s,n)=>s+n,0)/a.length:null;
  const mid=Math.floor(first.length/2);
  const adjustedFees=counts.feesCents+adjustments.reduce((a,v)=>a+v.feeCents,0);
  const adjustedPayout=counts.payoutCents+adjustments.reduce((a,v)=>a+v.payoutCents,0);
  return {...counts,adjustedFeesCents:adjustedFees,adjustedPayoutCents:adjustedPayout,adjustmentCount:adjustments.length,offersPerRequest:rides.length?counts.offers/rides.length:null,fillRate:rides.length?counts.awards/rides.length:null,
    completionRate:counts.awards?counts.completed/counts.awards:null,firstBidMedianSeconds:first.length?(first[mid]+first[Math.floor((first.length-1)/2)])/2:null,
    firstBidP90Seconds:first[Math.ceil(.9*first.length)-1]??null,repeatRiders:[...riders.values()].filter(n=>n>1).length,activeBidders:drivers.size,
    averageFareCents:earnings.length?counts.grossCents/earnings.length:null,tiers,averageEstimatedNetCents:avg(net),averageMeasuredDrivingSeconds:avg(driving),measuredOnlineSeconds:null};
}
async function handle(input,auth,workspace){
  const db=workspace.db;
  if(input.op==='driverFeeProgress'){
    if(workspace.role!=='driver')denied();
    return db.runTransaction(async tx=>({schedule:(await active(tx,db)),activity:await qualification(tx,db,auth.uid,Date.now())}));
  }
  if(workspace.fixtureRole || !(await isAccountAdmin(auth)))denied();
  const ptr=db.doc('feePolicy/active'),draft=db.doc('feePolicy/draft');
  if(['feeDriver','feeRide','feeAdjustment'].includes(input.op)){
    if(!/^[\w-]{1,128}$/.test(input.id||''))throw new HttpsError('invalid-argument','Invalid record.');
    if(input.op==='feeDriver')return db.runTransaction(async tx=>{
      const p=await active(tx,db),activity=await qualification(tx,db,input.id,Date.now());
      const s=p.services.standard||p.defaultSchedule;
      return {activity,tier:s.tiers.findLast(t=>activity.rides>=t.rides||activity.gross>=t.gross).name,promotion:s.override||null};
    });
    return db.runTransaction(async tx=>{
      const id=input.id,adjust=db.doc('feeAdjustments/'+id);
      const [ride,earning,previous,owner]=await Promise.all([tx.get(db.doc('rideRequests/'+id)),tx.get(db.doc('earnings/'+id)),tx.get(adjust),tx.get(db.doc('feePolicy/owner'))]);
      if(input.op==='feeRide')return {bid:ride.get('acceptedBid.quote')||null,estimate:earning.get('estimate')||null,adjustment:previous.data()||null,canAdjust:owner.get('uid')===auth.uid && earning.get('simulated')===true};
      if(owner.get('uid')!==auth.uid)denied();
      if(previous.exists)return {ok:true};
      const reason=String(input.reason||'').trim();
      if(!reason||reason.length>500||ride.get('status')!=='completed'||earning.get('simulated')!==true)throw new HttpsError('failed-precondition','A completed simulated settlement and reason are required.');
      const entry=db.doc('driverDiscovery/'+earning.get('driverId')+'/qualification/'+id);
      const event=await tx.get(entry);
      tx.create(adjust,{rideId:id,simulated:true,kind:'full_refund',feeCents:-earning.get('deductionCents'),payoutCents:-earning.get('amountCents'),grossCents:-earning.get('grossCents'),actor:auth.uid,reason,at:stamp()});
      if(event.exists)tx.update(entry,{eligible:false});
      return {ok:true};
    });
  }
  if(input.op==='pilotMetrics'){
    const from=Date.parse(input.from),to=Date.parse(input.to);
    if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from||to-from>93*86400000)throw new HttpsError('invalid-argument','Select up to 93 days.');
    const rows=(await db.collection('rideRequests').where('createdAt','>=',new Date(from)).where('createdAt','<',new Date(to)).get()).docs;
    const selected=rows.filter(d=>!input.market || input.market==='all' || (d.get('market')||'unrecorded')===input.market);
    const adjustments=await Promise.all(selected.filter(d=>d.get('status')==='completed').map(d=>db.doc('feeAdjustments/'+d.id).get()));
    const earnings=await Promise.all(selected.filter(d=>d.get('status')==='completed').map(d=>db.doc('earnings/'+d.id).get()));
    return summarize(selected.map(d=>d.data()),earnings.filter(d=>d.get('simulated')===true).map(d=>d.data()),adjustments.filter(d=>d.exists).map(d=>d.data()));
  }
  return db.runTransaction(async tx=>{
    const [pointer,d,owner]=await Promise.all([tx.get(ptr),tx.get(draft),tx.get(db.doc('feePolicy/owner'))]);
    const version=pointer.get('version')||null;
    const current=version?(await tx.get(db.doc('feeVersions/'+version))).data():null;
    const canPublish=owner.get('uid')===auth.uid;
    if(input.op==='feeRead')return {current,draft:d.data()?.policy||null,canPublish};
    if(!canPublish)denied();
    const reason=String(input.reason||'').trim();
    if(!reason || reason.length>500 || input.previous!==version)throw new HttpsError('failed-precondition','Reload the policy and enter a reason.');
    const policy=validate(input.policy);
    if(input.op==='feePublish' && (!require('node:util').isDeepStrictEqual(policy,d.get('policy')) || policy.effectiveAt>Date.now()))throw new HttpsError('failed-precondition','Save and review the current draft first.');
    if(input.op==='feePublish'){
      tx.create(db.doc('feeVersions/'+policy.version),policy);
      tx.set(ptr,{version:policy.version});tx.delete(draft);
    }else tx.set(draft,{policy});
    tx.create(db.collection('feeAudit').doc(),{op:input.op,actor:auth.uid,reason,before:input.op==='feePublish'?current:d.data()?.policy||null,after:policy,at:stamp()});
    return {ok:true};
  });
}
module.exports={handle,summarize};
