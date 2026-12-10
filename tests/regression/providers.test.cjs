const test=require('node:test');
const assert=require('node:assert/strict');
const {createHmac}=require('node:crypto');
const {fixture}=require('./backend-fixture.cjs');
const base='integrationTests/standard/';
function response(){return {statusCode:200,status(code){this.statusCode=code;return this;},end(){return this;},json(value){this.value=value;return this;}};}
test('signed Stripe webhook validation, duplicate delivery and original-intent replacement isolation',async()=>{
  const f=fixture(),stripe=f.load('stripeTest');process.env.STRIPE_TEST_WEBHOOK_SECRET='whsec_qa02_fixture';process.env.STRIPE_TEST_SECRET_KEY='sk_test_qa02_fixture';
  await f.run(async()=>{
    f.seed(base+'rideRequests/ride-qa02',{stripeIntentId:'pi_new'});
    f.seed(base+'stripeTestTransactions/ride-qa02',{intentId:'pi_new',status:'captured',amountCents:2100});
    let requests=0;global.fetch=async()=>{requests++;return {ok:true,json:async()=>({id:'pi_old',status:'canceled',amount_received:0})};};
    const event={id:'evt_qa02',type:'payment_intent.canceled',livemode:false,data:{object:{id:'pi_old',metadata:{anyryde_ride:'ride-qa02'}}}};
    const rawBody=Buffer.from(JSON.stringify(event)),t=Math.floor(Date.now()/1000);
    const digest=createHmac('sha256',process.env.STRIPE_TEST_WEBHOOK_SECRET).update(t+'.').update(rawBody).digest('hex');
    const bad=response();await stripe.webhook({method:'POST',headers:{},rawBody},bad);assert.equal(bad.statusCode,400);
    for(let i=0;i<2;i++){const res=response();await stripe.webhook({method:'POST',headers:{'stripe-signature':`t=${t},v1=${digest}`},rawBody},res);assert.equal(res.statusCode,200);}
    assert.equal(requests,1);assert.equal(f.read(base+'stripeTestTransactions/ride-qa02').intentId,'pi_new');assert.equal(f.read(base+'stripeTestTransactions/ride-qa02').status,'captured');
  });
});
test('capture, fee recording, cancellation and refund/reversal use stable Stripe idempotency keys (provider mock)',async()=>{
  const f=fixture(),stripe=f.load('stripeTest');process.env.STRIPE_TEST_SECRET_KEY='sk_test_qa02_fixture';
  await f.run(async()=>{
    const requests=[],charges=new Set();
    global.fetch=async(url,options)=>{requests.push({url,key:options.headers['Idempotency-Key'],body:options.body});
      let value;
      if(url.endsWith('/capture')){charges.add(options.headers['Idempotency-Key']);value={id:'pi_qa02',amount_received:2000,latest_charge:'ch_qa02'};}
      else if(url.includes('/charges/'))value={id:'ch_qa02',amount:2000,transfer:'tr_qa02',balance_transaction:{fee:88}};
      else if(url.endsWith('/refunds'))value={id:'re_qa02',amount:2000,status:'succeeded'};
      else if(url.endsWith('/cancel'))value={id:'pi_qa02',status:'canceled'};
      else value={id:'pi_qa02',status:'requires_capture'};
      return {ok:true,json:async()=>value};};
    const ride={stripeIntentId:'pi_qa02',status:'completed',riderId:'rider',driverId:'driver',acceptedBid:{quote:{payoutCents:1700,deductionCents:300,totalCents:2000,feeVersion:'qa02-v1'}}};
    f.seed(base+'rideRequests/ride-qa02',ride);
    const snap=await f.scoped.doc('rideRequests/ride-qa02').get();
    await stripe.rideChanged({before:{data:()=>({status:"in_progress"})},after:snap},{params:{rideId:'ride-qa02'}});await stripe.rideChanged({before:{data:()=>({status:"in_progress"})},after:snap},{params:{rideId:'ride-qa02'}});
    assert.equal(charges.size,1);const tx=f.read(base+'stripeTestTransactions/ride-qa02');assert.equal(tx.processingCostCents,88);assert.equal(tx.payoutCents,1700);assert.equal(tx.platformFeeCents,300);assert.equal(tx.transferId,'tr_qa02');
    await stripe.handle({op:'refund',rideId:'ride-qa02'},{auth:f.auth('admin','admin')});
    const refund=requests.find(row=>row.url.endsWith('/refunds'));const body=new URLSearchParams(refund.body);assert.equal(body.get('reverse_transfer'),'true');assert.equal(body.get('refund_application_fee'),'true');assert.equal(refund.key,'anyryde-refund-ride-qa02');
    f.seed(base+'rideRequests/cancel-qa02',{...ride,status:'cancelled'});await stripe.rideChanged({before:{data:()=>({status:'awarded'})},after:await f.scoped.doc('rideRequests/cancel-qa02').get()},{params:{rideId:'cancel-qa02'}});
    assert.equal(f.read(base+'stripeTestTransactions/cancel-qa02').status,'void');assert.ok(requests.find(row=>row.key==='anyryde-void-cancel-qa02'));
  });
});
test('private messages associate with the correct ride, deduplicate and reject outsiders; calls cannot dial arbitrary input (mock)',async()=>{
  const f=fixture(),communications=f.load('rideCommunications');
  f.seed(base+'rideRequests/ride-qa02',{status:'awarded',riderId:'rider',driverId:'driver'});
  await f.run(async()=>{
    const input={rideId:'ride-qa02',key:'message-1',body:'QA fixture message'};
    assert.equal((await communications.send(input,f.auth('rider','rider'))).created,true);
    assert.equal((await communications.send(input,f.auth('rider','rider'))).created,false);
    await communications.send({...input,key:'message-2'},f.auth('driver','driver'));
    assert.equal(f.notifications.length,2);
    await assert.rejects(communications.list(input,f.auth('outsider','rider')),{code:'permission-denied'});
    await assert.rejects(communications.call(input,f.auth('outsider','rider')),{code:'permission-denied'});
    process.env.TWILIO_ACCOUNT_SID='AC'+'a'.repeat(32);process.env.TWILIO_AUTH_TOKEN='fixture';process.env.TWILIO_FROM_NUMBER='+15555550100';
    f.seed(base+'rideContacts/ride-qa02',{bookingPhone:'+15555550101',passengerPhone:'+15555550101'});f.seed('driverDiscovery/driver',{contactPhone:'+15555550102'});
    global.fetch=async(_url,options)=>{const body=new URLSearchParams(options.body);assert.equal(body.get('To'),'+15555550101');assert.ok(body.get('Twiml').includes('+15555550102'));assert.ok(!body.get('Twiml').includes('911'));return {ok:true,json:async()=>({sid:'CA_fixture',status:'queued'})};};
    await communications.call({rideId:'ride-qa02',phone:'911',targetNumber:'911'},f.auth('rider','rider'));
    f.seed(base+'rideRequests/ride-qa02',{status:'completed',riderId:'rider',driverId:'driver'});await assert.rejects(communications.send(input,f.auth('rider','rider')),{code:'permission-denied'});
  });
});
test('authorized reservation replacement, release failure, payment failure and readiness guards (Stripe mock)',async()=>{
  for(const scenario of ['success','cancel-fails','authorization-fails','not-ready']){
  const f=fixture(),stripe=f.load('stripeTest');process.env.STRIPE_TEST_SECRET_KEY='sk_test_qa02_fixture';
  const q={totalCents:2100,deductionCents:315,payoutCents:1785,feeVersion:'qa02-v1',serviceCategory:'standard'};
  const original={quote:{...q,totalCents:2000,deductionCents:300,payoutCents:1700},revision:1};
  f.seed(base+'rideRequests/ride-qa02',{status:'confirmed',driverId:'old-driver',riderId:'rider',version:1,paymentMethod:'stripe-test',paymentState:'stripe_test_authorized',stripeIntentId:'pi_old',acceptedBid:original,
    reservation:{pickupAtMs:Date.now()+3600000,policy:{bufferMinutes:30},replacement:{phase:'bidding',requestedAtMs:Date.now(),expiresAt:Date.now()+60000,invitedDrivers:['new-driver'],bids:{'new-driver':{driverId:'new-driver',quote:q,revision:1}}}}});
  f.seed(base+'stripeTestDrivers/new-driver',{accountId:'acct_new'});f.seed(base+'driverDiscovery/new-driver',{eligible:true,online:true,vehicleId:'car-new',verifiedPassengerSeats:4});
  f.seed(base+'stripeTestReservations/ride-qa02',{riderId:'rider',driverId:'old-driver',revision:1,paymentMethodId:'pm_qa02',customerId:'cus_qa02',connectedAccountId:'acct_old'});
  await f.run(async()=>{
    const events=[];let oldStatus='requires_capture';
    global.fetch=async(url,options)=>{let value;
      if(url.includes('/v2/core/accounts/'))value={configuration:{recipient:{capabilities:{stripe_balance:{stripe_transfers:{status:'active'}}}}}};
      else if(url.includes('/accounts/'))value={id:'acct_new',details_submitted:scenario!=='not-ready',payouts_enabled:true,requirements:{currently_due:[]}};
      else if(url.endsWith('/pi_old/cancel')){events.push('cancel-original');if(scenario==='cancel-fails')return {ok:false,json:async()=>({error:{message:'Fixture cancellation failed'}})};oldStatus='canceled';value={id:'pi_old',status:'canceled'};}
      else if(url.endsWith('/payment_intents')&&options.method==='POST'){events.push('authorize-replacement');const body=new URLSearchParams(options.body);assert.equal(body.get('transfer_data[destination]'),'acct_new');assert.equal(body.get('amount'),'2100');value={id:'pi_new',status:scenario==='authorization-fails'?'requires_payment_method':'requires_capture'};}
      else value={id:'pi_old',status:oldStatus,metadata:{anyryde_ride:'ride-qa02'}};
      return {ok:true,json:async()=>value};};
    const input={op:'reserveReplacement',rideId:'ride-qa02',driverId:'new-driver',revision:1,approveMaterialChange:true};
    if(scenario!=='success'){
      await assert.rejects(stripe.handle(input,{auth:f.auth('rider','rider')}),{code:'failed-precondition'});
      assert.equal(f.read(base+'rideRequests/ride-qa02').driverId,'old-driver');
      if(scenario==='cancel-fails'){assert.equal(f.read(base+'rideRequests/ride-qa02').stripeIntentId,'pi_old');assert.equal(f.read(base+'stripeTestReservationRecoveries/ride-qa02').status,'cancellation_failed');}
      if(scenario==='authorization-fails'){assert.equal(f.read(base+'rideRequests/ride-qa02').paymentState,'stripe_test_payment_action_required');assert.equal(f.read(base+'stripeTestReservationRecoveries/ride-qa02').status,'action_required');}
      if(scenario==='not-ready')assert.equal(events.length,0);
      return;
    }
    await stripe.handle(input,{auth:f.auth('rider','rider')});await stripe.handle(input,{auth:f.auth('rider','rider')});
    assert.deepEqual(events,['cancel-original','authorize-replacement']);
    assert.equal(f.read(base+'rideRequests/ride-qa02').driverId,'new-driver');assert.equal(f.read(base+'rideRequests/ride-qa02').stripeIntentId,'pi_new');
    assert.equal(f.read(base+'stripeTestReservationRecoveries/ride-qa02').status,'completed');
    assert.equal(f.read(base+'stripeTestReservations/ride-qa02').connectedAccountId,'acct_new');
  });
  }
});
test('administrator messaging filters recipients, denies outsiders and deduplicates sends without real push',async()=>{
  const f=fixture(),communications=f.load('adminCommunications');
  f.seed('driverDiscovery/online-driver',{online:true,publicName:'QA Online'});f.seed('driverDiscovery/offline-driver',{online:false,publicName:'QA Offline'});
  await f.run(async()=>{
    const input={op:'preview',target:{kind:'online'},body:'QA fixture message',channels:['in_app','push']};
    await assert.rejects(communications.handle(input,{auth:f.auth('outsider','driver')}),{code:'permission-denied'});
    assert.equal((await communications.handle(input,{auth:f.auth('admin','admin')})).recipientCount,1);
    const send={...input,op:'send',key:'qa02-message'};
    const first=await communications.handle(send,{auth:f.auth('admin','admin')});const duplicate=await communications.handle(send,{auth:f.auth('admin','admin')});
    assert.equal(first.recipientCount,1);assert.equal(duplicate.duplicate,true);assert.equal(f.notifications.length,1);
  });
});
