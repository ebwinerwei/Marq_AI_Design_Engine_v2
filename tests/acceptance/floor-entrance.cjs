// Real local solver and UI; no external model calls or customer data.
const {chromium}=require('playwright'),{spawn}=require('child_process');
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'../..'),data=fs.mkdtempSync(path.join(os.tmpdir(),'marq-floor-qa-'));
 const child=spawn('python3.12',['-u','server.py','--port','18974','--data',data],{cwd:root});
 let browser,stderr='';child.stderr.on('data',v=>stderr+=v);
 try{
  await new Promise((resolve,reject)=>{child.stdout.once('data',resolve);child.once('exit',()=>reject(Error(stderr)))});
  browser=await chromium.launch({channel:'chrome',args:process.env.MARQ_CANVAS_QA?['--disable-webgl']:[]});
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:18974');await page.waitForSelector('#metric strong');
  const save=async()=>{
   const request=page.waitForRequest(r=>r.url().endsWith('/save'));
   await page.click('#save');const saved=(await request).postDataJSON();
   await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('を保存しました'));
   return saved;
  };
  const snapshot=()=>page.locator('#plan').evaluate(c=>c.toDataURL());
  const baseline=await snapshot(),original=await save();
  const point=async(x,y)=>{
   await page.locator('#plan').scrollIntoViewIfNeeded();
   const b=await page.locator('#plan').boundingBox(),k=Math.min((1400-92)/45000,(570-80)/20100);
   return [b.x+((1400-45000*k)/2+x*k)*b.width/1400,b.y+((570-20100*k)/2+y*k)*b.height/570];
  };
  await page.selectOption('#brush','entrance');
  await page.mouse.move(...await point(18000,15000));await page.mouse.down();
  await page.mouse.move(...await point(21000,19500),{steps:5});await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('配置を更新'));
  assert(await page.locator('#deleteEntrance').isEnabled(),'newly added entrance is selected');
  const added=await snapshot();assert.notEqual(added,baseline);
  await page.selectOption('#brush','inspect');assert(await page.locator('#deleteEntrance').isDisabled());
  await page.mouse.click(...await point(19500,17000));assert(await page.locator('#deleteEntrance').isEnabled());
  assert.match(await page.locator('#inspect').textContent(),/入口を選択/);
  assert(await page.locator('#deleteLogo').isDisabled());
  // A rejected deletion must leave the drawing and selection intact.
  await page.route('**/api/made/v1/solve',route=>route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:'QA 削除計算失敗'})}));
  await page.click('#deleteEntrance');await page.waitForFunction(()=>document.querySelector('#status').textContent==='QA 削除計算失敗');
  assert.equal(await snapshot(),added);assert(await page.locator('#deleteEntrance').isEnabled());
  await page.unroute('**/api/made/v1/solve');
  await page.click('#deleteEntrance');await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('入口を削除'));
  assert.equal(await snapshot(),baseline);assert(await page.locator('#deleteEntrance').isDisabled());
  await page.click('#undo');await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('計算済み'));
  assert.equal(await snapshot(),added);
  await page.selectOption('#brush','entrance');await page.mouse.click(...await point(19500,17000));
  await page.click('#deleteEntrance');await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('入口を削除'));
  const deleted=await save();assert.deepEqual(deleted.spec.faces,original.spec.faces);
  await page.click('[data-view=review]');await page.getByText('この版を開く',{exact:true}).last().click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('保存版を読み込み'));
  await page.click('[data-view=elevation]');assert.equal(await snapshot(),baseline);
  await page.click('[data-view=scene]');
  const result=await page.evaluate(async spec=>{
   const response=await fetch('/api/made/v1/solve',{method:'POST',headers:{'Content-Type':'application/json','X-Made-Request':'1'},body:JSON.stringify({spec})});
   const solved=await response.json(),T=await import('three'),{addAppearance}=await import('/facade-appearance.js');
   const group=new T.Group();
   addAppearance(group,{floor:solved.appearance.floor,windows:[]},new Map(),new Map(),null,null,1,false);
   group.updateMatrixWorld(true);
   const hit=new T.Raycaster(new T.Vector3(22.5,-10,-13.5),new T.Vector3(0,1,0)).intersectObject(group,true)[0];
   const view=await import('/view.js');view.setCamera({position:[22.5,-60,-13.5],target:[22.5,0,-13.5]});
   const source=view.capture(true),im=new Image();im.src=source;await im.decode();
   const canvas=document.createElement('canvas');canvas.width=im.width;canvas.height=im.height;
   const ctx=canvas.getContext('2d');ctx.drawImage(im,0,0);
   const pixel=Array.from(ctx.getImageData(Math.floor(im.width/2),Math.floor(im.height/2),1,1).data);
   const alignment=view.captureAlignmentLayer();
   return {y:hit?.point.y,metal:hit?.object.material.metalness,rough:hit?.object.material.roughness,pixel,alignment:!!alignment};
  },deleted.spec);
  assert(Math.abs(result.y+.15)<1e-6,JSON.stringify(result));assert.equal(result.metal,0);assert.equal(result.rough,.95);
  assert.equal(result.pixel[3],255,'underside must be opaque in transparent site capture');assert(result.alignment);
  await page.locator('#viewport').screenshot({path:path.join(os.tmpdir(),process.env.MARQ_CANVAS_QA?'marq-floor-canvas.png':'marq-floor-webgl.png')});
  assert.deepEqual(errors,[]);
  console.log('PASS entrance select/delete/failure/undo/save/reopen; concrete underside/capture/material',result);
 }finally{if(browser)await browser.close();child.kill();fs.rmSync(data,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
