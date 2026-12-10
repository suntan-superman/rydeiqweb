import {calculatePlan} from './financialPlanning';

test('separates gross bookings, platform revenue and driver earnings', () => {
  const result = calculatePlan({rides:100,fare:20,commission:15,minimumFee:2,
    processing:0.6,communications:0.1,otherVariable:0.1,variableInsurance:0.2,
    fixedInsurance:100,otherFixed:100});
  expect(result.grossValueCents).toBe(200000);
  expect(result.platformRevenueCents).toBe(30000);
  expect(result.driverEarningsCents).toBe(170000);
  expect(result.contributionPerRideCents).toBe(200);
  expect(result.breakEvenRides).toBe(100);
  expect(result.monthlyResultCents).toBe(0);
});

test('marks break-even unavailable at zero or negative contribution', () => {
  expect(calculatePlan({rides:10,fare:10,commission:10,processing:1}).breakEvenRides).toBeNull();
  expect(calculatePlan({rides:10,fare:10,commission:10,processing:2}).breakEvenRides).toBeNull();
});
