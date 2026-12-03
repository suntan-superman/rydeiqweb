import React,{useEffect,useState} from 'react';
import DriverConversation from './DriverConversation';

export default function Communications({service,initialDriverId}) {
  const [kind,setKind]=useState(initialDriverId?'individual':'online');
  const [value,setValue]=useState(initialDriverId || '');
  const [body,setBody]=useState('');
  const [preview,setPreview]=useState(null);
  const [history,setHistory]=useState([]);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [selectedDriver,setSelectedDriver]=useState(initialDriverId?{uid:initialDriverId}:null);
  useEffect(()=>{let active=true;
    let pending=false;const refresh=async()=>{if(pending||document.hidden)return;pending=true;
      try{const rows=await service.communication({op:'history'});if(active)setHistory(rows);}
      catch(e){if(active)setError(e.message);}finally{pending=false;}};
    refresh();const timer=setInterval(refresh,20000);
    return ()=>{active=false;clearInterval(timer);};
  },[service]);
  useEffect(()=>{if(initialDriverId){setKind('individual');setValue(initialDriverId);setSelectedDriver({uid:initialDriverId});setPreview(null);}},[initialDriverId]);
  function payload(){return {target:{kind,...(['individual','market','capability'].includes(kind)?{[kind==='individual'?'uid':'value']:value}:{})},
    body,channels:['in_app','push']};}
  async function check(){setBusy(true);setError('');try{setPreview(await service.communication({op:'preview',...payload()}));}
    catch(e){setError(e.message);}finally{setBusy(false);}}
  async function send(){setBusy(true);setError('');try{
    const result=await service.communication({op:'send',...payload(),
      key:Date.now().toString(36)+'-'+Math.random().toString(36).slice(2),
      maxEstimatedCostCents:preview.estimatedCostCents});
    setHistory(await service.communication({op:'history'}));setBody('');setPreview(null);
    setError(`${result.recipientCount} driver${result.recipientCount===1?'':'s'} queued${result.failedRecipients?`; ${result.failedRecipients} delivery failures`:''}.`);
  }catch(e){setError(e.message);}finally{setBusy(false);}}
  const nameOf=uid=>history.find(row=>row.recipientNames?.[uid])?.recipientNames?.[uid]||'Driver';
  const knownDrivers=[...new Set([...history.flatMap(row=>row.recipientIds||[]),...(initialDriverId?[initialDriverId]:[])])];
  return <section className="ops-communications">
    <p>Messages are delivered in the app and by push notification. SMS is temporarily unavailable.</p>
    <div className="ops-expense-form">
      <label>Recipients<select value={kind} onChange={e=>{setKind(e.target.value);setPreview(null);setValue('');}}>
        <option value="individual">Individual driver</option><option value="online">Online drivers</option>
        <option value="approved">Approved drivers</option><option value="market">Market</option>
        <option value="capability">Vehicle capability</option></select></label>
      {['individual','market','capability'].includes(kind) && <label>{kind==='individual'?'Driver':kind==='market'?'Market':'Capability'}
        {kind==='market'?<select value={value} onChange={e=>{setValue(e.target.value);setPreview(null);}}><option value="">Choose…</option><option value="Bakersfield">Bakersfield</option></select>
          :kind==='individual'?<select value={value} onChange={e=>{setValue(e.target.value);setSelectedDriver(e.target.value?{uid:e.target.value}:null);setPreview(null);}}>
            <option value="">Choose driver…</option>{knownDrivers.map(uid=><option key={uid} value={uid}>{nameOf(uid)}</option>)}</select>
            :<input value={value} onChange={e=>{setValue(e.target.value);setPreview(null);}} />}</label>}
    </div>
    <label>Message<textarea maxLength={320} value={body} onChange={e=>{setBody(e.target.value);setPreview(null);}} rows={4} /></label>
    <div><button disabled={busy||!body.trim()} onClick={check}>Preview recipients and cost</button></div>
    {preview && <div className="ops-financial-metric"><strong>{preview.recipientCount} driver{preview.recipientCount===1?'':'s'}</strong>
      <span>Push and in-app delivery · no paid message cost</span>
      <button disabled={busy||!preview.recipientCount} onClick={send}>Send message</button></div>}
    {!!error && <p role="status">{error}</p>}
    <h2>Message history</h2>
    {history.map(row=><div className="ops-financial-metric" key={row.id}><strong>{row.body}</strong>
      <span>{row.recipientCount} recipient{row.recipientCount===1?'':'s'} · {row.status} · {row.createdAt?new Date(row.createdAt).toLocaleString():'Queued'}</span>
      {(row.recipientIds||[]).map(uid=><button key={uid} onClick={()=>setSelectedDriver({uid,messageId:row.id})}>Conversation with {row.recipientNames?.[uid]||nameOf(uid)}</button>)}
    </div>)}
    {selectedDriver&&<DriverConversation key={selectedDriver.uid+'-'+(selectedDriver.messageId||'latest')} service={service}
      driverId={selectedDriver.uid} messageId={selectedDriver.messageId} driverName={nameOf(selectedDriver.uid)} />}
  </section>;
}
