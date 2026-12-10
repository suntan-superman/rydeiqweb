import React,{useEffect,useState} from 'react';
import {Link,useNavigate,useParams} from 'react-router-dom';
import {workspace} from './workspaceService';
export default function CampaignRedirect(){
  const {campaignSlug}=useParams(),navigate=useNavigate();const [status,setStatus]=useState('Loading campaign…');
  useEffect(()=>{let alive=true;workspace().then(service=>service.foundingInterest({action:'resolveCampaign',slug:campaignSlug})).then(result=>{
    if(!alive)return;
    if(result.active&&result.target?.startsWith('/founding-drivers?'))navigate(result.target,{replace:true});
    else setStatus('This campaign link is inactive or unavailable.');
  }).catch(()=>{if(alive)setStatus('This campaign link could not be loaded.');});return()=>{alive=false;};},[campaignSlug,navigate]);
  return <section className="intro"><p role="status">{status}</p><Link to="/founding-drivers">Explore the Founding Driver Program</Link></section>;
}
