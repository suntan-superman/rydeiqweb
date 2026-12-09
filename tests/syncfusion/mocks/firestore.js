export const collection = (_db, name) => ({ name });
export const query = (...parts) => parts;
export const where = (...parts) => parts;
export const doc = (...parts) => parts;
export const serverTimestamp = () => new Date();
export const updateDoc = async () => {};
export function onSnapshot(_query, callback) {
  const rides = [
    { id: 'fixture-ride-01', appointmentDateTime: new Date(Date.now() + 2 * 86400000).toISOString(), estimatedDuration: 60, patientId: 'PW SFQA Rider Alpha', appointmentType: 'Clinic Visit', pickupLocation: { facilityName: 'Fixture Clinic' }, dropoffLocation: { facilityName: 'Fixture Hospital' }, status: 'assigned', organizationName: 'Fixture Health' },
    { id: 'fixture-ride-02', appointmentDateTime: new Date(Date.now() + 3 * 86400000).toISOString(), estimatedDuration: 45, patientId: 'PW SFQA Rider Beta', appointmentType: 'Therapy', pickupLocation: { facilityName: 'Fixture Clinic' }, dropoffLocation: { facilityName: 'Fixture Center' }, status: 'scheduled', organizationName: 'Fixture Health' },
  ];
  callback({ forEach(visitor) { rides.forEach(ride => visitor({ id: ride.id, data: () => ride })); } });
  return () => {};
}
