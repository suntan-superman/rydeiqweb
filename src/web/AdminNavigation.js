import React from 'react';
export const navigationGroups=[
  ['Operations',['Overview','Live Operations','Rides','Reservations']],
  ['Analytics',['Marketplace Performance','System Health','Insurance Exposure','Financials']],
  ['People and Vehicles',['Applications','Drivers','Riders','Vehicles','Founding Drivers']],
  ['Safety and Support',['Reliability','Reviews','Communications','Support','Incidents']],
  ['Configuration',['Pricing','Settings']],
];
export default function AdminNavigation({section,onNavigate}){return <nav aria-label="Administration">{navigationGroups.map(([group,items])=><details key={group} open={items.includes(section)} className="ops-nav-group"><summary>{group}</summary>{items.map(item=><button key={item} aria-current={item===section?'page':undefined} onClick={()=>onNavigate(item)}>{item==='Pricing'?'Pricing & Fees':item}</button>)}</details>)}</nav>;}
