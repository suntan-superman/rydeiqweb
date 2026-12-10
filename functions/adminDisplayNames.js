const admin=require('firebase-admin');
const accountName=record=>{const value=record||{},p={...value.profile,...value.personal_info,...value.personalInfo,...value.webApplication?.fields};return p.name||p.fullName||[p.firstName||value.firstName,p.lastName||value.lastName].filter(Boolean).join(' ')||value.displayName||value.name;};
// Only called after administrator authorization. At most 100 related accounts per report.
async function namesFor(ids){
  const unique=[...new Set(ids.filter(id=>typeof id==='string'&&/^[\w-]{1,128}$/.test(id)))].slice(0,100);
  if(!unique.length)return {};
  const db=admin.firestore();
  const docs=await db.getAll(...unique.flatMap(id=>[db.doc('users/'+id),db.doc('driverDiscovery/'+id)]));
  const names={};
  unique.forEach((id,index)=>{const user=docs[index*2],driver=docs[index*2+1];const value=driver.get('publicName')||accountName(user.data());if(typeof value==='string'&&value.trim())names[id]=value.trim();});
  const missing=unique.filter(id=>!names[id]);
  if(missing.length){const apps=await db.getAll(...missing.map(id=>db.doc('driverApplications/'+id)));apps.forEach((doc,index)=>{const value=accountName(doc.data());if(typeof value==='string'&&value.trim())names[missing[index]]=value.trim();});}
  return names;
}
module.exports={namesFor};
