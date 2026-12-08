import React,{useEffect,useState} from 'react';

const percent=value=>value==null?'Unavailable':(value*100).toFixed(1)+'%';
const number=value=>value==null?'Unavailable':Number(value).toLocaleString(undefined,{maximumFractionDigits:1});
const money=value=>value==null?'Unavailable':'$'+(value/100).toFixed(2);
const minutes=value=>value==null?'Unavailable':number(value)+' min';
const sections=[
  ['Marketplace','overview',[
    ['Ride requests','requests'],['With a valid offer','withOffers'],['Awarded','awarded'],
    ['Completed','completed'],['Cancelled','cancelled'],['Expired or unfulfilled','expired'],
    ['Award conversion','awardConversion',percent],['Awarded ride completion','completionRate',percent],
    ['Offers per request','offersPerRequest',number],['First offer median','firstOfferMedianMinutes',minutes],
    ['First offer 90th percentile','firstOfferP90Minutes',minutes],['Award median','awardMedianMinutes',minutes]]],
  ['Driver supply','supply',[
    ['Registered','registered'],['Eligible','eligible'],['Online now','online'],['Available now','available'],
    ['On a ride now','active'],['Participating in period','participating'],['Submitting offers','submitting'],
    ['Receiving awards','awarded'],['Award completion rate','completionRate',percent]]],
  ['Competitive pricing','pricing',[
    ['Average submitted fare','submittedAverageCents',money],['Median submitted fare','submittedMedianCents',money],
    ['Average accepted fare','acceptedAverageCents',money],['Median accepted fare','acceptedMedianCents',money],
    ['Requests with competing offers','competingRequests'],['Average competing fare spread','averageCompetingSpreadCents',money],
    ['Selected lowest offer','selectedLowestRate',percent],['Requests with passenger suggestion','proposedRequests'],
    ['Suggested fare awarded','proposedAwarded'],['Average suggested fare','proposedAverageCents',money],
    ['Average accepted fare with suggestion','proposedAcceptedAverageCents',money],
    ['Offers matching suggestion','matchingOffers'],['Alternative offers','alternativeOffers']]],
  ['Bidding','bidding',[
    ['Automatic offers','automatic'],['Manual offers','manual'],['Automatic awards','automaticAwards'],
    ['Manual awards','manualAwards'],['Automatic offer award rate','automaticAwardRate',percent],
    ['Automatic skips','skipped'],['Automatic failures','failed']]],
  ['Scheduled transportation','reservations',[
    ['Scheduled requests','requests'],['Confirmed reservations','confirmed'],['Completed reservations','completed'],
    ['Cancelled reservations','cancelled'],['At risk','atRisk'],['Replacement requests','replacementRequests'],
    ['Replacement awards','replacementAwards'],['Unfulfilled','unfulfilled'],
    ['Driver reconfirmation','reconfirmationRate',percent],['On-time pickup','onTimeRate',percent]]],
  ['Reliability and ratings','reliability',[
    ['Driver attributable cancellations','driverCancellations'],['Rider attributable cancellations','riderCancellations'],
    ['Driver cancellation rate','driverCancellationRate',percent],['Rider cancellation rate','riderCancellationRate',percent],
    ['Late cancellations','lateCancellations'],['Confirmed no-shows','confirmedNoShows'],
    ['Average driver rating','driverAverageRating',number],['Average rider rating','riderAverageRating',number],
    ['Rating participation','ratingParticipation',percent]]],
  ['Driver economics (estimated)','economics',[
    ['Driver compensation','driverCompensationCents',money],['Estimated fuel or energy','estimatedEnergyCents',money],
    ['Estimated wear','estimatedWearCents',money],['Estimated net','estimatedNetCents',money],
    ['Estimated net per driving hour','estimatedNetPerHourCents',money]]],
];
function download(data) {
  const rows=[['Section','Metric','Value'],...sections.flatMap(([label,key,metrics])=>
    metrics.map(([title,field,format])=>[label,title,(format||number)(data[key][field])]))];
  const csv=rows.map(row=>row.map(value=>'"'+String(value).replace(/"/g,'""')+'"').join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));
  const a=document.createElement('a');a.href=url;a.download=`anyryde-marketplace-${data.period.from}-${data.period.to}.csv`;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export default function MarketplacePerformance({service,navigate}) {
  const [period,setPeriod]=useState('last7'),[mode,setMode]=useState('all');
  const [from,setFrom]=useState(''),[to,setTo]=useState('');
  const [query,setQuery]=useState(null),[data,setData]=useState(null),[error,setError]=useState('');
  const load=()=>setQuery({period,mode,from,to});
  useEffect(()=>{let active=true;if(!query)return;
    setError('');service.call({op:'marketplacePerformance',...query}).then(value=>{if(active)setData(value);})
      .catch(err=>{if(active)setError(err.message);});return()=>{active=false;};
  },[service,query]);
  useEffect(()=>{setQuery({period:'last7',mode:'all'});},[]);
  return <section className="ops-marketplace">
    <p>Pacific time · Historical transportation activity and current driver supply</p>
    <div className="ops-marketplace-filters">
      <label>Period<select value={period} onChange={e=>setPeriod(e.target.value)}>
        <option value="today">Today</option><option value="yesterday">Yesterday</option>
        <option value="last7">Last 7 days</option><option value="last30">Last 30 days</option>
        <option value="custom">Custom</option></select></label>
      {period==='custom'&&<><label>From<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
        <label>To<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label></>}
      <label>Data mode<select value={mode} onChange={e=>setMode(e.target.value)}>
        <option value="all">All development records</option><option value="simulation">Simulated payments</option>
        <option value="stripe_test">Stripe sandbox</option></select></label>
      <button onClick={load}>Apply filters</button>
      {data&&<button onClick={()=>download(data)}>Download CSV</button>}
    </div>
    {error&&<p role="alert">{error}</p>}
    {!data?<p role="status">Loading marketplace performance…</p>:<>
      <p>Showing {data.period.from} through {data.period.to}. {data.coverage.rides} requests in selected mode.
        {data.coverage.truncated&&' Query limit reached; this report is incomplete.'}</p>
      {sections.map(([label,key,metrics])=><section className="ops-item" key={key}><h2>{label}</h2>
        <div className="ops-metrics">{metrics.map(([title,field,format])=><div className="ops-marketplace-metric" key={field}>
          <span>{title}</span><strong>{(format||number)(data[key][field])}</strong></div>)}</div>
        {key==='bidding'&&data.bidding.reasons.length>0&&<p>Automatic skip and failure reasons: {data.bidding.reasons.map(row=>`${row.label} (${row.count})`).join(' · ')}</p>}
        {key==='economics'&&<p>Expense snapshots are historical estimates. {data.coverage.economics} awarded rides have complete net and driving-time data.</p>}
        {key==='reliability'&&<><p>Rates use completed rides plus participant-attributable cancellations in the selected period. Review individual accounts after at least 20 eligible outcomes. Historical records without structured cancellation events remain unavailable.</p>
          <p>Reasons: {data.reliability.reasons.map(row=>`${row.label} (${row.count})`).join(' · ')||'No records'}</p>
          <p>Stages: {data.reliability.stages.map(row=>`${row.label} (${row.count})`).join(' · ')||'No records'}</p>
          <p>Confirmed no-show trend: {data.reliability.noShowDays.map(row=>`${row.label} (${row.count})`).join(' · ')||'No records'}</p>
          <button onClick={()=>navigate('Reliability')}>Open reliability review</button></>}
      </section>)}
      <section className="ops-item"><h2>Demand patterns</h2>
        <div className="ops-marketplace-breakdowns">{[['By pickup city','cities'],['By day','days'],['By hour','hours'],
          ['By service timing','service']].map(([title,key])=><div key={key}><h3>{title}</h3>
            {data.demand[key].length?<ul>{data.demand[key].map(row=><li key={row.label}>{row.label}: {row.count}</li>)}</ul>:<p>Unavailable</p>}</div>)}</div>
        <h3>Daily request trend</h3><div className="ops-marketplace-trend">
          {data.demand.daily.sort((a,b)=>a.label.localeCompare(b.label)).map(row=><div key={row.label}>
            <span>{row.label}</span><meter min="0" max={Math.max(1,...data.demand.daily.map(item=>item.count))} value={row.count}>{row.count}</meter><b>{row.count}</b>
          </div>)}</div>
      </section>
      <section className="ops-item"><h2>Financial details</h2><p>Open Financials for authoritative simulated and Stripe sandbox ledgers, processing expenses, Connect costs, communications expenses and contribution.</p>
        <p>Missing provider and operating costs are unavailable; contribution is not net profit.</p>
        <button onClick={()=>navigate('Financials')}>Open Financials</button></section>
      <section className="ops-item"><h2>Definitions and coverage</h2>
        <p>Award conversion = awarded requests ÷ all requests. Award completion = completed awarded rides ÷ awarded rides. Offers per request = valid final driver offers ÷ all requests. Automatic award rate = awarded automatic offers ÷ automatic offers. Conversion and offers per request are unavailable with a payment-mode filter because unawarded requests have no selected payment mode.</p>
        <p>First offer and award times use recorded request, bid and award timestamps. Coverage: {data.coverage.firstOfferTimes} first-offer times; {data.coverage.awardTimes} award times. Missing timestamps and revised bids without an original submission timestamp are excluded. Historical online hours, reservation reconfirmation compliance and on-time pickup are unavailable without reliable checkpoint timestamps.</p>
        <p>Current availability is a live snapshot; participation belongs to the selected period. Data mode follows the ride's selected payment method. Older records without a recorded payment method remain unclassified and appear only in the all-records view.</p>
      </section>
      <section className="ops-item"><h2>Recent requests</h2><div className="ops-table-wrap"><table><thead><tr><th>Created</th><th>Timing</th><th>Mode</th><th>Status</th><th>Offers</th><th></th></tr></thead><tbody>
        {data.drilldown.map(row=><tr key={row.id}><td>{new Date(row.createdAt).toLocaleString('en-US',{timeZone:'America/Los_Angeles'})}</td>
          <td>{row.scheduled?'Scheduled':'Immediate'}</td><td>{row.mode==='stripe_test'?'Stripe sandbox':row.mode==='simulation'?'Simulation':'Unclassified'}</td>
          <td>{row.status}</td><td>{row.offers}</td><td><button onClick={()=>navigate(row.scheduled?'Reservations':'Rides',row.id)}>View ride</button></td></tr>)}</tbody></table></div></section>
    </>}
  </section>;
}
