import React, {useEffect, useState} from 'react';

const money = value => '$' + ((Number(value) || 0) / 100).toFixed(2);
const escape = value => '"' + String(value ?? '').replace(/"/g, '""') + '"';
function download(rows, name) {
  const columns = Object.keys(rows[0] || {});
  const csv = [columns.join(','), ...rows.map(row => columns.map(key => escape(row[key])).join(','))].join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], {type:'text/csv'}));
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function Financials({service}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('operations');
  const [busy, setBusy] = useState(false);
  const [payoutDriver,setPayoutDriver]=useState('');
  const [payoutAmount,setPayoutAmount]=useState('');
  const [confirmPayout,setConfirmPayout]=useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {let active = true;
    service.call({op:'financialOverview'}).then(value => {if(active){setData(value);setError('');}})
      .catch(e => {if(active)setError(e.message);});
    return () => {active=false;};
  }, [service,refresh]);
  async function addExpense(event) {
    event.preventDefault();
    const amountCents = Math.round(Number(amount) * 100);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {setError('Enter a positive amount.');return;}
    setBusy(true);
    try {await service.call({op:'financialExpenseAdd',amountCents,description,category});
      setDescription('');setAmount('');setError('');setRefresh(value=>value+1);
    } catch(e) {setError(e.message);} finally {setBusy(false);}
  }
  async function syncBalances(){setBusy(true);try{await service.stripe({op:'financialSync'});
    setRefresh(value=>value+1);setError('Test balances and payout statuses refreshed.');}
    catch(e){setError(e.message);}finally{setBusy(false);}}
  async function syncCommunications(){setBusy(true);try{const result=await service.communication({op:'syncCosts'});
    setRefresh(value=>value+1);setError(`${result.recorded} provider costs recorded; ${result.pending} pending.`);}
    catch(e){setError(e.message);}finally{setBusy(false);}}
  async function makePayout(){setBusy(true);setConfirmPayout(false);
    try{const amountCents=Math.round(Number(payoutAmount)*100);
      await service.stripe({op:'testPayout',driverId:payoutDriver,amountCents,
        key:Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)});
      setPayoutAmount('');await syncBalances();}
    catch(e){setError(e.message);}finally{setBusy(false);}}
  if (!data) return <p role="status">{error || 'Loading financial records…'}</p>;
  const t = data.totals;
  return <section className="ops-financials">
    <p>Development ledger. Simulation and Stripe test transactions are separate. No live money moved.</p>
    {!!error && <p role="alert">{error}</p>}
    <div className="ops-metrics">
      {[['Simulated bookings',t.simulatedBookingsCents],['Simulated fees',t.simulatedPlatformFeeCents],
        ['Simulated driver compensation',t.simulatedDriverCompensationCents],
        ['Stripe test bookings',t.stripeTestBookingsCents],
        ['Driver compensation',t.driverCompensationCents],['Gross platform revenue',t.platformRevenueCents],
        ['Processing costs',t.processingCents],['Connect costs',t.connectCents],
        ['Contribution',t.contributionCents],['Communications costs',t.communicationsCents],
        ['Recorded operating expenses',t.operatingCents],
        ['Recorded net operating income',t.recordedNetOperatingIncomeCents]].map(([label,value]) =>
        <div className="ops-financial-metric" key={label}><span>{label}</span><strong>{money(value)}</strong></div>)}
    </div>
    <p role="note">Operating expense data is incomplete. Recorded net operating income includes only expenses entered here and provider costs recorded by the integration.</p>
    <button disabled={busy} onClick={syncCommunications}>Refresh Twilio usage costs</button>
    <h2>Transactions and reconciliation</h2>
    <button onClick={()=>download(data.transactions,'anyryde-transactions.csv')}>Download transactions CSV</button>
    <div className="ops-table-wrap"><table><thead><tr><th>Ride</th><th>Mode</th><th>Status</th><th>Passenger total</th><th>Driver compensation</th><th>Platform fee</th></tr></thead><tbody>
      {data.transactions.map(row=><tr key={row.id}><td>{row.id}</td><td>{row.mode === 'simulation' ? 'Simulation' : 'Stripe test'}</td><td>{row.status}</td><td>{money(row.amountCents)}</td><td>{money(row.payoutCents)}</td><td>{money(row.platformFeeCents)}</td></tr>)}
    </tbody></table></div>
    <h2>Driver test balances and payouts</h2>
    <p>Stripe test balances are snapshots. A test payout is not a bank deposit.</p>
    <div><button disabled={busy} onClick={syncBalances}>Refresh Stripe test balances</button>{' '}
      <button onClick={()=>download(data.driverPayouts,'anyryde-test-payouts.csv')}>Download payout CSV</button></div>
    <div className="ops-table-wrap"><table><thead><tr><th>Driver</th><th>Stripe account</th><th>Onboarding</th><th>Transfers</th><th>Test payouts</th><th>Checked</th></tr></thead><tbody>
      {(data.driverAccounts || []).map(row=><tr key={row.driverId}><td>{row.driverId}</td><td>{row.accountId}</td>
        <td>{row.status === 'ready' ? 'Ready' : row.status === 'onboarding' ? 'Incomplete' : 'Not checked'}</td>
        <td>{row.transfers}</td><td>{row.payoutsEnabled ? 'Enabled' : 'Unavailable'}</td>
        <td>{row.checkedAt ? new Date(row.checkedAt).toLocaleString() : 'Refresh to check'}</td></tr>)}
    </tbody></table></div>
    <div className="ops-table-wrap"><table><thead><tr><th>Driver</th><th>Available</th><th>Pending</th><th>Updated</th></tr></thead><tbody>
      {data.driverBalances.map(row=><tr key={row.driverId}><td>{row.driverId}</td><td>{money(row.availableCents)}</td><td>{money(row.pendingCents)}</td><td>{row.updatedAt?new Date(row.updatedAt).toLocaleString():'Not refreshed'}</td></tr>)}
    </tbody></table></div>
    <div className="ops-expense-form"><label>Driver<select value={payoutDriver} onChange={e=>setPayoutDriver(e.target.value)}><option value="">Choose…</option>
      {data.driverBalances.map(row=><option key={row.driverId} value={row.driverId}>{row.driverId} · {money(row.availableCents)} available</option>)}</select></label>
      <label>Test payout ($)<input type="number" min="1" step="0.01" value={payoutAmount} onChange={e=>setPayoutAmount(e.target.value)} /></label>
      <button disabled={busy||!payoutDriver||!payoutAmount} onClick={()=>setConfirmPayout(true)}>Create test payout</button></div>
    {confirmPayout && <div role="alertdialog" className="ops-financial-metric"><strong>Confirm Stripe test payout</strong>
      <p>Send {money(Math.round(Number(payoutAmount)*100))} from the selected driver's test balance? No real bank deposit occurs.</p>
      <button onClick={makePayout}>Confirm</button><button onClick={()=>setConfirmPayout(false)}>Cancel</button></div>}
    <div className="ops-table-wrap"><table><thead><tr><th>Payout</th><th>Driver</th><th>Amount</th><th>Status</th></tr></thead><tbody>
      {data.driverPayouts.map(row=><tr key={row.id}><td>{row.id}</td><td>{row.driverId}</td><td>{money(row.amountCents)}</td><td>{row.status}</td></tr>)}
    </tbody></table></div>
    <h2>Operating expense register</h2>
    <form onSubmit={addExpense} className="ops-expense-form">
      <label>Description <input value={description} onChange={e=>setDescription(e.target.value)} maxLength={200} required /></label>
      <label>Amount ($) <input type="number" min="0.01" max="1000000" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} required /></label>
      <label>Category <select value={category} onChange={e=>setCategory(e.target.value)}><option value="operations">Operations</option><option value="communications">Communications</option><option value="software">Software</option><option value="other">Other</option></select></label>
      <button disabled={busy}>{busy?'Saving…':'Record expense'}</button>
    </form>
    <button onClick={()=>download(data.expenses,'anyryde-expenses.csv')}>Download expenses CSV</button>
    <div className="ops-table-wrap"><table><thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Amount</th></tr></thead><tbody>
      {data.expenses.map(row=><tr key={row.id}><td>{row.recordedAt?new Date(row.recordedAt).toLocaleDateString():''}</td><td>{row.category}</td><td>{row.description}</td><td>{money(row.amountCents)}</td></tr>)}
    </tbody></table></div>
  </section>;
}
