import {useDirty} from './UnsavedChanges';
import React,{useEffect,useState} from 'react';
const usd=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100);
function Facts({value}){
  return <dl className="ops-fields">{Object.entries(value||{}).map(([k,v])=><div key={k}><dt>{k.replace(/([A-Z])/g,' $1')}</dt><dd>{v==null?'Unavailable':typeof v==='object'?<Facts value={v}/>:String(v)}</dd></div>)}</dl>;
}
export function SettlementDetail({service,id,driver}){
  const [data,D]=useState(null),[error,E]=useState(''),[reason,R]=useState(''),[reload,F]=useState(0);
  useDirty(!!reason);
  useEffect(()=>{let alive=true;D(null);E('');service.call({op:driver?'feeDriver':'feeRide',id}).then(v=>alive&&D(v)).catch(e=>alive&&E(e.message));return()=>{alive=false;};},[service,id,driver,reload]);
  return <details><summary>Simulated {driver?'fee qualification':'settlement and adjustments'}</summary><Facts value={data&&Object.fromEntries(Object.entries(data).filter(([k])=>k!=='canAdjust'))}/>
    {data?.canAdjust&&!data.adjustment&&<label>Adjustment reason<input value={reason} onChange={e=>R(e.target.value)}/><button disabled={!reason.trim()} onClick={async()=>{if(!window.confirm('Record a full simulated refund?'))return;try{await service.call({op:'feeAdjustment',id,reason});R('');F(n=>n+1);}catch(e){E(e.message);}}}>Record simulated refund</button></label>}{error&&<p role="alert">{error}</p>}</details>;
}
export default function SimulationPricing({service}){
  const [state,S]=useState(null),[raw,V]=useState(''),[reason,R]=useState(''),[error,E]=useState(''),[revision,F]=useState(0);
  useDirty(!!state&&(!!reason||raw!==JSON.stringify(state.draft||state.current,null,2)));
  const [fare,A]=useState(18),[cost,C]=useState(.5),[fixed,X]=useState(2000),[pct,P]=useState(2.9),[charge,H]=useState(.30);
  const today=new Date().toISOString().slice(0,10);
  const [from,B]=useState(today),[through,T]=useState(today),[metrics,M]=useState(null),[market,G]=useState("all");
  useEffect(()=>{let alive=true;service.call({op:'feeRead'}).then(v=>{if(alive){S(v);V(JSON.stringify(v.draft||v.current,null,2));}}).catch(e=>alive&&E(e.message));return()=>{alive=false;};},[service,revision]);
  async function save(op){try{if(op==='feePublish'&&!window.confirm('Publish this simulation policy for future bids?'))return;await service.call({op,previous:state.current?.version||null,policy:JSON.parse(raw),reason});R('');F(n=>n+1);E('');}catch(e){E(e.message);}}
  const plan=state?.current?.services.standard||state?.current?.defaultSchedule;
  return <><h2>Standard rides · simulation</h2>{plan&&<><p>{state.current.version} · Minimum fee {usd(plan.floor)} · Minimum bid {usd(plan.minimum)}. Drivers set their fare.</p>
  {plan.tiers.map(t=><p key={t.name}>{t.name} · {t.bps/100}% · {t.rides} rides or {usd(t.gross)} gross in 30 days</p>)}
  <h3>Contribution scenarios</h3>{[['Base fare ($)',fare,A],['Other variable costs per ride ($)',cost,C],['Monthly fixed costs ($)',fixed,X],['Illustrative processing (%)',pct,P],['Processing per charge ($)',charge,H]].map(([label,value,set])=><label key={label}>{label}<input type="number" min="0" step=".01" value={value} onChange={e=>set(e.target.value)}/></label>)}
  {[.75,1,1.25].map((factor,i)=>{const cents=Math.round(fare*factor*100);return <div key={factor}><strong>{['Low','Base','High'][i]} · {usd(cents)}</strong>{cents<plan.minimum?<p>Below minimum bid</p>:plan.tiers.map(t=>{const fee=Math.max(plan.floor,Math.round(cents*t.bps/10000)),contribution=fee-Math.round(cents*pct/100+charge*100)-Math.round(cost*100);return <p key={t.name}>{t.name} · fee {usd(fee)} ({(100*fee/cents).toFixed(2)}%) · driver payout {usd(cents-fee)} · modeled contribution {usd(contribution)} · monthly break-even {contribution>0?Math.ceil(fixed*100/contribution)+' rides':'unreachable'}</p>;})}</div>;})}</>}
  {state?.canPublish&&<details><summary>Versioned simulation draft</summary><p>Use a new version identifier for each publication. Effective time is UTC epoch milliseconds.</p><textarea aria-label="Draft fee policy" rows={20} value={raw} onChange={e=>V(e.target.value)}/><label>Reason<input value={reason} onChange={e=>R(e.target.value)}/></label><button onClick={()=>save('feeDraft')}>Save draft</button><button disabled={!state.draft} onClick={()=>save('feePublish')}>Publish reviewed draft</button></details>}
  <h3>Simulation · request cohort</h3><label>Market<select value={market} onChange={e=>G(e.target.value)}><option value="all">All markets</option><option>Bakersfield</option><option value="unrecorded">Historical market unrecorded</option></select></label><label>From (UTC)<input type="date" value={from} onChange={e=>B(e.target.value)}/></label><label>Through (UTC)<input type="date" value={through} onChange={e=>T(e.target.value)}/></label>
  <button onClick={async()=>{try{M(await service.call({op:'pilotMetrics',from,market,to:new Date(Date.parse(through)+86400000).toISOString()}));E('');}catch(e){E(e.message);}}}>Show pilot results</button><Facts value={metrics}/>{error&&<p role="alert">{error}</p>}</>;
}
