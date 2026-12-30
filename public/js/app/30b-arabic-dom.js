/* Arabic interface pass.
   Screens build their HTML from English templates; most labels are wrapped in ERPText,
   but many sentences, headings and status words were not. In Arabic, this pass translates
   any visible text node, placeholder, title or aria-label whose whole text is in the
   dictionary (public/js/language-ar.js). Dictionary lines may hold {0}, {1}... for numbers,
   amounts, dates or document numbers, e.g. "{0} orders · {1} quotations = {0} أوامر · {1} عروض".
   Data the user typed is never matched unless it is exactly a dictionary phrase. */
(function(){
  'use strict';
  if(typeof document==='undefined'||!globalThis.ERPText)return;
  const norm=s=>String(s).trim().replace(/\s+/g,' ').toLowerCase();
  const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  // Compiled on first use in Arabic. Each pattern keeps its longest fixed piece of text, so most text is
  // ruled out with one substring test instead of a regular expression.
  let patterns=null;
  function compile(){
    patterns=[];
    for(const row of String(globalThis.ERP_ARABIC||'').split('\n')){
      const b=row.lastIndexOf(' = ');if(b<0)continue;
      const en=row.slice(0,b).trim(),ar=row.slice(b+3).trim();
      if(!/\{\d\}/.test(en))continue;
      const order=[];
      const src='^'+esc(norm(en)).replace(/\\\{(\d)\\\}/g,(_,i)=>{order.push(+i);return '(.+?)';})+'$';
      const literal=norm(en).split(/\{\d\}/).reduce((a,b)=>b.trim().length>a.length?b.trim():a,'');
      patterns.push({re:new RegExp(src,'i'),order,ar,literal,weight:en.replace(/\{\d\}/g,'').length});
    }
    patterns.sort((a,b)=>b.weight-a.weight);
  }
  const cache=new Map();
  function arabic(text){
    const key=norm(text);if(!key||!/[a-z]/i.test(key))return null;
    if(cache.has(key))return cache.get(key);
    let out=ERPText.arabic(key);
    if(out===key)out=null;
    if(out===null){
      if(!patterns)compile();
      for(const p of patterns){
        if(p.literal&&!key.includes(p.literal))continue;
        const m=p.re.exec(key);if(!m)continue;
        const parts=[];p.order.forEach((i,k)=>parts[i]=m[k+1]);
        // Restore the original letter case of the captured values (document numbers, names).
        const raw=String(text).trim().replace(/\s+/g,' ');
        const mRaw=new RegExp(p.re.source,'i').exec(raw);
        if(mRaw)p.order.forEach((i,k)=>parts[i]=mRaw[k+1]);
        out=p.ar.replace(/\{(\d)\}/g,(_,i)=>parts[i]??'');break;
      }
    }
    if(cache.size>5000)cache.clear();
    cache.set(key,out);return out;
  }
  const written=new WeakMap();
  // Status words inside badges: the same English word can be a button elsewhere ("Open" = فتح).
  const STATUS={open:'مفتوحة',paid:'مدفوعة','partly paid':'مدفوعة جزئياً',partial:'جزئي',overdue:'متأخرة',draft:'مسودة',active:'نشط',inactive:'غير نشط',available:'متاحة','on hire':'مؤجرة',retired:'خارج الخدمة',confirmed:'مؤكد',approved:'معتمد',review:'تحتاج مراجعة',rejected:'مرفوض',cancelled:'ملغى',canceled:'ملغى',closed:'مغلق',posted:'مرحّل',pending:'معلق',submitted:'مقدّم',credited:'مُشعَر دائن',completed:'مكتمل',delivered:'مسلّم',invoiced:'مفوتر',billed:'مفوتر',received:'مستلم',expired:'منتهٍ',reconciled:'مطابَق',unreconciled:'غير مطابَق',agreed:'متطابق',disputed:'مختلف عليه',sent:'مُرسل','not sent':'لم يُرسل',pass:'ناجح',recorded:'مسجّل',locked:'مقفل',won:'مكتسبة',lost:'خاسرة',new:'جديد',terminated:'منتهٍ',ended:'منتهٍ',ordered:'تم الطلب',quoted:'أُرسل عرض',accepted:'مقبول',expiring:'ينتهي قريباً'};
  const STATUS_SEL='.pill,.ax-pill,.badge,.tag,.cy-status,[class*="status"],[class*="-pill"]';
  const SKIP='script,style,textarea,code,pre,[contenteditable="true"],[data-no-translate],.disc-message-text';
  const ATTRS=['placeholder','title','aria-label'];
  function translateText(node){
    // Large financial tables contain mostly amounts, dates and already-Arabic
    // strings. Reject these before doing any ancestor-selector work.
    const v=node.nodeValue;if(!v||!/[A-Za-z]/.test(v)||/[\u0600-\u06FF]/.test(v))return;
    if(written.get(node)===v)return;
    const p=node.parentElement;if(!p||p.closest(SKIP))return;
    const knownStatus=STATUS[norm(v)];
    const st=knownStatus&&p.closest(STATUS_SEL)?knownStatus:null;
    const t=st||arabic(v);if(!t||norm(t)===norm(v))return;
    const lead=v.match(/^\s*/)[0],trail=v.match(/\s*$/)[0],next=lead+t+trail;
    written.set(node,next);node.nodeValue=next;
  }
  function translateAttrs(el){
    for(const a of ATTRS){
      const v=el.getAttribute&&el.getAttribute(a);
      if(!v||/[\u0600-\u06FF]/.test(v))continue;
      const t=arabic(v);if(t&&norm(t)!==norm(v))el.setAttribute(a,t);
    }
  }
  function translateTree(root){
    if(!root)return;
    if(root.nodeType===3){translateText(root);return;}
    if(root.nodeType!==1||root.closest?.(SKIP))return;
    translateAttrs(root);
    for(const el of root.querySelectorAll('[placeholder],[title],[aria-label]'))if(!el.closest(SKIP))translateAttrs(el);
    const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let n;
    while((n=w.nextNode()))translateText(n);
  }
  const ROOTS=['app','nav','toast','launcher'];
  const targets=()=>ROOTS.map(id=>document.getElementById(id)).filter(Boolean);
  let observers=[];
  // initial=false when the caller redraws the screens right after (language switch): the observers translate the new content.
  function start(initial=true){
    if(observers.length||ERPText.language!=='ar')return;
    if(initial)for(const t of targets())translateTree(t);
    if(typeof MutationObserver!=='function')return;
    const mo=new MutationObserver(records=>{
      for(const r of records){
        if(r.type==='characterData')translateText(r.target);
        else for(const n of r.addedNodes)translateTree(n);
      }
    });
    for(const t of targets())mo.observe(t,{childList:true,subtree:true,characterData:true});
    // Dialogs and drawers appended to <body> (previews, side panels).
    const body=new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes)if(n.nodeType===1&&!ROOTS.includes(n.id))translateTree(n);});
    body.observe(document.body,{childList:true});
    observers=[mo,body];
  }
  function stop(){for(const o of observers)o.disconnect();observers=[];}
  globalThis.ERPArabicDom={translateTree,arabic,start,stop};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>start());else start();
  globalThis.addEventListener?.('erp-language',()=>ERPText.language==='ar'?start(false):stop());
})();
