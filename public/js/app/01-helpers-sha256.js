/* ---------- helpers ---------- */
const $=s=>document.querySelector(s);
// One formatter reused: toLocaleString with options builds a new formatter on every call, which slowed large screens.
const FMT2=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const fmt=n=>FMT2.format(Number(n)||0);
// Half-up rounding on the decimal value: 1.5 × 15% is 0.225 and rounds to 0.23. Multiplying binary floats first
// (0.22499999…) rounded thousands of VAT amounts down by a halala.
const roundTo=(n,places)=>{const f=10**places;return Math.round(Number(((Number(n)||0)*f).toPrecision(15)))/f;};
const r2=n=>roundTo(n,2);
const amt=n=>r2(n).toFixed(2);
// An hourly rate is a monthly rate ÷ 260 kept to four decimals for the calculation (owner, 24 Dec 2026). Screens and
// printouts show two decimals (fmt); the e-invoice XML carries the exact unit price so its amounts agree.
const amtP=n=>{let t=(Math.round((Number(n)||0)*1000000)/1000000).toFixed(6);while(/\.\d{2,}0$/.test(t))t=t.slice(0,-1);return t;};
const r6=n=>roundTo(n,6);
const r4=n=>roundTo(n,4);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const jsAttrString=value=>esc(JSON.stringify(String(value??'')));
const ymd=x=>`${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`;
// Formatters are made on first use and then reused.
let RIYADH_DATE=null,RIYADH_TIME=null;
const today=()=>(RIYADH_DATE||=new Intl.DateTimeFormat('en-CA',{timeZone:RIYADH})).format(new Date());
const nowTime=()=>(RIYADH_TIME||=new Intl.DateTimeFormat('en-GB',{timeZone:RIYADH,hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'})).format(new Date());
const addDays=(d,n)=>{const x=new Date(d+'T00:00:00');x.setDate(x.getDate()+n);return ymd(x);};
const daysBetween=(a,b)=>Math.round((new Date(b+'T00:00:00')-new Date(a+'T00:00:00'))/86400000);
const sum=(arr,k)=>r2(arr.reduce((s,x)=>s+(Number(x[k])||0),0));
const uid=p=>p+'-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const inRange=(d,f,t)=>(!f||d>=f)&&(!t||d<=t);
const byDate=(x,y)=>x.date.localeCompare(y.date)||x.id.localeCompare(y.id);
const isDr=a=>a.type==='asset'||a.type==='expense';
const validVat=v=>/^3\d{13}3$/.test(String(v||''));
const emptyCats=()=>({S:{taxable:0,vat:0},Z:{taxable:0,vat:0},E:{taxable:0,vat:0},O:{taxable:0,vat:0}});
const addCats=(acc,byCat,sign)=>['S','Z','E','O'].forEach(c=>{
  acc[c].taxable=r2(acc[c].taxable+sign*((byCat[c]&&byCat[c].taxable)||0));
  acc[c].vat=r2(acc[c].vat+sign*((byCat[c]&&byCat[c].vat)||0));
});
function toast(msg,err){if(!err&&window.__erpSaveRejected)return;const t=$('#toast'); if(!err&&window.__reconcileNote){ msg=msg+' — '+window.__reconcileNote; window.__reconcileNote=''; } t.textContent=ERPText.text(msg);t.className='toast'+(err?' err':'');t.style.display='block';clearTimeout(t._h);t._h=setTimeout(()=>t.style.display='none',err||msg.length<90?3800:8000);}
function newUuid(){
  const b=new Uint8Array(16);
  if(typeof crypto!=='undefined'&&crypto.getRandomValues) crypto.getRandomValues(b); else for(let i=0;i<16;i++) b[i]=Math.floor(Math.random()*256);
  b[6]=(b[6]&0x0f)|0x40; b[8]=(b[8]&0x3f)|0x80;
  const h=[...b].map(x=>x.toString(16).padStart(2,'0')).join('');
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}

/* ---------- SHA-256 (synchronous, for invoice hash chain) ---------- */
const K256=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
const ror=(x,n)=>(x>>>n)|(x<<(32-n));
function sha256Hex(bytes){
  let H=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const l=bytes.length, bits=l*8;
  const padLen=Math.ceil((l+9)/64)*64;
  const m=new Uint8Array(padLen); m.set(bytes); m[l]=0x80;
  const dv=new DataView(m.buffer);
  dv.setUint32(padLen-8,Math.floor(bits/0x100000000)>>>0); dv.setUint32(padLen-4,bits>>>0);
  const W=new Uint32Array(64);
  for(let off=0;off<padLen;off+=64){
    for(let i=0;i<16;i++) W[i]=dv.getUint32(off+i*4);
    for(let i=16;i<64;i++){
      const s0=ror(W[i-15],7)^ror(W[i-15],18)^(W[i-15]>>>3);
      const s1=ror(W[i-2],17)^ror(W[i-2],19)^(W[i-2]>>>10);
      W[i]=(W[i-16]+s0+W[i-7]+s1)>>>0;
    }
    let [a,b,c,d,e,f,g,h]=H;
    for(let i=0;i<64;i++){
      const S1=ror(e,6)^ror(e,11)^ror(e,25);
      const ch=(e&f)^(~e&g);
      const t1=(h+S1+ch+K256[i]+W[i])>>>0;
      const S0=ror(a,2)^ror(a,13)^ror(a,22);
      const mj=(a&b)^(a&c)^(b&c);
      const t2=(S0+mj)>>>0;
      h=g; g=f; f=e; e=(d+t1)>>>0; d=c; c=b; b=a; a=(t1+t2)>>>0;
    }
    const v=[a,b,c,d,e,f,g,h];
    H=H.map((x,i)=>(x+v[i])>>>0);
  }
  return H.map(x=>x.toString(16).padStart(8,'0')).join('');
}
const enc=s=>new TextEncoder().encode(String(s));
const b64=bytes=>{let s='';bytes.forEach(b=>s+=String.fromCharCode(b));return btoa(s);};
const INITIAL_PIH=btoa(sha256Hex(enc('0')));

