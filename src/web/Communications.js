import React,{useEffect,useState} from 'react';

export default function Communications({service,initialDriverId}) {
  const [kind,setKind]=useState(initialDriverId?'individual':'online');
  const [value,setValue]=useState(initialDriverId || '');
  const [body,setBody]=useState('');
  const [preview,setPreview]=useState(null);
  const [history,setHistory]=useState([]);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [selected,setSelected]=useState(null);
  const [replies,setReplies]=useState([]);
  const [threadDraft,setThreadDraft]=useState('');
  const [replyKey,setReplyKey]=useState('');
  useEffect(()=>{let active=true;
    service.communication({op:'history'}).then(rows=>active&&setHistory(rows)).catch(e=>active&&setError(e.message));
    return ()=>{active=false;};
  },[service]);
  useEffect(()=>{if(initialDriverId){setKind('individual');setValue(initialDriverId);setPreview(null);}},[initialDriverId]);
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
  async function openThread(messageId,driverId){setSelected({messageId,driverId});setReplies([]);
    try{setReplies(await service.communication({op:'thread',messageId,driverId}));}
    catch(e){setError(e.message);}}
  async function sendThreadReply(){if(!selected||!threadDraft.trim()||busy)return;
    const key=replyKey||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    setReplyKey(key);setBusy(true);setError('');try{await service.communication({op:'adminReply',...selected,body:threadDraft.trim(),key});
      setThreadDraft('');setReplyKey('');setReplies(await service.communication({op:'thread',...selected}));}
    catch(e){setError(e.message);}finally{setBusy(false);}}
  return <section className="ops-communications">
    <p>Messages are delivered in the app and by push notification. SMS is temporarily unavailable.</p>
    <div className="ops-expense-form">
      <label>Recipients<select value={kind} onChange={e=>{setKind(e.target.value);setPreview(null);setValue('');}}>
        <option value="individual">Individual driver</option><option value="online">Online drivers</option>
        <option value="approved">Approved drivers</option><option value="market">Market</option>
        <option value="capability">Vehicle capability</option></select></label>
      {['individual','market','capability'].includes(kind) && <label>{kind==='individual'?'Driver record ID':kind==='market'?'Market':'Capability'}
        {kind==='market'?<select value={value} onChange={e=>{setValue(e.target.value);setPreview(null);}}><option value="">Choose…</option><option value="Bakersfield">Bakersfield</option></select>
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
      {(row.recipientIds||[]).map(uid=><button key={uid} onClick={()=>openThread(row.id,uid)}>Replies from {uid}</button>)}
    </div>)}
    {selected && <div className="ops-financial-metric"><strong>Conversation with driver {selected.driverId}</strong>
      <p><strong>AnyRyde Operations:</strong> {history.find(row=>row.id===selected.messageId)?.body}</p>
      {replies.length?replies.map(reply=><p key={reply.id}><strong>{reply.from==='AnyRyde Operations'?'AnyRyde Operations':'Driver'}:</strong> {reply.body}
        <small> {reply.createdAt?new Date(reply.createdAt).toLocaleString():''}</small></p>):<p>No replies recorded.</p>}
      <label>Reply in this conversation<textarea maxLength={320} rows={2} value={threadDraft} onChange={e=>{setThreadDraft(e.target.value);setReplyKey('');}} /></label>
      <button disabled={busy||!threadDraft.trim()} onClick={sendThreadReply}>Send reply</button></div>}
  </section>;
}
