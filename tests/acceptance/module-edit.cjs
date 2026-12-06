// Real isolated HTTP service and browser. No external AI calls or customer data.
const {chromium}=require('playwright'),{spawn}=require('child_process');
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'../..'),data=fs.mkdtempSync(path.join(os.tmpdir(),'marq-module-qa-'));
 const child=spawn('python3.12',['-u','server.py','--port','18976','--data',data],{cwd:root});let browser,stderr='';child.stderr.on('data',v=>stderr+=v);
 try{
  await new Promise((resolve,reject)=>{child.stdout.once('data',resolve);child.once('exit',()=>reject(Error(stderr)))});
  browser=await chromium.launch({channel:'chrome'});const page=await browser.newPage({viewport:{width:1500,height:1100}}),errors=[],calls=[];
  page.on('pageerror',e=>{errors.push(e.message);console.log('BROWSER ERROR',e.message)});page.on('request',r=>{if(r.method()==='POST')calls.push(r.url())});
  await page.goto('http://127.0.0.1:18976');await page.waitForSelector('#metric strong').catch(async e=>{throw Error(e.message+' STATUS '+await page.locator('#status').textContent()+' ERRORS '+errors.join(' / ')+' SERVER '+stderr)});
  const spec={schema:'made-project-3',name:'module browser QA',rules:'p18-baseline',mode:'H',stock:'dry',pitch:750,floors:[9000],faces:[{id:'E',spans:[9000],features:[]}],scan:'left',wave:'234565432',seed:0,assets:[]};
  await page.locator('#jsonIn').setInputFiles({name:'fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(spec))});
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('新しい草案')).catch(async e=>{throw Error(e.message+' STATUS '+await page.locator('#status').textContent()+' ERRORS '+errors.join(' / '))});
  const save=async()=>{await page.click('#save');await page.waitForFunction(()=>/r\d+ を保存しました/.test(document.querySelector('#status').textContent))};
  await save();const original=await page.locator('#plan').evaluate(c=>c.toDataURL());
  await page.selectOption('#brush','module');await page.waitForFunction(()=>document.querySelector('#modulePanel').textContent.includes('壁面をクリック'));
  const clickModule=async(x)=>{await page.locator('#plan').scrollIntoViewIfNeeded();const b=await page.locator('#plan').boundingBox();await page.mouse.click(b.x+x/1400*b.width,b.y+285/570*b.height)};
  await clickModule(578);await page.waitForSelector('#moduleIndependent');await page.check('#moduleIndependent');
  const five=page.locator('.module-choice button[data-level="5"]');await page.waitForFunction(()=>{const b=document.querySelector('.module-choice button[data-level="5"]');return b&&!b.disabled});
  await five.click();await page.waitForSelector('.module-preview');assert.equal(await page.locator('#plan').evaluate(c=>c.toDataURL()),original,'preview is detached');
  await page.locator('#modulePanel').screenshot({path:path.join(os.tmpdir(),'marq-module-editor.png')});
  await page.click('#moduleApply');await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('標準モジュールを適用'));
  const edited=await page.locator('#plan').evaluate(c=>c.toDataURL());assert.notEqual(edited,original);
  await page.click('#undo');await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('計算済み'));assert.equal(await page.locator('#plan').evaluate(c=>c.toDataURL()),original);
  await page.click('#redo');assert.equal(await page.locator('#plan').evaluate(c=>c.toDataURL()),edited);
  await save();await page.click('[data-view=scene]');await page.waitForSelector('#viewport canvas');
  await page.click('[data-view=review]');await page.getByText('この版を開く',{exact:true}).first().click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('保存版を読み込み'));
  await page.click('[data-view=elevation]');assert.equal(await page.locator('#plan').evaluate(c=>c.toDataURL()),edited);
  assert(!calls.some(s=>/intent-run-start|\/ai$/.test(s)));assert.deepEqual(errors,[]);
  console.log('PASS module UI: whole selection, standard choices, detached preview, apply, undo/redo, 3D, save/reopen, no paid call');
 }finally{if(browser)await browser.close();child.kill();fs.rmSync(data,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
