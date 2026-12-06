import React, { useEffect, useState } from 'react';

export default function ReservationPolicySettings({ service }) {
  const [policy, setPolicy] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    service.call({ op: 'operationsReservationPolicy' })
      .then(value => { if (active) setPolicy(value); })
      .catch(error => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, [service]);
  async function save(event) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      setPolicy(await service.call({ op: 'operationsReservationPolicy', settings: {
        minimumNoticeMinutes: Number(policy.minimumNoticeMinutes),
        bookingHorizonDays: Number(policy.bookingHorizonDays),
        bufferMinutes: Number(policy.bufferMinutes),
        advanceReminderMinutes: Number(policy.advanceReminderMinutes),
        reconfirmLeadMinutes: Number(policy.reconfirmLeadMinutes),
        reconfirmResponseMinutes: Number(policy.reconfirmResponseMinutes),
        departureBufferMinutes: Number(policy.departureBufferMinutes),
        pickupArrivalBufferMinutes: Number(policy.pickupArrivalBufferMinutes),
        escalationLeadMinutes: Number(policy.escalationLeadMinutes),
      } }));
      setMessage('Reservation settings saved.');
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  return <section className="ops-item"><h2>Reservations</h2>
    {!policy ? <p>Loading settings…</p> : <form onSubmit={save}>
      <label>Minimum advance notice (minutes)<input type="number" min="30" max="10080" required
        value={policy.minimumNoticeMinutes} onChange={event => setPolicy({ ...policy, minimumNoticeMinutes: event.target.value })} /></label>
      <label>Booking horizon (days)<input type="number" min="1" max="180" required
        value={policy.bookingHorizonDays} onChange={event => setPolicy({ ...policy, bookingHorizonDays: event.target.value })} /></label>
      <label>Driver schedule buffer (minutes)<input type="number" min="0" max="240" required
        value={policy.bufferMinutes} onChange={event => setPolicy({ ...policy, bufferMinutes: event.target.value })} /></label>
      {[
        ['advanceReminderMinutes','Advance reminder'], ['reconfirmLeadMinutes','Driver reconfirmation before pickup'],
        ['reconfirmResponseMinutes','Reconfirmation response window'], ['departureBufferMinutes','Departure travel buffer'],
        ['pickupArrivalBufferMinutes','Pickup arrival buffer'], ['escalationLeadMinutes','Administration escalation before pickup'],
      ].map(([name,label])=><label key={name}>{label} (minutes)<input type="number" min="0" max="10080" required
        value={policy[name]} onChange={event=>setPolicy({...policy,[name]:event.target.value})}/></label>)}
      <button disabled={busy}>Save reservation settings</button>
    </form>}
    {message && <p role="status">{message}</p>}
  </section>;
}
