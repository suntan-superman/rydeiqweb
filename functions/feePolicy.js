'use strict';
const {HttpsError} = require('firebase-functions').https;
const DAY = 86400000;
const policy = {
  version: 'simulation-2026-11-v1', currency: 'USD', environment: 'simulation',
  effectiveAt: Date.UTC(2026,10,29), services: {},
  defaultSchedule: {floor:200, minimum:600, tiers:[
    {name:'Starter',rides:0,gross:0,bps:1500},
    {name:'Regular',rides:25,gross:100000,bps:1200},
    {name:'Pro',rides:75,gross:300000,bps:1000}
  ]}
};
function check(condition, message) {
  if (!condition) throw new HttpsError('failed-precondition',message);
}
const integer = n => Number.isSafeInteger(n) && n >= 0;
function validate(p) {
  check(p && p.environment==='simulation' && p.currency==='USD' && typeof p.version==='string' && /^[\w-]{1,96}$/.test(p.version) && integer(p.effectiveAt),'Invalid simulation policy.');
  check(p.services && typeof p.services==='object' && !Array.isArray(p.services),'Invalid service policies.');
  for(const schedule of [p.defaultSchedule,...Object.values(p.services)]) {
    check(schedule && integer(schedule.floor) && integer(schedule.minimum) && schedule.floor<schedule.minimum && Array.isArray(schedule.tiers) && schedule.tiers.length,'Invalid fee floor, minimum bid or tiers.');
    schedule.tiers.forEach((t,i)=>{
      const prev=schedule.tiers[i-1];
      check(t && typeof t.name==='string' && t.name.length && [t.rides,t.gross,t.bps].every(integer) && t.bps<10000 &&
        (prev ? t.rides>prev.rides && t.gross>prev.gross && t.bps<=prev.bps : !t.rides && !t.gross),'Invalid tier thresholds or rates.');
    });
    if(schedule.override) {
      const o=schedule.override;
      check(integer(o.start) && integer(o.end) && o.end>o.start && integer(o.bps) && o.bps<10000 && integer(o.floor) && o.floor<schedule.minimum && typeof o.reason==='string' && o.reason.trim(),'Invalid promotion.');
    }
  }
  return p;
}
function calculate(p, category, cents, activity, now) {
  validate(p);
  check(p.effectiveAt<=now,'Policy is not effective yet.');
  const s=p.services[category]||p.defaultSchedule;
  if(!integer(cents)||cents<s.minimum) throw new HttpsError('invalid-argument','Minimum bid is $'+(s.minimum/100).toFixed(2)+'. Choose your own fare.');
  const i=s.tiers.findLastIndex(t=>activity.rides>=t.rides || activity.gross>=t.gross);
  const tier=s.tiers[i];
  const promo=s.override && s.override.start<=now && now<s.override.end ? s.override:null;
  const bps=promo?.bps??tier.bps, floor=promo?.floor??s.floor;
  const percent=Number((BigInt(cents)*BigInt(bps)+5000n)/10000n);
  const fee=Math.max(floor,percent);
  check(fee<cents,'Driver payout must be positive.');
  return {category,version:p.version,tier:tier.name,bps,floor,minimum:s.minimum,fee,payout:cents-fee,effectiveBps:Math.round(fee/cents*10000),
    floorApplied:floor>percent,promotion:promo,activity,nextTier:s.tiers[i+1]||null};
}
async function qualification(tx,db,uid,now) {
  const rows=await tx.get(db.collection('driverDiscovery/'+uid+'/qualification').where('at','>',new Date(now-30*DAY)).where('at','<=',new Date(now)));
  return rows.docs.reduce((a,d)=>{
    const v=d.data();
    if(v.eligible===true && v.category==='standard' && v.simulated===true){a.rides++;a.gross+=v.gross;}
    return a;
  },{rides:0,gross:0});
}
async function active(tx,db) {
  const pointer=await tx.get(db.doc('feePolicy/active'));
  check(pointer.exists,'No active simulation fee schedule.');
  const result=await tx.get(db.doc('feeVersions/'+pointer.get('version')));
  return validate(result.data());
}
module.exports={policy,validate,calculate,qualification,active};
