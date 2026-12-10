import React, {useEffect, useState} from 'react';
import {calculatePlan} from './financialPlanning';
import {AccountName,Diagnostic,readable,pacific} from './AdminDisplay';

const money = value => value == null ? 'Unavailable' : '$' + (Number(value) / 100).toFixed(2);
const escape = value => '"' + String(value ?? '').replace(/"/g, '""') + '"';
function download(rows, name) {
  const columns = Object.keys(rows[0] || {});
  const csv = [columns.join(','), ...rows.map(row => columns.map(key => escape(row[key])).join(','))].join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], {type:'text/csv'}));
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function Financials({service,navigate}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('operations');
  const [tab,setTab]=useState('Overview');
  const [period,setPeriod]=useState('all');
  const [mode,setMode]=useState('all');
  const [expenseDate,setExpenseDate]=useState(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()));
  const [vendor,setVendor]=useState('');
  const [costClass,setCostClass]=useState('fixed');
  const [valueType,setValueType]=useState('actual');
  const [reference,setReference]=useState('');
  const [notes,setNotes]=useState('');
  const [stripeCheck,setStripeCheck]=useState(null);
  const [plan,setPlan]=useState({rides:100,fare:20,commission:15,minimumFee:2,
    processing:0,communications:0,otherVariable:0,variableInsurance:0,fixedInsurance:0,otherFixed:0,alternateInsurance:''});
  const [policyLoaded,setPolicyLoaded]=useState(false);
  const [busy, setBusy] = useState(false);
  const [payoutDriver,setPayoutDriver]=useState('');
  const [payoutAmount,setPayoutAmount]=useState('');
  const [confirmPayout,setConfirmPayout]=useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {let active = true;
    service.call({op:'financialOverview',period}).then(value => {if(active){setData(value);setError('');}})
      .catch(e => {if(active)setError(e.message);});
    return () => {active=false;};
  }, [service,refresh,period]);
  useEffect(()=>{let active=true;
    service.call({op:'feeRead'}).then(value=>{if(!active||!value.current)return;
      const schedule=value.current.services?.standard||value.current.defaultSchedule;
      if(schedule?.tiers?.length){setPlan(p=>({...p,commission:schedule.tiers[0].bps/100,minimumFee:schedule.floor/100}));setPolicyLoaded(true);}
    }).catch(()=>{});return()=>{active=false;};
  },[service]);
  async function addExpense(event) {
    event.preventDefault();
    const amountCents = Math.round(Number(amount) * 100);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {setError('Enter a positive amount.');return;}
    setBusy(true);
    try {await service.call({op:'financialExpenseAdd',amountCents,description,category,expenseDate,
      period:expenseDate.slice(0,7),vendor,costClass,valueType,reference,notes});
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
  async function verifyStripe(){setBusy(true);try{setStripeCheck(await service.stripe({op:'financialVerifyStripe'}));setError('');}
    catch(e){setError(e.message);}finally{setBusy(false);}}
  if (!data) return <p role="status">{error || 'Loading financial records…'}</p>;
  const t = data.totals;
  const rideSummary=id=><>{navigate?<button onClick={()=>navigate('Rides','simulation/'+id)}>{data.rideLabels?.[id]||'View ride details'}</button>:<span>{data.rideLabels?.[id]||'Ride details unavailable'}</span>}<Diagnostic id={id}/></>;
  const driverName=id=>data.accountNames?.[id]||'Account unavailable';
  const visibleTransactions=data.transactions.filter(row=>mode==='all'||row.mode===mode);
  const planned=calculatePlan(plan);
  const alternatePlan=plan.alternateInsurance===''?null:calculatePlan({...plan,fixedInsurance:plan.alternateInsurance});
  return <section className="ops-financials">
    <p>Development ledger. Simulation, Stripe sandbox and projections are separate. No live money moved.</p>
    <div className="ops-financial-tabs" role="tablist" aria-label="Financial sections">{['Overview','Transactions','Reconciliation','Operating expenses','Financial planning'].map(name=><button key={name} type="button" role="tab" aria-selected={tab===name} onClick={()=>setTab(name)}>{name}</button>)}</div>
    <div className="ops-expense-form"><label>Pacific reporting period <select value={period} onChange={e=>setPeriod(e.target.value)}><option value="all">All available</option><option value="today">Today</option><option value="last7">Last 7 days</option><option value="last30">Last 30 days</option></select></label><label>Data mode <select value={mode} onChange={e=>setMode(e.target.value)}><option value="all">All, shown separately</option><option value="stripe_test">Stripe sandbox</option><option value="simulation">Simulation</option></select></label></div>
    {!!error && <p role="alert">{error}</p>}
    {!!data.truncated?.length && <p role="alert">Some source collections reached the 500-record limit: {data.truncated.join(', ')}. Totals and reconciliation may be incomplete.</p>}
    {tab==='Overview' && <>
    <div className="ops-metrics">
      {[['Simulated bookings',t.simulatedBookingsCents],['Simulated fees',t.simulatedPlatformFeeCents],
        ['Simulated driver compensation',t.simulatedDriverCompensationCents],
        ['Stripe test gross transportation value',t.stripeTestBookingsCents],
        ['Completed Stripe test rides',t.completedStripeRides],['Average completed fare',t.averageFareCents],
        ['Gross driver earnings',t.driverCompensationCents],['Gross platform revenue',t.platformRevenueCents],
        ['Effective commission',t.effectiveCommission],['Refunds',t.refundCents],
        ['Net platform revenue',t.netPlatformRevenueCents],['Verified processing costs',t.processingCents],
        ['Verified Connect costs',t.connectCents],['Verified communications costs',t.communicationsCents],
        ['Other recorded actual expenses',t.operatingCents],['Contribution',t.contributionCents],
        ['Contribution per ride',t.contributionPerRideCents],
        ['Recorded operating result',t.recordedNetOperatingIncomeCents]].filter(([label])=>mode==='all'||(mode==='simulation' ? label.startsWith('Simulated') : !label.startsWith('Simulated'))).map(([label,value]) =>
        <div className="ops-financial-metric" key={label}><span>{label}</span><strong>{label==='Completed Stripe test rides' ? value : label==='Effective commission' ? value==null?'Unavailable':(value*100).toFixed(1)+'%' : money(value)}</strong></div>)}
    </div>
    <p role="note">Operating expense data is incomplete. Recorded operating result is unavailable until known transaction costs are present; it is never commercial operating income.</p>
    <button disabled={busy} onClick={syncCommunications}>Refresh Twilio usage costs</button>
    </>}
    {tab==='Transactions' && <>
    <h2>Transactions and reconciliation</h2>
    <button onClick={()=>download(visibleTransactions,'anyryde-transactions.csv')}>Download transactions CSV</button>
    <div className="ops-table-wrap"><table><thead><tr><th>Ride</th><th>Mode</th><th>Status</th><th>Passenger total</th><th>Driver compensation</th><th>Platform fee</th></tr></thead><tbody>
      {visibleTransactions.map(row=><tr key={row.id}><td>{rideSummary(row.id)}</td><td>{row.mode === 'simulation' ? 'Simulation' : 'Stripe test'}</td><td>{readable(row.status)}</td><td>{money(row.amountCents)}</td><td>{money(row.payoutCents)}</td><td>{money(row.platformFeeCents)}</td></tr>)}
    </tbody></table></div>
    <h2>Driver test balances and payouts</h2>
    <p>Stripe test balances are snapshots. A test payout is not a bank deposit.</p>
    <div><button disabled={busy} onClick={syncBalances}>Refresh Stripe test balances</button>{' '}
      <button onClick={()=>download(data.driverPayouts,'anyryde-test-payouts.csv')}>Download payout CSV</button></div>
    <div className="ops-table-wrap"><table><thead><tr><th>Driver</th><th>Stripe account</th><th>Onboarding</th><th>Transfers</th><th>Test payouts</th><th>Checked</th></tr></thead><tbody>
      {(data.driverAccounts || []).map(row=><tr key={row.driverId}><td><AccountName id={row.driverId} names={data.accountNames} onOpen={navigate?()=>navigate('Drivers',row.driverId):undefined}/></td><td>Stripe sandbox account<Diagnostic id={row.accountId}/></td>
        <td>{row.status === 'ready' ? 'Ready' : row.status === 'onboarding' ? 'Incomplete' : 'Not checked'}</td>
        <td>{readable(row.transfers)}</td><td>{row.payoutsEnabled ? 'Enabled' : 'Unavailable'}</td>
        <td>{row.checkedAt ? pacific(row.checkedAt) : 'Refresh to check'}</td></tr>)}
    </tbody></table></div>
    <div className="ops-table-wrap"><table><thead><tr><th>Driver</th><th>Available</th><th>Pending</th><th>Updated</th></tr></thead><tbody>
      {data.driverBalances.map(row=><tr key={row.driverId}><td><AccountName id={row.driverId} names={data.accountNames} onOpen={navigate?()=>navigate('Drivers',row.driverId):undefined}/></td><td>{money(row.availableCents)}</td><td>{money(row.pendingCents)}</td><td>{row.updatedAt?pacific(row.updatedAt):'Not refreshed'}</td></tr>)}
    </tbody></table></div>
    <div className="ops-expense-form"><label>Driver<select value={payoutDriver} onChange={e=>setPayoutDriver(e.target.value)}><option value="">Choose…</option>
      {data.driverBalances.map(row=><option key={row.driverId} value={row.driverId}>{driverName(row.driverId)} · {money(row.availableCents)} available</option>)}</select></label>
      <label>Test payout ($)<input type="number" min="1" step="0.01" value={payoutAmount} onChange={e=>setPayoutAmount(e.target.value)} /></label>
      <button disabled={busy||!payoutDriver||!payoutAmount} onClick={()=>setConfirmPayout(true)}>Create test payout</button></div>
    {confirmPayout && <div role="alertdialog" className="ops-financial-metric"><strong>Confirm Stripe test payout</strong>
      <p>Send {money(Math.round(Number(payoutAmount)*100))} from the selected driver's test balance? No real bank deposit occurs.</p>
      <button onClick={makePayout}>Confirm</button><button onClick={()=>setConfirmPayout(false)}>Cancel</button></div>}
    <div className="ops-table-wrap"><table><thead><tr><th>Payout</th><th>Driver</th><th>Amount</th><th>Status</th></tr></thead><tbody>
      {data.driverPayouts.map(row=><tr key={row.id}><td>Test payout<Diagnostic id={row.id}/></td><td><AccountName id={row.driverId} names={data.accountNames} onOpen={navigate?()=>navigate('Drivers',row.driverId):undefined}/></td><td>{money(row.amountCents)}</td><td>{readable(row.status)}</td></tr>)}
    </tbody></table></div>
    </>}
    {tab==='Reconciliation' && <>
      <h2>Read-only reconciliation</h2>
      <p>Checks the bounded ledger against completed rides, accepted fare snapshots, payment records and driver earnings. Stripe provider verification is requested explicitly and never changes a payment.</p>
      <button disabled={busy} onClick={verifyStripe}>Verify latest 20 captured rides with Stripe</button>
      {stripeCheck && <p>Stripe verified {stripeCheck.checks.length} transactions at {pacific(stripeCheck.checkedAt)}. {stripeCheck.checks.filter(row=>row.differences.length).length} provider discrepancies.</p>}
      <button onClick={()=>download(data.reconciliation||[],'anyryde-reconciliation.csv')}>Download reconciliation CSV</button>
      <div className="ops-table-wrap"><table><thead><tr><th>Ride</th><th>Severity</th><th>Issue</th><th>Details</th></tr></thead><tbody>{(data.reconciliation||[]).map((row,index)=><tr key={row.rideId+'-'+row.type+'-'+index}><td>{rideSummary(row.rideId)}</td><td>{readable(row.severity)}</td><td>{readable(row.type)}</td><td>{row.detail}</td></tr>)}</tbody></table></div>
      {stripeCheck && <div className="ops-table-wrap"><table><thead><tr><th>Ride</th><th>Authorization</th><th>Captured payment</th><th>Connected-account transfer</th><th>Stripe result</th></tr></thead><tbody>{stripeCheck.checks.map(row=><tr key={row.rideId}><td>{rideSummary(row.rideId)}</td><td>{readable(row.status)}<Diagnostic id={row.intentId}/></td><td>Stripe sandbox charge<Diagnostic id={row.chargeId}/></td><td>{row.transferId?'Recorded transfer':'Unavailable'}<Diagnostic id={row.transferId}/></td><td>{row.differences.length?row.differences.join('; '):'Matched'}</td></tr>)}</tbody></table></div>}
    </>}
    {tab==='Operating expenses' && <>
    <h2>Operating expense register</h2>
    <form onSubmit={addExpense} className="ops-expense-form">
      <label>Expense date <input type="date" value={expenseDate} onChange={e=>setExpenseDate(e.target.value)} required /></label>
      <label>Accounting period <input value={expenseDate.slice(0,7)} readOnly /></label>
      <label>Vendor <input value={vendor} onChange={e=>setVendor(e.target.value)} maxLength={100} /></label>
      <label>Description <input value={description} onChange={e=>setDescription(e.target.value)} maxLength={200} required /></label>
      <label>Amount ($) <input type="number" min="0.01" max="1000000" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} required /></label>
      <label>Category <select value={category} onChange={e=>setCategory(e.target.value)}>{[['operations','Operations'],['payment_processing','Payment processing'],['stripe_connect','Stripe Connect'],['communications','Communications'],['google_maps','Google Maps'],['firebase_google_cloud','Firebase and Google Cloud'],['hosting','Hosting'],['fuel_pricing','Fuel pricing'],['insurance','Insurance'],['licensing_regulatory','Licensing and regulatory'],['marketing','Marketing'],['professional_services','Professional services'],['software','Software'],['other','Other']].map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label>Cost <select value={costClass} onChange={e=>setCostClass(e.target.value)}><option value="fixed">Fixed</option><option value="variable">Variable</option></select></label>
      <label>Value <select value={valueType} onChange={e=>setValueType(e.target.value)}><option value="actual">Actual</option><option value="estimated">Estimated</option><option value="projected">Projected</option></select></label>
      <label>Invoice or reference <input value={reference} onChange={e=>setReference(e.target.value)} maxLength={120} /></label>
      <label>Notes <input value={notes} onChange={e=>setNotes(e.target.value)} maxLength={500} /></label>
      <button disabled={busy}>{busy?'Saving…':'Record expense'}</button>
    </form>
    <button onClick={()=>download(data.expenses,'anyryde-expenses.csv')}>Download expenses CSV</button>
    <div className="ops-table-wrap"><table><thead><tr><th>Date</th><th>Category</th><th>Vendor</th><th>Description</th><th>Type</th><th>Amount</th></tr></thead><tbody>
      {data.expenses.map(row=><tr key={row.id}><td>{row.expenseDate||pacific(row.recordedAt)}</td><td>{row.category}</td><td>{row.vendor||'—'}</td><td>{row.description}</td><td>{row.valueType||'actual'} · {row.costClass||'unclassified'}</td><td>{money(row.amountCents)}</td></tr>)}
    </tbody></table></div>
    </>}
    {tab==='Financial planning' && <>
      <h2>Financial planning</h2>
      <p>Hypothetical monthly scenario. {policyLoaded?'Commission and minimum fee started from the current standard-ride Starter policy.':'Enter a commission and minimum fee assumption.'} Assumes one average fare, a flat processing cost per ride, 30 days per month and no taxes or timing differences. This does not modify the ledger or fee policy.</p>
      <div className="ops-expense-form">{[['rides','Monthly completed rides'],['fare','Average ride fare ($)'],['commission','Platform commission (%)'],['minimumFee','Minimum platform fee ($)'],['processing','Processing / ride ($)'],['communications','Communications / ride ($)'],['otherVariable','Other variable / ride ($)'],['variableInsurance','Insurance / ride ($)'],['fixedInsurance','Fixed insurance / month ($)'],['otherFixed','Other fixed / month ($)']].map(([key,label])=><label key={key}>{label}<input type="number" min="0" step={key==='rides'?'1':'0.01'} value={plan[key]} onChange={event=>setPlan(p=>({...p,[key]:event.target.value}))} /></label>)}</div>
      <label>Compare another monthly insurance cost ($) <input type="number" min="0" step="0.01" value={plan.alternateInsurance} onChange={event=>setPlan(p=>({...p,alternateInsurance:event.target.value}))} placeholder="Optional" /></label>
      <div className="ops-metrics">{[['Gross transportation value',planned.grossValueCents],['Platform revenue',planned.platformRevenueCents],['Driver earnings',planned.driverEarningsCents],['Variable expenses',planned.variableExpensesCents],['Fixed expenses',planned.fixedExpensesCents],['Contribution per ride',planned.contributionPerRideCents],['Monthly result',planned.monthlyResultCents]].map(([label,value])=><div className="ops-financial-metric" key={label}><span>{label}</span><strong>{money(value)}</strong></div>)}<div className="ops-financial-metric"><span>Break-even rides / month</span><strong>{planned.breakEvenRides ?? 'Not reachable at this margin'}</strong></div><div className="ops-financial-metric"><span>Average daily break-even rides</span><strong>{planned.breakEvenDailyRides ?? 'Not reachable'}</strong></div></div>
      {alternatePlan && <p>With alternate insurance: monthly result {money(alternatePlan.monthlyResultCents)} · break-even {alternatePlan.breakEvenRides ?? 'not reachable'} rides/month ({alternatePlan.breakEvenDailyRides ?? 'unavailable'} per day).</p>}
    </>}
  </section>;
}
