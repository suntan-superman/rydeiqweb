import React,{useState} from 'react';

export function formatUsPhone(value='') {
  const raw=String(value).replace(/\D/g,'');
  const country=raw.length>10 && raw.startsWith('1');
  const digits=(country?raw.slice(1):raw).slice(0,10);
  if (!digits) return '';
  const prefix=country?'+1 ':'';
  if (digits.length<3) return prefix+'('+digits;
  if (digits.length===3) return prefix+'('+digits+')';
  if (digits.length<7) return prefix+'('+digits.slice(0,3)+') '+digits.slice(3);
  return prefix+'('+digits.slice(0,3)+') '+digits.slice(3,6)+'-'+digits.slice(6);
}

export default function PhoneInput({value,onChange,...props}) {
  const [local,setLocal]=useState('');
  const shown=formatUsPhone(value===undefined?local:value);
  function update(event) {
    const input=event.currentTarget;
    const digitsBefore=input.value.slice(0,input.selectionStart??input.value.length).replace(/\D/g,'').length;
    const formatted=formatUsPhone(input.value);
    if (value===undefined) setLocal(formatted);
    onChange?.(formatted);
    requestAnimationFrame(()=>{
      if (document.activeElement!==input) return;
      let cursor=0,seen=0;
      while (cursor<formatted.length && seen<digitsBefore) {
        if (/\d/.test(formatted[cursor])) seen++;
        cursor++;
      }
      input.setSelectionRange(cursor,cursor);
    });
  }
  return <input {...props} type="tel" inputMode="tel" autoComplete="tel" maxLength={17}
    placeholder="(661) 555-0123" pattern={'(?:\\+1 )?\\([0-9]{3}\\) [0-9]{3}-[0-9]{4}'}
    title="Enter a 10-digit US telephone number" value={shown} onChange={update}/>;
}
