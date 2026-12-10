const integer = value => Number.isSafeInteger(value) ? value : null;
const amount = value => integer(value) ?? 0;
const sum = (rows, field) => rows.reduce((total, row) => total + amount(row[field]), 0);

function reconcile({ rides = [], payments = [], earnings = [], transactions = [] }) {
  const byRide = new Map(rides.map(row => [row.id, row]));
  const paymentByRide = new Map(payments.map(row => [row.id, row]));
  const earningByRide = new Map(earnings.map(row => [row.id, row]));
  const transactionByRide = new Map(transactions.map(row => [row.rideId || row.id, row]));
  const issues = [];
  const add = (rideId, type, severity, detail) => issues.push({ rideId, type, severity, detail });
  const seen = new Map();
  for (const transaction of transactions.filter(row => ['captured','refunded'].includes(row.status))) {
    const rideId = transaction.rideId || transaction.id;
    seen.set(rideId,(seen.get(rideId)||0)+1);
  }
  for (const [rideId,count] of seen) if (count>1)
    add(rideId,'duplicate_settlement','critical',`${count} captured transaction records reference the same ride.`);
  const byIntent = new Map();
  for (const transaction of transactions.filter(row => ['captured','refunded'].includes(row.status) && row.intentId)) {
    if (byIntent.has(transaction.intentId)) add(transaction.rideId || transaction.id,'duplicate_intent','critical',
      `PaymentIntent also appears on ride ${byIntent.get(transaction.intentId)}.`);
    else byIntent.set(transaction.intentId,transaction.rideId || transaction.id);
  }
  for (const ride of rides) {
    if (ride.status !== 'completed' || !ride.stripeIntentId) continue;
    const fare = ride.acceptedBid?.quote || {};
    const transaction = transactionByRide.get(ride.id);
    const payment = paymentByRide.get(ride.id);
    const earning = earningByRide.get(ride.id);
    if (!transaction) add(ride.id, 'missing_transaction', 'critical', 'Completed Stripe test ride has no transaction record.');
    else {
      if (!['captured', 'refunded'].includes(transaction.status)) add(ride.id, 'uncaptured', 'critical', `Transaction is ${transaction.status || 'unknown'}.`);
      if (integer(transaction.amountCents) != null && integer(fare.totalCents) != null && transaction.amountCents !== fare.totalCents)
        add(ride.id, 'fare_mismatch', 'critical', 'Captured amount differs from the accepted fare.');
      if (transaction.intentId !== ride.stripeIntentId) add(ride.id, 'intent_mismatch', 'critical', 'Transaction references another PaymentIntent.');
      if (integer(transaction.payoutCents) != null && integer(fare.payoutCents) != null && transaction.payoutCents !== fare.payoutCents)
        add(ride.id, 'driver_compensation_mismatch', 'critical', 'Transaction driver compensation differs from the accepted fee snapshot.');
      if (integer(transaction.platformFeeCents) != null && integer(fare.deductionCents) != null && transaction.platformFeeCents !== fare.deductionCents)
        add(ride.id, 'platform_fee_mismatch', 'critical', 'Platform fee differs from the accepted fee snapshot.');
      if (transaction.driverId && transaction.driverId !== ride.driverId) add(ride.id, 'driver_mismatch', 'critical', 'Transaction assigns compensation to another driver.');
      if (transaction.status === 'refunded' && (!transaction.refundId || !integer(transaction.refundCents)))
        add(ride.id, 'refund_unverified', 'warning', 'Refund status lacks a refund identifier or amount.');
      if (amount(transaction.refundCents) > amount(transaction.amountCents))
        add(ride.id, 'refund_exceeds_capture', 'critical', 'Recorded refund exceeds the captured fare.');
      if (transaction.status === 'captured' && !transaction.transferId)
        add(ride.id, 'transfer_unverified', 'warning', 'Connected-account transfer identifier is unavailable.');
    }
    if (!payment) add(ride.id, 'missing_payment', 'critical', 'Authoritative payment record is missing.');
    else if (payment.status !== 'stripe_test_captured') add(ride.id, 'payment_pending', 'warning', `Payment record is ${payment.status}.`);
    if (!earning) add(ride.id, 'missing_earning', 'critical', 'Driver earning record is missing.');
    else if (earning.driverId !== ride.driverId || (integer(fare.payoutCents) != null && earning.amountCents !== fare.payoutCents))
      add(ride.id, 'earning_mismatch', 'critical', 'Driver earning does not match the accepted driver and payout.');
  }
  for (const transaction of transactions) {
    const rideId = transaction.rideId || transaction.id;
    if (['captured', 'refunded'].includes(transaction.status) && !byRide.has(rideId))
      add(rideId, 'ride_outside_sample', 'warning', 'Captured Stripe transaction has no ride in the bounded sample; open the ride to verify.');
  }
  return issues;
}

function totals({ transactions = [], simulated = [], expenses = [], communications = [] }) {
  const captured = transactions.filter(row => ['captured', 'refunded'].includes(row.status));
  const grossValue = sum(captured, 'amountCents');
  const driver = sum(captured, 'payoutCents');
  const platform = sum(captured, 'platformFeeCents');
  const refunds = sum(captured, 'refundCents');
  const refundedPlatform = captured.reduce((total, row) => total + (row.amountCents > 0 && row.refundCents > 0
    ? Math.min(amount(row.platformFeeCents), Math.round(amount(row.platformFeeCents) * row.refundCents / row.amountCents)) : 0), 0);
  const processingKnown = captured.every(row => integer(row.processingCostCents) != null);
  const connectKnown = captured.every(row => integer(row.connectCostCents) != null);
  const processing = processingKnown ? sum(captured, 'processingCostCents') : null;
  const connect = connectKnown ? sum(captured, 'connectCostCents') : null;
  const communicationsCost = communications.length ? sum(communications, 'amountCents') : null;
  const operating = sum(expenses.filter(row => (!row.valueType || row.valueType === 'actual') &&
    !(row.category === 'payment_processing' && processingKnown) &&
    !(row.category === 'stripe_connect' && connectKnown) &&
    !(row.category === 'communications' && communicationsCost != null)), 'amountCents');
  const netPlatform = platform - refundedPlatform;
  const contribution = processing == null || connect == null || communicationsCost == null ? null : netPlatform - processing - connect - communicationsCost;
  return {
    simulatedBookingsCents: sum(simulated, 'amountCents'), simulatedPlatformFeeCents: sum(simulated, 'platformFeeCents'),
    simulatedDriverCompensationCents: sum(simulated, 'payoutCents'),
    stripeTestBookingsCents: grossValue, completedStripeRides: captured.length,
    averageFareCents: captured.length ? Math.round(grossValue / captured.length) : null,
    driverCompensationCents: driver, platformRevenueCents: platform,
    effectiveCommission: grossValue ? platform / grossValue : null, refundCents: refunds, refundedPlatformFeeCents: refundedPlatform,
    netPlatformRevenueCents: netPlatform, processingCents: processing, connectCents: connect,
    operatingCents: operating, communicationsCents: communicationsCost,
    contributionCents: contribution, contributionPerRideCents: contribution != null && captured.length ? Math.round(contribution / captured.length) : null,
    recordedNetOperatingIncomeCents: contribution == null ? null : contribution - operating,
    incompleteExpenses: true,
  };
}

function plan(input) {
  const n = Math.max(0, Math.floor(Number(input.rides) || 0));
  const fare = Math.max(0, Math.round(Number(input.fareCents) || 0));
  const rate = Math.min(1, Math.max(0, Number(input.commissionRate) || 0));
  const minimum = Math.max(0, Math.round(Number(input.minimumFeeCents) || 0));
  const variable = ['processingCents','communicationsCents','otherVariableCents','variableInsuranceCents']
    .reduce((total, key) => total + Math.max(0, Math.round(Number(input[key]) || 0)), 0);
  const fixed = Math.max(0, Math.round(Number(input.fixedInsuranceCents) || 0)) + Math.max(0, Math.round(Number(input.otherFixedCents) || 0));
  const fee = Math.min(fare, Math.max(minimum, Math.round(fare * rate)));
  const margin = fee - variable;
  const breakEven = margin > 0 ? Math.ceil(fixed / margin) : null;
  return { grossValueCents: n * fare, platformRevenueCents: n * fee, driverEarningsCents: n * (fare - fee),
    variableExpensesCents: n * variable, fixedExpensesCents: fixed, contributionPerRideCents: margin,
    monthlyResultCents: n * margin - fixed, breakEvenRides: breakEven, breakEvenDailyRides: breakEven == null ? null : Math.ceil(breakEven / 30) };
}

module.exports = { reconcile, totals, plan };
