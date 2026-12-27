/* Notification rules shared by the browser and the server: what each employee chose, and when alerts stay quiet. */
(function(root,make){const api=make();if(typeof module==='object'&&module.exports)module.exports=api;else root.ERPNotify=api;})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const tones=Object.freeze(['pop','soft','chime','bell','knock']);
const ringtones=Object.freeze(['classic','digital','marimba','gentle']);
const defaults=Object.freeze({
 sound:true,popup:true,popupSeconds:8,volume:70,
 direct:true,group:true,mention:true,calls:true,requests:true,
 toneDirect:'pop',toneGroup:'soft',toneMention:'chime',toneCall:'classic',toneVideo:'digital',
 dnd:false,muteUntil:0,quiet:false,quietFrom:'22:00',quietTo:'07:00',
 privacy:false,hideOnline:false
});
const seconds=Object.freeze([5,8,15,30]);
const clock=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
function valid(k,v){
 if(typeof defaults[k]==='boolean')return typeof v==='boolean';
 if(k==='popupSeconds')return seconds.includes(v);
 if(k==='volume')return Number.isInteger(v)&&v>=0&&v<=100;
 if(k==='muteUntil')return Number.isSafeInteger(v)&&v>=0;
 if(k==='quietFrom'||k==='quietTo')return clock(v);
 if(k==='toneCall'||k==='toneVideo')return ringtones.includes(v);
 return tones.includes(v);
}
/* Unknown or damaged values fall back to the default; the result always has every setting. */
function normalize(raw){
 const out={...defaults};
 if(raw&&typeof raw==='object')for(const k of Object.keys(defaults))if(Object.hasOwn(raw,k)&&valid(k,raw[k]))out[k]=raw[k];
 return out;
}
/* The names of settings that are unknown or have a value that is not allowed. */
const problems=raw=>!raw||typeof raw!=='object'||Array.isArray(raw)?['settings']:Object.keys(raw).filter(k=>!Object.hasOwn(defaults,k)||!valid(k,raw[k]));
/* Quiet hours follow Riyadh time, like the rest of the ERP, and may run past midnight. */
function inQuietHours(p,now=Date.now()){
 if(!p.quiet||p.quietFrom===p.quietTo)return false;
 const at=new Date(now+3*3600e3).toISOString().slice(11,16);
 return p.quietFrom<p.quietTo?at>=p.quietFrom&&at<p.quietTo:at>=p.quietFrom||at<p.quietTo;
}
const silent=(p,now=Date.now())=>!!p.dnd||inQuietHours(p,now);
/* kind: direct, group, mention, calls or requests. A temporary mute covers messages only. */
function allows(p,kind,now=Date.now()){
 if(silent(p,now))return false;
 if(['direct','group','mention'].includes(kind)&&p.muteUntil>now)return false;
 return p[kind]!==false;
}
return {tones,ringtones,seconds,defaults,normalize,problems,inQuietHours,silent,allows};
});
