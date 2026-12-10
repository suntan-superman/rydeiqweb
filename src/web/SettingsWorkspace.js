import React from 'react';
import PickupPolicySettings from './PickupPolicySettings';
import ReservationPolicySettings from './ReservationPolicySettings';
export default function SettingsWorkspace({service,tab,onTabChange}){return <><nav className="ops-section-tabs" aria-label="Settings sections">{['Pickup verification','Reservations','User accounts'].map(name=><button key={name} aria-current={tab===name?'page':undefined} onClick={()=>onTabChange(name)}>{name}</button>)}</nav>{tab==='Pickup verification'&&<PickupPolicySettings service={service}/>} {tab==='Reservations'&&<ReservationPolicySettings service={service}/>}</>;}
