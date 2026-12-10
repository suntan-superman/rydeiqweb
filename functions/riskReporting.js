const admin = require('firebase-admin');
const {coverage} = require('./accountCoverage');
const {range} = require('./marketplaceAnalytics');
const time = value => Number.isFinite(value) ? value : value?.toMillis?.() || 0;
const number = value => Number.isFinite(value) ? value : null;
const average = values => values.length ? values.reduce((a,b)=>a+b,0)/values.length : null;
const total = values => values.length ? values.reduce((a,b)=>a+b,0) : null;
const modeOf = ride => ride.stripeIntentId || ride.paymentMethod === 'stripe-test' ? 'stripe_test' : ride.simulated === true ? 'simulation' : 'unclassified';

// Union by provider prevents concurrent ride records from multiplying exposure hours.
function unionHours(intervals) {
  if (!intervals.length) return null;
  let duration=0;
  const providers=new Set(intervals.map(row=>row.driver));
  for (const driver of providers) {
    const sorted=intervals.filter(row=>row.driver===driver).sort((a,b)=>a.start-b.start);
    let start=sorted[0].start,end=sorted[0].end;
    for (const interval of sorted.slice(1)) {
      if (interval.start<=end) end=Math.max(end,interval.end);
      else {duration+=end-start;start=interval.start;end=interval.end;}
    }
    duration+=end-start;
  }
  return (duration/3600000);
}

function report({rides,drivers,applications,vehicles,cancellations,incidents,dates,mode,truncated,unavailable=[]}) {
  const selected=rides.filter(row=>modeOf(row)===mode);
  const linkedIncidents=incidents.filter(row=>selected.some(ride=>ride.id===row.rideId));
  const ids=new Set(selected.map(row=>row.id));
  const completed=selected.filter(row=>row.status==='completed');
  const cancelled=selected.filter(row=>['cancelled','canceled'].includes(row.status));
  const activeDrivers=new Set(selected.filter(row=>row.enRouteAt).map(row=>row.driverId).filter(Boolean));
  const completing=new Set(completed.map(row=>row.driverId).filter(Boolean));
  const intervals={assigned:[],approach:[],waiting:[],passenger:[]};
  const missing={assigned:0,approach:0,waiting:0,passenger:0};
  const interval=(ride,key,start,end)=>{
    const a=time(start),b=time(end);
    if(!ride.driverId||!a||!b||b<a){missing[key]++;return;}
    const left=Math.max(a,dates.start),right=Math.min(b,dates.end);
    if(right>left)intervals[key].push({driver:ride.driverId,start:left,end:right});
  };
  for(const ride of selected.filter(row=>row.driverId)) {
    // Future reservation acceptance is never used as the start of driving exposure.
    interval(ride,'assigned',ride.enRouteAt,ride.completedAt||ride.closedAt);
    const boundaries=[ride.enRouteAt,ride.arrivedAt,ride.startedAt,ride.completedAt||ride.closedAt].map(time);
    const ordered=boundaries.every((value,index)=>!value||boundaries.slice(0,index).every(previous=>!previous||previous<=value));
    interval(ride,'approach',ordered&&ride.enRouteAt,ordered&&ride.arrivedAt);
    interval(ride,'waiting',ordered&&ride.arrivedAt,ordered&&ride.startedAt);
    interval(ride,'passenger',ordered&&ride.startedAt,ordered&&ride.completedAt||ordered&&ride.closedAt);
  }
  const hours=Object.fromEntries(Object.entries(intervals).map(([key,rows])=>[key,unionHours(rows)]));
  const mileage=completed.map(row=>number(row.passengerMiles)).filter(value=>value!==null);
  const pickup=completed.map(row=>number(row.acceptedBid?.quote?.pickupMiles)).filter(value=>value!==null);
  const fares=completed.map(row=>row.acceptedBid?.quote?.totalCents).filter(Number.isSafeInteger);
  const durations=completed.map(row=>number(row.tripMinutes)).filter(value=>value!==null);
  const geography=new Map();
  for(const ride of completed){
    // Use existing service area only. Do not parse or export passenger street addresses.
    const label=ride.market||'Unclassified service area';
    const row=geography.get(label)||{serviceArea:label,city:null,county:null,state:null,completedRides:0,estimatedPassengerMiles:0,grossValueCents:0,mileageSamples:0,fareSamples:0};
    row.completedRides++;
    if(number(ride.passengerMiles)!==null){row.estimatedPassengerMiles+=ride.passengerMiles;row.mileageSamples++;}
    if(Number.isSafeInteger(ride.acceptedBid?.quote?.totalCents)){row.grossValueCents+=ride.acceptedBid.quote.totalCents;row.fareSamples++;}
    geography.set(label,row);
  }
  const credentialRows=[];
  for(const driver of drivers){
    const fields=applications.find(row=>row.id===driver.id)?.webApplication?.fields||{};
    const license=coverage(driver,fields,'license');
    credentialRows.push({providerId:driver.id,vehicleId:null,type:'license',...license,
      eligibility:driver.eligible===true?'Dispatch eligible':'Not dispatch eligible',simulationOverride:!!driver.testVehicleOverride});
    for(const car of vehicles.filter(row=>row.providerId===driver.id))for(const type of ['registration','insurance','inspection'])
      credentialRows.push({providerId:driver.id,vehicleId:car.id,type,...coverage(driver,car.id===driver.vehicleId?fields:{},type,car.id),
        eligibility:car.status||'unrecorded',simulationOverride:driver.testVehicleOverride?.vehicleId===car.id});
  }
  const relevant=cancellations.filter(row=>ids.has(row.rideId));
  const scheduled=selected.filter(row=>row.reservation);
  const incidentsByCategory={};
  for(const row of linkedIncidents){const key=row.category||row.type||'Unclassified';incidentsByCategory[key]=(incidentsByCategory[key]||0)+1;}
  const providers=[...new Set([...activeDrivers,...completing])].map(providerId=>{
    const own=completed.filter(row=>row.driverId===providerId);
    const knownVehicles=[...new Set(own.map(row=>row.acceptedBid?.quote?.vehicleId).filter(Boolean))];
    return {providerId,vehicleId:knownVehicles.length?knownVehicles.join('; '):null,period:`${dates.from} to ${dates.to}`,mode,completedRides:own.length,
      assignedHours:unionHours(intervals.assigned.filter(row=>row.driver===providerId)),onlineHours:null,
      estimatedPassengerMiles:total(own.map(row=>number(row.passengerMiles)).filter(value=>value!==null)),measuredMiles:null,
      licenseStatus:credentialRows.find(row=>row.providerId===providerId&&row.type==='license')?.status||'unavailable',
      licenseExpires:credentialRows.find(row=>row.providerId===providerId&&row.type==='license')?.expires||null,
      vehicleAssignment:own.every(row=>row.acceptedBid?.quote?.vehicleId)?'Accepted snapshot':'Some historical vehicle identifiers unavailable'};
  });
  return {period:{from:dates.from,to:dates.to,zone:'America/Los_Angeles'},mode,truncated,unavailable,
    overview:{registeredDrivers:drivers.length,activeDrivers:activeDrivers.size,driversCompleting:completing.size,
      registeredVehicles:vehicles.length,activeVehicles:selected.filter(row=>row.enRouteAt).length && selected.filter(row=>row.enRouteAt).every(row=>row.acceptedBid?.quote?.vehicleId)
        ? new Set(selected.filter(row=>row.enRouteAt).map(row=>row.driverId+':'+row.acceptedBid.quote.vehicleId)).size:null,completedRides:completed.length,cancelledRides:cancelled.length,
      reservations:scheduled.length,onlineHours:null,assignedHours:hours.assigned,approachHours:hours.approach,
      passengerHours:hours.passenger,estimatedPickupMiles:total(pickup),estimatedPassengerMiles:total(mileage),measuredMiles:null,
      grossValueCents:total(fares),averageDistanceMiles:average(mileage),averageDurationMinutes:average(durations)},
    denominators:{completedFareSamples:fares.length,passengerMileageSamples:mileage.length,pickupMileageSamples:pickup.length,durationEstimateSamples:durations.length,
      assignedIntervalSamples:intervals.assigned.length,selectedRideRecords:selected.length},
    hours,missing,providers,credentials:credentialRows,
    geography:[...geography.values()].map(row=>({...row,estimatedPassengerMiles:row.mileageSamples?row.estimatedPassengerMiles:null,grossValueCents:row.fareSamples?row.grossValueCents:null})),
    reliability:{driverCancellations:relevant.filter(row=>row.actorRole==='driver').length,
      riderCancellations:relevant.filter(row=>row.actorRole==='rider').length,
      driverCancellationRate:selected.filter(row=>row.acceptedBid).length ? relevant.filter(row=>row.actorRole==='driver').length/selected.filter(row=>row.acceptedBid).length:null,
      riderCancellationRate:selected.length?relevant.filter(row=>row.actorRole==='rider').length/selected.length:null,
      lateCancellations:null,confirmedNoShows:relevant.filter(row=>row.reviewStatus==='confirmed'&&row.reasonCode==='passenger_absent').length,
      reservationFulfillmentRate:scheduled.length?scheduled.filter(row=>row.status==='completed').length/scheduled.length:null,
      reportedIncidents:linkedIncidents.length,unclassifiedIncidentRecords:incidents.length-linkedIncidents.length,incidentsByCategory,
      incidentStatuses:linkedIncidents.reduce((all,row)=>{const key=row.status||'unknown';all[key]=(all[key]||0)+1;return all;},{}),
      reviewRecords:relevant.filter(row=>['needs_review','unreviewed'].includes(row.reviewStatus)).map(row=>({id:row.id,rideId:row.rideId,status:row.reviewStatus}))},
    completeness:[
      ['Registered drivers / vehicles','driverDiscovery / accountFleet','measured','Current bounded snapshot; not historical registration counts'],
      ['Online / offline hours','Current availability only','unavailable','No durable online session intervals; current status cannot establish past duration'],
      ['Assigned transportation hours','enRouteAt to completedAt / closedAt','derived','Complete intervals only; clipped to period and unioned per driver'],
      ['Approach / waiting / passenger hours','enRouteAt / arrivedAt / startedAt / completedAt','derived','Missing boundaries excluded, never inferred from route estimates'],
      ['Pickup / passenger mileage','acceptedBid.quote.pickupMiles / passengerMiles','estimated','Completed rides with available route estimates only'],
      ['Measured mileage','GPS history','unavailable','Current position is not a continuous GPS trace'],
      ['Vehicle assignments','Current driver vehicleId / fleet','measured','Current selection only; historical active vehicles unavailable'],
      ['Gross transportation value','Accepted completed fare snapshot','derived','Integer cents; not platform revenue'],
      ['Credentials','accountCoverage version ledger','derived','Current status; recorded dates are not verification; simulation overrides are not insurance approval'],
      ['Incidents','safetyIncidents','measured','Reports and administrative status; allegations are not confirmed findings'],
      ['Geography','Existing ride market','derived','No reverse geocoding; county/state unavailable unless reliably recorded'],
    ].map(([metric,source,classification,limitation])=>({metric,source,classification,period:metric.startsWith('Registered')||metric.startsWith('Credentials')?'Current snapshot':`${dates.from} to ${dates.to}`,limitation}))};
}

async function handle(input,workspace){
  const dates=range(input),mode=input.mode||'simulation';
  if(!['simulation','stripe_test','commercial'].includes(mode))throw new (require('firebase-functions').https.HttpsError)('invalid-argument','Invalid mode.');
  const db=admin.firestore(),root=db.doc('integrationTests/standard');
  const query=(collection,field='createdAt')=>collection.where(field,'>=',admin.firestore.Timestamp.fromMillis(dates.start))
    .where(field,'<',admin.firestore.Timestamp.fromMillis(dates.end)).orderBy(field).limit(501).get();
  const snapshots=await Promise.allSettled([
    query(root.collection('rideRequests')),root.collection('driverDiscovery').limit(101).get(),
    db.collection('driverApplications').limit(101).get(),query(root.collection('rideCancellations')),
    query(db.collection('safetyIncidents')),
  ]);
  const rows=index=>snapshots[index].status==='fulfilled'?snapshots[index].value.docs.slice(0,index===1||index===2?100:500).map(doc=>({id:doc.id,...doc.data()})):[];
  const discovery=rows(1),applications=rows(2);
  const providerIds=[...new Set([...discovery.map(row=>row.id),...applications.map(row=>row.id)])];
  const profiles=providerIds.length?await db.getAll(...providerIds.slice(0,100).map(id=>db.doc('driverDiscovery/'+id))):[];
  const drivers=profiles.map(doc=>({id:doc.id,...doc.data(),...discovery.find(row=>row.id===doc.id)})),vehicles=[];
  let fleetTruncated=false;
  for(let start=0;start<drivers.length;start+=10){const batches=await Promise.all(drivers.slice(start,start+10).map(async driver=>{
    const list=await db.collection(`accountFleet/${driver.id}/vehicles`).limit(11).get();
    if(list.size>10)fleetTruncated=true;
    return list.docs.slice(0,10).map(doc=>({id:doc.id,providerId:driver.id,status:doc.get('status'),label:doc.get('label')||null}));
  }));vehicles.push(...batches.flat());}
  const result=report({rides:rows(0),drivers,applications,vehicles,cancellations:rows(3),
    incidents:rows(4),dates,mode,truncated:providerIds.length>100||fleetTruncated||snapshots.some((r,i)=>r.status==='fulfilled'&&r.value.size>(i===1||i===2?100:500)),
    unavailable:snapshots.flatMap((r,i)=>r.status==='rejected'?[['rides','drivers','applications','cancellations','incidents'][i]]:[])});
  if(result.unavailable.includes('rides')||mode==='commercial'){
    for(const key of Object.keys(result.overview))if(!['registeredDrivers','registeredVehicles'].includes(key))result.overview[key]=null;
    for(const key of Object.keys(result.hours))result.hours[key]=null;
    result.reliability={};
  }
  if(result.unavailable.includes('drivers')){result.overview.registeredDrivers=null;result.overview.registeredVehicles=null;}
  if(result.unavailable.includes('incidents')){result.reliability.reportedIncidents=null;result.reliability.incidentsByCategory={};result.reliability.incidentStatuses={};}
  if(result.unavailable.includes('cancellations')){result.reliability.driverCancellations=null;result.reliability.riderCancellations=null;result.reliability.driverCancellationRate=null;result.reliability.riderCancellationRate=null;}
  if(mode==='commercial')result.unavailable.push('Commercial exposure: no approved commercial source is connected');
  result.accountNames=Object.fromEntries(drivers.map(driver=>[driver.id,driver.publicName||applications.find(row=>row.id===driver.id)?.webApplication?.fields?.name||null]));
  result.vehicleLabels=Object.fromEntries(vehicles.map(car=>[car.providerId+':'+car.id,car.label]));
  return result;
}
module.exports={handle,report,unionHours};
