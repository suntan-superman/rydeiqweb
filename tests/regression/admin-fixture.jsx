import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import FoundingDriversAdmin from '../../src/web/FoundingDriversAdmin';
import Financials from '../../src/web/Financials';
import '../../src/web/operations.css';
import '../../src/web/founding-drivers.css';
const records=[{id:'a'.repeat(64),name:'QA Genuine',email:'qa@example.com',city:'Bakersfield',state:'CA',experience:['Uber'],testingInterest:true,status:'New',createdAt:new Date().toISOString(),consent:{acceptedAt:new Date().toISOString(),version:'fixture'},attribution:{campaignId:'fb',utmSource:'facebook'}},
{id:'b'.repeat(64),name:'QA Synthetic',email:'synthetic@example.com',city:'Bakersfield',state:'CA',experience:['Uber'],status:'New',isSynthetic:true,createdAt:new Date().toISOString()}];
window.__qa02Calls=[];
const service={call:async input=>{window.__qa02Calls.push(input);
  if(input.op==='feeRead')return {current:{defaultSchedule:{floor:200,tiers:[{bps:1500}]}}};
  if(input.op==='financialOverview')return {totals:{stripeTestBookingsCents:2000,platformRevenueCents:300,processingCents:null,connectCents:null,contributionCents:null},transactions:[],driverBalances:[],driverPayouts:[],driverAccounts:[],expenses:[],reconciliation:[]};
  if(input.action==='list')return {records};
  if(input.action==='campaignList')return {campaigns:[{slug:'tim',name:'Tim Dobbs draft',url:'https://anyryde.com/tim',active:false,source:'tiktok',medium:'creator',campaign:'tim-dobbs',content:'',creator:'Tim Dobbs',destination:'/founding-drivers',notes:''}]};
  if(input.action==='update'){Object.assign(records.find(row=>row.id===input.id),input);return {saved:true};}
  return {saved:true};}};
function App(){const [screen,setScreen]=useState('recruitment');return <main><button onClick={()=>setScreen('recruitment')}>Recruitment fixture</button><button onClick={()=>setScreen('financials')}>Financials fixture</button>{screen==='recruitment'?<FoundingDriversAdmin service={service}/>:<Financials service={service}/>}</main>;}
createRoot(document.getElementById('root')).render(<App/>);
