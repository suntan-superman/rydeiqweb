import React, { useEffect, useState } from 'react';

export default function PickupPolicySettings({ service }) {
  const [policy, setPolicy] = useState(null), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    service.call({ op: 'operationsPickupPolicy' })
      .then(value => { if (active) setPolicy(value); })
      .catch(error => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, [service]);
  async function save(event) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const result = await service.call({ op: 'operationsPickupPolicy',
        thresholdFeet: Number(policy.thresholdFeet) });
      setPolicy(result); setMessage('Pickup verification settings saved.');
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  return <section className="ops-content-panel"><h2>Pickup verification</h2>
    {!policy ? <p>Loading settings…</p> : <form onSubmit={save} className="ops-settings-form">
      <label>Distance requiring explicit pickup confirmation (feet)
        <input type="number" min="100" max="5280" step="1" required value={policy.thresholdFeet}
          onChange={event => setPolicy(previous => ({ ...previous, thresholdFeet: event.target.value }))} />
      </label>
      <button disabled={busy}>Save pickup settings</button>
    </form>}
    {message && <p role="status">{message}</p>}
  </section>;
}
