import React, { useCallback, useEffect, useState } from 'react';

const empty = { firstName: '', lastName: '', phone: '', relationship: '', instructions: '', photo: null };
async function jpeg(file) {
  const image = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 320 / Math.max(image.width, image.height));
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const data = canvas.toDataURL('image/jpeg', 0.65).split(',')[1];
  if (data.length > 131072) throw Error('Choose a smaller photograph.');
  return data;
}
export default function MyPassengers({ service, ownerName, confirmation }) {
  const [rows, setRows] = useState([]), [form, setForm] = useState(null),
    [id, setId] = useState(null), [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const refresh = useCallback(async () => {
    try { setRows(await service.call({ op: 'passengerList' })); setMessage(''); }
    catch (e) { setMessage(e.message); }
  }, [service]);
  useEffect(() => { refresh(); }, [refresh]);
  async function save(event) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      await service.call({ op: 'passengerSave', id, passenger: { ...form,
        photo: form.photo?.replace(/^data:image\/jpeg;base64,/, '') || null } });
      setForm(null); setId(null); await refresh();
    } catch (e) { setMessage(e.message); }
    finally { setBusy(false); }
  }
  async function remove(person) {
    try { await service.call({ op: 'passengerRemove', id: person.id }); await refresh(); }
    catch (e) { setMessage(e.message); }
  }
  return <div className="account-passengers">
    <p>Myself · {ownerName || 'Account holder'}</p>
    {rows.map(person => <div className="account-credential-row" key={person.id}>
      {person.photo && <img src={person.photo} alt="" width="44" height="44" style={{ borderRadius: '50%', objectFit: 'cover' }} />}
      <div><strong>{person.name}</strong>{person.relationship && <small> · {person.relationship}</small>}</div>
      <button type="button" onClick={() => { setForm(person); setId(person.id); }}>Edit</button>
      <button type="button" onClick={() => confirmation.request(`Remove ${person.name} from saved passengers? Historical rides will retain their passenger details.`, () => remove(person))}>Remove</button>
    </div>)}
    {!form ? <button type="button" onClick={() => { setForm(empty); setId(null); }}>Add passenger</button> :
      <form onSubmit={save}>
        <h3>{id ? 'Edit passenger' : 'Add passenger'}</h3>
        {[['firstName', 'First name'], ['lastName', 'Last name'], ['phone', 'Mobile phone (optional)'],
          ['relationship', 'Relationship (optional)'], ['instructions', 'Pickup instructions (optional)']].map(([key, label]) =>
          <label key={key}>{label}<input value={form[key] || ''} required={key === 'firstName' || key === 'lastName'}
            onChange={e => setForm(previous => ({ ...previous, [key]: e.target.value }))} /></label>)}
        {form.photo && <img src={form.photo.startsWith('data:') ? form.photo : `data:image/jpeg;base64,${form.photo}`}
          alt="Passenger preview" width="72" height="72" />}
        <label>Photograph (optional)<input type="file" accept="image/*" onChange={async e => {
          try { if (e.target.files?.[0]) { const photo = await jpeg(e.target.files[0]); setForm(previous => ({ ...previous, photo })); } }
          catch (error) { setMessage(error.message); }
        }} /></label>
        {form.photo && <button type="button" onClick={() => setForm(previous => ({ ...previous, photo: null }))}>Remove photograph</button>}
        <button disabled={busy}>{busy ? 'Saving…' : 'Save passenger'}</button>{' '}
        <button type="button" onClick={() => { setForm(null); setId(null); }}>Cancel</button>
      </form>}
    {message && <p role="status">{message}</p>}
  </div>;
}
