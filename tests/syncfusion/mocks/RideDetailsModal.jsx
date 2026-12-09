import React from 'react';
export default function RideDetailsModal({ open, ride }) { return open && ride ? <div role="dialog" aria-label="Ride details"><h2>{ride.Subject}</h2><p>{ride.Description}</p></div> : null; }
