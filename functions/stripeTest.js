const admin = require('firebase-admin');
const {https} = require('firebase-functions');
const {createHmac, createHash, timingSafeEqual} = require('node:crypto');
const {testWorkspace, isAccountAdmin} = require('./testWorkspace');
const {operate} = require('./standardRide');

const fail = (code, message) => { throw new https.HttpsError(code, message); };
const validId = value => typeof value === 'string' && /^[\w-]{1,128}$/.test(value);
const root = () => admin.firestore().doc('integrationTests/standard');
const recoveryKey = (rideId, requestedAtMs, driverId, revision, paymentMethodId, sequence) =>
  createHash('sha256').update(JSON.stringify([rideId, requestedAtMs, driverId,
    revision, paymentMethodId, sequence])).digest('hex').slice(0,32);
async function recordRecoveryFailure(rideId, attemptId, type, description) {
  await root().collection('reservationEvents').doc(`${rideId}_${type}_${attemptId}`).create({
    rideId,type,description,createdAt:admin.firestore.FieldValue.serverTimestamp(),
  }).catch(error => {
    if (error.code !== 6 && error.code !== 'already-exists') throw error;
  });
}
function secret() {
  const key = process.env.STRIPE_TEST_SECRET_KEY;
  if (!key?.startsWith('sk_test_')) fail('failed-precondition', 'Stripe test mode is unavailable.');
  return key;
}
function append(body, key, value) {
  if (value == null) return;
  if (Array.isArray(value)) value.forEach(item => append(body,key+'[]',item));
  else if (typeof value === 'object') Object.entries(value).forEach(([name,item]) => append(body,`${key}[${name}]`,item));
  else body.append(key,String(value));
}
async function api(method, path, params, idempotencyKey, account) {
  const query = new URLSearchParams();
  Object.entries(params || {}).forEach(([key,value]) => append(query,key,value));
  const headers = {Authorization:'Bearer '+secret(), 'Stripe-Version':'2024-06-20'};
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  if (account) headers['Stripe-Account'] = account;
  const url = 'https://api.stripe.com/v1/'+path + (method==='GET' && query.size?'?'+query:'');
  const response = await fetch(url,{method,headers:method==='GET'?headers:{...headers,'Content-Type':'application/x-www-form-urlencoded'},
    ...(method==='GET'?{}:{body:query})});
  const data = await response.json();
  if (!response.ok) fail('failed-precondition',data.error?.message || 'Stripe test request failed.');
  return data;
}
async function createConnectedAccount(uid, email) {
  const response = await fetch('https://api.stripe.com/v2/core/accounts', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + secret(),
      'Stripe-Version': '2026-11-18.endive',
      'Idempotency-Key': 'anyryde-driver-v2-' + uid,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      contact_email: email,
      display_name: 'AnyRyde Driver',
      identity: {country: 'us', entity_type: 'individual'},
      configuration: {recipient: {capabilities: {stripe_balance: {stripe_transfers: {requested: true}}}}},
      defaults: {responsibilities: {fees_collector: 'application', losses_collector: 'application'}},
      dashboard: 'express', metadata: {anyryde_uid: uid},
    }),
  });
  const value = await response.json();
  if (!response.ok) fail('failed-precondition', value.error?.message || 'Stripe test onboarding failed.');
  return value;
}
async function createOnboardingLink(accountId) {
  const response = await fetch('https://api.stripe.com/v2/core/account_links', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + secret(),
      'Stripe-Version': '2026-11-18.endive',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({account:accountId,use_case:{type:'account_onboarding',
      account_onboarding:{refresh_url:'https://anyryde.com/account',
        return_url:'https://anyryde.com/account'}}}),
  });
  const value = await response.json();
  if (!response.ok) fail('failed-precondition',value.error?.message || 'Stripe test onboarding link unavailable.');
  return value;
}
async function customer(uid, email) {
  const ref = root().collection('stripeTestCustomers').doc(uid);
  const saved = await ref.get();
  if (saved.exists) return saved.get('customerId');
  const value = await api('POST','customers',{email,metadata:{anyryde_uid:uid}},'anyryde-customer-'+uid);
  await ref.set({customerId:value.id,mode:'test',createdAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
  return value.id;
}
async function driverAccount(uid, email) {
  const ref = root().collection('stripeTestDrivers').doc(uid);
  const saved = await ref.get();
  if (saved.exists) return saved.get('accountId');
  const value = await createConnectedAccount(uid,email);
  await ref.set({accountId:value.id,mode:'test',createdAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
  return value.id;
}
async function connectedStatus(uid) {
  const ref = root().collection('stripeTestDrivers').doc(uid);
  const saved = await ref.get();
  if (!saved.exists) return {status:'not_started'};
  const accountId = saved.get('accountId');
  const [account,recipientResponse] = await Promise.all([
    api('GET','accounts/'+accountId),
    fetch('https://api.stripe.com/v2/core/accounts/'+accountId+'?include%5B0%5D=configuration.recipient', {
      headers:{Authorization:'Bearer '+secret(),'Stripe-Version':'2026-11-18.endive'},
    }),
  ]);
  const recipient = await recipientResponse.json();
  if (!recipientResponse.ok) fail('failed-precondition',recipient.error?.message || 'Stripe recipient status unavailable.');
  const transfers = recipient.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status || 'inactive';
  const status = {
    status: account.details_submitted && transfers === 'active' && account.payouts_enabled
      ? 'ready' : 'onboarding',
    accountId: account.id,
    detailsSubmitted: !!account.details_submitted,
    payoutsEnabled: !!account.payouts_enabled,
    chargesEnabled: !!account.charges_enabled,
    transfers,
    cardPayments: account.capabilities?.card_payments || 'inactive',
    requirementsDue: account.requirements?.currently_due || [],
    disabledReason: account.requirements?.disabled_reason || null,
  };
  await ref.set({...status, checkedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
  return status;
}
async function replaceAuthorizedReservation(input, context, ride, bid, status, savedRef) {
  const db = admin.firestore(), uid = context.auth.uid, rideId = input.rideId;
  const rideRef = root().collection('rideRequests').doc(rideId);
  const recoveryRef = root().collection('stripeTestReservationRecoveries').doc(rideId);
  const material = bid.quote.totalCents !== ride.get('acceptedBid')?.quote?.totalCents ||
    bid.quote.serviceCategory !== ride.get('acceptedBid')?.quote?.serviceCategory;
  if (material && !input.approveMaterialChange)
    fail('failed-precondition','Review and explicitly approve the changed fare before switching drivers.');
  const q = bid.quote;
  if (!Number.isSafeInteger(q.totalCents) || q.totalCents < 50 ||
      !Number.isSafeInteger(q.deductionCents) || q.deductionCents < 0 || q.deductionCents > q.totalCents)
    fail('failed-precondition','Invalid replacement fee snapshot.');
  const claim = await db.runTransaction(async tx => {
    const [current, stored, prior] = await Promise.all([
      tx.get(rideRef),tx.get(savedRef),tx.get(recoveryRef)]);
    const replacement = current.get('reservation')?.replacement;
    if (prior.get('status') === 'completed' && replacement?.acceptedDriverId === input.driverId &&
        prior.get('replacementRevision') === input.revision && current.get('riderId') === uid)
      return {completed:true};
    if (!current.exists || current.get('riderId') !== uid || current.get('status') !== 'confirmed' ||
        replacement?.phase !== 'bidding' || replacement.expiresAt <= Date.now() ||
        replacement.requestedAtMs !== ride.get('reservation').replacement.requestedAtMs ||
        replacement.bids?.[input.driverId]?.revision !== input.revision ||
        !stored.exists || stored.get('riderId') !== uid ||
        !['stripe_test_authorized','stripe_test_pending_replacement','stripe_test_payment_action_required'].includes(current.get('paymentState')))
      fail('failed-precondition','Reservation or replacement offer changed.');
    if (prior.exists && ['processing','authorized'].includes(prior.get('status')) &&
        (prior.get('replacementDriverId') !== input.driverId || prior.get('replacementRevision') !== input.revision ||
         prior.get('paymentMethodId') !== stored.get('paymentMethodId')))
      fail('failed-precondition','Another replacement payment attempt is in progress.');
    if (prior.exists && !['processing','authorized','action_required','cancellation_failed'].includes(prior.get('status')))
      fail('failed-precondition','Review the current replacement payment state.');
    if (prior.get('status') === 'processing' && prior.get('leaseUntilMs') > Date.now())
      fail('aborted','Replacement payment is already in progress. Please wait.');
    if (prior.get('status') === 'authorized')
      return {readyToAward:true,attemptId:prior.get('attemptId'),newIntentId:prior.get('newIntentId')};
    const resume = ['processing','authorized'].includes(prior.get('status'));
    const sequence = resume ? prior.get('sequence') : (prior.get('sequence') || 0) + 1;
    const attemptId = resume ? prior.get('attemptId') : recoveryKey(rideId,replacement.requestedAtMs,
      input.driverId,input.revision,stored.get('paymentMethodId'),sequence);
    const previousIntentId = current.get('stripeIntentId') || prior.get('previousIntentId');
    if (!/^pi_[\w]+$/.test(previousIntentId || ''))
      fail('failed-precondition','Original test authorization reference is unavailable.');
    tx.set(recoveryRef,{attemptId,sequence,status:'processing',leaseUntilMs:Date.now()+120000,previousIntentId,
      newIntentId:resume ? prior.get('newIntentId') || null : null,
      originalDriverId:current.get('driverId'),originalBid:current.get('acceptedBid'),
      replacementDriverId:input.driverId,replacementRevision:input.revision,
      paymentMethodId:stored.get('paymentMethodId'),customerId:stored.get('customerId'),
      replacementQuote:q,connectedAccountId:status.accountId,
      requestedAtMs:replacement.requestedAtMs,updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
    return {attemptId,previousIntentId,sequence,paymentMethodId:stored.get('paymentMethodId'),
      customerId:stored.get('customerId')};
  });
  if (claim.completed) return {rideId,operation:'acceptReplacement',alreadyAccepted:true};
  if (claim.readyToAward) {
    const existingIntent = await api('GET','payment_intents/'+claim.newIntentId);
    if (existingIntent.status !== 'requires_capture' || existingIntent.livemode ||
        existingIntent.metadata?.anyryde_replacement !== claim.attemptId) {
      await db.runTransaction(async tx => {
        const [current,recovery] = await Promise.all([tx.get(rideRef),tx.get(recoveryRef)]);
        if (current.get('status') === 'confirmed' && recovery.get('attemptId') === claim.attemptId &&
            recovery.get('status') === 'authorized') {
          tx.update(recoveryRef,{status:'action_required',errorCode:'authorization_expired'});
          tx.update(rideRef,{paymentState:'stripe_test_payment_action_required',
            'reservation.paymentReadiness':'action_required'});
        }
      });
      fail('failed-precondition','Replacement test authorization is no longer valid. Choose a test card and retry.');
    }
    return operate({operation:'acceptReplacement',rideId,
      key:'replacement-'+claim.attemptId,driverId:input.driverId,revision:input.revision,
      approveMaterialChange:input.approveMaterialChange},context);
  }
  let previous;
  try {
    previous = await api('GET','payment_intents/'+claim.previousIntentId);
    if (previous.livemode || previous.metadata?.anyryde_ride !== rideId ||
        !['requires_capture','canceled'].includes(previous.status))
      fail('failed-precondition','Original authorization cannot be released; no replacement was awarded.');
    if (previous.status === 'requires_capture')
      previous = await api('POST','payment_intents/'+claim.previousIntentId+'/cancel',
        {cancellation_reason:'requested_by_customer'},'anyryde-replacement-release-'+claim.previousIntentId);
    if (previous.status !== 'canceled') fail('failed-precondition','Original authorization was not released.');
  } catch (error) {
    await recoveryRef.set({status:'cancellation_failed',errorCode:error.code || 'stripe_error',
      updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
    await recordRecoveryFailure(rideId,claim.attemptId,'replacement_release_failed',
      'Original test authorization could not be released. The original driver remains assigned.').catch(() => {});
    throw error;
  }
  await db.runTransaction(async tx => {
    const [current, recovery] = await Promise.all([tx.get(rideRef),tx.get(recoveryRef)]);
    if (recovery.get('attemptId') !== claim.attemptId || current.get('status') !== 'confirmed')
      fail('failed-precondition','Replacement changed while releasing the authorization.');
    if (current.get('stripeIntentId') === claim.previousIntentId)
      tx.update(rideRef,{stripeIntentId:admin.firestore.FieldValue.delete(),
        paymentState:'stripe_test_pending_replacement','reservation.paymentReadiness':'pending_replacement'});
    tx.set(root().collection('stripeTestReservationHistory').doc(rideId+'_'+claim.previousIntentId),{
      rideId,intentId:claim.previousIntentId,driverId:recovery.get('originalDriverId'),
      quote:recovery.get('originalBid')?.quote || null,status:'canceled_for_replacement',
      canceledAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
    tx.set(root().collection('stripeTestAuthorizations').doc(claim.previousIntentId),{
      status:'canceled_for_replacement',canceledAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
  });
  let intent;
  try {
    intent = await api('POST','payment_intents',{amount:q.totalCents,currency:'usd',
      customer:claim.customerId,payment_method:claim.paymentMethodId,capture_method:'manual',
      payment_method_types:['card'],
      confirm:true,off_session:true,application_fee_amount:q.deductionCents,
      transfer_data:{destination:status.accountId},metadata:{anyryde_ride:rideId,
        anyryde_rider:uid,anyryde_driver:input.driverId,anyryde_revision:String(input.revision),
        anyryde_fee_version:q.feeVersion || q.policy || 'unknown',anyryde_replacement:claim.attemptId}},
      'anyryde-replacement-authorize-'+claim.attemptId);
    if (intent.status !== 'requires_capture')
      fail('failed-precondition','Replacement test payment needs attention; no driver was reassigned.');
  } catch (error) {
    if (intent?.id && intent.status !== 'canceled')
      await api('POST','payment_intents/'+intent.id+'/cancel',{},
        'anyryde-replacement-failed-void-'+claim.attemptId).catch(() => {});
    await db.runTransaction(async tx => {
      const [current,recovery] = await Promise.all([tx.get(rideRef),tx.get(recoveryRef)]);
      if (recovery.get('attemptId') === claim.attemptId && current.get('status') === 'confirmed') {
        tx.update(recoveryRef,{status:'action_required',errorCode:error.code || 'payment_failed'});
        tx.update(rideRef,{paymentState:'stripe_test_payment_action_required',
          'reservation.paymentReadiness':'action_required'});
      }
    });
    await recordRecoveryFailure(rideId,claim.attemptId,'replacement_payment_action_required',
      'Replacement test authorization failed after the original hold was released. Passenger payment action is required.').catch(() => {});
    throw error;
  }
  const authRef=root().collection('stripeTestAuthorizations').doc(intent.id);
  try {
    await recoveryRef.set({newIntentId:intent.id},{merge:true});
    await db.runTransaction(async tx => {
      const [current,recovery] = await Promise.all([tx.get(rideRef),tx.get(recoveryRef)]);
      if (current.get('status') !== 'confirmed' || recovery.get('attemptId') !== claim.attemptId ||
          recovery.get('status') !== 'processing' || current.get('reservation')?.replacement?.phase !== 'bidding')
        fail('failed-precondition','Replacement changed before authorization was saved.');
      tx.set(authRef,{rideId,riderId:uid,driverId:input.driverId,revision:input.revision,
        amountCents:q.totalCents,feeCents:q.deductionCents,feeVersion:q.feeVersion || q.policy || 'unknown',
        status:'authorized',replacementAttemptId:claim.attemptId,
        authorizedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
      tx.update(recoveryRef,{status:'authorized',newIntentId:intent.id,
        authorizedAt:admin.firestore.FieldValue.serverTimestamp()});
    });
  } catch (error) {
    await api('POST','payment_intents/'+intent.id+'/cancel',{},
      'anyryde-replacement-save-void-'+claim.attemptId).catch(() => {});
    throw error;
  }
  try {
    return await operate({operation:'acceptReplacement',rideId,
      key:'replacement-'+claim.attemptId,driverId:input.driverId,revision:input.revision,
      approveMaterialChange:input.approveMaterialChange},context);
  } catch (error) {
    const current = await rideRef.get();
    if (current.get('reservation')?.replacement?.acceptedDriverId === input.driverId &&
        current.get('stripeIntentId') === intent.id)
      return {rideId,operation:'acceptReplacement',alreadyAccepted:true};
    await api('POST','payment_intents/'+intent.id+'/cancel',{},
      'anyryde-replacement-award-void-'+claim.attemptId).catch(() => {});
    await db.runTransaction(async tx => {
      const [latest,recovery] = await Promise.all([tx.get(rideRef),tx.get(recoveryRef)]);
      if (latest.get('status') === 'confirmed' && recovery.get('attemptId') === claim.attemptId &&
          latest.get('reservation')?.replacement?.phase === 'bidding') {
        tx.update(recoveryRef,{status:'action_required',errorCode:'award_failed'});
        tx.update(rideRef,{paymentState:'stripe_test_payment_action_required',
          'reservation.paymentReadiness':'action_required'});
      }
    });
    await recordRecoveryFailure(rideId,claim.attemptId,'replacement_award_failed',
      'Replacement authorization was voided because the driver award failed. Passenger payment action is required.').catch(() => {});
    throw error;
  }
}
async function authorizeDueReservations() {
  const now = Date.now();
    const rides = await root().collection('rideRequests')
      .where('reservation.pickupAtMs','>=',now - 3600000)
      .where('reservation.pickupAtMs','<=',now + 25 * 3600000)
      .orderBy('reservation.pickupAtMs').limit(200).get();
  for (const doc of rides.docs) {
    const ride = doc.data(), reservation = ride.reservation;
      if (ride.status !== 'confirmed' || !reservation || ride.paymentMethod !== 'stripe-test' ||
        ride.paymentState !== 'stripe_test_pending_authorization' ||
        reservation.pickupAtMs - now > (reservation.policy?.paymentLeadMinutes ?? 120) * 60000 ||
        reservation.pickupAtMs < now - 3600000) continue;
    const stored = await root().collection('stripeTestReservations').doc(doc.id).get();
    if (!stored.exists || stored.get('driverId') !== ride.driverId ||
        stored.get('riderId') !== ride.riderId || stored.get('revision') !== ride.acceptedBid?.revision) continue;
    let intent;
    try {
      const q = ride.acceptedBid.quote;
      intent = await api('POST','payment_intents',{amount:q.totalCents,currency:'usd',
        customer:stored.get('customerId'),payment_method:stored.get('paymentMethodId'),
        capture_method:'manual',payment_method_types:['card'],confirm:true,off_session:true,
        application_fee_amount:q.deductionCents,
        transfer_data:{destination:stored.get('connectedAccountId')},
        metadata:{anyryde_ride:doc.id,anyryde_rider:ride.riderId,anyryde_driver:ride.driverId,
          anyryde_revision:String(ride.acceptedBid.revision),anyryde_fee_version:q.feeVersion || q.policy || 'unknown'}},
        'anyryde-reservation-'+doc.id+'-'+(stored.get('authorizationAttempt') || 0));
      if (intent.status !== 'requires_capture') throw Error('Test card requires payment attention.');
      await root().collection('stripeTestAuthorizations').doc(intent.id).set({rideId:doc.id,
        riderId:ride.riderId,driverId:ride.driverId,revision:ride.acceptedBid.revision,
        amountCents:q.totalCents,feeCents:q.deductionCents,status:'authorized',
        authorizedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
      await admin.firestore().runTransaction(async tx => {
        const current = await tx.get(doc.ref);
        if (current.get('status') === 'confirmed' && !current.get('stripeIntentId'))
          tx.update(doc.ref,{stripeIntentId:intent.id,paymentState:'stripe_test_authorized',
            'reservation.paymentReadiness':'authorized'});
      });
      const current = await doc.ref.get();
      if (current.get('stripeIntentId') !== intent.id)
        await api('POST','payment_intents/'+intent.id+'/cancel',{},'anyryde-reservation-void-'+doc.id);
    } catch (error) {
      console.warn('Scheduled test authorization failed', {rideId:doc.id,code:error.code || 'provider_error'});
      const current = await doc.ref.get().catch(() => null);
      if (current?.get('stripeIntentId') === intent?.id) continue;
      if (intent?.status === 'requires_capture')
        await api('POST','payment_intents/'+intent.id+'/cancel',{},
          'anyryde-reservation-void-'+doc.id).catch(() => {});
      if (current?.get('status') === 'confirmed' && current.get('paymentState') === 'stripe_test_pending_authorization')
        await doc.ref.update({paymentState:'stripe_test_payment_action_required',
          'reservation.paymentReadiness':'action_required'}).catch(() => {});
    }
  }
  return null;
}

async function handle(input, context) {
  if (!context.auth) fail('unauthenticated','Sign in first.');
  const uid = context.auth.uid;
  const workspace = await testWorkspace(context.auth,false);
  const role = workspace.role;
  if (input.op === 'accountStatus') {
    if (role !== 'driver') fail('permission-denied','Driver only.');
    return connectedStatus(uid);
  }
  if (input.op === 'onboard') {
    if (role !== 'driver') fail('permission-denied','Driver only.');
    const id = await driverAccount(uid,context.auth.token.email);
    const status = await connectedStatus(uid);
    if (status.status === 'ready') return status;
    const link = await createOnboardingLink(id);
    return {...status,url:link.url};
  }
  if (input.op === 'walletSetup') {
    if (role !== 'rider') fail('permission-denied','Rider only.');
    const id = await customer(uid,context.auth.token.email);
    const ephemeral = await api('POST','ephemeral_keys',{customer:id});
    const setup = await api('POST','setup_intents',{customer:id,usage:'off_session',payment_method_types:['card'],
      metadata:{anyryde_uid:uid}},'anyryde-setup-'+uid+'-'+Date.now());
    return {customerId:id,ephemeralKey:ephemeral.secret,setupClientSecret:setup.client_secret};
  }
  if (input.op === 'walletMethods') {
    if (role !== 'rider') fail('permission-denied','Rider only.');
    const saved = await root().collection('stripeTestCustomers').doc(uid).get();
    if (!saved.exists) return [];
    const methods = await api('GET','payment_methods',{customer:saved.get('customerId'),type:'card',limit:20});
    return methods.data.map(value=>({id:value.id,brand:value.card?.brand,last4:value.card?.last4,
      expMonth:value.card?.exp_month,expYear:value.card?.exp_year}));
  }
  if (input.op === 'driverEarnings') {
    if (role !== 'driver') fail('permission-denied','Driver only.');
    const account = await connectedStatus(uid);
    const balance = await root().collection('stripeTestBalances').doc(uid).get();
    const [transactions,payouts] = await Promise.all([
      root().collection('stripeTestTransactions').where('driverId','==',uid).limit(100).get(),
      root().collection('stripeTestPayouts').where('driverId','==',uid).limit(100).get(),
    ]);
    return {account,availableCents:balance.get('availableCents') || 0,
      pendingCents:balance.get('pendingCents') || 0,
      earnedCents:transactions.docs.filter(doc=>doc.get('status')==='captured').reduce((sum,doc)=>sum+(doc.get('payoutCents') || 0),0),
      payouts:payouts.docs.map(doc=>({id:doc.id,amountCents:doc.get('amountCents'),status:doc.get('status')}))};
  }
  if (input.op === 'prepareAward') {
    if (role !== 'rider' || !validId(input.rideId) || !validId(input.driverId) ||
        !Number.isSafeInteger(input.revision)) fail('invalid-argument','Select a valid offer.');
    const ride = await root().collection('rideRequests').doc(input.rideId).get();
    const bid = ride.get('bids')?.[input.driverId];
    if (!ride.exists || ride.get('riderId')!==uid || ride.get('status')!=='bidding' ||
        ride.get('expiresAt')<=Date.now() || !bid || bid.revision!==input.revision)
      fail('failed-precondition','Offer changed or closed.');
    const driver = await root().collection('stripeTestDrivers').doc(input.driverId).get();
    if (!driver.exists) fail('failed-precondition','Driver must finish Stripe test onboarding first.');
    const status = await connectedStatus(input.driverId);
    if (status.status !== 'ready') fail('failed-precondition','Driver test transfers or payouts are not ready.');
    const customerId = await customer(uid,context.auth.token.email);
    const q = bid.quote;
    if (!Number.isSafeInteger(q?.totalCents) || !Number.isSafeInteger(q?.deductionCents) ||
        q.totalCents < 50 || q.deductionCents < 0 || q.deductionCents > q.totalCents)
      fail('failed-precondition','Invalid accepted fee snapshot.');
    const intent = await api('POST','payment_intents',{amount:q.totalCents,currency:'usd',customer:customerId,
      capture_method:'manual',payment_method_types:['card'],
      application_fee_amount:q.deductionCents,transfer_data:{destination:status.accountId},
      metadata:{anyryde_ride:input.rideId,anyryde_rider:uid,anyryde_driver:input.driverId,
        anyryde_revision:String(input.revision),anyryde_fee_version:q.feeVersion || q.policy || 'unknown'}},
      'anyryde-award-'+input.rideId+'-'+input.driverId+'-'+input.revision);
    await root().collection('stripeTestAuthorizations').doc(intent.id).set({rideId:input.rideId,
      riderId:uid,driverId:input.driverId,revision:input.revision,amountCents:q.totalCents,
      feeCents:q.deductionCents,feeVersion:q.feeVersion || q.policy || 'unknown',
      status:intent.status,createdAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
    const ephemeral = await api('POST','ephemeral_keys',{customer:customerId});
    return {intentId:intent.id,clientSecret:intent.client_secret,customerId,
      ephemeralKey:ephemeral.secret};
  }
  if (input.op === 'reserveAward') {
    if (role !== 'rider' || !validId(input.rideId) || !validId(input.driverId) ||
        !Number.isSafeInteger(input.revision) || !/^pm_[\w]+$/.test(input.paymentMethodId || ''))
      fail('invalid-argument','Select a saved test card and a valid offer.');
    const ride = await root().collection('rideRequests').doc(input.rideId).get();
    const bid = ride.get('bids')?.[input.driverId];
    if (!ride.exists || ride.get('riderId') !== uid || !ride.get('reservation') ||
        ride.get('status') !== 'bidding' || ride.get('expiresAt') <= Date.now() ||
        !bid || bid.revision !== input.revision)
      fail('failed-precondition','Reservation offer changed or closed.');
    const saved = await root().collection('stripeTestCustomers').doc(uid).get();
    if (!saved.exists) fail('failed-precondition','Save a Stripe test card first.');
    const method = await api('GET','payment_methods/'+input.paymentMethodId);
    if (method.customer !== saved.get('customerId') || method.type !== 'card')
      fail('permission-denied','This test card is not saved to your account.');
    const driver = await connectedStatus(input.driverId);
    if (driver.status !== 'ready') fail('failed-precondition','Driver test payouts are not ready.');
    const reservation = root().collection('stripeTestReservations').doc(input.rideId);
    await reservation.set({riderId:uid,driverId:input.driverId,revision:input.revision,
      paymentMethodId:input.paymentMethodId,customerId:saved.get('customerId'),
      connectedAccountId:driver.accountId,mode:'test',createdAt:admin.firestore.FieldValue.serverTimestamp()});
    try { return await operate({operation:'accept',rideId:input.rideId,
        key:'reserve-'+input.driverId+'-'+input.revision,driverId:input.driverId,
        revision:input.revision,paymentMethod:'stripe-test'},context); }
    catch (error) {
      await admin.firestore().runTransaction(async tx => {
        const [currentRide, stored] = await Promise.all([tx.get(ride.ref), tx.get(reservation)]);
        if (currentRide.get('status') === 'bidding' && stored.get('riderId') === uid &&
            stored.get('driverId') === input.driverId && stored.get('revision') === input.revision)
          tx.delete(reservation);
      }).catch(() => {});
      throw error;
    }
  }
  if (input.op === 'reserveReplacement') {
    if (role !== 'rider' || !validId(input.rideId) || !validId(input.driverId) ||
        !Number.isSafeInteger(input.revision) || typeof input.approveMaterialChange !== 'boolean')
      fail('invalid-argument','Select and approve a replacement offer.');
    const ref=root().collection('rideRequests').doc(input.rideId);
    const ride=await ref.get(), replacement=ride.get('reservation')?.replacement;
    const recovery = await root().collection('stripeTestReservationRecoveries').doc(input.rideId).get();
    if (ride.get('riderId') === uid && recovery.get('status') === 'completed' &&
        replacement?.acceptedDriverId === input.driverId &&
        recovery.get('replacementRevision') === input.revision)
      return {rideId:input.rideId,operation:'acceptReplacement',alreadyAccepted:true};
    const bid=replacement?.bids?.[input.driverId];
    if (!ride.exists || ride.get('riderId')!==uid || ride.get('status')!=='confirmed' ||
        ride.get('paymentMethod')!=='stripe-test' ||
        replacement?.phase!=='bidding' || replacement.expiresAt<=Date.now() ||
        !bid || bid.revision!==input.revision)
      fail('failed-precondition','Replacement offer or test payment state changed.');
    const status=await connectedStatus(input.driverId);
    if (status.status!=='ready') fail('failed-precondition','Replacement driver test payouts are not ready.');
    const savedRef=root().collection('stripeTestReservations').doc(input.rideId);
    const old=await savedRef.get();
    if (!old.exists || old.get('riderId')!==uid || old.get('driverId')!==ride.get('driverId'))
      fail('failed-precondition','Original test payment record is unavailable.');
    if (ride.get('stripeIntentId') || recovery.exists)
      return replaceAuthorizedReservation(input,context,ride,bid,status,savedRef);
    await savedRef.update({driverId:input.driverId,revision:input.revision,
      connectedAccountId:status.accountId,authorizationAttempt:(old.get('authorizationAttempt')||0)+1});
    try {return await operate({operation:'acceptReplacement',rideId:input.rideId,
      key:'replacement-'+input.driverId+'-'+input.revision,driverId:input.driverId,
      revision:input.revision,approveMaterialChange:input.approveMaterialChange},context);}
    catch(error){
      await admin.firestore().runTransaction(async tx=>{
        const [current,stored]=await Promise.all([tx.get(ref),tx.get(savedRef)]);
        if (current.get('driverId')===ride.get('driverId') &&
            stored.get('driverId')===input.driverId)
          tx.update(savedRef,{driverId:old.get('driverId'),revision:old.get('revision'),
            connectedAccountId:old.get('connectedAccountId'),
            authorizationAttempt:old.get('authorizationAttempt')||0});
      }).catch(()=>{});
      throw error;
    }
  }
  if (input.op === 'reservationPaymentMethod') {
    if (role !== 'rider' || !validId(input.rideId) || !/^pm_[\w]+$/.test(input.paymentMethodId || ''))
      fail('invalid-argument','Select a saved test card.');
    const ref = root().collection('rideRequests').doc(input.rideId);
    const saved = await root().collection('stripeTestCustomers').doc(uid).get();
    if (!saved.exists) fail('failed-precondition','Save a Stripe test card in Wallet first.');
    const method = await api('GET','payment_methods/'+input.paymentMethodId);
    if (method.customer !== saved.get('customerId') || method.type !== 'card')
      fail('permission-denied','This test card is not saved to your account.');
    await admin.firestore().runTransaction(async tx => {
      const [ride, stored] = await Promise.all([tx.get(ref), tx.get(root().collection('stripeTestReservations').doc(input.rideId))]);
      if (!ride.exists || ride.get('riderId') !== uid || ride.get('status') !== 'confirmed' ||
          ride.get('paymentMethod') !== 'stripe-test' || ride.get('paymentState') !== 'stripe_test_payment_action_required' ||
          !stored.exists || stored.get('riderId') !== uid || ride.get('stripeIntentId'))
        fail('failed-precondition','This reservation does not need a new test card.');
      tx.update(stored.ref,{paymentMethodId:input.paymentMethodId,
        authorizationAttempt:(stored.get('authorizationAttempt') || 0)+1});
      if (ride.get('reservation')?.replacement?.phase !== 'bidding')
        tx.update(ref,{paymentState:'stripe_test_pending_authorization',
          'reservation.paymentReadiness':'pending_authorization'});
    });
    return {updated:true};
  }
  if (input.op === 'commitAward') {
    if (role !== 'rider' || !validId(input.rideId) || !validId(input.driverId) ||
        !Number.isSafeInteger(input.revision) || !/^pi_[\w]+$/.test(input.intentId || ''))
      fail('invalid-argument','Invalid test authorization.');
    const intent = await api('GET','payment_intents/'+input.intentId);
    if (intent.status!=='requires_capture' || intent.metadata.anyryde_ride!==input.rideId ||
        intent.metadata.anyryde_rider!==uid || intent.metadata.anyryde_driver!==input.driverId ||
        Number(intent.metadata.anyryde_revision)!==input.revision)
      fail('failed-precondition','Test payment was not authorized for this offer.');
    const authRef = root().collection('stripeTestAuthorizations').doc(input.intentId);
    await authRef.set({status:'authorized',authorizedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
    try {
      return await operate({operation:'accept',rideId:input.rideId,key:'stripe-'+input.intentId,
        driverId:input.driverId,revision:input.revision,paymentMethod:'stripe-test',
        stripeIntentId:input.intentId},context);
    } catch (e) {
      await api('POST','payment_intents/'+input.intentId+'/cancel',{},'anyryde-void-'+input.intentId)
        .catch(()=>{});
      throw e;
    }
  }
  if (input.op === 'refund') {
    if (!(await isAccountAdmin(context.auth) || workspace.fixtureRole === 'admin') || !validId(input.rideId))
      fail('permission-denied','Administrator required.');
    const ride = await root().collection('rideRequests').doc(input.rideId).get();
    if (!ride.exists || !ride.get('stripeIntentId') || ride.get('status')!=='completed')
      fail('failed-precondition','A completed Stripe test ride is required.');
    const refund = await api('POST','refunds',{payment_intent:ride.get('stripeIntentId'),
      reason:'requested_by_customer',reverse_transfer:true,refund_application_fee:true},
      'anyryde-refund-'+input.rideId);
    await root().collection('stripeTestTransactions').doc(input.rideId).set({refundId:refund.id,
      refundCents:refund.amount,status:'refunded',updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
    return {status:refund.status};
  }
  if (input.op === 'financialVerifyStripe') {
    if (!(await isAccountAdmin(context.auth) || workspace.fixtureRole === 'admin'))
      fail('permission-denied','Administrator required.');
    const records=await root().collection('stripeTestTransactions').orderBy('createdAt','desc').limit(20).get();
    const checks=[];
    for (let start=0; start<records.docs.length; start+=4) {
      const batch=await Promise.all(records.docs.slice(start,start+4).map(async doc => {
      const saved=doc.data();
      if (!/^pi_[\w]+$/.test(saved.intentId || '') || !['captured','refunded'].includes(saved.status)) return null;
      try {
      const intent=await api('GET','payment_intents/'+saved.intentId);
      const charge=intent.latest_charge ? await api('GET','charges/'+intent.latest_charge,{expand:['balance_transaction']}) : null;
      const transferId=charge?.transfer || saved.transferId || null;
      const reversals=saved.status==='refunded' && transferId ? await api('GET','transfers/'+transferId+'/reversals',{limit:20}) : null;
      const differences=[];
      if (intent.livemode || intent.status!=='succeeded') differences.push('PaymentIntent is not a successful sandbox capture');
      if (intent.amount_received!==saved.amountCents) differences.push('Captured amount differs from ledger');
      if (charge && charge.balance_transaction?.fee != null && saved.processingCostCents != null &&
          charge.balance_transaction.fee!==saved.processingCostCents) differences.push('Processing cost differs from Stripe');
      if (charge?.amount_refunded != null && charge.amount_refunded !== (saved.refundCents || 0)) differences.push('Refund amount differs from Stripe');
      if (charge?.transfer && saved.transferId && charge.transfer !== saved.transferId) differences.push('Transfer identifier differs from Stripe');
      if (saved.status==='refunded' && transferId && !(reversals?.data || []).length)
        differences.push('Refund has no observed transfer reversal');
      return {rideId:doc.id,intentId:intent.id,chargeId:charge?.id || null,
        transferId:charge?.transfer || null,transferReversalCount:reversals?.data?.length ?? null,
        refundedCents:charge?.amount_refunded ?? null,
        processingCostCents:charge?.balance_transaction?.fee ?? null,
        status:intent.status,livemode:intent.livemode,differences};
      } catch (error) { return {rideId:doc.id,intentId:saved.intentId,differences:[`Stripe lookup unavailable: ${error.code || 'error'}`]}; }
      }));
      checks.push(...batch.filter(Boolean));
    }
    return {checkedAt:Date.now(),limit:20,checks};
  }
  if (input.op === 'financialSync' || input.op === 'testPayout') {
    if (!(await isAccountAdmin(context.auth) || workspace.fixtureRole === 'admin'))
      fail('permission-denied','Administrator required.');
    if (input.op === 'testPayout') {
      if (!validId(input.driverId) || !validId(input.key) ||
          !Number.isSafeInteger(input.amountCents) || input.amountCents<100)
        fail('invalid-argument','Select a driver and valid test payout amount.');
      const linked=await root().collection('stripeTestDrivers').doc(input.driverId).get();
      if (!linked.exists) fail('failed-precondition','Driver has no test connected account.');
      const balance=await api('GET','balance',{},null,linked.get('accountId'));
      const available=(balance.available || []).find(row=>row.currency==='usd')?.amount || 0;
      if (input.amountCents>available) fail('failed-precondition','Test payout exceeds available balance.');
      const payout=await api('POST','payouts',{amount:input.amountCents,currency:'usd',
        metadata:{anyryde_driver:input.driverId,anyryde_mode:'test'}},
      'anyryde-test-payout-'+input.driverId+'-'+input.key,linked.get('accountId'));
      await root().collection('stripeTestPayouts').doc(payout.id).set({driverId:input.driverId,
        accountId:linked.get('accountId'),amountCents:payout.amount,status:payout.status,
        createdAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
      return {id:payout.id,status:payout.status};
    }
    const accounts=await root().collection('stripeTestDrivers').limit(100).get();
    const balances=[];
    for (const doc of accounts.docs) {
      const accountId=doc.get('accountId');
      const [balance,payouts,status]=await Promise.all([
        api('GET','balance',{},null,accountId),
        api('GET','payouts',{limit:20},null,accountId),
        connectedStatus(doc.id),
      ]);
      const availableCents=(balance.available || []).find(row=>row.currency==='usd')?.amount || 0;
      const pendingCents=(balance.pending || []).find(row=>row.currency==='usd')?.amount || 0;
      balances.push({driverId:doc.id,availableCents,pendingCents,accountStatus:status.status});
      await root().collection('stripeTestBalances').doc(doc.id).set({availableCents,pendingCents,
        updatedAt:admin.firestore.FieldValue.serverTimestamp()});
      for (const payout of payouts.data || []) await root().collection('stripeTestPayouts').doc(payout.id).set({
        driverId:doc.id,accountId,amountCents:payout.amount,status:payout.status,
        arrivalDate:payout.arrival_date || null,updatedAt:admin.firestore.FieldValue.serverTimestamp()},
      {merge:true});
    }
    return {balances};
  }
  fail('invalid-argument','Unknown Stripe test operation.');
}

async function rideChanged(change, context) {
  const before = change.before.data(), after = change.after.data();
  if (before?.status===after?.status) return null;
  if (after?.status === 'cancelled' && !after.stripeIntentId) {
    const recoveryRef = root().collection('stripeTestReservationRecoveries').doc(context.params.rideId);
    const recovery = await recoveryRef.get();
    const pendingIntentId = recovery.get('newIntentId');
    if (recovery.exists && pendingIntentId && recovery.get('status') !== 'completed') {
      const pending = await api('GET','payment_intents/'+pendingIntentId);
      if (pending.status === 'requires_capture')
        await api('POST','payment_intents/'+pendingIntentId+'/cancel',{},
          'anyryde-replacement-cancel-'+pendingIntentId);
      await recoveryRef.set({status:'cancelled',updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
    }
    return null;
  }
  if (!after?.stripeIntentId) return null;
  const intentId = after.stripeIntentId, rideId = context.params.rideId;
  if (after.status==='completed') {
    const intent = await api('POST','payment_intents/'+intentId+'/capture',{},'anyryde-capture-'+rideId);
    const charge = intent.latest_charge ? await api('GET','charges/'+intent.latest_charge,
      {expand:['balance_transaction']}) : null;
    await root().collection('stripeTestTransactions').doc(rideId).set({rideId,mode:'stripe_test',
      intentId,amountCents:intent.amount_received,payoutCents:after.acceptedBid.quote.payoutCents,
      platformFeeCents:after.acceptedBid.quote.deductionCents,
      processingCostCents:charge?.balance_transaction?.fee ?? null,
      transferId:charge?.transfer || null,transferCents:charge?.amount || null,
      connectCostCents:null,payoutStatus:'not_reconciled',
      feeVersion:after.acceptedBid.quote.feeVersion || after.acceptedBid.quote.policy || 'unknown',
      riderId:after.riderId,driverId:after.driverId,status:'captured',
      createdAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
    await change.after.ref.update({paymentState:'stripe_test_captured'});
    await root().collection('payments').doc(rideId).set({status:'stripe_test_captured'},{merge:true});
    await root().collection('earnings').doc(rideId).set({status:'stripe_test_captured'},{merge:true});
  } else if (after.status==='cancelled') {
    const intent = await api('GET','payment_intents/'+intentId);
    if (intent.status==='requires_capture') await api('POST','payment_intents/'+intentId+'/cancel',{},'anyryde-void-'+rideId);
    await root().collection('stripeTestTransactions').doc(rideId).set({rideId,mode:'stripe_test',
      intentId,amountCents:after.acceptedBid.quote.totalCents,
      payoutCents:after.acceptedBid.quote.payoutCents,
      platformFeeCents:after.acceptedBid.quote.deductionCents,
      status:'void',createdAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
  }
  return null;
}

async function webhook(req,res) {
  if (req.method!=='POST') return res.status(405).end();
  const signature = req.headers['stripe-signature'];
  const signing = process.env.STRIPE_TEST_WEBHOOK_SECRET;
  if (!signing?.startsWith('whsec_') || !signature || !req.rawBody) return res.status(400).end();
  const parts = Object.fromEntries(String(signature).split(',').map(item=>item.split('=',2)));
  const timestamp = Number(parts.t);
  if (!Number.isFinite(timestamp) || Math.abs(Date.now()/1000-timestamp)>300 || !parts.v1)
    return res.status(400).end();
  const expected = createHmac('sha256',signing).update(parts.t+'.').update(req.rawBody).digest('hex');
  if (expected.length!==parts.v1.length || !timingSafeEqual(Buffer.from(expected),Buffer.from(parts.v1)))
    return res.status(400).end();
  const event = JSON.parse(req.rawBody.toString('utf8'));
  if (!event.livemode && event.id && event.type?.startsWith('payment_intent.')) {
    const ref = root().collection('stripeTestWebhookEvents').doc(event.id);
    const previous = await ref.get();
    if (!previous.exists) {
      const intent = event.data.object;
      const rideId = intent.metadata?.anyryde_ride;
      if (validId(rideId)) {
        const current = await api('GET','payment_intents/'+intent.id);
        const [ride,saved] = await Promise.all([
          root().collection('rideRequests').doc(rideId).get(),
          root().collection('stripeTestTransactions').doc(rideId).get()]);
        // A canceled authorization from a prior driver must never overwrite
        // reconciliation for the replacement driver's current PaymentIntent.
        if (ride.get('stripeIntentId') === intent.id) {
          const terminal = saved.get('status');
          const status = terminal === 'refunded' ? 'refunded' :
            current.status === 'succeeded' ? 'captured' :
            current.status === 'canceled' ? 'void' : current.status;
          await root().collection('stripeTestTransactions').doc(rideId).set({rideId,mode:'stripe_test',
            intentId:intent.id,status,amountCents:current.amount_received || 0,
            updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
        }
      }
      await ref.create({type:event.type,intentId:intent.id,
        createdAt:admin.firestore.FieldValue.serverTimestamp()}).catch(error=>{
        if (error.code !== 6 && error.code !== 'already-exists') throw error;
      });
    }
  }
  return res.status(200).json({received:true});
}
module.exports = {api,handle,rideChanged,webhook,authorizeDueReservations};
