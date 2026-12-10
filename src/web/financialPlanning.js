export function calculatePlan(input) {
  const rides = Math.max(0, Math.floor(Number(input.rides) || 0));
  const fare = Math.max(0, Math.round(Number(input.fare) * 100 || 0));
  const rate = Math.min(1, Math.max(0, Number(input.commission) / 100 || 0));
  const minimumFee = Math.max(0, Math.round(Number(input.minimumFee) * 100 || 0));
  const variable = ['processing','communications','otherVariable','variableInsurance']
    .reduce((total, key) => total + Math.max(0, Math.round(Number(input[key]) * 100 || 0)), 0);
  const fixed = Math.max(0, Math.round(Number(input.fixedInsurance) * 100 || 0)) +
    Math.max(0, Math.round(Number(input.otherFixed) * 100 || 0));
  const fee = Math.min(fare, Math.max(minimumFee, Math.round(fare * rate)));
  const margin = fee - variable;
  const breakEven = margin > 0 ? Math.ceil(fixed / margin) : null;
  return { grossValueCents: rides * fare, platformRevenueCents: rides * fee,
    driverEarningsCents: rides * (fare - fee), variableExpensesCents: rides * variable,
    fixedExpensesCents: fixed, contributionPerRideCents: margin, monthlyResultCents: rides * margin - fixed,
    breakEvenRides: breakEven, breakEvenDailyRides: breakEven == null ? null : Math.ceil(breakEven / 30) };
}
