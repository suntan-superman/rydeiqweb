import React,{useState} from 'react';
import {Link,useLocation} from 'react-router-dom';
import {workspace} from './workspaceService';
import PhoneInput from './PhoneInput';
import {campaignValue,trackPublicEvent} from './publicAnalytics';
import './founding-drivers.css';

const experiences=['Uber','Lyft','Taxi','Limousine or black car','Medical transportation','Other transportation service','Former rideshare driver','No previous experience'];
const businessTypes=['Taxi','Limousine or black car','Charter-party','Other transportation business'];
const param=campaignValue;
export function FoundingDrivers(){
  const {search}=useLocation();
  const [selected,S]=useState([]),[busy,B]=useState(false),[error,E]=useState(''),[done,D]=useState(false),[duplicate,Q]=useState(false);
  const [businessOwner,O]=useState(false);
  async function send(event){
    event.preventDefault(); if(busy)return;
    const form=event.currentTarget, data=new FormData(form);
    if(!selected.length){E('Select your current or previous transportation experience.');return;}
    B(true);E('');
    try{
      const service=await workspace();
      const result=await service.foundingInterest({name:data.get('name'),email:data.get('email'),city:data.get('city'),state:data.get('state'),phone:data.get('phone'),years:data.get('years'),experience:selected,
        commercialProvider:data.get('commercialProvider')==='on',businessOwner,businessName:data.get('businessName'),businessType:data.get('businessType'),
        frustration:data.get('frustration'),testingInterest:data.get('testingInterest')==='on',consent:data.get('consent')==='on',website:data.get('website'),
        source:param(search,'source')||'founding-drivers',utmSource:param(search,'utm_source'),utmMedium:param(search,'utm_medium'),utmCampaign:param(search,'utm_campaign'),utmContent:param(search,'utm_content'),campaignId:param(search,'campaign_id'),referringPage:document.referrer?new URL(document.referrer).origin+new URL(document.referrer).pathname:'',landingPage:window.location.pathname});
      Q(!!result.alreadyRegistered);D(true);
      if(result.received===true&&!result.alreadyRegistered&&!data.get('website'))trackPublicEvent('generate_lead',{cta_location:'form',cta_type:'interest_list'});
    }catch(err){E(err.code==='functions/resource-exhausted'?'Please try again tomorrow.':err.message||'Registration could not be saved. Please try again.');}
    finally{B(false);}
  }
  return <div className="founding-page">
    <section className="founding-hero"><span className="pilot">Founding Driver Program · Bakersfield pre-launch</span><h1>Your car.<br/>Your time.<br/><em>Your price.</em></h1><p>Explore a transportation marketplace where drivers choose their fares and riders choose between offers.</p><a className="btn" href="#interest" onClick={() => trackPublicEvent('driver_cta_click',{cta_location:'founding',cta_type:'interest_list'})}>Join the interest list</a></section>
    <section className="founding-grid" aria-label="How AnyRyde works">
      <article><h2>Price the work yourself</h2><p>Set a fare after reviewing the trip. Optional automatic bidding follows limits that you control.</p></article>
      <article><h2>See the numbers first</h2><p>Review transparent platform fees, vehicle-specific operating cost estimates and estimated net earnings before bidding.</p></article>
      <article><h2>Choose when to drive</h2><p>Consider immediate and scheduled requests. Passengers compare offers and choose their driver.</p></article>
    </section>
    <section className="founding-story"><h2>Why we started</h2><p>A ride from Denver International Airport to Greeley prompted a question about driver control and visibility.</p><Link to="/our-story/">Read the founding story →</Link></section>
    <section className="founding-form" id="interest"><div><small>Free to join</small><h2>Tell us you’re interested</h2><p>Bakersfield is the planned initial launch market. Interest from other locations helps us understand future expansion opportunities. This is an expression of interest. AnyRyde is in pre-launch testing. Commercial availability is subject to applicable insurance and regulatory requirements.</p></div>
      {done?<div className="founding-confirm" role="status"><h3>{duplicate?'You’re already on the list.':'You’re on the Founding Driver interest list.'}</h3><p>Commercial transportation is not yet available. We’ll share relevant development and launch updates. Joining does not guarantee driver approval or employment.</p></div>:<form onSubmit={send}>
        <div className="founding-columns"><label>Full name *<input name="name" autoComplete="name" required maxLength="160"/></label><label>Email address *<input name="email" type="email" autoComplete="email" required maxLength="160"/></label><label>City *<input name="city" autoComplete="address-level2" required maxLength="160"/></label><label>State abbreviation *<input name="state" autoComplete="address-level1" required maxLength="2" pattern="[A-Za-z]{2}" placeholder="CA"/></label><label>Telephone (optional)<PhoneInput name="phone"/></label><label>Years in transportation (optional)<input name="years" type="number" min="0" max="80"/></label></div>
        <fieldset><legend>Current or previous transportation experience *</legend><div className="founding-options">{experiences.map(x=><label key={x}><input type="checkbox" checked={selected.includes(x)} onChange={()=>S(old=>old.includes(x)?old.filter(v=>v!==x):x==='No previous experience'?[x]:[...old.filter(v=>v!=='No previous experience'),x])}/>{x}</label>)}</div></fieldset>
        <label className="founding-check"><input name="commercialProvider" type="checkbox"/>I am a commercially licensed transportation provider</label>
        <label className="founding-check"><input type="checkbox" checked={businessOwner} onChange={e=>O(e.target.checked)}/>I own or operate a transportation business</label>
        {businessOwner&&<div className="founding-columns"><label>Business name<input name="businessName" maxLength="160"/></label><label>Business type<select name="businessType"><option value="">Select one</option>{businessTypes.map(x=><option key={x}>{x}</option>)}</select></label></div>}
        <label>What frustrates you about current platforms? (optional)<textarea name="frustration" maxLength="1000" rows="3"/></label>
        <label className="founding-check"><input name="testingInterest" type="checkbox"/>I’m interested in testing the app</label>
        <label className="founding-check"><input name="consent" type="checkbox" required/>I agree to receive Founding Driver Program development and launch updates by email. I can unsubscribe at any time. *</label>
        <div className="founding-trap" aria-hidden="true"><label>Website<input name="website" tabIndex="-1" autoComplete="off"/></label></div>
        {error&&<p role="alert" className="founding-error">{error}</p>}
        <button className="btn" disabled={busy}>{busy?'Joining…':'Join the interest list'}</button>
      </form>}
    </section>
  </div>;
}
export function OurStory(){return <div className="founding-page"><section className="founding-hero"><small>Our story</small><h1>A ride that raised a question.</h1><p>The AnyRyde founder paid more than $140 before tip for an Uber ride from Denver International Airport to Greeley, Colorado. The driver reported receiving $55 and described the difficulty of returning without a paying passenger.</p><p>That experience inspired a marketplace intended to give drivers greater control over their fares and a clearer view of estimated profitability. The difference between the fare and driver payment does not represent Uber’s net profit.</p><Link className="btn" to="/founding-drivers" onClick={() => trackPublicEvent('driver_cta_click',{cta_location:'content',cta_type:'interest_list'})}>Explore the Founding Driver Program</Link></section></div>}
