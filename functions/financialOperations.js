const admin = require('firebase-admin');
const {https} = require('firebase-functions');
const {isAccountAdmin, testWorkspace} = require('./testWorkspace');

const fail = (code, message) => { throw new https.HttpsError(code, message); };
const root = () => admin.firestore().doc('integrationTests/standard');
const cents = value => Number.isSafeInteger(value) && value >= 0 && value <= 100000000;
const categories = ['payment_processing','stripe_connect','communications','google_maps','firebase_google_cloud',
  'hosting','fuel_pricing','insurance','licensing_regulatory','marketing','professional_services','operations','software','other'];
const {reconcile, totals} = require('./financialReconciliation');

async function handle(input, auth) {
  const workspace = await testWorkspace(auth, false);
  if (!(await isAccountAdmin(auth)) && workspace.fixtureRole !== 'admin')
    fail('permission-denied', 'Administrator required.');
  if (input.op === 'financialExpenseAdd') {
    const amountCents = input.amountCents;
    if (!cents(amountCents) || amountCents === 0 ||
      typeof input.description !== 'string' || !input.description.trim() || input.description.length > 200 ||
      !categories.includes(input.category) ||
      !['fixed','variable'].includes(input.costClass || 'fixed') ||
      !['actual','estimated','projected'].includes(input.valueType || 'actual') ||
      !/^\d{4}-\d{2}-\d{2}$/.test(input.expenseDate || '') ||
      !Number.isFinite(Date.parse(input.expenseDate+'T12:00:00Z')) ||
      new Date(input.expenseDate+'T12:00:00Z').toISOString().slice(0,10) !== input.expenseDate ||
      !/^\d{4}-\d{2}$/.test(input.period || '') ||
      typeof input.vendor !== 'string' || input.vendor.length > 100 ||
      typeof (input.reference || '') !== 'string' || (input.reference || '').length > 120 ||
      typeof (input.notes || '') !== 'string' || (input.notes || '').length > 500)
      fail('invalid-argument', 'Enter a valid expense amount, category and description.');
    const ref = root().collection('operatingExpenses').doc();
    const record = {amountCents, category: input.category, description: input.description.trim(),
      expenseDate: input.expenseDate, period: input.period, vendor: input.vendor.trim(),
      costClass: input.costClass || 'fixed', valueType: input.valueType || 'actual',
      reference: (input.reference || '').trim(), notes: (input.notes || '').trim(),
      source: 'manual', recordedBy: auth.uid, recordedAt: admin.firestore.FieldValue.serverTimestamp()};
    const batch = admin.firestore().batch();
    batch.create(ref, record);
    batch.create(root().collection('operatingExpenseAudit').doc(ref.id), {expenseId:ref.id, action:'created', actor:auth.uid,
      amountCents, category:input.category, at:admin.firestore.FieldValue.serverTimestamp()});
    await batch.commit();
    return {id: ref.id};
  }
  if (input.op !== 'financialOverview') fail('invalid-argument', 'Unknown financial operation.');
  const [payments, earnings, expenses, stripe, balances, payouts, communications, accounts, rides] = await Promise.all([
    root().collection('payments').limit(500).get(), root().collection('earnings').limit(500).get(),
    root().collection('operatingExpenses').limit(500).get(),
    root().collection('stripeTestTransactions').limit(500).get(),
    root().collection('stripeTestBalances').limit(100).get(),
    root().collection('stripeTestPayouts').limit(500).get(),
    admin.firestore().collection('opsCommunicationCosts').limit(500).get(),
    root().collection('stripeTestDrivers').limit(100).get(),
    root().collection('rideRequests').orderBy('createdAt','desc').limit(500).get(),
  ]);
  const payoutByRide = new Map(earnings.docs.map(doc => [doc.id, doc.get('amountCents') || 0]));
  const simulated = payments.docs.filter(doc => doc.get('simulated') !== false).map(doc => {
    const amountCents = doc.get('amountCents') || 0;
    const payoutCents = payoutByRide.get(doc.id) || 0;
    return {id: doc.id, mode: 'simulation', amountCents, payoutCents,
      platformFeeCents: amountCents - payoutCents, riderId: doc.get('riderId'),
      driverId: earnings.docs.find(earning => earning.id === doc.id)?.get('driverId') || null,
      status: 'simulated', createdAt: null};
  });
  const testTransactions = stripe.docs.map(doc => ({id:doc.id,mode:'stripe_test',...doc.data(),
    createdAt:doc.get('createdAt')?.toMillis?.() || null}));
  const rideRows = rides.docs.map(doc => ({id:doc.id,...doc.data()}));
  const paymentRows = payments.docs.map(doc => ({id:doc.id,...doc.data()}));
  const earningRows = earnings.docs.map(doc => ({id:doc.id,...doc.data()}));
  const manualExpenses = expenses.docs.map(doc => ({id:doc.id,...doc.data(),
    recordedAt:doc.get('recordedAt')?.toMillis?.() || null}));
  const driverBalances=balances.docs.map(doc=>({driverId:doc.id,...doc.data(),
    updatedAt:doc.get('updatedAt')?.toMillis?.() || null}));
  const driverAccounts=accounts.docs.map(doc=>({driverId:doc.id,accountId:doc.get('accountId'),
    status:doc.get('status') || 'not_checked',transfers:doc.get('transfers') || 'unknown',
    payoutsEnabled:doc.get('payoutsEnabled') === true,
    requirementsDue:doc.get('requirementsDue') || [],
    checkedAt:doc.get('checkedAt')?.toMillis?.() || null}));
  const driverPayouts=payouts.docs.map(doc=>({id:doc.id,...doc.data(),
    createdAt:doc.get('createdAt')?.toMillis?.() || null}));
  const communicationRows=communications.docs.map(doc=>({id:doc.id,...doc.data()}));
  const period=input.period && input.period !== 'all' ? require('./marketplaceAnalytics').range(input) : null;
  const inPeriod = value => !period || (value >= period.start && value < period.end);
  const selectedRides=rideRows.filter(row=>inPeriod(row.completedAt?.toMillis?.() || row.createdAt?.toMillis?.() || 0));
  const selectedIds=new Set(selectedRides.map(row=>row.id));
  const selectedTransactions=testTransactions.filter(row=>inPeriod(row.createdAt || 0));
  const selectedSimulated=simulated.filter(row=>!period || selectedIds.has(row.id));
  const selectedExpenses=manualExpenses.filter(row=>inPeriod(row.expenseDate ? Date.parse(row.expenseDate+'T12:00:00Z') : row.recordedAt || 0));
  const selectedCommunications=communicationRows.filter(row=>inPeriod(row.updatedAt?.toMillis?.() || 0));
  const issues=reconcile({rides:selectedRides,payments:paymentRows.filter(row=>selectedIds.has(row.id)),
    earnings:earningRows.filter(row=>selectedIds.has(row.id)),transactions:selectedTransactions});
  const calculated=totals({transactions:selectedTransactions,simulated:selectedSimulated,expenses:selectedExpenses,
    communications:selectedCommunications});
  const accountNames=await require('./adminDisplayNames').namesFor([...driverAccounts,...driverBalances,...driverPayouts,...selectedTransactions,...selectedSimulated].map(row=>row.driverId));
  const rideLabels=Object.fromEntries(selectedRides.map(row=>[row.id,[row.pickup,row.dropoff].filter(Boolean).join(' → ')||null]));
  return {accountNames,rideLabels,transactions:[...selectedTransactions,...selectedSimulated],expenses:selectedExpenses,
    driverBalances,driverPayouts,driverAccounts,reconciliation:issues,
    totals:calculated,incompleteExpenses:true,
    period:period ? {from:period.from,to:period.to} : null,
    limits:{rides:500,payments:500,earnings:500,transactions:500,expenses:500},
    truncated:[['rides',rides],['payments',payments],['earnings',earnings],['transactions',stripe],['expenses',expenses]]
      .filter(([,snap])=>snap.size>=500).map(([name])=>name)};
}
module.exports = {handle};
