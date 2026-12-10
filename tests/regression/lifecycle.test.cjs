const test=require('node:test');
const assert=require('node:assert/strict');
const {fixture}=require('./backend-fixture.cjs');
const base='integrationTests/standard/';
function setup(){const f=fixture(),service=f.load('standardRide');
  f.seed(base+'feePolicy/active',{version:'qa02-v1'});f.seed(base+'feeVersions/qa02-v1',{version:'qa02-v1',currency:'USD',environment:'simulation',effectiveAt:0,services:{},defaultSchedule:{minimum:600,floor:200,tiers:[{name:'Starter',rides:0,gross:0,bps:1500}]}});
  for(const id of ['driver1','driver2'])f.seed(base+'driverDiscovery/'+id,{eligible:true,online:true,vehicleId:'vehicle-'+id,verifiedPassengerSeats:4,publicName:id,publicVehicleLabel:'QA test vehicle',efficiency:25,price:4,pickupMiles:1,pickupMinutes:5});
  let sequence=0;
  const call=(operation,uid,fields={},key)=>service.operate({operation,rideId:'qa02-ride',key:key||'qa02-'+(++sequence),...fields},{auth:f.auth(uid,uid==='rider'?'rider':'driver')});
  const create=fields=>call('create','rider',{pickup:'Pickup, Bakersfield, CA 93312',dropoff:'Destination, Bakersfield, CA 93309',passengerMiles:8,tripMinutes:20,paymentMethod:'sim-default',...fields});
  const bid=async(uid,cents=2000,extra={})=>{const fields={cents,economicsVersion:2,approach:{miles:1,minutes:5},...extra};const preview=await call('quote',uid,fields);return call('bid',uid,{...fields,confirmEstimate:preview.estimateId});};
  return {...f,call,create,bid};
}
test('competing offers, one award, authoritative lifecycle, receipt amounts and completion replay',async()=>{
  const f=setup();await f.run(async()=>{
    await f.create();assert.ok(f.read(base+'driverDiscovery/driver1/offers/qa02-ride'));
    await f.bid('driver1',2000);await f.bid('driver2',2200);
    const before=f.read(base+'rideRequests/qa02-ride');assert.deepEqual(Object.values(before.bids).map(b=>b.quote.totalCents),[2000,2200]);
    const results=await Promise.allSettled([f.call('accept','rider',{driverId:'driver1',revision:1}),f.call('accept','rider',{driverId:'driver2',revision:1})]);
    assert.equal(results.filter(row=>row.status==='fulfilled').length,1);
    assert.equal(f.read(base+'rideRequests/qa02-ride').driverId,'driver1');
    await assert.rejects(f.call('completed','driver1'),{code:'failed-precondition'});
    await assert.rejects(f.call('availability','driver1',{online:false}),{code:'failed-precondition'});
    for(const step of ['en_route','arrived','in_progress'])await f.call(step,'driver1');
    await f.call('completed','driver1',{},'completion');await f.call('completed','driver1',{},'completion');
    await assert.rejects(f.call('completed','driver1',{},'completion-new'),{code:'failed-precondition'});
    const payment=f.read(base+'payments/qa02-ride'),earning=f.read(base+'earnings/qa02-ride');
    assert.equal(payment.amountCents,2000);assert.equal(earning.amountCents,1700);assert.equal(earning.deductionCents,300);
    assert.equal(earning.driverId,'driver1');assert.equal(f.read(base+'rideRequests/qa02-ride').acceptedBid.quote.feeVersion,'qa02-v1');
    assert.equal(f.entries().filter(([p])=>p.startsWith(base+'earnings/')).length,1);
    assert.equal(f.read(base+'driverDiscovery/driver2/bidHistory/qa02-ride').state,'Not selected');
  });
});
test('withdrawn, expired and stale revision offers are rejected; declined payment never awards',async()=>{
  const f=setup();await f.run(async()=>{await f.create();await f.bid('driver1');
    await assert.rejects(f.call('accept','rider',{driverId:'driver1',revision:0}),{code:'failed-precondition'});
    await assert.rejects(f.call('accept','rider',{driverId:'driver1',revision:1,paymentMethod:'sim-declined'}),{code:'failed-precondition'});
    assert.equal(f.read(base+'rideRequests/qa02-ride').status,'bidding');
    await f.call('withdraw','driver1',{expectedRevision:1});
    await assert.rejects(f.call('accept','rider',{driverId:'driver1',revision:1}),{code:'failed-precondition'});
    await f.bid('driver2');const ride=f.read(base+'rideRequests/qa02-ride');f.seed(base+'rideRequests/qa02-ride',{...ride,expiresAt:Date.now()-1});
    await assert.rejects(f.call('accept','rider',{driverId:'driver2',revision:1}),{code:'failed-precondition'});
  });
});
test('rider proposed fare permits match and counter; automatic bidding stays opt-in',async()=>{
  const f=setup();await f.run(async()=>{await f.create({proposedFareCents:1800});await f.bid('driver1',1800);await f.bid('driver2',2200);
    assert.equal(f.read(base+'rideRequests/qa02-ride').status,'bidding');
    await assert.rejects(f.bid('driver1',2000,{automatic:true,automaticPolicyVersion:1}),{code:'failed-precondition'});
    assert.equal(f.read(base+'rideRequests/qa02-ride').driverId,undefined);
  });
});
test('cancellation attribution, safety exemption and replay remain distinct from declining',async()=>{
  const f=setup();await f.run(async()=>{await f.create();await f.call('decline','driver2');assert.equal(f.entries().filter(([p])=>p.startsWith(base+'rideCancellations/')).length,0);
    await f.bid('driver1');await f.call('accept','rider',{driverId:'driver1',revision:1});
    await f.call('cancel','driver1',{reasonCode:'safety_concern',comment:''},'cancel');
    await f.call('cancel','driver1',{reasonCode:'safety_concern',comment:''},'cancel');
    const record=f.read(base+'rideCancellations/qa02-ride');assert.equal(record.actorRole,'driver');assert.equal(record.classification,'safety_related');assert.equal(record.attributable,false);
    assert.equal(f.entries().filter(([p])=>p.startsWith(base+'rideCancellations/')).length,1);
  });
});
test('scheduled selection, reconfirmation and inability do not prematurely start transportation',async()=>{
  const f=setup();await f.run(async()=>{await f.create({scheduledPickupAtMs:Date.now()+3*3600000});await f.bid('driver1');await f.bid('driver2',2300);
    await f.call('accept','rider',{driverId:'driver1',revision:1});assert.equal(f.read(base+'rideRequests/qa02-ride').status,'confirmed');
    assert.equal(f.read(base+'standardActiveDrivers/driver1'),undefined);
    await f.call('confirmReservation','driver1');assert.equal(f.read(base+'rideRequests/qa02-ride').reservation.confirmedByDriver,true);
    await assert.rejects(f.call('en_route','driver1'),{code:'failed-precondition'});
    await f.call('cancel','driver1',{reasonCode:'mechanical_issue',comment:''});assert.equal(f.read(base+'rideRequests/qa02-ride').reservation.driverUnable,true);
    assert.equal(f.read(base+'rideRequests/qa02-ride').status,'confirmed');
  });
});
test('admin solicits replacement, passenger approves changed fare and only replacement driver settles',async()=>{
  const f=setup(),administration=f.load('adminOperations');await f.run(async()=>{
    await f.create({scheduledPickupAtMs:Date.now()+3*3600000});await f.bid('driver1');await f.call('accept','rider',{driverId:'driver1',revision:1});
    await f.call('cancel','driver1',{reasonCode:'mechanical_issue',comment:''});
    const input={op:'operationsStartReplacement',rideId:'qa02-ride',reason:'QA isolated replacement'};
    await administration.handle(input,{auth:f.auth('admin','admin')},f.workspace(f.auth('admin','admin')));
    await f.bid('driver2',2300);
    await assert.rejects(f.call('acceptReplacement','rider',{driverId:'driver2',revision:1,approveMaterialChange:false}),{code:'failed-precondition'});
    await f.call('acceptReplacement','rider',{driverId:'driver2',revision:1,approveMaterialChange:true});
    let ride=f.read(base+'rideRequests/qa02-ride');assert.equal(ride.driverId,'driver2');
    f.seed(base+'rideRequests/qa02-ride',{...ride,reservation:{...ride.reservation,pickupAtMs:Date.now()+60000}});
    for(const step of ['en_route','arrived','in_progress','completed'])await f.call(step,'driver2');
    assert.equal(f.read(base+'earnings/qa02-ride').driverId,'driver2');
    assert.equal(f.read(base+'payments/qa02-ride').amountCents,2300);
    assert.equal(f.entries().filter(([p])=>p.startsWith(base+'earnings/')).length,1);
  });
});
test('pre-award cancellation, reported no-show and changed replay input stay correctly classified',async()=>{
  const beforeAward=setup();await beforeAward.run(async()=>{await beforeAward.create();await beforeAward.call('cancel','rider',{reasonCode:'plans_changed',comment:''},'cancel');
    const record=beforeAward.read(base+'rideCancellations/qa02-ride');assert.equal(record.classification,'pre_award_rider_withdrawal');assert.equal(record.driverAwarded,false);assert.equal(record.attributable,false);
    await assert.rejects(beforeAward.call('cancel','rider',{reasonCode:'other',comment:'Changed request'},'cancel'),{code:'already-exists'});
  });
  const awarded=setup();await awarded.run(async()=>{await awarded.create();await awarded.bid('driver1');await awarded.call('accept','rider',{driverId:'driver1',revision:1});
    await awarded.call('cancel','driver1',{reasonCode:'passenger_absent',comment:''});
    const record=awarded.read(base+'rideCancellations/qa02-ride');assert.equal(record.classification,'reported_no_show');assert.notEqual(record.classification,'confirmed_no_show');assert.equal(record.attributable,false);
  });
});
