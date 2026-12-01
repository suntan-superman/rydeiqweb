const { testWorkspace, isAccountAdmin, designate } = require('./testWorkspace');
const admin = require('firebase-admin');
const { FieldValue } = require('firebase-admin/firestore');
const { https } = require('firebase-functions');
const fail = (code, message) => {
  throw new https.HttpsError(code, message);
};
const driverKeys = [
  'name',
  'phone',
  'license',
  'licenseState',
  'licenseExpiry',
  'year',
  'make',
  'model',
  'trim',
  'fuel',
  'seats',
  'efficiency',
  'energyPrice',
  'capabilities',
  'preferences',
  'insuranceExpiry',
  'insurance',
  'registration',
  'licenseFile',
  'terms',
];
const riderKeys = ['name', 'phone', 'preferences', 'paymentMethod', 'terms'];
const collections = {
  Applications: 'driverApplications',
  Drivers: 'drivers',
  Accounts: 'users',
  Vehicles: 'driverApplications',
  Rides: 'rideRequests',
  Reliability: 'driver_reliability_scores',
  Fares: 'fareConfiguration',
  Support: 'supportTickets',
  Incidents: 'safetyIncidents',
};
const required = {
  driver: [
    'name',
    'phone',
    'license',
    'licenseState',
    'licenseExpiry',
    'year',
    'make',
    'model',
    'trim',
    'fuel',
    'seats',
    'efficiency',
    'insuranceExpiry',
    'insurance',
    'registration',
    'licenseFile',
    'terms',
  ],
  rider: ['name', 'phone', 'terms'],
};
function validate(role, fields, uid) {
  const allowed = role === 'driver' ? driverKeys : riderKeys;
  for (const [key, value] of Object.entries(fields)) {
    if (
      !allowed.includes(key) ||
      typeof value !== 'string' ||
      value.length > 350
    )
      fail('invalid-argument', 'Invalid application field');
    if (
      ['insurance', 'registration', 'licenseFile'].includes(key) &&
      !new RegExp(
        '^drivers/' +
          uid.replace(/[^a-zA-Z0-9_-]/g, '!') +
          '/documents/' +
          key +
          '-[a-zA-Z0-9-]+[.](pdf|png|jpg|webp)$',
      ).test(value)
    )
      fail('invalid-argument', 'Invalid document reference');
  }
}
function legacy(d) {
  const p = {...d.personal_info,...d.personalInfo},
    v = {...d.vehicle,...d.vehicle_info,...d.vehicleInfo};
  return Object.fromEntries(
    Object.entries({
      name:
        d.displayName || d.name ||
        p.fullName ||
        [p.firstName || d.firstName, p.lastName || d.lastName]
          .filter(Boolean)
          .join(' '),
      phone: d.contactPhone || d.phoneNumber || d.phone || p.phoneNumber || p.phone,
      seats:v.numberOfSeats||v.seats, fuel:v.fuel||v.powertrain, insuranceExpiry:v.insuranceExpiration,
      preferences:typeof d.preferences==='string'?d.preferences:d.preferences?.preferences,
      year: v.year,
      make: v.make,
      model: v.model,
      trim: v.trim,
    })
      .filter(([, v]) => v != null && v !== '')
      .map(([k, v]) => [k, String(v)]),
  );
}
function legacyStatus(d, role) {
  if (role === 'rider') return Object.keys(d).length ? 'complete' : 'draft';
  const closed = [
    'approved',
    'active',
    'rejected',
    'suspended',
    'review_pending',
    'background_check_pending',
    'submitted',
  ];
  return (
    [d.status, d.approvalStatus?.status, d.applicationStatus].find((v) =>
      closed.includes(v),
    ) || (d.onboardingStatus?.completed ? 'review_pending' : 'draft')
  );
}
async function handle(
  input,
  context,
) {
  const { op, role, fields = {}, step = 0, revision = 0, area, id, decision, reason } = input || {};
  if (!context.auth) fail('unauthenticated', 'Sign in first.');
  const uid = context.auth.uid;
  if (op === 'personalRecords') return require('./mobilePersonal').personalRequest(input,context.auth);
  const workspace = await testWorkspace(context.auth, false);
  if (op === 'driverPresence') return require('./operationsPresence').handle(input, context, workspace);
  if (op === 'notificationToken') return require('./notificationDelivery').register(input, context, workspace);
  if (['operations','operationsFile','operationsDecision','operationsRideHistory','operationsLiveDetail'].includes(op)) return require('./adminOperations').handle(input, context, workspace);
  const { profileDb: db, db: rideDb, local, role: testRole, fixtureRole } = workspace;
  if (op === 'access') {
    const accountAdmin = !local && !fixtureRole && await isAccountAdmin(context.auth);
    return { admin: accountAdmin || fixtureRole === 'admin' || (local && context.auth.token.admin === true), canDesignate: accountAdmin };
  }
  if (op === 'designate') {
    if (local || fixtureRole || !(await isAccountAdmin(context.auth)))
      fail('permission-denied', 'Account administrator required.');
    return designate(fields.email, role, uid);
  }
  if (['overview', 'list', 'review', 'application'].includes(op)) {
    const authorized = local ? context.auth.token.admin === true :
      fixtureRole ? fixtureRole === 'admin' : await isAccountAdmin(context.auth);
    if (!authorized) fail('permission-denied', 'Administrator access required.');
    if (op === 'application') {
      if (typeof id !== 'string' || !id || id.includes('/'))
        fail('invalid-argument', 'Invalid application');
      const snap = await db.collection('driverApplications').doc(id).get();
      if (!snap.exists) fail('not-found', 'Application missing');
      const d = snap.data();
      return {
        id,
        name: d.webApplication?.fields?.name || legacy(d).name || id,
        status: d.webApplication?.status || d.status || 'legacy',
        review: {...(d.webApplication?.fields || legacy(d)),...(d.pendingVehicle?.fields?{requestedVehicle:Object.entries(d.pendingVehicle.fields).map(([k,v])=>k+' '+v).join(', ')}:{})},
      };
    }
    if (op === 'overview') {
      const names = ['Applications', 'Accounts', 'Rides', 'Support'];
      return Object.fromEntries(
        await Promise.all(
          names.map(async (n) => [
            n,
            (await db.collection(collections[n]).count().get()).data().count,
          ]),
        ),
      );
    }
    if (op === 'list') {
      if (!Object.hasOwn(collections, area))
        fail('invalid-argument', 'Unknown area');
      const snap = await db.collection(collections[area]).limit(50).get();
      if (area === 'Fares') {
        const config = await db.doc('appConfig/fareRules').get();
        return [...(config.exists ? [config] : []), ...snap.docs].map(
          (doc) => ({
            id: doc.ref.path,
            name: doc.ref.path,
            status: 'Stored configuration',
            detail: Object.entries(doc.data())
              .filter(([, v]) => typeof v === 'number')
              .map(([k, v]) => k + ' ' + v)
              .join(', '),
          }),
        );
      }
      return snap.docs.map((doc) => {
        const d = doc.data(),
          w = d.webApplication?.fields || {},
          v = d.vehicleInfo || d.vehicle_info || {};
        return {
          id: doc.id,
          name: w.name || d.displayName || d.title || d.name || doc.id,
          status: d.webApplication?.status || d.status || '',
          detail:
            area === 'Vehicles'
              ? [
                  w.year || v.year,
                  w.make || v.make,
                  w.model || v.model,
                  w.trim || v.trim,
                ]
                  .filter(Boolean)
                  .join(' ')
              : area === 'Reliability'
                ? String(d.score ?? d.reliabilityScore ?? '')
                : area === 'Rides'
                  ? [d.serviceType, d.paymentState].filter(Boolean).join(' · ')
                  : area === 'Fares'
                    ? Object.entries(d)
                        .filter(([, x]) => typeof x === 'number')
                        .map(([k, x]) => k + ' ' + x)
                        .join(', ')
                    : '',
        };
      });
    }
    if (
      decision === 'needs_changes' &&
      (typeof reason !== 'string' || !reason.trim() || reason.length > 350)
    )
      fail('invalid-argument', 'Explain the required changes.');
    if (
      !['approved', 'needs_changes'].includes(decision) ||
      typeof id !== 'string' ||
      id.includes('/')
    )
      fail('invalid-argument', 'Invalid review');
    if (id===uid) fail('permission-denied','Another administrator must review your application.');
    const ref = db.collection('driverApplications').doc(id);
    await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (s.get('webApplication.status') !== 'submitted')
        fail(
          'failed-precondition',
          'This application is no longer awaiting review.',
        );
      if (
        decision === 'approved' &&
        ['insuranceExpiry', 'licenseExpiry'].some(
          (k) =>
            s.get('webApplication.fields.' + k) <
            new Date().toISOString().slice(0, 10),
        )
      )
        fail(
          'failed-precondition',
          'Renew expired credentials before approval.',
        );
      tx.update(ref, {
        'webApplication.reason':
          decision === 'needs_changes' ? reason.trim() : '',
        'webApplication.status': decision,
        'webApplication.reviewedBy': uid,
        'webApplication.reviewedAt': FieldValue.serverTimestamp(),
      });
    });
    return { status: decision };
  }
  if (
    !['driver', 'rider'].includes(role) ||
    !['load', 'save', 'submit','profile','vehicleChange'].includes(op)
  )
    fail('invalid-argument', 'Unknown workflow');
  const primary = role === 'driver' ? 'driverApplications' : 'users';
  const fallback = role === 'driver' ? 'drivers' : 'riders';
  const { linkedProfile } = require('./mobilePersonal');
  const [profile, secondary] = await Promise.all([linkedProfile(db, primary, uid, context.auth.token), linkedProfile(db, fallback, uid, context.auth.token)]);
  const ref = profile.exists || !secondary.exists ? profile.ref : secondary.ref;
  const linkPending = !profile.exists && !secondary.exists && !!(profile.linkPending || secondary.linkPending);
  if(linkPending && op!=='load') fail('failed-precondition','A historical profile has a matching email but no verified account ID. Contact support to confirm the link.');
  const unpack = (d) => ({
    fields: { ...legacy(d), ...d.webApplication?.fields },
    ...(role==='driver'?{pendingVehicle:d.pendingVehicle?.fields||null,vehicleRevision:d.pendingVehicle?.revision||0}:{}),
    step: d.webApplication?.step || 0,
    revision: d.webApplication?.revision || 0,
    reason: d.webApplication?.reason || '',
    status: d.webApplication?.status || legacyStatus(d, role),
  });
  if (op === 'load') {
    const record={...secondary.data(),...profile.data()}, result=unpack(record);
    result.profileLinkPending=linkPending;
    result.fields.name ||= context.auth.token.name || '';
    const preferences=record.preferences || {};
    result.savedSettings=Object.fromEntries(['home','work','updates','notices','efficiency','price','wearCentsPerMile'].filter(k=>['string','number','boolean'].includes(typeof preferences[k])).map(k=>[k,preferences[k]]));
    result.simulationEnabled = local || testRole === role;
    if(role==='driver'){
      const vehicle={...record.vehicle,...record.vehicle_info,...record.vehicleInfo};
      const trusted=await db.doc('driverDiscovery/'+uid).get();
      const docs={...record.document_upload,...record.documents};
      const outstanding=[];
      if(!['approved','active'].includes(result.status))outstanding.push('Application approval');
      if(!trusted.get('vehicleId'))outstanding.push('Verified dispatch vehicle');
      if(trusted.get('eligible')!==true)outstanding.push('Dispatch eligibility confirmation');
      for(const [label,field,matcher] of [['License','licenseExpiry',/license/i],['Insurance','insuranceExpiry',/insurance/i]]){
        const expiry=result.fields[field];
        if(expiry && String(expiry).slice(0,10)<new Date().toISOString().slice(0,10))outstanding.push(label+' renewal');
        if(!expiry&&!Object.entries(docs).some(([k,v])=>matcher.test(k)&&v?.verified===true))outstanding.push(label+' verification not recorded');
      }
      if(result.fields.registrationExpiry && result.fields.registrationExpiry < new Date().toISOString().slice(0,10))outstanding.push('Registration renewal');
      result.outstanding=outstanding;
      result.verifiedVehicle=trusted.get('vehicleId')||null;
      const project=process.env.GCLOUD_PROJECT;
      result.vehiclePhotos=(Array.isArray(vehicle.photos)?vehicle.photos:[]).filter(value=>{
        try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='firebasestorage.googleapis.com'&&[project+'.appspot.com',project+'.firebasestorage.app'].some(bucket=>u.pathname.startsWith('/v0/b/'+bucket+'/o/'));}catch{return false;}
      }).slice(0,8);
      result.documentTypes=Object.keys(record.documents||{}).filter(k=>record.documents[k]&&/^[a-z_]{1,60}$/i.test(k));
      result.declaredPlate=vehicle.licensePlate||vehicle.plate||null;
    }
    return result;
  }
  if(op==='vehicleChange'){
    const keys=['year','make','model','trim','fuel','seats','plate'];
    if(role!=='driver'||!fields||Object.keys(fields).length!==keys.length||keys.some(k=>typeof fields[k]!=='string'||!fields[k].trim()||fields[k].length>80)||!/^\d{4}$/.test(fields.year)||+fields.year<1900||+fields.year>new Date().getFullYear()+1||!/^([1-9]|1[0-5])$/.test(fields.seats))fail('invalid-argument','Provide vehicle identity, a valid year, plate and 1–15 passenger seats.');
    return db.runTransaction(async tx=>{const snap=await tx.get(ref);if(!snap.exists||!['approved','active'].includes(unpack(snap.data()).status))fail('failed-precondition','Use your application to update a vehicle before approval.');
      if((snap.get('pendingVehicle.revision')||0)!==revision)fail('aborted','Reload the vehicle record before saving.');
      tx.update(ref,{pendingVehicle:{fields,revision:revision+1,submittedAt:FieldValue.serverTimestamp()}});return {revision:revision+1};});
  }
  validate(role, fields, uid);
  if (!Number.isInteger(step) || step < 0 || step > (role === 'driver' ? 7 : 3))
    fail('invalid-argument', 'Invalid step');
  if(op==='profile'){
    if(role!=='rider'||Object.keys(fields).some(k=>!['name','phone','preferences'].includes(k))||!fields.name?.trim()||!/^\+?[\d ()-]{7,20}$/.test(fields.phone||''))fail('invalid-argument','Supply your name and a valid phone number.');
    return db.runTransaction(async tx=>{const snap=await tx.get(ref), current=unpack(snap.data()||{});
      if(current.status!=='complete'||current.revision!==revision)fail('failed-precondition','Reload your current profile before saving.');
      const next={...current,fields:{...current.fields,...fields},revision:revision+1};
      tx.set(ref,{webApplication:{fields:next.fields,revision:next.revision,updatedAt:FieldValue.serverTimestamp()}},{merge:true});return next;});
  }
  if (op === 'submit') {
    const missing = required[role].filter((k) => !fields[k]?.trim());
    if (missing.length)
      fail('invalid-argument', 'Complete: ' + missing.join(', '));
    if (!/^\+?[\d ()-]{7,20}$/.test(fields.phone) || fields.terms !== '2026-11')
      fail('invalid-argument', 'Review phone and agreements.');
    if (role === 'driver') {
      if (
        !/^\d{4}$/.test(fields.year) ||
        +fields.year < 1900 ||
        +fields.year > new Date().getFullYear() + 1 ||
        !Number.isInteger(+fields.seats) ||
        +fields.seats < 1 ||
        +fields.seats > 15 ||
        !(+fields.efficiency > 0) ||
        !Number.isFinite(+fields.efficiency)
      )
        fail(
          'invalid-argument',
          'Review vehicle year, passenger seats and efficiency.',
        );
      for (const k of ['insuranceExpiry', 'licenseExpiry'])
        if (
          !/^\d{4}-\d\d-\d\d$/.test(fields[k]) ||
          fields[k] < new Date().toISOString().slice(0, 10)
        )
          fail(
            'invalid-argument',
            'Supply current license and insurance dates.',
          );
      for (const k of ['insurance', 'registration', 'licenseFile']) {
        const [exists] = await admin
          .storage()
          .bucket(local ? 'demo-anyryde-ar02.appspot.com' : undefined)
          .file(fields[k])
          .exists();
        if (!exists)
          fail('failed-precondition', 'Upload ' + k + ' before submitting.');
      }
    }
  }
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref),
      current = unpack(snap.data() || {});
    if (current.revision !== revision)
      fail('aborted', 'This application changed. Reload before continuing.');
    if (!['draft', 'needs_changes'].includes(current.status))
      fail('failed-precondition', 'This application is closed for editing.');
    const status =
      op === 'submit'
        ? role === 'driver'
          ? 'submitted'
          : 'complete'
        : 'draft';
    const data = {
      fields,
      step,
      revision: revision + 1,
      status,
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (op === 'submit') data.acceptedAt = FieldValue.serverTimestamp();
    tx.set(ref, { webApplication: data }, { merge: true });
    if ((local || testRole === 'rider') && role === 'rider' && op === 'submit' && fields.paymentMethod) {
      if (!['sim-default', 'sim-alternate'].includes(fields.paymentMethod))
        fail('invalid-argument', 'Unknown simulated method');
      tx.set(rideDb.doc('paymentPreferences/' + uid), {
        defaultMethod: fields.paymentMethod,
      });
    }
    return { fields, step, revision: data.revision, status };
  });
}
module.exports = https.onCall(handle);
