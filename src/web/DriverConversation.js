import React,{useCallback,useEffect,useRef,useState} from 'react';
import toast from 'react-hot-toast';

// Refresh only while this conversation is visible. One history call and one
// thread call per interval replace a listener per recipient or message.
export default function DriverConversation({service,driverId,driverName,photo,messageId,onOpenWorkspace}){
  const [conversation,setConversation]=useState(null),[messages,setMessages]=useState([]);
  const [draft,setDraft]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [minimized,setMinimized]=useState(false);
  const [notice,setNotice]=useState('');
  const key=useRef(null),historyRef=useRef(null),seenRef=useRef(new Set()),primedRef=useRef(false),scrollRef=useRef(false);
  useEffect(()=>{if(!scrollRef.current||minimized)return;
    scrollRef.current=false;
    const frame=requestAnimationFrame(()=>{const element=historyRef.current;if(element)element.scrollTop=element.scrollHeight;});
    return()=>cancelAnimationFrame(frame);
  },[messages,conversation,minimized]);
  useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>setNotice(''),10000);return()=>clearTimeout(timer);},[notice]);
  const alertForReply=useCallback(()=>{
    setNotice(`New message from ${driverName||'driver'}`);
    toast(`New message from ${driverName||'driver'}`,{icon:'💬',duration:6000});
    try{const AudioContext=window.AudioContext||window.webkitAudioContext;
      if(AudioContext){const context=new AudioContext();const oscillator=context.createOscillator(),gain=context.createGain();
        oscillator.type='sine';oscillator.frequency.value=660;gain.gain.setValueAtTime(0.08,context.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001,context.currentTime+0.18);
        oscillator.connect(gain);gain.connect(context.destination);oscillator.start();oscillator.stop(context.currentTime+0.18);
        oscillator.onended=()=>context.close();context.resume().catch(()=>context.close());}
    }catch(e){/* Browser audio may require a user gesture; the visual alert remains available. */}
  },[driverName]);
  useEffect(()=>{
    if(!driverId)return;
    let active=true,working=false;
    async function refresh(){if(working||document.hidden)return;working=true;
      try{const rows=await service.communication({op:'history'});
        const match=rows.find(row=>(!messageId||row.id===messageId)&&(row.recipientIds||[]).includes(driverId));
        if(!active)return;
        setConversation(match||null);
        if(match){const replies=await service.communication({op:'thread',messageId:match.id,driverId});
          if(active){const incoming=replies.filter(reply=>reply.from===driverId&&!seenRef.current.has(reply.id));
            replies.forEach(reply=>seenRef.current.add(reply.id));
            if(primedRef.current&&incoming.length)alertForReply();
            if(!primedRef.current||incoming.length)scrollRef.current=true;
            primedRef.current=true;setMessages(replies);}}
        else {primedRef.current=true;setMessages([]);}
        if(active)setError('');
      }catch(e){if(active)setError(e.message||'Messages are unavailable.');}
      finally{working=false;}}
    refresh();const timer=setInterval(refresh,10000);
    const visible=()=>{if(!document.hidden)refresh();};document.addEventListener('visibilitychange',visible);
    return()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',visible);};
  },[service,driverId,messageId,alertForReply]);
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
    {notice&&<button type="button" className="ops-conversation-notice" role="status" onClick={()=>{setMinimized(false);scrollRef.current=true;setNotice('');}}>{notice} · View latest</button>}
    {!minimized&&<><div ref={historyRef} className="ops-conversation-history" role="log" aria-live="polite">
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
