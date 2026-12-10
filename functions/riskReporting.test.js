const test=require('node:test');
const assert=require('node:assert/strict');
const {report,unionHours}=require('./riskReporting');
const hour=3600000;
test('overlapping intervals union per driver',()=>{
  assert.equal(unionHours([{driver:'a',start:0,end:hour},{driver:'a',start:hour/2,end:hour*2},{driver:'b',start:0,end:hour}]),3);
  assert.equal(unionHours([]),null);
});
test('future reservation award does not count as driving and modes stay separate',()=>{
  const base={drivers:[],applications:[],vehicles:[],cancellations:[],incidents:[],dates:{start:hour,end:hour*10,from:'2026-12-01',to:'2026-12-02'},mode:'simulation',truncated:false};
  const value=report({...base,rides:[{id:'future',simulated:true,status:'confirmed',driverId:'a',awardedAt:hour,reservation:{pickupAtMs:hour*20}},
    {id:'done',simulated:true,status:'completed',driverId:'a',enRouteAt:hour*2,completedAt:hour*3,passengerMiles:10,tripMinutes:20,market:'Bakersfield',acceptedBid:{quote:{totalCents:2000,pickupMiles:2}}},
    {id:'sandbox',stripeIntentId:'pi_1',status:'completed',passengerMiles:100}]});
  assert.equal(value.overview.assignedHours,1);
  assert.equal(value.overview.completedRides,1);
  assert.equal(value.overview.estimatedPassengerMiles,10);
  assert.equal(value.hours.passenger,null);
  assert.equal(value.overview.onlineHours,null);
  assert.equal(value.overview.measuredMiles,null);
  assert.equal(value.geography[0].serviceArea,'Bakersfield');
});
test('reports contain no passenger street address or communications',()=>{
  const result=report({rides:[{id:'r',simulated:true,status:'completed',pickup:'secret street',riderId:'private-user'}],drivers:[],applications:[],vehicles:[],cancellations:[],incidents:[],dates:{start:0,end:hour,from:'a',to:'b'},mode:'simulation'});
  assert.equal(JSON.stringify(result).includes('secret street'),false);
  assert.equal(JSON.stringify(result).includes('private-user'),false);
});
test('clips assigned intervals and keeps simulation override distinct from credential approval',()=>{
  const value=report({rides:[{id:'r',simulated:true,driverId:'d',status:'completed',enRouteAt:hour,completedAt:hour*4}],
    drivers:[{id:'d',vehicleId:'v',managedVehicles:{v:true},testVehicleOverride:{vehicleId:'v'}}],applications:[],vehicles:[{id:'v',providerId:'d'}],
    cancellations:[],incidents:[],dates:{start:hour*2,end:hour*3,from:'a',to:'b'},mode:'simulation'});
  assert.equal(value.hours.assigned,1);
  const insurance=value.credentials.find(row=>row.type==='insurance');
  assert.equal(insurance.status,'missing');
  assert.equal(insurance.simulationOverride,true);
});
