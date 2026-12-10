const test=require('node:test');
const assert=require('node:assert/strict');
const {fixture}=require('./backend-fixture.cjs');
test('health exceptions classify authoritative states without altering transportation records',()=>{
  const f=fixture(),health=f.load('operationalHealth'),now=Date.now();
  const rows={rides:[{id:'completed',status:'completed',stripeIntentId:'pi_1',closedAt:now-3600000},{id:'stalled',status:'awarded',awardedAt:now-7200000}],transactions:[],presence:[{id:'driver',online:true,updatedAt:now-600000}],push:[{id:'event',status:'failed'}]};
  const before=JSON.stringify(rows);const issues=health.classify(rows,now);
  assert.deepEqual(issues.map(row=>row.type),['missing_settlement','ride_stalled','stale_presence','push_failed']);assert.equal(JSON.stringify(rows),before);
});
test('invocation spike threshold, same-bucket deduplication and unavailable metrics use mocked Monitoring only',async()=>{
  const f=fixture(),health=f.load('operationalHealth'),now=Date.now();
  await f.run(async()=>{
    f.seed('integrationTests/standard/operationalConfig/invocationSpike',{minimumCalls:100,baselineMultiplier:5});
    global.fetch=async url=>({ok:true,json:async()=>url.includes('execution_count')?{timeSeries:[{metric:{labels:{status:'ok'}},points:[{interval:{endTime:new Date(now-60000).toISOString()},value:{int64Value:'1000'}}]}]}:{timeSeries:[]}});
    assert.equal((await health.checkInvocationSpike(now)).spike,true);await health.checkInvocationSpike(now);
    assert.equal(f.read('integrationTests/standard/operationalAlerts/invocation_spike_webWorkspace').count,1);
    f.seed('integrationTests/standard/operationalConfig/invocationSpike',{minimumCalls:2000,baselineMultiplier:5});assert.equal((await health.checkInvocationSpike(now)).spike,false);
    global.fetch=async()=>({ok:false,status:403});assert.equal((await health.checkInvocationSpike(now)).state,'unavailable');
  });
});
test('administration denies participant access before running risk, financial or health queries',async()=>{
  const f=fixture(),admin=f.load('adminOperations');
  await f.run(async()=>{for(const op of ['systemHealth','riskReporting','marketplacePerformance'])await assert.rejects(admin.handle({op},{auth:f.auth('rider','rider')},f.workspace(f.auth('rider','rider'))),{code:'permission-denied'});});
  const finance=f.load('financialOperations');await f.run(async()=>{await assert.rejects(finance.handle({op:'financialOverview'},f.auth('rider','rider')),{code:'permission-denied'});});
});
test('new accounts have no fabricated rating',()=>{
  const f=fixture(),reputation=f.load('reputation');assert.deepEqual(reputation.publicSummary({get:()=>undefined}),{rating:null,ratingCount:0});
});
test('administrative account names use bounded authoritative batches with honest missing fallbacks',async()=>{
  const f=fixture(),names=f.load('adminDisplayNames');
  f.seed('driverDiscovery/driver',{publicName:'Stan Roy'});f.seed('users/rider',{displayName:'QA Rider'});f.seed('driverApplications/application',{webApplication:{fields:{name:'Application Name'}}});
  const result=await names.namesFor(['driver','rider','application','missing','driver']);
  assert.deepEqual(result,{driver:'Stan Roy',rider:'QA Rider',application:'Application Name'});
});
test('fuel monitoring reads the canonical bounded cache, not the simulation workspace',async()=>{
  const f=fixture(),health=f.load('operationalHealth'),calls=[];
  const query={orderBy:value=>{calls.push(value);return query;},startAt:value=>{calls.push(value);return query;},endAt:value=>{calls.push(value);return query;},limit:value=>{calls.push(value);return query;},get:async()=>({docs:[]})};
  f.db.collection=path=>{calls.push(path);return query;};await health.fuelCacheQuery();
  assert.equal(calls[0],'vehicleEconomicsCache');assert.equal(calls.at(-1),10);assert.ok(!calls[0].includes('integrationTests'));
});
