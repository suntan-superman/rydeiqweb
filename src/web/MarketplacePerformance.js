import React,{useEffect,useState} from 'react';
import MarketplaceDashboard from './MarketplaceDashboard';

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
  const [loading,setLoading]=useState(true);
  const [period,setPeriod]=useState('last7'),[mode,setMode]=useState('all');
  const [from,setFrom]=useState(''),[to,setTo]=useState('');
  const [query,setQuery]=useState(null),[data,setData]=useState(null),[error,setError]=useState('');
  const load=()=>setQuery({period,mode,from,to});
  useEffect(()=>{let active=true;if(!query)return;
    setError('');setLoading(true);service.call({op:'marketplacePerformance',...query}).then(value=>{if(active)setData(value);})
      .catch(err=>{if(active)setError(err.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};
  },[service,query]);
  useEffect(()=>{setQuery({period:'last7',mode:'all'});},[]);
  return <section className="ops-marketplace" aria-busy={loading}>
    <header className="mp-header"><h1>Marketplace Performance</h1><p>Pacific time · Historical activity and current driver supply</p></header>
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
      <button onClick={load}>Apply filters</button><button disabled={loading} onClick={()=>setQuery({...query})}>Refresh</button>
      {data&&<button onClick={()=>download(data)}>Download CSV</button>}
    </div>
    {error&&<p role="alert">{error}</p>}
    {!data?(!error&&<p role="status">Loading marketplace performance…</p>):<MarketplaceDashboard data={data} sections={sections} navigate={navigate}/>}
  </section>;
}