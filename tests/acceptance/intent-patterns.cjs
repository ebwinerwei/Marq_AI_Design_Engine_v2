// New V3 interface, real solver + isolated DB, controlled multimodal provider.
const {chromium}=require('playwright'),{spawn}=require('child_process'),fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../..');
(async()=>{
 const data=fs.mkdtempSync(path.join(os.tmpdir(),'marq-pattern-qa-'));
 const runner=`import sys,time
sys.path.insert(0,'tests')
import server
from engine import intent_multimodal
from test_intent_v3 import strategies
server.config=lambda:dict(approved=True,provider='openai',textModel='qa',token='test')
def request(cfg,body,images,review=False):
 assert images and all(im.startswith('data:image/png;base64,') for im in images)
 if review:
  time.sleep(3)
  return dict(reviews=[dict(candidateId=c['candidateId'],reason='実図で確認した波の構成',caution='現地視点は未確認') for c in body['candidates']])
 time.sleep(.5)
 if 'QA_ERROR' in body['intent']:raise ValueError('QA: AI接続失敗')
 return dict(interpretation='沿岸・動的なアクセント構成',proposals=strategies())
intent_multimodal.request=request
sys.argv=['server.py','--port','18975','--data',sys.argv[1]]
server.main()
`;
 const child=spawn('python3.12',['-u','-c',runner,data],{cwd:root});let browser,stderr='';child.stderr.on('data',v=>stderr+=v);
 try{
  await new Promise((resolve,reject)=>{child.stdout.once('data',resolve);child.once('exit',()=>reject(Error(stderr)))});
  browser=await chromium.launch({channel:'chrome'});const page=await browser.newPage({viewport:{width:1600,height:1100}}),errors=[],saves=[],starts=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().endsWith('/save'))saves.push(r.postDataJSON());if(r.url().endsWith('/intent-run-start'))starts.push(r.postDataJSON())});
  await page.goto('http://127.0.0.1:18975');await page.waitForSelector('#metric strong');
  await page.locator('details').filter({has:page.locator('#intent')}).evaluate(d=>d.open=true);
  const enabled=page.waitForResponse(r=>r.url().endsWith('/solve'));await page.check('#intentPilot');await enabled;await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('計算済み'));
  await page.fill('#intent','沿岸の物流施設で、外壁はダイナミックなイメージにしたい。');await page.check('#consent');
  await page.click('#channelSettings');await page.locator('#dialogContent input[type=checkbox]').check();await page.click('#confirm');
  const save=async()=>{const response=page.waitForResponse(r=>r.url().endsWith('/save'));await page.click('#save');const data=await(await response).json();assert(data.n,JSON.stringify(data));await page.waitForFunction(n=>document.querySelector('#status').textContent.includes('r'+n+' を保存しました'),data.n)};
  await save();const snapshot=()=>page.locator('#plan').evaluate(c=>c.toDataURL());const before=await snapshot();
  const generate=async()=>{await page.click('#intentApply');try{await page.getByLabel('この検討で立面図の外部送信を許可する').check({timeout:5000})}catch(e){throw Error(e.message+' STATUS '+await page.locator('#status').textContent()+' ERRORS '+errors.join(' / '))};await page.click('#confirm');await page.waitForSelector('#intentProgress:not([hidden])');await page.waitForSelector('.pattern-card',{timeout:30000})};
  await generate();assert.equal(await page.locator('.pattern-card').count(),3);assert.equal(await snapshot(),before);
  assert.match(await page.locator('.intent-patterns').textContent(),/色率制限：なし/);
  assert.match(await page.locator('.pattern-card').first().textContent(),/確認中/);
  const pictures=await page.locator('.pattern-card canvas').evaluateAll(cs=>cs.map(c=>c.toDataURL()));assert.equal(new Set(pictures).size,3);
  await page.locator('.pattern-card').first().getByRole('button',{name:'2D / 3D',exact:true}).click();
  assert.notEqual(await page.locator('.pattern-card canvas').first().evaluate(c=>c.toDataURL()),pictures[0]);assert.equal(await snapshot(),before);
  await page.locator('.pattern-card').first().getByRole('button',{name:'2D / 3D',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.pattern-card').textContent.includes('視覚評価：完了'));
  await page.locator('dialog').screenshot({path:path.join(os.tmpdir(),'marq-pattern-v3.png')});
  await page.locator('dialog [value=cancel]').click();await page.waitForFunction(()=>!document.querySelector('#intentApply').disabled);assert.equal(await snapshot(),before);
  const sent=starts.length;await page.getByRole('button',{name:'前回の候補を開く',exact:true}).click();await page.waitForSelector('.pattern-card');assert.equal(starts.length,sent);await page.locator('dialog [value=cancel]').click();assert.equal(await snapshot(),before);
  await generate();await page.locator('.pattern-card').first().getByRole('button',{name:'この案を採用',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('選択した図案'));assert.notEqual(await snapshot(),before);
  await page.click('#undo');await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('計算済み'));assert.equal(await snapshot(),before);
  await save();await generate();await page.click('#confirm');await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('選択した図案'));const selected=await snapshot();await save();
  assert(saves.at(-1).spec.intentDesignV3);assert.equal(Object.keys(saves.at(-1).spec.designConcept.sections).length,5);
  await page.click('[data-view=scene]');await page.waitForSelector('#viewport canvas');
  await page.click('[data-view=review]');await page.getByText('この版を開く',{exact:true}).last().click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('保存版を読み込み'));
  await page.click('[data-view=elevation]');assert.equal(await snapshot(),selected);
  // Edit the adopted AI result without changing its immutable source or paying again.
  const paid=starts.length,catResponse=page.waitForResponse(r=>r.url().endsWith('/modules'));
  await page.selectOption('#brush','module');const cat=await(await catResponse).json();
  const spec=saves.at(-1).spec,f=spec.faces[0],W=f.spans.reduce((a,b)=>a+b,0),H=(f.floors||spec.floors).reduce((a,b)=>a+b,0)+(f.parapet||0);
  const cell=cat.cells.find(c=>c.visible&&c.level>0&&c.parts.some(p=>p.face===f.id));assert(cell,JSON.stringify(cat));
  const part=cell.parts.find(p=>p.face===f.id),x=(part.poly[0][0]+part.poly[2][0])/2,y=(part.poly[0][1]+part.poly[2][1])/2;
  await page.locator('#plan').scrollIntoViewIfNeeded();const box=await page.locator('#plan').boundingBox(),k=Math.min(1308/W,490/H);
  await page.mouse.click(box.x+((1400-W*k)/2+x*k)*box.width/1400,box.y+((570-H*k)/2+y*k)*box.height/570);
  await page.waitForFunction(()=>{const b=document.querySelector('.module-choice button[data-level="0"]');return b&&!b.disabled});
  await page.locator('.module-choice button[data-level="0"]').click();assert.equal(await snapshot(),selected);
  await page.click('#moduleApply');await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('標準モジュールを適用'));
  const adjusted=await snapshot();assert.notEqual(adjusted,selected);await save();
  assert(saves.at(-1).spec.moduleEdits);assert(saves.at(-1).spec.intentDesignV3);assert(!saves.at(-1).spec.designConcept);
  assert.equal(starts.length,paid,'manual edit never calls AI');
  await page.click('[data-view=review]');await page.getByText('この版を開く',{exact:true}).last().click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('保存版を読み込み'));
  await page.click('[data-view=elevation]');assert.equal(await snapshot(),adjusted);
  // Height migration after a saved AI + manual-module design must create a new baseline.
  await page.selectOption('#brush','inspect');
  await page.fill('#floors','9000,9000,9000');await page.click('#heightChange');await page.waitForSelector('.height-editor');
  await page.check('#heightBaseline');await page.check('#heightAcknowledge');await page.click('#heightPreview');
  await page.waitForFunction(()=>!document.querySelector('#confirm').disabled);await page.click('#confirm');
  await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('寸法変更後の基準案を適用'));
  assert.equal(starts.length,paid,'height migration never calls AI');await save();
  assert(!saves.at(-1).spec.moduleEdits);assert(!saves.at(-1).spec.intentDesignV3);assert(!saves.at(-1).spec.designConcept);
  assert.match(await page.locator('#mode option:checked').textContent(),/基準案/);
  await generate();assert.equal(await page.locator('.pattern-card').count(),3);
  await page.click('#confirm');await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('選択した図案'));await save();
  assert(saves.at(-1).spec.intentDesignV3);assert.deepEqual(saves.at(-1).spec.faces[0].floors,[9000,9000,9000]);
  assert.match(await page.locator('#mode option:checked').textContent(),/AI配色提案/);
  fs.writeFileSync(path.join(os.tmpdir(),'marq-v3-synthetic-sample.json'),JSON.stringify({spec:saves[0].spec,image:starts[0].image}));
  assert.deepEqual(errors,[]);console.log('PASS V3: three distinct real patterns, image consent, early preview, visual review, detached 3D, cancel, adopt, undo, concept, save/reopen, manual module edit on adopted AI and second reopen; height baseline transition and fresh AI adoption');
 }finally{if(browser)await browser.close();child.kill();fs.rmSync(data,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
