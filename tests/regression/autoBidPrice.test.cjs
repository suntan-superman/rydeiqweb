// Reused backend regression coverage; canonical source selected without editing mobile apps.
const test = require('node:test');
const assert = require('node:assert/strict');
const pricing = require(require('node:path').join(require('./backend-fixture.cjs').root,'autoBidPrice'));
const fees = require(require('node:path').join(require('./backend-fixture.cjs').root,'feePolicy'));

const policy = {version:'simulation-2026-11-v1', currency:'USD', environment:'simulation',
  effectiveAt:0, services:{}, defaultSchedule:{floor:200, minimum:600,
    tiers:[{name:'Starter',rides:0,gross:0,bps:1500},
      {name:'Regular',rides:25,gross:100000,bps:1200}]}};
const estimate = {energyCents:120, wearCents:140, minutes:30};

test('automatic fare rounds upward to meet net target under the active fee tier', () => {
  const result = pricing.fareForTarget(pricing.defaults, estimate, policy,
    {rides:0,gross:0}, Date.now());
  assert.equal(result.fareCents, 2071);
  assert.equal(result.fee.payout, 1760);
  assert.ok(fees.calculate(policy,'standard',result.fareCents-1,{rides:0,gross:0},Date.now()).payout < 1760);
  const regular = pricing.fareForTarget(pricing.defaults,estimate,policy,{rides:25,gross:0},Date.now());
  assert.ok(regular.fareCents < result.fareCents);
});

test('driver floor and missing costs are respected', () => {
  const result = pricing.fareForTarget({...pricing.defaults,minimumFareCents:3000},estimate,policy,
    {rides:0,gross:0},Date.now());
  assert.equal(result.fareCents,3000);
  assert.throws(()=>pricing.fareForTarget(pricing.defaults,{...estimate,energyCents:null},policy,
    {rides:0,gross:0},Date.now()),/complete vehicle expense/);
});
