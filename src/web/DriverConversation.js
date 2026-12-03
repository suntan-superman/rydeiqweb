import React,{useEffect,useRef,useState} from 'react';

// Refresh only while this conversation is visible. One history call and one
// thread call per interval replace a listener per recipient or message.
export default function DriverConversation({service,driverId,driverName,photo,messageId,onOpenWorkspace}){
  const [conversation,setConversation]=useState(null),[messages,setMessages]=useState([]);
  const [draft,setDraft]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [minimized,setMinimized]=useState(false);
  const key=useRef(null);
  useEffect(()=>{
    if(!driverId)return;
    let active=true,working=false;
    async function refresh(){if(working||document.hidden)return;working=true;
      try{const rows=await service.communication({op:'history'});
        const match=rows.find(row=>(!messageId||row.id===messageId)&&(row.recipientIds||[]).includes(driverId));
        if(!active)return;
        setConversation(match||null);
        if(match){const replies=await service.communication({op:'thread',messageId:match.id,driverId});
          if(active)setMessages(replies);}
        else setMessages([]);
        if(active)setError('');
      }catch(e){if(active)setError(e.message||'Messages are unavailable.');}
      finally{working=false;}}
    refresh();const timer=setInterval(refresh,10000);
    const visible=()=>{if(!document.hidden)refresh();};document.addEventListener('visibilitychange',visible);
    return()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',visible);};
  },[service,driverId,messageId]);
  async function send(){if(!draft.trim()||busy)return;
    setBusy(true);setError('');const sendKey=key.current||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    key.current=sendKey;
    try{if(conversation){await service.communication({op:'adminReply',messageId:conversation.id,driverId,body:draft.trim(),key:sendKey});
        setMessages(await service.communication({op:'thread',messageId:conversation.id,driverId}));}
      else {await service.communication({op:'send',target:{kind:'individual',uid:driverId},body:draft.trim(),channels:['in_app','push'],key:sendKey});
        const rows=await service.communication({op:'history'});setConversation(rows.find(row=>(row.recipientIds||[]).includes(driverId))||null);}
      setDraft('');key.current=null;
    }catch(e){setError(e.message||'Message could not be sent. Retry without changing the text.');}
    finally{setBusy(false);}}
  return <section className="ops-conversation" aria-label={`Conversation with ${driverName||'driver'}`}>
    <header className="ops-conversation-header"><div className="ops-live-person">
      {photo?<img alt="" src={photo}/>:<span className="ops-live-avatar">{(driverName||'D').slice(0,1)}</span>}
      <strong>{driverName||'Driver'}</strong></div><button type="button" onClick={()=>setMinimized(v=>!v)}>{minimized?'Expand':'Minimize'}</button></header>
    {!minimized&&<><div className="ops-conversation-history" role="log" aria-live="polite">
      {conversation?<><p><strong>AnyRyde Operations</strong><time>{conversation.createdAt?new Date(conversation.createdAt).toLocaleString():''}</time><span>{conversation.body}</span></p>
        {messages.map(message=><p key={message.id}><strong>{message.from==='AnyRyde Operations'?'AnyRyde Operations':driverName||'Driver'}</strong>
          <time>{message.createdAt?new Date(message.createdAt).toLocaleString():''}</time><span>{message.body}</span></p>)}</>
        :<p>No previous messages. Start a conversation below.</p>}
    </div>
    <label>Message to {driverName||'driver'}<textarea rows={2} maxLength={320} value={draft}
      onChange={event=>{setDraft(event.target.value);key.current=null;}}/></label>
    <div className="ops-conversation-actions"><button type="button" disabled={busy||!draft.trim()} onClick={send}>{busy?'Sending…':'Send message'}</button>
      {onOpenWorkspace&&<button type="button" onClick={onOpenWorkspace}>Open in Communications</button>}</div>
    {error&&<p role="alert">{error}</p>}</>}
  </section>;
}
