const test = require('node:test');
const assert = require('node:assert/strict');
const {reconcile, totals} = require('./financialReconciliation');

test('only captured Stripe test payments enter platform revenue', () => {
  const result = totals({transactions:[
    {status:'captured',amountCents:2000,payoutCents:1700,platformFeeCents:300,processingCostCents:60,connectCostCents:0},
    {status:'void',amountCents:3000,payoutCents:2500,platformFeeCents:500},
    {status:'refunded',amountCents:1000,payoutCents:850,platformFeeCents:150,refundCents:1000,processingCostCents:30,connectCostCents:0},
  ],communications:[{amountCents:10}],expenses:[{amountCents:100,valueType:'actual'},{amountCents:500,valueType:'projected'}]});
  assert.equal(result.stripeTestBookingsCents,3000);
  assert.equal(result.platformRevenueCents,450);
  assert.equal(result.netPlatformRevenueCents,300);
  assert.equal(result.processingCents,90);
  assert.equal(result.contributionCents,200);
  assert.equal(result.recordedNetOperatingIncomeCents,100);
});

test('unknown provider cost stays unavailable', () => {
  const result = totals({transactions:[{status:'captured',amountCents:1000,platformFeeCents:150,processingCostCents:null,connectCostCents:null}]});
  assert.equal(result.processingCents,null);
  assert.equal(result.contributionCents,null);
});

test('reconciliation detects missing earnings and mismatched fare without mutation', () => {
  const ride={id:'ride1',status:'completed',stripeIntentId:'pi_1',driverId:'driver1',acceptedBid:{quote:{totalCents:2000,payoutCents:1700,deductionCents:300}}};
  const result=reconcile({rides:[ride],payments:[{id:'ride1',status:'stripe_test_captured'}],earnings:[],transactions:[{id:'ride1',intentId:'pi_1',status:'captured',amountCents:2100,payoutCents:1700,platformFeeCents:300,transferId:'tr_1'}]});
  assert.deepEqual(result.map(item=>item.type).sort(),['fare_mismatch','missing_earning']);
  assert.equal(ride.status,'completed');
});
