const rider = Object.freeze({
  plans_changed: 'Plans changed', driver_delayed: 'Driver taking too long',
  incorrect_route: 'Incorrect pickup or destination', found_another_ride: 'Found another ride',
  driver_requested: 'Driver requested cancellation', vehicle_concern: 'Vehicle or driver concern',
  safety_concern: 'Safety concern', other: 'Other',
});
const driver = Object.freeze({
  mechanical_issue: 'Vehicle or mechanical issue', personal_emergency: 'Personal emergency',
  unable_to_reach: 'Unable to reach pickup', passenger_absent: 'Passenger not at pickup',
  unable_to_contact: 'Unable to contact passenger', passenger_requested: 'Passenger requested cancellation',
  incorrect_information: 'Incorrect passenger or trip information', safety_concern: 'Safety concern',
  other: 'Other',
});
function validate(role, code, comment) {
  const reasons = role === 'rider' ? rider : driver;
  if (!Object.hasOwn(reasons, code)) throw new Error('Choose a cancellation reason.');
  if (typeof comment !== 'string' || comment.length > 500) throw new Error('Cancellation comment is too long.');
  const detail = comment.trim();
  if (code === 'other' && detail.length < 3) throw new Error('Briefly explain the cancellation.');
  return {code, label: reasons[code], comment: detail};
}
module.exports = {rider, driver, validate};
