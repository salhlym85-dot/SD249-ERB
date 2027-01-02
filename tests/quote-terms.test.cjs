'use strict';
/* Owner (27 Dec 2026): the terms of a quotation are edited easily on the quotation itself: each standard clause can be
   left out or changed for this quotation only, quick clauses (diesel, food, accommodation…) are added with one click and
   one with the same title replaces the other, the edits come back when the quotation is edited, and the print shows
   exactly that; the standard terms in settings do not change. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'quote-terms-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026',OUT=process.env.UI_OUTPUT||'';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 const flush=()=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(ERPCloud.state.conflict||!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
 try{
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345'};
  seed.customers=[{id:'c1',name:'Zamil Operations',terms:30}];
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.user&&typeof VIEWS!=='undefined');
  const settingsBefore=await p.evaluate(()=>JSON.stringify(qtCfg().materialTerms||QT_MT_TERMS));
  await p.evaluate(()=>{go('qt','sales');ui.newOpen.qt=true;render();});
  const f=p.locator('form[onsubmit="return saveQT(event)"]');await f.waitFor();
  await f.locator('[name=customerId]').selectOption('c1');await f.locator('[name=payTerms]').selectOption('45D');await f.locator('.es-seg button[data-value=MT]').click();
  await p.evaluate(()=>{addLine('qtL');const r=document.getElementById('qtL').lastElementChild;r.querySelector('.ld').value='Steel plate';r.querySelector('.la').value='4100';r.querySelector('.lq').value=2;r.querySelector('.lp').value=500;});
  const panel=p.locator('#qtTermsEd .qte');await f.getByRole('tab',{name:/^Terms and conditions/}).click();
  assert.equal(await panel.locator('.qte-row').count(),11,'the eleven material clauses are listed');
  // Leave out "Returns and Cancellation"; change "Inspection and Claims" to three days.
  await panel.locator('.qte-row[data-qte="returns and cancellation"] input[type=checkbox]').uncheck();
  const insp=panel.locator('.qte-row[data-qte="inspection and claims"]');
  await insp.locator('[data-qte-edit]').click();
  await insp.locator('textarea').fill('Inspection and Claims: The Buyer shall inspect the materials upon delivery and report any shortage or damage in writing within three (3) calendar days.');
  await insp.locator('[data-qte-edit]').click();
  // Quick clauses: diesel on us, then diesel by the client replaces it; food on us.
  const chip=t=>panel.locator('[data-qte-quick]',{hasText:t});
  await chip('Fuel: on us').click();await chip('Fuel: by the client').click();await chip('Food: on us').click();
  assert.equal(await f.locator('[name=conditions]').inputValue(),'Fuel: Diesel for the equipment shall be provided by the Client.\nFood: Operator meals are provided by SUMOU (on us).','one fuel clause, then food');
  if(OUT)await p.screenshot({path:path.join(OUT,'quote-terms.png'),fullPage:true});
  await f.locator('button[value=draft]').click();await p.waitForTimeout(300);
  assert.equal(await flush(),null,'quotation saved');
  const q=await p.evaluate(()=>{const q=S.quotations.at(-1);return {id:q.id,edits:q.termEdits};});
  assert.deepEqual(Object.keys(q.edits).sort(),['inspection and claims','returns and cancellation']);
  // The print: edited clause, no returns clause, the two quick clauses; settings unchanged.
  const html=await p.evaluate(id=>qtHtml(S.quotations.find(x=>x.id===id)),q.id);
  assert.match(html,/within three \(3\) calendar days/);assert.doesNotMatch(html,/Returns and Cancellation/);assert.doesNotMatch(html,/within \(1\) calendar days/);
  assert.match(html,/Diesel for the equipment shall be provided by the Client/);assert.doesNotMatch(html,/Diesel for the equipment is provided by SUMOU/);
  assert.match(html,/Operator meals are provided by SUMOU/);
  assert.equal(await p.evaluate(()=>JSON.stringify(qtCfg().materialTerms||QT_MT_TERMS)),settingsBefore,'standard terms unchanged');
  // The Terms tab shows what prints.
  await p.evaluate(id=>{go('qt','sales');avOpen('qt',id);avState('qt').tab='terms';render();},q.id);
  assert.match(await p.locator('#app .qte-print').innerText(),/three \(3\) calendar days[\s\S]*Fuel: Diesel/);
  // Editing the quotation brings the changes back.
  await p.evaluate(id=>qtEdit(id),q.id);await p.waitForTimeout(300);
  assert.equal(await p.locator('#qtTermsEd .qte-row[data-qte="returns and cancellation"] input[type=checkbox]').isChecked(),false);
  assert.match(await p.locator('#qtTermsEd .qte-row[data-qte="inspection and claims"] .qte-text').innerText(),/three \(3\)/);
  assert.match(await p.locator('form[onsubmit="return saveQT(event)"] [name=conditions]').inputValue(),/Food: Operator meals/);
  // Standard text again for the inspection clause.
  await p.getByRole('tab',{name:/^Terms and conditions/}).click();
  await p.locator('#qtTermsEd .qte-row[data-qte="inspection and claims"] [data-qte-reset]').click();
  await p.locator('form[onsubmit="return saveQT(event)"] button[value=draft]').click();await p.waitForTimeout(300);assert.equal(await flush(),null);
  assert.deepEqual(await p.evaluate(id=>Object.keys(S.quotations.find(x=>x.id===id).termEdits||{}),q.id),['returns and cancellation']);
  // Payment follows the selection; there is no standard choice.
  await p.evaluate(()=>{go('qt','sales');ui.newOpen.qt=true;draft.qtEdit='';render();});
  assert.equal(await p.locator('form[onsubmit="return saveQT(event)"] [name=payTerms]').getAttribute('required'),'');
  assert.doesNotMatch(await p.locator('form[onsubmit="return saveQT(event)"] [name=payTerms]').innerText(),/Standard/);
  // The equipment terms are the owner's twelve clauses, VAT clause kept with VAT shown, and both sets stay editable.
  const eq=await p.evaluate(()=>quotationDocumentTerms({kind:'EQ',status:'draft',payTerms:'30D',vatShow:true,validUntil:'2027-01-27',contact:null}).items);
  assert.equal(eq.length,12);assert.match(eq[0],/valid until 27\/01\/2027/);assert.match(eq[8],/^VAT:/);assert.match(eq[9],/thirty \(30\)/);assert.match(eq[11],/^Acceptance of Terms:/);
  const kept=await p.evaluate(()=>{
    const std=k=>quotationDocumentTerms(k).items.join('\n');
    const q={kind:'EQ',status:'draft',payTerms:'30D',contact:null};
    const oldApproved=std({kind:'MT',status:'approved',contact:null});
    qtFreezeTerms(q);q.status='approved';
    const s=S.settings,qt=s.qt||{};
    S.settings={...s,qt:{...qt,termsSet:2,terms:'Fuel: edited equipment text.',materialTerms:'Delivery: edited material text.'}};
    const out={approved:std(q),draft:std({kind:'EQ',status:'draft',contact:null}),material:std({kind:'MT',status:'draft',contact:null}),oldApproved};
    S.settings=s;return out;});
  assert.match(kept.approved,/Working Hours/);assert.doesNotMatch(kept.approved,/edited equipment/);
  assert.match(kept.draft,/edited equipment/);assert.match(kept.material,/edited material/);
  assert.match(kept.oldApproved,/sixty \(60\)/);assert.doesNotMatch(kept.oldApproved,/Delivery Time:/);
  assert.deepEqual(errors,[]);
  console.log('PASS quotation terms: leave out and change a clause for this quotation, quick clauses replace by title, print and Terms tab, edits kept on edit, settings unchanged');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
