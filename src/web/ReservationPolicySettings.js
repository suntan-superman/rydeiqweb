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
  const groups=[
    ['Booking rules','Control when reservations can be requested and scheduled.',[
      ['minimumNoticeMinutes','Minimum advance notice','minutes',30,10080],['bookingHorizonDays','Booking horizon','days',1,180],['bufferMinutes','Driver schedule buffer','minutes',0,240]]],
    ['Reminders and reconfirmation','Lead times are measured before scheduled pickup.',[
      ['advanceReminderMinutes','Advance reminder','minutes',0,10080],['reconfirmLeadMinutes','Driver reconfirmation','minutes',0,10080],['reconfirmResponseMinutes','Reconfirmation response window','minutes',0,10080]]],
    ['Departure and escalation','Allow time for travel, arrival and administrative intervention.',[
      ['departureBufferMinutes','Departure travel buffer','minutes',0,10080],['pickupArrivalBufferMinutes','Pickup arrival buffer','minutes',0,10080],['escalationLeadMinutes','Administration escalation before pickup','minutes',0,10080]]],
  ];
  return <section className="ops-content-panel"><h2>Reservation settings</h2>
    {!policy ? <p role={message?'alert':'status'}>{message||'Loading settings…'}</p> : <form onSubmit={save} className="ops-settings-form">
      {groups.map(([title,help,fields])=><fieldset key={title}><legend>{title}</legend><p>{help}</p><div className="ops-settings-grid">{fields.map(([name,label,unit,min,max])=><label key={name}>{label}<span className="ops-field-unit">{unit}</span><input type="number" min={min} max={max} required value={policy[name]} onChange={event=>setPolicy({...policy,[name]:event.target.value})}/></label>)}</div></fieldset>)}
      <div><button disabled={busy}>Save reservation settings</button></div>
    </form>}
    {policy&&message&&<p role="status">{message}</p>}
  </section>;
}