export const collection = (_db, name) => ({ name });
export const query = (...parts) => parts;
export const where = (...parts) => parts;
export const doc = (...parts) => parts;
export const serverTimestamp = () => new Date();
export const addDoc = async (reference, payload) => {
  window.__syncfusionFixtureCreates ||= [];
  window.__syncfusionFixtureCreates.push({ reference: [reference.name], payload });
  return { id: 'fixture-created-ride-01' };
};
export const updateDoc = async (reference, payload) => {
  window.__syncfusionFixtureUpdates ||= [];
  window.__syncfusionFixtureUpdates.push({ reference: reference.slice(1), payload });
};
export function onSnapshot(_query, callback) {
  const rides = [
    { id: 'fixture-ride-01', appointmentDateTime: new Date(Date.now() + 2 * 86400000).toISOString(), estimatedDuration: 60, patientId: 'PW SFQA Rider Alpha', appointmentType: 'Clinic Visit', pickupLocation: { facilityName: 'Fixture Clinic' }, dropoffLocation: { facilityName: 'Fixture Hospital' }, status: 'assigned', organizationName: 'Fixture Health' },
    { id: 'fixture-ride-02', appointmentDateTime: new Date(Date.now() + 3 * 86400000).toISOString(), estimatedDuration: 45, patientId: 'PW SFQA Rider Beta', appointmentType: 'Therapy', pickupLocation: { facilityName: 'Fixture Clinic' }, dropoffLocation: { facilityName: 'Fixture Center' }, status: 'scheduled', organizationName: 'Fixture Health' },
  ];
  callback({ forEach(visitor) { rides.forEach(ride => visitor({ id: ride.id, data: () => ride })); } });
  return () => {};
}
