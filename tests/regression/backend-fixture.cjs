// Deterministic, process-local Firestore double. Never contacts Firebase or providers.
const path=require('node:path');
const Module=require('node:module');
const root=process.env.ANYRYDE_FUNCTIONS_ROOT||path.resolve(__dirname,'../../../RydeIQFunctions/functions');
const get=(value,key)=>key.split('.').reduce((v,k)=>v?.[k],value);
const copy=value=>value==null||typeof value!=='object'?value:Array.isArray(value)?value.map(copy):Object.fromEntries(Object.entries(value).map(([k,v])=>[k,copy(v)]));
function fixture(){
  let rows=new Map(),active=null,serial=Promise.resolve(),sequence=0;
  const state=()=>active||rows;
  const timestamp=(ms=Date.now())=>({toMillis:()=>ms,toDate:()=>new Date(ms)});
  const snapshot=ref=>{const value=copy(state().get(ref.path));return {id:ref.id,ref,exists:state().has(ref.path),data:()=>copy(value),get:key=>get(value,key)};};
  const write=(ref,value,merge)=>state().set(ref.path,merge?{...state().get(ref.path),...copy(value)}:copy(value));
  const update=(ref,value)=>{if(!state().has(ref.path))throw Error('Missing fixture '+ref.path);const row=copy(state().get(ref.path));for(const [key,v]of Object.entries(value)){const parts=key.split('.');let target=row;for(const part of parts.slice(0,-1))target=target[part]??=( {} );if(v===DELETE)delete target[parts.at(-1)];else target[parts.at(-1)]=copy(v);}state().set(ref.path,row);};
  const DELETE=Symbol('delete');
  function doc(p){return {path:p,id:p.split('/').at(-1),collection:name=>collection(p+'/'+name),get:async()=>snapshot(doc(p)),set:async(v,o)=>write(doc(p),v,o?.merge),update:async v=>update(doc(p),v),create:async v=>{if(state().has(p))throw Object.assign(Error('exists'),{code:6});write(doc(p),v);},delete:async()=>state().delete(p)};}
  function collection(p,filters=[],sort=null,cap=Infinity){return {path:p,doc:id=>doc(p+'/'+(id||'fixture-'+(++sequence))),
    where:(key,op,value)=>collection(p,[...filters,[key,op,value]],sort,cap),orderBy:(key,direction)=>collection(p,filters,[key,direction],cap),limit:n=>collection(p,filters,sort,n),
    get:async()=>{let docs=[...state().keys()].filter(key=>key.startsWith(p+'/')&&!key.slice(p.length+1).includes('/')).map(key=>snapshot(doc(key)));
      docs=docs.filter(d=>filters.every(([key,op,v])=>{const raw=d.get(key),a=raw?.toMillis?.()??raw,b=v?.toMillis?.()??v;return op==='=='?a===b:op==='>'?a>b:op==='>='?a>=b:op==='<'?a<b:op==='<='?a<=b:op==='in'?b.includes(a):false;}));
      if(sort)docs.sort((a,b)=>{const x=a.get(sort[0])?.toMillis?.()??a.get(sort[0]),y=b.get(sort[0])?.toMillis?.()??b.get(sort[0]);return (x<y?-1:x>y?1:0)*(sort[1]==='desc'?-1:1);});
      docs=docs.slice(0,cap);return {docs,size:docs.length,empty:!docs.length};}};}
  const db={doc,collection,runTransaction:callback=>{const run=serial.then(async()=>{active=new Map([...rows].map(([k,v])=>[k,copy(v)]));const tx={get:ref=>ref.get(),set:(ref,v,o)=>write(ref,v,o?.merge),update,delete:ref=>state().delete(ref.path),create:(ref,v)=>{if(state().has(ref.path))throw Object.assign(Error('exists'),{code:6});write(ref,v);}};try{const result=await callback(tx);rows=active;return result;}finally{active=null;}});serial=run.catch(()=>{});return run;}};
  db.batch=()=>{const writes=[];return {create:(ref,value)=>writes.push(()=>ref.create(value)),set:(ref,value,options)=>writes.push(()=>ref.set(value,options)),update:(ref,value)=>writes.push(()=>ref.update(value)),commit:async()=>{for(const apply of writes)await apply();}};};
  db.getAll=async(...refs)=>Promise.all(refs.map(ref=>ref.get()));
  const firestore=()=>db;firestore.FieldValue={serverTimestamp:()=>timestamp(),delete:()=>DELETE};firestore.Timestamp={fromMillis:timestamp,now:()=>timestamp()};
  const admin={firestore,auth:()=>({getUser:async()=>({customClaims:{anyrydeTestRole:'driver'}})}),app:()=>({options:{credential:{getAccessToken:async()=>({access_token:'fixture'})}}})};
  const scoped={...db,doc:p=>doc('integrationTests/standard/'+p),collection:p=>collection('integrationTests/standard/'+p)};
  const workspace=auth=>({db:scoped,profileDb:db,role:auth.token.role||auth.token.anyrydeTestRole,fixtureRole:auth.token.role||auth.token.anyrydeTestRole,local:false});
  const notifications=[];
  const mocks={};
  function install(){const original=Module._load;Module._load=function(request,parent,...rest){
    if(Object.hasOwn(mocks,request))return mocks[request];
    if(request==='firebase-admin')return admin;
    if(request==='firebase-admin/firestore')return {FieldValue:firestore.FieldValue};
    if(request==='./testWorkspace')return {testWorkspace:async auth=>workspace(auth),currentDriver:async()=>true,isAccountAdmin:async auth=>auth?.uid==='admin'};
    if(request==='./localFuel')return {getLocalFuelPrices:async()=>null,mergePrices:a=>a};
    if(request==='./vehicleEconomics')return {refreshFuelIfStale:async()=>null,automatic:value=>value};
    if(request==='./notificationDelivery')return {sendEvent:async(...args)=>{notifications.push(args);return true;}};
    return original.call(this,request,parent,...rest);};return()=>{Module._load=original;};}
  function load(name){for(const key of Object.keys(require.cache))if(key.startsWith(root+path.sep))delete require.cache[key];const restore=install();try{return require(path.join(root,name));}finally{restore();}}
  async function run(callback){const restore=install(),previous=global.fetch;global.fetch=async()=>{throw Error('External request forbidden in deterministic fixtures');};try{return await callback();}finally{restore();global.fetch=previous;}}
  return {db,scoped,load,run,timestamp,notifications,workspace,mock:(name,value)=>{mocks[name]=value;},seed:(p,v)=>rows.set(p,copy(v)),read:p=>copy(rows.get(p)),entries:()=>[...rows.entries()],auth:(uid,role)=>({uid,token:{role,email:uid+'@example.com',name:uid}})};
}
module.exports={fixture,root};
