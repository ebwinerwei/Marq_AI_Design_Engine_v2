// Real UI and solver, isolated temporary database; the external text model is stubbed.
const {chromium}=require('playwright'),{spawn}=require('child_process'),fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../..');
(async()=>{
 const data=fs.mkdtempSync(path.join(os.tmpdir(),'marq-intent-qa-'));
 const runner=`import sys,time
import server
server.config=lambda:dict(approved=True,textModel='qa',textUrl='https://example.invalid/text')
def external(kind,body,*args):
 time.sleep(.4)
 if 'QA_ERROR' in body['intent']: raise ValueError('QA: AI接続失敗')
 anchors=[a['id'] for a in body['face']['anchors']]
 first=dict(title='入口と余白',rationale='入口の周囲の余白と控えめな強調を提案します。',unmet=[],anchorIds=anchors,quietIntervals=[dict(start=.30,end=.48)],peaks=[dict(center=.8,width=.17,strength=.25)],layerBias=0,overallTrend='reduce',heightRegions=[])
 second=dict(first,title='緩やかな強調',quietIntervals=[],peaks=[dict(center=.3,width=.11,strength=.45)])
 return dict(interpretation='圧迫感の軽減と入口の識別を検討します。',needsEntrance=True,questions=[],proposals=[first,second])
server.external=external
sys.argv=['server.py','--port','18973','--data',sys.argv[1]]
server.main()
`;
 const child=spawn('python3.12',['-u','-c',runner,data],{cwd:root});let browser,stderr='';child.stderr.on('data',v=>stderr+=v);
 try{
  await new Promise((resolve,reject)=>{child.stdout.once('data',resolve);child.once('exit',()=>reject(Error(stderr)))});
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];let saves=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().endsWith('/save'))saves.push(r.postDataJSON());if(r.url().endsWith('/intent-candidates'))requests.push(r.postDataJSON())});
  await page.goto('http://127.0.0.1:18973');await page.waitForSelector('#metric strong');
  await page.locator('details').filter({has:page.locator('#intent')}).evaluate(d=>d.open=true);
  const enabled=page.waitForResponse(r=>r.url().endsWith('/solve'));await page.check('#intentPilot');await enabled;
  await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('計算済み'));
  await page.fill('#intent','歩道から見たときの圧迫感を抑え、初めて訪れる方にも入口が分かるようにしたい');await page.check('#consent');
  await page.click('#channelSettings');await page.locator('#dialogContent input[type=checkbox]').check();await page.click('#confirm');
  const save=async()=>{const response=page.waitForResponse(r=>r.url().endsWith('/save'));await page.click('#save');const data=await(await response).json();assert(data.n,JSON.stringify(data));await page.waitForFunction(n=>document.querySelector('#status').textContent.includes('r'+n+' を保存しました'),data.n)};
  const generate=async()=>{await page.click('#intentLegacy');try{await page.waitForSelector('dialog[open]')}catch(e){throw Error(e.message+' STATUS '+await page.locator('#status').textContent())}};
  const cancel=async()=>page.locator('dialog [value=cancel]').click();
  const snapshot=()=>page.locator('#plan').evaluate(c=>c.toDataURL());
  await save();const original=await snapshot();
  await generate();assert.match(await page.locator('#dialogTitle').textContent(),/入口/);assert.equal(await snapshot(),original);
  await page.click('#confirm');await page.waitForFunction(()=>document.querySelector('#brush').value==='entrance');
  await page.locator('#plan').scrollIntoViewIfNeeded();const b=await page.locator('#plan').boundingBox(),k=Math.min((1400-92)/45000,(570-80)/20100);
  const point=(x,y)=>[b.x+((1400-45000*k)/2+x*k)*b.width/1400,b.y+((570-20100*k)/2+y*k)*b.height/570];
  await page.mouse.move(...point(15000,15000));await page.mouse.down();await page.mouse.move(...point(18000,19000),{steps:5});await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('配置を更新'));await save();
  const fixed=await snapshot();await generate();assert((await page.locator('.intent-candidate').count())>=1);assert.match(await page.locator('#dialogContent').textContent(),/横貼/);
  await cancel();await page.waitForFunction(()=>!document.querySelector('#intentLegacy').disabled);assert.equal(await snapshot(),fixed);assert.equal(await page.inputValue('#mode'),'H');
  await page.check('#keepOfficial');await save();await generate();assert.match(await page.locator('#dialogTitle').textContent(),/固定条件/);
  await page.click('#confirm');await page.waitForSelector('.intent-candidates');assert.equal(await page.inputValue('#mode'),'H');await cancel();
  await page.uncheck('#keepOfficial');await save();
  await page.click('[data-view=scene]');const old3D=await page.locator('#viewport canvas').evaluate(c=>c.toDataURL());
  await page.click('[data-view=elevation]');const before=await snapshot();
  await page.click('#intentLegacy');await page.waitForSelector('#intentProgress:not([hidden])');assert(await page.locator('#intentLegacy').isDisabled());await page.waitForSelector('.intent-candidates');
  assert((await page.locator('.intent-candidate').count())>=1);assert.equal(await snapshot(),before);assert.equal(await page.locator('.intent-candidate details').first().getAttribute('open'),null);
  await page.locator('dialog').screenshot({path:path.join(os.tmpdir(),'marq-intent-candidates-preview.png')});
  await cancel();await page.waitForFunction(()=>!document.querySelector('#intentLegacy').disabled);assert.equal(await snapshot(),before);
  await generate();await page.locator('.intent-candidate summary').first().click();
  await page.locator('.intent-candidate').first().getByLabel('上層への強調加算（%）').fill('101');
  await cancel();await page.waitForFunction(()=>!document.querySelector('#intentLegacy').disabled);assert.equal(await snapshot(),before);
  await generate();await page.locator('.intent-candidate summary').first().click();
  await page.route('**/api/made/v1/solve',async route=>{await new Promise(resolve=>setTimeout(resolve,1800));await route.continue()});
  await page.locator('.intent-candidate').first().getByLabel('上層への強調加算（%）').fill('5');
  const late=page.waitForResponse(r=>r.url().endsWith('/solve'));
  await page.locator('.intent-candidate').first().getByRole('button',{name:'調整内容を再計算'}).click();
  await cancel();await generate();await late;await page.waitForTimeout(100);
  assert(!(await page.locator('#confirm').isDisabled()),'closed adjustment must not disable the next dialog');await page.unroute('**/api/made/v1/solve');await cancel();
  await generate();await page.locator('.intent-candidate summary').first().click();
  const bias=page.locator('.intent-candidate').first().getByLabel('上層への強調加算（%）');await bias.fill('101');assert(await page.locator('#confirm').isDisabled());
  await bias.fill('5');await page.locator('.intent-candidate').first().getByRole('button',{name:'調整内容を再計算'}).click();await page.waitForFunction(()=>!document.querySelector('#confirm').disabled);
  await page.click('#confirm');await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('選択した意図案'));assert.notEqual(await snapshot(),before);await page.click('#undo');await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('計算済み'));assert.equal(await snapshot(),before);
  await save();await generate();await page.click('#confirm');await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('選択した意図案'));const selected=await snapshot();assert.notEqual(selected,before);
  await page.click('[data-view=scene]');assert.notEqual(await page.locator('#viewport canvas').evaluate(c=>c.toDataURL()),old3D);await save();assert.equal(saves.at(-1).spec.intentDesignV2.version,2);assert.equal(saves.at(-1).spec.mode,'H');
  await page.click('[data-view=review]');await page.getByText('この版を開く',{exact:true}).last().click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('保存版を読み込み'));
  await page.click('[data-view=elevation]');assert.equal(await snapshot(),selected);
  // Deleting an entrance must explicitly release its bound AI plan, and undo must restore both.
  await page.selectOption('#brush','entrance');await page.locator('#plan').scrollIntoViewIfNeeded();
  const entranceBounds=await page.locator('#plan').boundingBox();
  await page.mouse.click(entranceBounds.x+((1400-45000*k)/2+17000*k)*entranceBounds.width/1400,
   entranceBounds.y+((570-20100*k)/2+17000*k)*entranceBounds.height/570);
  assert(await page.locator('#deleteEntrance').isEnabled());
  await page.click('#deleteEntrance');await page.waitForSelector('dialog[open]');
  assert.match(await page.locator('#dialogContent').textContent(),/配色も変わる可能性/);
  await cancel();assert.equal(await snapshot(),selected);
  await page.click('#deleteEntrance');await page.click('#confirm');
  await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('入口を削除'));
  assert(await page.locator('#clearIntent').isHidden());assert.notEqual(await snapshot(),selected);
  await page.click('#undo');await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('計算済み'));
  assert.equal(await snapshot(),selected);assert(await page.locator('#clearIntent').isVisible());
  await save();
  await page.click('#intentLegacy');await page.waitForSelector('#intentProgress:not([hidden])');await page.selectOption('#face','1');
  await page.waitForFunction(()=>!document.querySelector('#intentLegacy').disabled);assert.equal(await page.locator('dialog[open]').count(),0);
  await page.selectOption('#face','0');await page.waitForFunction(value=>document.querySelector('#plan').toDataURL()===value,selected);
  await page.fill('#intent','QA_ERROR 入口を分かりやすく');await page.locator('#intent').blur();await save();
  const count=requests.length;await page.click('#intentLegacy');await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('QA: AI接続失敗'));
  assert.equal(await page.locator('dialog[open]').count(),0);assert.equal(requests.length,count+1);assert.equal(requests.at(-1).via,'text');assert.equal(await snapshot(),selected);
  await page.click('#planIntent');await page.waitForSelector('.intent-candidates');assert.match(await page.locator('#dialogContent').textContent(),/AI未使用/);await cancel();
  assert.deepEqual(errors,[]);console.log('PASS horizontal AI colour changes without direction change, official baseline exploration, missing entrance, preview/cancel/adjust/apply/undo, 3D, save/reopen, error without fallback');
 }finally{if(browser)await browser.close();child.kill();fs.rmSync(data,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
