const test=require('node:test'),assert=require('node:assert/strict');
const {fixture,root}=require('./backend-fixture.cjs');
const defaults=require(require('node:path').join(root,'autoBidPrice')).defaults;
const base='integrationTests/standard/';
test('automatic invitations respect opt-in, trip and pickup limits and event replay',async()=>{
  for(const scenario of ['disabled','trip-limit','pickup-limit']){
    const f=fixture();let routeCalls=0;
    f.mock('./maps',{route:async()=>{routeCalls++;return {miles:100,minutes:10,meters:160934};}});
    const automatic=f.load('automaticBidding');
    f.seed(base+'automaticBidPolicies/driver',{...defaults,enabled:scenario!=='disabled',version:1,maxTripMiles:10,maxPickupMiles:1});
    f.seed(base+'driverDiscovery/driver',{online:true,eligible:true,vehicleId:'vehicle'});
    f.seed('opsDriverPresence/driver',{latitude:35.4,longitude:-119.1,updatedAt:f.timestamp()});
    f.seed(base+'rideRequests/ride-qa02',{status:'bidding',serviceType:'standard',expiresAt:Date.now()+60000,passengerMiles:scenario==='trip-limit'?50:5,tripMinutes:20,pickupPoint:{latitude:35.4,longitude:-119.1}});
    f.seed(base+'driverDiscovery/driver/offers/ride-qa02',{expiresAt:Date.now()+60000,revision:0});
    await f.run(async()=>{const snap=await f.scoped.doc('driverDiscovery/driver/offers/ride-qa02').get();for(let i=0;i<2;i++)await automatic.invitation(snap,{params:{uid:'driver',rideId:'ride-qa02'}});});
    assert.equal(f.read(base+'rideRequests/ride-qa02').status,'bidding');
    if(scenario==='disabled'){assert.equal(f.read(base+'automaticBidDecisions/ride-qa02_driver'),undefined);assert.equal(routeCalls,0);}
    else {assert.equal(f.read(base+'automaticBidDecisions/ride-qa02_driver').state,'skipped');assert.equal(routeCalls,scenario==='trip-limit'?0:1);}
  }
});
