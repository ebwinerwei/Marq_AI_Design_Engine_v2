// Regression for clipped-panel previews; isolated local DB, no model calls.
const {chromium}=require('playwright'),{spawn}=require('child_process');
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'../..'),data=fs.mkdtempSync(path.join(os.tmpdir(),'marq-seams-qa-'));
 const child=spawn('python3.12',['-u','server.py','--port','18978','--data',data],{cwd:root});let browser,stderr='';child.stderr.on('data',v=>stderr+=v);
 try{
  await new Promise((resolve,reject)=>{child.stdout.once('data',resolve);child.once('exit',()=>reject(Error(stderr)))});
  browser=await chromium.launch({channel:'chrome'});const page=await browser.newPage({viewport:{width:1500,height:1100}}),errors=[],calls=[],outputs=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.method()==='POST')calls.push(r.url())});
  page.on('response',async r=>{if(r.url().endsWith('/module-preview')&&r.ok())outputs.push(await r.json())});
  await page.goto('http://127.0.0.1:18978');await page.waitForSelector('#metric strong');
  const save=async()=>{const response=page.waitForResponse(r=>r.url().endsWith('/save'));await page.click('#save');const saved=await(await response).json();await page.waitForFunction(n=>document.querySelector('#status').textContent===`r${n} を保存しました`,saved.n);return saved};
  const snapshot=()=>page.locator('#plan').evaluate(c=>c.toDataURL());
  await save();const original=await snapshot();
  await page.selectOption('#brush','module');await page.waitForFunction(()=>document.querySelector('#modulePanel').textContent.includes('壁面をクリック'));
  await page.locator('#plan').scrollIntoViewIfNeeded();const b=await page.locator('#plan').boundingBox(),k=Math.min(1308/45000,490/20100);
  await page.mouse.click(b.x+((1400-45000*k)/2+14500*k)*b.width/1400,b.y+((570-20100*k)/2+10000*k)*b.height/570);
  await page.check('#moduleIndependent');await page.waitForFunction(()=>{const b=document.querySelector('.module-choice button[data-level="0"]');return b&&!b.disabled});
  await page.locator('.module-choice button[data-level="0"]').click();await page.waitForSelector('canvas.module-preview');
  assert.equal(await snapshot(),original,'preview never mutates main elevation');
  const selected=outputs.findLast(v=>Object.values(v.spec.moduleEdits.edits).every(n=>n===0)&&v.spec.moduleEdits.allowIndependent);assert(selected);
  const source=JSON.stringify(selected);
  const checks=await page.evaluate(async out=>{
   const {elevation}=await import('/intent-candidates.js'),{projectColors}=await import('/view.js');
   const expected=elevation(out.result,'南',projectColors(out.spec),()=>null);
   const preview=document.querySelector('canvas.module-preview');
   const baseline=await(await fetch('/api/made/v1/solve',{method:'POST',headers:{'Content-Type':'application/json','X-Made-Request':'1'},body:JSON.stringify({spec:{...out.spec,moduleEdits:undefined,heightEdit:undefined}})})).json();
   const geometry=r=>r.pieces.map(({id,panel,poly,area,hidden})=>({id,panel,poly,area,hidden}));
   const grouped={};for(const q of out.result.pieces)(grouped[q.panel]||=[]).push(q);
   return {shared:preview.toDataURL()===expected.toDataURL(),geometry:JSON.stringify(geometry(baseline))===JSON.stringify(geometry(out.result)),split:Object.values(grouped).some(v=>v.length>1),windows:out.result.appearance.windows.length,logos:out.result.labels.filter(v=>v.kind==='logo').length,berths:out.result.labels.filter(v=>v.kind==='berth').length};
  },selected);
  assert.deepEqual(checks,{shared:true,geometry:true,split:true,windows:1,logos:1,berths:4});assert.equal(JSON.stringify(selected),source);
  await page.setViewportSize({width:620,height:900});
  const box=await page.locator('canvas.module-preview').boundingBox();assert(Math.abs(box.width/box.height-1000/440)<.01,'narrow preview preserves aspect ratio');assert(box.width<=620);
  await page.setViewportSize({width:1500,height:1100});
  await page.locator('canvas.module-preview').screenshot({path:path.join(os.tmpdir(),'marq-module-seams.png')});
  await page.getByRole('button',{name:'プレビューを取消',exact:true}).click();assert.equal(await page.locator('canvas.module-preview').count(),0);assert.equal(await snapshot(),original);
  await page.locator('.module-choice button[data-level="0"]').click();await page.click('#moduleApply');await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('標準モジュールを適用'));
  const edited=await snapshot();await save();await page.click('[data-view=scene]');await page.waitForSelector('#viewport canvas');
  await page.click('[data-view=review]');await page.getByText('この版を開く',{exact:true}).first().click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('保存版を読み込み'));
  await page.click('[data-view=elevation]');assert.equal(await snapshot(),edited);
  // Independent known geometry tests: T edges, triangular fragments, true seams,
  // glazing and async artwork. This does not derive expected pixels from renderer output.
  const pixels=await page.evaluate(async()=>{
   const {moduleEditor}=await import('/module-editor.js');
   const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]],segments=p=>p.map((a,i)=>[a,p[(i+1)%p.length]]);
   const pieces=[rect(0,0,6000,2000),rect(0,4000,6000,2000),rect(0,2000,2000,2000),rect(4000,2000,2000,2000),[[6000,0],[9000,0],[9000,6000]],[[6000,0],[9000,6000],[6000,6000]],[[9000,0],[12000,0],[12000,6000]],[[9000,0],[12000,6000],[9000,6000]]].map((poly,i)=>({poly,panel:`E/1.${i<4?1:i<6?2:3}.1`,face:'E',finish:i<6?'Silver':'Slate Navy',hidden:false}));
   const result={faces:[{face:'E',width:12000,height:6000}],pieces,seams:[{face:'E',panel:'E/1.1.1',segments:[...segments(rect(0,0,6000,6000)),...segments(rect(2000,2000,2000,2000))]},{face:'E',panel:'E/1.2.1',segments:segments(rect(6000,0,3000,6000))},{face:'E',panel:'E/1.3.1',segments:segments(rect(9000,0,3000,6000))}],appearance:{windows:[{face:'E',bounds:[2000,2000,4000,4000],frame:[rect(2000,2000,2000,2000)],glass:[rect(2100,2100,850,1800),rect(3050,2100,850,1800)]}]},labels:[{face:'E',kind:'logo',text:'Marq',asset:'test',poly:rect(500,400,1000,600)}],moduleEdit:{changedModules:['m'],changedPanels:1},patternCheck:{issues:[]}};
   const host=document.createElement('div');document.body.append(host);const canvas=document.createElement('canvas'),overlay=document.createElement('canvas'),brush=document.createElement('select'),panel=document.createElement('div');
   canvas.width=1000;canvas.height=600;brush.add(new Option('module','module'));brush.add(new Option('inspect','inspect'));host.append(canvas,overlay,brush,panel);
   const state={spec:{stock:'dry'},pid:'qa',revision:1,face:'E',result,transform:{ox:0,oy:0,k:.05}};
   let deferred,currentResult=result;
   const resource={artwork:null,ready:new Promise(resolve=>deferred=resolve)};
   const out=body=>({spec:state.spec,result:body.record.edits.m===0?{...currentResult,pieces:currentResult.pieces.map(q=>({...q,finish:'Silver'}))}:currentResult});
   const api=async (route,body)=>route==='modules'?{cells:[{id:'m',type:'A',row:0,col:0,level:0,visible:true,parts:[{face:'E',poly:rect(0,0,6000,6000)}]}],record:{edits:{},releaseModules:[],allowIndependent:true},bits:{A:[[0],[1]]},integrity:{status:'passed'},patternCheck:{issues:[]}}:out(body);
   const editor=moduleEditor({canvas,overlay,brush,panel,getState:()=>state,call:api,apply:()=>{},status:()=>{},colors:()=>({Silver:'#E0E1E5','Slate Navy':'#607994'}),logo:()=>resource});
   const settle=()=>new Promise(resolve=>setTimeout(resolve,0));
   async function select(){await editor.load();const b=canvas.getBoundingClientRect(),e={clientX:b.x+20,clientY:b.y+20,pointerId:1,button:0};canvas.setPointerCapture=()=>{};canvas.dispatchEvent(new PointerEvent('pointerdown',e));canvas.dispatchEvent(new PointerEvent('pointerup',e));await settle();panel.querySelector('[data-level="1"]').click()}
   await select();const image=panel.querySelector('.module-preview'),ctx=image.getContext('2d'),k=.065,ox=110,oy=25;
   const pixel=(x,y)=>Array.from(ctx.getImageData(Math.round(ox+x*k),Math.round(oy+y*k),1,1).data).slice(0,3);
   const found={internal:pixel(1000,2000),triangle:pixel(7500,3000),silver:pixel(1000,2500),accent:pixel(10500,1500),real:pixel(6000,1000),glass:pixel(2400,2500),mullion:pixel(3000,2500)};
   const old=image.toDataURL();const art=document.createElement('canvas');art.width=100;art.height=60;art.getContext('2d').fillStyle='#ff00ff';art.getContext('2d').fillRect(0,0,100,60);resource.artwork=art;deferred(true);await settle();
   found.logoRefresh=panel.querySelector('.module-preview').toDataURL()!==old;
   resource.artwork=null;resource.ready=new Promise(resolve=>deferred=resolve);await select();panel.querySelector('[data-level="0"]').click();resource.artwork=art;deferred(true);await settle();
   const latest=panel.querySelector('.module-preview').getContext('2d');found.latestChoice=Array.from(latest.getImageData(Math.round(ox+10500*k),Math.round(oy+1500*k),1,1).data).slice(0,3);
   // Cancel or switching tools must never restore a preview when artwork arrives late.
   resource.artwork=null;resource.ready=new Promise(resolve=>deferred=resolve);await select();[...panel.querySelectorAll('button')].find(b=>b.textContent==='プレビューを取消').click();resource.artwork=art;deferred(true);await settle();found.cancelled=!panel.querySelector('.module-preview');
   resource.artwork=null;resource.ready=new Promise(resolve=>deferred=resolve);await select();brush.value='inspect';brush.dispatchEvent(new Event('change'));resource.artwork=art;deferred(true);await settle();found.switched=!panel.querySelector('.module-preview');
   // Missing historic seams: explicit warning; no invented fragment edges or API solve.
   brush.value='module';currentResult=structuredClone(result);delete currentResult.seams;const archive=JSON.stringify(currentResult);await select();found.warning=panel.textContent.includes('板目地データがありません');found.archiveIntact=JSON.stringify(currentResult)===archive;
   host.remove();return found;
  });
  assert.deepEqual(pixels.internal,[224,225,229]);assert.deepEqual(pixels.triangle,[224,225,229]);assert.deepEqual(pixels.internal,pixels.silver);
  assert.deepEqual(pixels.accent,[96,121,148]);assert.notDeepEqual(pixels.real,pixels.silver);assert.deepEqual(pixels.glass,[20,36,56]);assert.deepEqual(pixels.mullion,[117,134,155]);
  assert.deepEqual(pixels.latestChoice,[224,225,229],'late artwork keeps newest choice');
  for(const key of ['logoRefresh','cancelled','switched','warning','archiveIntact'])assert(pixels[key],key);
  assert.deepEqual(errors,[]);assert(!calls.some(s=>/intent-run-start|\/ai$/.test(s)));
  console.log('PASS clipped-panel module preview: no T/diagonal fragment seams, true seams retained, glazing/logo/labels, source geometry unchanged, cancel/apply/save/reopen, late artwork guards, legacy seam warning; no AI calls',pixels);
 }finally{if(browser)await browser.close();child.kill();fs.rmSync(data,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
