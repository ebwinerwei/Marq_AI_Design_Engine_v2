// Isolated local service; no customer data and no external AI calls.
const {chromium}=require('playwright'),{spawn}=require('child_process');
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'../..'),data=fs.mkdtempSync(path.join(os.tmpdir(),'marq-height-qa-'));
 const child=spawn('python3.12',['-u','server.py','--port','18977','--data',data],{cwd:root});let browser,stderr='';child.stderr.on('data',v=>stderr+=v);
 try{
  await new Promise((resolve,reject)=>{child.stdout.once('data',resolve);child.once('exit',()=>reject(Error(stderr)))});
  browser=await chromium.launch({channel:'chrome'});const page=await browser.newPage({viewport:{width:1440,height:1050}}),errors=[],paid=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/\/(ai|intent-run-start)$/.test(r.url()))paid.push(r.url())});
  await page.goto('http://127.0.0.1:18977');await page.waitForSelector('#metric strong');
  const save=async()=>{
   const req=page.waitForRequest(r=>r.url().endsWith('/save'));
   const res=page.waitForResponse(r=>r.url().endsWith('/save'));
   await page.click('#save');const body=(await req).postDataJSON(),reply=await(await res).json();
   await page.waitForFunction(n=>document.querySelector('#status').textContent===`r${n} を保存しました`,reply.n);
   return {...body,reply};
  };
  const api=(route,b)=>page.evaluate(async({route,b})=>{const res=await fetch('/api/made/v1/'+route,b?{method:'POST',headers:{'Content-Type':'application/json','X-Made-Request':'1'},body:JSON.stringify(b)}:{});if(!res.ok)throw Error(await res.text());return res.json()},{route,b});
  const snapshot=()=>page.locator('#plan').evaluate(c=>c.toDataURL());
  const old=await save(),drawing=await snapshot();
  await page.fill('#floors','9000,9000,9000');assert(await page.locator('#heightPending').isVisible());assert.equal(await snapshot(),drawing);
  await page.click('#save');await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('変更は未適用'));
  assert.equal((await api('project?pid='+old.pid)).project.head,1);
  await page.click('#heightCancel');assert.equal(await page.inputValue('#floors'),'7000,6500,6600');assert.equal(await snapshot(),drawing);
  // Modal cancellation restores fields too.
  await page.fill('#floors','9000,9000,9000');await page.click('#heightChange');await page.waitForSelector('dialog[open]');
  assert.equal(await page.locator('[data-height-face]:checked').count(),1);
  await page.click('dialog [value=cancel]');await page.waitForFunction(()=>document.querySelector('#floors').value==='7000,6500,6600');assert.equal(await snapshot(),drawing);
  // Failed preview cannot mutate source or enable apply.
  await page.fill('#floors','9000,9000,9000');await page.click('#heightChange');await page.waitForSelector('dialog[open]');
  await page.route('**/height-preview',route=>route.fulfill({status:422,contentType:'application/json',body:JSON.stringify({error:'QA 寸法変更失敗'})}));
  await page.click('#heightPreview');await page.waitForFunction(()=>document.querySelector('#heightDetails').textContent==='QA 寸法変更失敗');assert(await page.locator('#confirm').isDisabled());assert.equal(await snapshot(),drawing);
  await page.unroute('**/height-preview');
  await page.selectOption('[data-height-anchor="南:1"]','floor');await page.selectOption('[data-height-floor="南:1"]','2');
  await page.check('#heightBaseline');await page.click('#heightPreview');await page.waitForSelector('#heightDetails canvas');
  assert(await page.locator('#confirm').isDisabled(),'different wall heights require explicit review');
  assert.match(await page.locator('#heightDetails').textContent(),/底端高さ 0 → 0/);
  await page.check('#heightAcknowledge');await page.click('#heightPreview');await page.waitForFunction(()=>!document.querySelector('#confirm').disabled);
  await page.locator('#heightDetails').screenshot({path:path.join(os.tmpdir(),'marq-height-preview.png')});
  await page.click('#confirm');await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('寸法変更後の基準案を適用'));
  assert.match(await page.locator('#mode option:checked').textContent(),/基準案/);assert.notEqual(await snapshot(),drawing);
  const changed=await save(),features=changed.spec.faces[0].features;
  assert.equal(changed.reply.n,2);assert.deepEqual(features[2].poly,[[3500,23000],[7500,23000],[7500,27000],[3500,27000]]);
  assert.deepEqual(features[1].poly,[[13000,12800],[31000,12800],[31000,14100],[13000,14100]]);
  assert.deepEqual(features[0].poly,old.spec.faces[0].features[0].poly);
  assert.deepEqual(changed.spec.faces[1],old.spec.faces[1]);
  const original=await api(`revision?pid=${old.pid}&n=1`);assert.deepEqual(original.spec.faces,old.spec.faces);
  const persisted=await api(`revision?pid=${old.pid}&n=2`);assert.equal(persisted.result.heightEdit.state,'baseline');
  await page.click('[data-view=scene]');await page.waitForSelector('#viewport canvas');
  const world=await page.evaluate(async({spec,result})=>{const {point}=await import('/view.js');const face=spec.faces[0],H=result.faces[0].height;return spec.faces[0].features.filter(v=>v.kind==='berth').map(f=>f.poly.map(([x,y])=>point(face,H,x,y).y))},persisted);
  for(const ys of world)assert.deepEqual(ys,[4,4,0,0]);
  await page.locator('#viewport').screenshot({path:path.join(os.tmpdir(),'marq-height-3d.png')});
  await page.click('[data-view=review]');await page.getByText('この版を開く',{exact:true}).first().click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('保存版を読み込み'));
  await page.click('[data-view=elevation]');assert.equal(await page.inputValue('#floors'),'9000,9000,9000');
  const again=await save();assert.deepEqual(again.spec.faces,changed.spec.faces);assert.equal(again.reply.resultId,changed.reply.resultId);
  await page.locator('details').filter({has:page.locator('#jsonOut')}).evaluate(d=>d.open=true);
  const downloadEvent=page.waitForEvent('download');await page.click('#jsonOut');const download=await downloadEvent;
  const reference=JSON.parse(fs.readFileSync(await download.path(),'utf8'));assert.equal(reference.schema,'made-revision-reference-v1');
  await page.locator('#jsonIn').setInputFiles({name:'height-reference.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(reference))});
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('保存版を読み込み'));
  const branchSave=await save();assert.notEqual(branchSave.pid,old.pid);assert.deepEqual(branchSave.spec.faces,changed.spec.faces);
  assert.deepEqual(errors,[]);assert.deepEqual(paid,[]);
  console.log('PASS pending/cancel/failed preview/scope/ack/apply/2D/3D/save/reopen/idempotence/source preservation/reference export and import branch; no AI calls');
 }finally{if(browser)await browser.close();child.kill();fs.rmSync(data,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
