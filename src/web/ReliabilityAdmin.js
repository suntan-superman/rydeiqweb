import React,{useEffect,useMemo,useState} from 'react';
import {AccountName,Diagnostic,stageLabel,readable} from './AdminDisplay';

const date=value=>value?new Date(value).toLocaleString('en-US',{timeZone:'America/Los_Angeles',dateStyle:'medium',timeStyle:'short'}):'Unavailable';
const pacificDay=value=>{
  if(!value)return '';
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'})
    .formatToParts(new Date(value)).map(part=>[part.type,part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};
const csvCell=value=>`"${String(value??'').replace(/"/g,'""')}"`;
function exportCsv(rows){
  const csv=rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));
  const link=document.createElement('a');link.href=url;link.download='anyryde-reliability.csv';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export default function ReliabilityAdmin({service,refresh,navigate}){
  const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [mode,setMode]=useState('all'),[search,setSearch]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState('');
  const [policy,setPolicy]=useState(null),[selected,setSelected]=useState(null),[note,setNote]=useState(''),[decision,setDecision]=useState('exempt');
  const [revision,setRevision]=useState(0);
  useEffect(()=>{let active=true;service.call({op:'ratingAdminOverview'}).then(result=>{
    if(active){setData(result);setPolicy(result.policy);setError('');}
  }).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[service,refresh,revision]);
  const filtered=useMemo(()=>{
    if(!data)return {cancellations:[],ratings:[],rides:[]};
    const match=(record,at)=>{
      if(mode==='simulation'&&!record.simulated)return false;
      if(mode==='stripe_test'&&!record.stripeTest)return false;
      if(mode==='commercial'&&(record.simulated||record.stripeTest))return false;
      const day=pacificDay(at);
      if(from&&(!day||day<from))return false;
      if(to&&(!day||day>to))return false;
      return !search||JSON.stringify([record,...['actorId','authorId','targetId','riderId','driverId'].map(key=>data.accountNames?.[record[key]])]).toLowerCase().includes(search.toLowerCase());
    };
    return {cancellations:data.cancellations.filter(r=>match(r,r.createdAtMs)),
      ratings:data.ratings.filter(r=>match(r,r.submittedAtMs)),
      rides:data.rides.filter(r=>match(r,r.completedAtMs||r.awardedAtMs))};
  },[data,mode,search,from,to]);
  async function act(op,payload){setBusy(true);try{await service.call({op,...payload});setRevision(n=>n+1);setSelected(null);setNote('');setError('');}catch(e){setError(e.message);}finally{setBusy(false);}}
  if(!data)return <p role={error?'alert':'status'}>{error||'Loading reliability records…'}</p>;
  const cancellations=filtered.cancellations,ratings=filtered.ratings;
  const accountNames=data.accountNames||{};
  const rideLink=id=><><button onClick={()=>navigate('Rides','simulation/'+id)}>{data.rides.find(ride=>ride.id===id)?.label||'View ride details'}</button><Diagnostic id={id}/></>;
  const completed=filtered.rides.filter(r=>r.status==='completed').length;
  const attributable=cancellations.filter(r=>r.attributable).length;
  const ratingAverage=ratings.filter(r=>r.released&&!r.excluded);
  const review=cancellations.filter(r=>r.reviewStatus==='needs_review').length;
  const reasonCounts=Object.entries(cancellations.reduce((acc,r)=>{acc[r.reasonLabel||r.reasonCode]=(acc[r.reasonLabel||r.reasonCode]||0)+1;return acc;},{}));
  const stageCounts=Object.entries(cancellations.reduce((acc,r)=>{acc[r.classification]=(acc[r.classification]||0)+1;return acc;},{}));
  const accounts=new Map();
  for(const ride of filtered.rides)for(const role of ['rider','driver']){
    const id=ride[role+'Id'];if(!id)continue;
    const key=role+':'+id,row=accounts.get(key)||{id,role,completed:0,cancelled:0};
    if(ride.status==='completed')row.completed++;accounts.set(key,row);
  }
  for(const event of cancellations)if(event.attributable){
    const key=event.actorRole+':'+event.actorId;
    const row=accounts.get(key)||{id:event.actorId,role:event.actorRole,completed:0,cancelled:0};
    row.cancelled++;accounts.set(key,row);
  }
  const flags=[...accounts.values()].map(row=>({...row,eligible:row.completed+row.cancelled,
    rate:(row.completed+row.cancelled)?row.cancelled/(row.completed+row.cancelled):null}))
    .filter(row=>row.eligible>=policy.minimumEligible&&row.rate>policy.monitor)
    .sort((a,b)=>b.rate-a.rate);
  return <section className="ops-reliability">
    <p>Cancellation reports are participant statements until reviewed. Rates use completed rides plus participant-attributable cancellations; fewer than {policy.minimumEligible} eligible outcomes show insufficient history.</p>
    <div className="ops-metrics">
      <div className="ops-marketplace-metric"><span>Completed rides</span><strong>{completed}</strong></div>
      <div className="ops-marketplace-metric"><span>Attributable cancellations</span><strong>{attributable}</strong></div>
      <div className="ops-marketplace-metric"><span>Average published rating</span><strong>{ratingAverage.length?(ratingAverage.reduce((n,r)=>n+r.stars,0)/ratingAverage.length).toFixed(1):'Unavailable'}</strong></div>
      <div className="ops-marketplace-metric"><span>Awaiting review</span><strong>{review}</strong></div>
    </div>
    <div className="ops-marketplace-filters">
      <label>Search<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Ride, account, reason" /></label>
      <label>From<input type="date" value={from} onChange={e=>setFrom(e.target.value)} /></label>
      <label>To<input type="date" value={to} onChange={e=>setTo(e.target.value)} /></label>
      <label>Data mode<select value={mode} onChange={e=>setMode(e.target.value)}><option value="all">All</option><option value="simulation">Simulation</option><option value="stripe_test">Stripe test</option><option value="commercial">Commercial</option></select></label>
      <button onClick={()=>exportCsv([['Type','Ride','Account','Role','Reason or rating','Date','Classification'],
        ...cancellations.map(r=>['Cancellation',r.rideId,r.actorId,r.actorRole,r.reasonLabel,date(r.createdAtMs),r.classification]),
        ...ratings.map(r=>['Rating',r.rideId,r.authorId,r.authorRole,`${r.stars} stars`,date(r.submittedAtMs),r.excluded?'Excluded':r.released?'Published':'Pending'])])}>Export CSV</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    {(data.truncated.cancellations||data.truncated.ratings||data.truncated.rides)&&<p role="status">Record limit reached. Counts and export may be incomplete.</p>}
    <details><summary>Reason and stage breakdown</summary><p>Reasons: {reasonCounts.map(([k,v])=>`${k} (${v})`).join(' · ')||'No records'}</p><p>Stages: {stageCounts.map(([k,v])=>`${stageLabel(k)} (${v})`).join(' · ')||'No records'}</p></details>
    <details><summary>Review thresholds</summary><div className="ops-marketplace-filters">
      {['monitor','flag','priority'].map(key=><label key={key}>{key}<input type="number" min="0" max="100" step="1" value={Math.round(policy[key]*100)} onChange={e=>setPolicy(p=>({...p,[key]:Number(e.target.value)/100}))}/>%</label>)}
      <label>Minimum eligible outcomes<input type="number" min="1" value={policy.minimumEligible} onChange={e=>setPolicy(p=>({...p,minimumEligible:Number(e.target.value)}))}/></label>
      <button disabled={busy} onClick={()=>act('ratingPolicySave',{policy})}>Save thresholds</button>
    </div><p>Thresholds flag accounts for review only; they do not restrict rides.</p></details>
    <h2>Accounts for review</h2>
    {flags.length===0?<p>No accounts meet the configured review thresholds in this record window.</p>:<div className="ops-table-wrap"><table className="ops-table"><thead><tr><th>Account</th><th>Eligible outcomes</th><th>Rate</th><th>Indicator</th></tr></thead><tbody>{flags.map(row=><tr key={row.role+row.id}><td><AccountName id={row.id} names={accountNames} onOpen={()=>navigate(row.role==='driver'?'Drivers':'Riders',row.id)}/><small>{readable(row.role)}</small></td><td>{row.eligible}</td><td>{(row.rate*100).toFixed(1)}%</td><td>{row.rate>policy.priority?'Priority review':row.rate>policy.flag?'Flag':'Monitor'}</td></tr>)}</tbody></table></div>}
    <h2>Cancellations</h2>
    {cancellations.length===0?<p>No cancellation events in this view.</p>:<div className="ops-table-wrap"><table className="ops-table"><thead><tr><th>Date</th><th>Participant</th><th>Role</th><th>Reason</th><th>Ride stage</th><th>Review status</th><th>Actions</th></tr></thead><tbody>{cancellations.map(r=><tr key={r.id}><td>{date(r.createdAtMs)}</td><td><AccountName id={r.actorId} names={accountNames} onOpen={()=>navigate(r.actorRole==='driver'?'Drivers':'Riders',r.actorId)}/></td><td>{readable(r.actorRole)}</td><td>{r.reasonLabel}</td><td>{stageLabel(r.classification)}</td><td>{readable(r.reviewStatus)}</td><td>{rideLink(r.rideId)}<button onClick={()=>{setSelected({type:'cancellation',...r});setNote('');}}>Review</button></td></tr>)}</tbody></table></div>}
    <h2>Ratings</h2>
    {ratings.length===0?<p>No ratings in this view.</p>:<div className="ops-table-wrap"><table className="ops-table"><thead><tr><th>Date</th><th>Ride</th><th>From</th><th>To</th><th>Rating</th><th>Status</th><th>Action</th></tr></thead><tbody>{ratings.map(r=><tr key={r.id}><td>{date(r.submittedAtMs)}</td><td>{rideLink(r.rideId)}</td><td><AccountName id={r.authorId} names={accountNames} onOpen={()=>navigate(r.authorRole==='driver'?'Drivers':'Riders',r.authorId)}/><small>{readable(r.authorRole)}</small></td><td><AccountName id={r.targetId} names={accountNames} onOpen={()=>navigate(r.targetRole==='driver'?'Drivers':'Riders',r.targetId)}/><small>{readable(r.targetRole)}</small></td><td>{r.stars} ★</td><td>{r.excluded?'Excluded':r.released?'Published':'Pending'}</td><td><button onClick={()=>{setSelected({type:'rating',...r});setNote('');}}>Moderate</button></td></tr>)}</tbody></table></div>}
    {selected&&<div className="ops-content-panel" role="dialog" aria-modal="true" aria-label="Reliability review"><button onClick={()=>setSelected(null)}>Close</button><h2>{selected.type==='rating'?'Rating moderation':'Cancellation review'}</h2>
      <div>{rideLink(selected.rideId)}</div><p>{selected.type==='rating'?`${selected.stars} stars · ${selected.tags.join(', ')||'No tags'}`:`${selected.reasonLabel} · ${stageLabel(selected.classification)}`}</p>
      {selected.comment&&<p>Private comment: {selected.comment}</p>}
      {selected.type==='cancellation'&&<label>Decision<select value={decision} onChange={e=>setDecision(e.target.value)}><option value="exempt">Exempt</option><option value="attributable">Participant attributable</option><option value="confirmed_no_show">Confirmed no-show</option><option value="dismissed">Dismissed</option></select></label>}
      <label>Administrative note<textarea value={note} onChange={e=>setNote(e.target.value)} /></label>
      <button disabled={busy||note.trim().length<3} onClick={()=>selected.type==='rating'?act('ratingModerate',{rideId:selected.rideId,authorRole:selected.authorRole,excluded:!selected.excluded,reason:note}):act('ratingCancellationReview',{id:selected.id,decision,note})}>{selected.type==='rating'?(selected.excluded?'Restore rating':'Exclude rating'):'Save review'}</button>
    </div>}
  </section>;
}
export function ReliabilityRecord({service,uid,role,onOpen}){
  const [data,setData]=useState(null),[error,setError]=useState('');
  useEffect(()=>{let active=true;service.call({op:'ratingAdminOverview'}).then(value=>{if(active)setData(value);})
    .catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[service,uid]);
  if(error)return <p role="alert">Reliability details unavailable: {error}</p>;
  if(!data)return <p role="status">Loading reliability details…</p>;
  const rides=data.rides.filter(r=>r[role+'Id']===uid);
  const completed=rides.filter(r=>r.status==='completed').length;
  const cancellations=data.cancellations.filter(r=>r.actorId===uid&&r.actorRole===role);
  const attributed=cancellations.filter(r=>r.attributable).length;
  const ratings=data.ratings.filter(r=>r.targetId===uid&&r.targetRole===role&&r.released&&!r.excluded);
  const eligible=completed+attributed;
  return <section className="ops-content-panel"><h3>Ratings and reliability</h3>
    <p>{ratings.length?`${(ratings.reduce((n,r)=>n+r.stars,0)/ratings.length).toFixed(1)} stars from ${ratings.length} published ratings`:'No published ratings'} · {completed} completed rides</p>
    <p>{eligible>=data.policy.minimumEligible?`${(attributed/eligible*100).toFixed(1)}% attributable cancellation rate`:'Insufficient history for a cancellation rate'} · {attributed} attributable cancellations</p>
    {cancellations.slice(0,5).map(r=><p key={r.id}>{date(r.createdAtMs)} · {r.reasonLabel} · {stageLabel(r.classification)} · {r.reviewStatus==='reviewed'?'Reviewed':'Awaiting review'}</p>)}
    <button onClick={onOpen}>Open reliability review</button>
    {(data.truncated.cancellations||data.truncated.ratings||data.truncated.rides)&&<p>Record limit reached; historical totals may be incomplete.</p>}
  </section>;
}
