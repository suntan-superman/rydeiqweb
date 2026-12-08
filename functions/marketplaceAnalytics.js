const admin = require('firebase-admin');
const {https} = require('firebase-functions');

const fail = message => { throw new https.HttpsError('invalid-argument', message); };
const root = () => admin.firestore().doc('integrationTests/standard');
const time = value => value?.toMillis?.() || (Number.isFinite(value) ? value : 0);
const number = value => Number.isFinite(value) ? value : null;
const sum = values => values.reduce((total, value) => total + value, 0);
const average = values => values.length ? sum(values) / values.length : null;
const percentile = (values, fraction) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a,b) => a-b);
  return sorted[Math.ceil(sorted.length * fraction)-1];
};
const ratio = (part, whole) => whole ? part / whole : null;
const local = ms => {
  const parts = new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',
    year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23',weekday:'short'})
    .formatToParts(new Date(ms));
  return Object.fromEntries(parts.map(part => [part.type,part.value]));
};
const localDate = ms => {const p=local(ms);return `${p.year}-${p.month}-${p.day}`;};
const startOfPacificDate = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) fail('Enter a valid date.');
  const noon = Date.parse(value+'T12:00:00Z');
  if (!Number.isFinite(noon) || localDate(noon)!==value) fail('Enter a valid date.');
  const utc = Date.parse(value+'T00:00:00Z');
  const p = local(utc);
  const displayed = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:00:00Z`);
  return utc + (utc-displayed);
};
function range(input) {
  const today=localDate(Date.now());
  const daysAgo=n=>localDate(Date.now()-n*86400000);
  const preset=input.period || 'last7';
  const from=preset==='today'?today:preset==='yesterday'?daysAgo(1):preset==='last30'?daysAgo(29):preset==='custom'?input.from:daysAgo(6);
  const to=preset==='yesterday'?daysAgo(1):preset==='custom'?input.to:today;
  if (!['today','yesterday','last7','last30','custom'].includes(preset) ||
      typeof from!=='string'||typeof to!=='string'||from>to ||
      startOfPacificDate(to)-startOfPacificDate(from)>31*86400000 ||
      startOfPacificDate(to)>startOfPacificDate(today)) fail('Choose a date range of up to 31 days.');
  const next=new Date(to+'T12:00:00Z');next.setUTCDate(next.getUTCDate()+1);
  return {from,to,start:startOfPacificDate(from),end:startOfPacificDate(next.toISOString().slice(0,10))};
}
const city = address => {
  const text=typeof address==='string'?address:address?.address||address?.description||'';
  const parts=text.split(',').map(part=>part.trim());
  return parts.length>=2 ? parts[1].replace(/\s+[A-Z]{2}\s*\d{5}.*/,'') : null;
};
function report(rides,decisions,drivers,presence,dates,mode,truncated,registeredDriverIds=[],cancellationEvents=[],ratingEvents=[]) {
  const rideMode=ride=>ride.paymentMethod==='stripe-test'?'stripe_test':
    ride.paymentMethod?'simulation':'unknown';
  const selected=rides.filter(ride=>mode==='all'||rideMode(ride)===mode);
  const selectedIds=new Set(selected.map(ride=>ride.id));
  const relevantCancellations=cancellationEvents.filter(event=>selectedIds.has(event.rideId));
  const relevantRatings=ratingEvents.filter(event=>selectedIds.has(event.rideId));
  const awarded=selected.filter(ride=>!!ride.acceptedBid || !!ride.awardedAt);
  const completed=awarded.filter(ride=>ride.status==='completed');
  const cancelled=selected.filter(ride=>['cancelled','canceled'].includes(ride.status));
  const expired=selected.filter(ride=>['expired','unfulfilled','no_bids'].includes(ride.status));
  const allBids=selected.flatMap(ride=>Object.entries(ride.bids||{}).map(([driverId,bid])=>({ride,driverId,...bid})));
  const validBids=allBids.filter(bid=>Number.isSafeInteger(bid.quote?.totalCents)&&bid.quote.totalCents>=0);
  const withOffers=selected.filter(ride=>Object.values(ride.bids||{}).some(bid=>Number.isSafeInteger(bid.quote?.totalCents)));
  const firstOffer=selected.map(ride=>{
    if (Object.values(ride.bids||{}).some(bid=>bid.revision>1)) return null;
    const first=Object.values(ride.bids||{}).map(bid=>time(bid.submittedAtMs)).filter(Boolean).sort((a,b)=>a-b)[0];
    return first&&time(ride.createdAt)?(first-time(ride.createdAt))/60000:null;
  }).filter(value=>value!==null&&value>=0);
  const awardTimes=awarded.map(ride=>time(ride.awardedAt)&&time(ride.createdAt)?
    (time(ride.awardedAt)-time(ride.createdAt))/60000:null).filter(value=>value!==null&&value>=0);
  const submittedFares=validBids.map(bid=>bid.quote.totalCents);
  const acceptedFares=awarded.map(ride=>number(ride.acceptedBid?.quote?.totalCents)).filter(value=>value!==null);
  const competing=selected.filter(ride=>Object.values(ride.bids||{}).filter(bid=>Number.isSafeInteger(bid.quote?.totalCents)).length>=2);
  const selectedLowest=awarded.filter(ride=>{
    const fares=Object.values(ride.bids||{}).map(bid=>bid.quote?.totalCents).filter(Number.isSafeInteger);
    return fares.length>=2&&ride.acceptedBid?.quote?.totalCents===Math.min(...fares);
  });
  const awardedCompeting=awarded.filter(ride=>Object.values(ride.bids||{}).filter(bid=>Number.isSafeInteger(bid.quote?.totalCents)).length>=2);
  const proposed=selected.filter(ride=>Number.isSafeInteger(ride.proposedFareCents));
  const proposedAwarded=proposed.filter(ride=>Number.isSafeInteger(ride.acceptedBid?.quote?.totalCents));
  const automatic=validBids.filter(bid=>bid.source==='automatic');
  const manual=validBids.filter(bid=>bid.source!=='automatic');
  const automaticAwards=awarded.filter(ride=>ride.acceptedBid?.source==='automatic');
  const manualAwards=awarded.filter(ride=>ride.acceptedBid?.source!=='automatic');
  const relevantDecisions=decisions.filter(row=>selected.some(ride=>ride.id===row.rideId));
  const scheduled=selected.filter(ride=>!!ride.reservation);
  const scheduledAwarded=scheduled.filter(ride=>!!ride.acceptedBid);
  const participants=new Set(validBids.map(bid=>bid.driverId));
  const awardedDrivers=new Set(awarded.map(ride=>ride.driverId).filter(Boolean));
  const driverCompletion=awardedDrivers.size ? completed.length/awarded.length : null;
  const economic=awarded.map(ride=>ride.acceptedBid?.expenseEstimate || ride.acceptedBid?.quote).filter(Boolean);
  const completeEconomic=economic.filter(row=>Number.isFinite(row.estimatedNetCents)&&Number.isFinite(row.minutes)&&row.minutes>0);
  const breakdown=(key)=>Object.entries(selected.reduce((acc,ride)=>{const label=key(ride);if(label)acc[label]=(acc[label]||0)+1;return acc;},{}))
    .map(([label,count])=>({label,count})).sort((a,b)=>b.count-a.count).slice(0,20);
  return {period:{from:dates.from,to:dates.to,zone:'America/Los_Angeles'},mode,coverage:{rides:selected.length,
    truncated,firstOfferTimes:firstOffer.length,awardTimes:awardTimes.length,economics:completeEconomic.length},
    overview:{requests:selected.length,withOffers:withOffers.length,awarded:awarded.length,completed:completed.length,
      cancelled:cancelled.length,expired:expired.length,
      awardConversion:mode==='all'?ratio(awarded.length,selected.length):null,
      completionRate:ratio(completed.length,awarded.length),
      offersPerRequest:mode==='all'?ratio(validBids.length,selected.length):null,
      firstOfferMedianMinutes:percentile(firstOffer,.5),firstOfferP90Minutes:percentile(firstOffer,.9),
      awardMedianMinutes:percentile(awardTimes,.5)},
    supply:{registered:new Set([...drivers.map(row=>row.id),...registeredDriverIds]).size,
      eligible:drivers.filter(row=>row.eligible===true).length,
      online:drivers.filter(row=>row.online===true).length,
      available:drivers.filter(row=>row.online===true&&row.eligible===true&&presence.some(p=>p.id===row.id&&p.fresh&&!p.rideId)).length,
      active:presence.filter(row=>row.rideId&&row.fresh).length,
      participating:new Set([...participants,...awardedDrivers]).size,submitting:participants.size,
      awarded:awardedDrivers.size,completionRate:driverCompletion},
    pricing:{submittedAverageCents:average(submittedFares),submittedMedianCents:percentile(submittedFares,.5),
      acceptedAverageCents:average(acceptedFares),acceptedMedianCents:percentile(acceptedFares,.5),
      competingRequests:competing.length,averageCompetingSpreadCents:average(competing.map(ride=>{
        const fares=Object.values(ride.bids).map(bid=>bid.quote?.totalCents).filter(Number.isSafeInteger);return Math.max(...fares)-Math.min(...fares);})),
      selectedLowestRate:ratio(selectedLowest.length,awardedCompeting.length),proposedRequests:proposed.length,
      proposedAwarded:proposedAwarded.length,proposedAverageCents:average(proposedAwarded.map(ride=>ride.proposedFareCents)),
      proposedAcceptedAverageCents:average(proposedAwarded.map(ride=>ride.acceptedBid.quote.totalCents)),
      matchingOffers:validBids.filter(bid=>Number.isSafeInteger(bid.ride.proposedFareCents)&&bid.quote.totalCents===bid.ride.proposedFareCents).length,
      alternativeOffers:validBids.filter(bid=>Number.isSafeInteger(bid.ride.proposedFareCents)&&bid.quote.totalCents!==bid.ride.proposedFareCents).length},
    bidding:{automatic:automatic.length,manual:manual.length,automaticAwards:automaticAwards.length,
      manualAwards:manualAwards.length,automaticAwardRate:ratio(automaticAwards.length,automatic.length),
      skipped:relevantDecisions.filter(row=>row.state==='skipped').length,
      failed:relevantDecisions.filter(row=>row.state==='failed').length,
      reasons:Object.entries(relevantDecisions.filter(row=>['skipped','failed'].includes(row.state)).reduce((acc,row)=>{
        const reason=row.reason||'Reason unavailable';acc[reason]=(acc[reason]||0)+1;return acc;},{}))
        .map(([label,count])=>({label,count})).sort((a,b)=>b.count-a.count).slice(0,10)},
    reservations:{requests:scheduled.length,confirmed:scheduledAwarded.length,
      completed:scheduled.filter(ride=>ride.status==='completed').length,
      cancelled:scheduled.filter(ride=>['cancelled','canceled'].includes(ride.status)).length,
      atRisk:scheduled.filter(ride=>['at_risk','replacement_required'].includes(ride.reservation?.monitor?.status)).length,
      replacementRequests:scheduled.filter(ride=>!!ride.reservation?.replacement).length,
      replacementAwards:scheduled.filter(ride=>ride.reservation?.replacement?.phase==='accepted').length,
      unfulfilled:scheduled.filter(ride=>['unfulfilled','expired'].includes(ride.status)).length,
      reconfirmationRate:null,
      onTimeRate:null},
    reliability:{driverCancellations:relevantCancellations.filter(e=>e.actorRole==='driver'&&e.attributable).length,
      riderCancellations:relevantCancellations.filter(e=>e.actorRole==='rider'&&e.attributable).length,
      driverCancellationRate:ratio(relevantCancellations.filter(e=>e.actorRole==='driver'&&e.attributable).length,
        completed.length+relevantCancellations.filter(e=>e.actorRole==='driver'&&e.attributable).length),
      riderCancellationRate:ratio(relevantCancellations.filter(e=>e.actorRole==='rider'&&e.attributable).length,
        completed.length+relevantCancellations.filter(e=>e.actorRole==='rider'&&e.attributable).length),
      confirmedNoShows:relevantCancellations.filter(e=>e.classification==='confirmed_no_show').length,
      lateCancellations:relevantCancellations.filter(e=>e.driverApproaching&&e.driverAwarded).length,
      riderAverageRating:average(relevantRatings.filter(e=>e.targetRole==='rider'&&e.released&&!e.excluded).map(e=>e.stars)),
      driverAverageRating:average(relevantRatings.filter(e=>e.targetRole==='driver'&&e.released&&!e.excluded).map(e=>e.stars)),
      ratingParticipation:ratio(relevantRatings.length,completed.length*2),
      reasons:Object.entries(relevantCancellations.reduce((acc,e)=>{const key=e.reasonLabel||'Unrecorded';acc[key]=(acc[key]||0)+1;return acc;},{})).map(([label,count])=>({label,count})),
      stages:Object.entries(relevantCancellations.reduce((acc,e)=>{const key=e.classification||'Unclassified';acc[key]=(acc[key]||0)+1;return acc;},{})).map(([label,count])=>({label,count})),
      noShowDays:Object.entries(relevantCancellations.filter(e=>e.classification==='confirmed_no_show').reduce((acc,e)=>{
        const day=localDate(time(e.createdAt));acc[day]=(acc[day]||0)+1;return acc;},{})).map(([label,count])=>({label,count})),
      insufficientHistory:completed.length+relevantCancellations.length<20},
    economics:{driverCompensationCents:completed.length?sum(completed.map(ride=>ride.acceptedBid?.quote?.payoutCents||0)):null,
      estimatedEnergyCents:economic.some(row=>Number.isFinite(row.energyCents))?sum(economic.map(row=>row.energyCents).filter(Number.isFinite)):null,
      estimatedWearCents:economic.some(row=>Number.isFinite(row.wearCents))?sum(economic.map(row=>row.wearCents).filter(Number.isFinite)):null,
      estimatedNetCents:completeEconomic.length?sum(completeEconomic.map(row=>row.estimatedNetCents)):null,
      estimatedNetPerHourCents:completeEconomic.length?sum(completeEconomic.map(row=>row.estimatedNetCents))*60/sum(completeEconomic.map(row=>row.minutes)):null},
    demand:{cities:breakdown(ride=>city(ride.pickup)),days:breakdown(ride=>local(time(ride.createdAt)).weekday),
      hours:breakdown(ride=>local(time(ride.createdAt)).hour+':00'),
      service:breakdown(ride=>ride.reservation?'Scheduled':'Immediate'),
      daily:breakdown(ride=>localDate(time(ride.createdAt)))},
    drilldown:selected.slice(0,100).map(ride=>({id:ride.id,createdAt:time(ride.createdAt),
      status:ride.status,scheduled:!!ride.reservation,mode:rideMode(ride),
      offers:Object.values(ride.bids||{}).length}))};
}
async function handle(input, workspace) {
  const dates=range(input);
  const mode=input.mode||'all';
  if (!['all','simulation','stripe_test'].includes(mode)) fail('Invalid data mode.');
  const db=admin.firestore(),r=root();
  const [rides,decisions,drivers,presence,applications,cancellations,ratings]=await Promise.all([
    r.collection('rideRequests').where('createdAt','>=',admin.firestore.Timestamp.fromMillis(dates.start))
      .where('createdAt','<',admin.firestore.Timestamp.fromMillis(dates.end)).orderBy('createdAt').limit(1001).get(),
    r.collection('automaticBidDecisions').where('startedAt','>=',admin.firestore.Timestamp.fromMillis(dates.start))
      .where('startedAt','<',admin.firestore.Timestamp.fromMillis(dates.end)).orderBy('startedAt').limit(1001).get(),
    r.collection('driverDiscovery').limit(501).get(),db.collection('opsDriverPresence').limit(501).get(),
    db.collection('driverApplications').limit(501).get(),
    r.collection('rideCancellations').where('createdAt','>=',admin.firestore.Timestamp.fromMillis(dates.start))
      .where('createdAt','<',admin.firestore.Timestamp.fromMillis(dates.end)).orderBy('createdAt').limit(1001).get(),
    r.collection('rideRatings').where('submittedAt','>=',admin.firestore.Timestamp.fromMillis(dates.start))
      .where('submittedAt','<',admin.firestore.Timestamp.fromMillis(dates.end)).orderBy('submittedAt').limit(1001).get(),
  ]);
  const rows=rides.docs.slice(0,1000).map(doc=>({id:doc.id,...doc.data()}));
  const now=Date.now();
  return report(rows,decisions.docs.slice(0,1000).map(doc=>doc.data()),
    drivers.docs.slice(0,500).map(doc=>({id:doc.id,...doc.data()})),
    presence.docs.slice(0,500).map(doc=>({id:doc.id,...doc.data(),fresh:now-time(doc.get('updatedAt'))<120000})),
    dates,mode,rides.size>1000||decisions.size>1000||drivers.size>500||presence.size>500||applications.size>500||cancellations.size>1000||ratings.size>1000,
    applications.docs.slice(0,500).map(doc=>doc.id),
    cancellations.docs.slice(0,1000).map(doc=>({id:doc.id,...doc.data()})),
    ratings.docs.slice(0,1000).map(doc=>({id:doc.id,...doc.data()})));
}
module.exports={handle,report,range};
