import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {TransformControls} from 'three/addons/controls/TransformControls.js';
import {buildingInstance} from './view.js';
import {occlusionEditor} from './occlusion-editor.js';
import {api,el,field,button,message,login,assetURL,image,uploadImage,download,prefix} from './workspace-common.js';
const wid=new URLSearchParams(location.search).get('wid'),host=document.querySelector('#content');
let resultRaw=null,resultRevision=0;
let state,n=0,dirty=false,selected=null,background=null,foreground=null,reference=null,result=null,busy=false;
let renderer,world,camera,orbit,control,gizmo,grid,box,referenceMesh,stage,list,form,overlay,results,versions,meta;
const objects=new Map();let canEdit=false,canExport=false,canAI=false;
function changed(){if(busy)return;dirty=true;result=null;if(results)results.hidden=true;message('未保存の配置変更があります。配置版を保存してください。')}
function cameraState(){return {position:camera.position.toArray(),target:orbit.target.toArray(),fov:camera.fov}}
function applyCamera(){if(state.camera){camera.position.fromArray(state.camera.position);orbit.target.fromArray(state.camera.target);camera.fov=state.camera.fov;camera.updateProjectionMatrix();orbit.update()}else orbit.update()}
function render(){
 if(!renderer)return;
 if(box){box.visible=!!selected&&!!objects.get(selected)?.visible;if(box.visible)box.setFromObject(objects.get(selected))}renderer.render(world,camera);
}
function resize(){if(!stage?.clientWidth)return;const ratio=background?background.width/background.height:16/9;stage.style.aspectRatio=String(ratio);renderer.setSize(stage.clientWidth,stage.clientWidth/ratio,false);camera.aspect=ratio;camera.updateProjectionMatrix();render()}
function lock(){orbit.enabled=!state.locked&&!busy;control.enabled=canEdit&&!state.locked&&!busy;const item=state.items.find(v=>v.pid===selected);if(item&&!item.locked&&item.visible&&control.enabled)control.attach(objects.get(selected));else control.detach();render()}
function itemApply(item){const object=objects.get(item.pid);object.position.fromArray(item.position);object.rotation.y=item.angle*Math.PI/180;object.visible=item.visible;object.traverse(v=>{for(const mat of [].concat(v.material||[])){mat.opacity=item.opacity;mat.transparent=item.opacity<1||!!mat.userData.originalTransparent}})}
function select(pid){selected=pid;form.replaceChildren();const item=state.items.find(i=>i.pid===pid);if(!item){lock();return}
 for(const [key,title,index] of [['x','東西位置（m）',0],['z','南北位置（m）',2],['y','高さ（m）',1],['angle','方位（°）',null]]){
  const i=field(form,title,index===null?item.angle:item.position[index],'number');i.step='0.1';i.disabled=!canEdit||state.locked||item.locked;
  i.onchange=()=>{const v=Number(i.value);if(!Number.isFinite(v)||Math.abs(v)>100000){message('数値が範囲外です');return}if(index===null)item.angle=v;else item.position[index]=v;itemApply(item);changed();render()};
 }
 for(const [key,title] of [['visible','表示する'],['locked','この建物をロック']]){const i=field(form,title,'','checkbox');i.checked=item[key];i.disabled=!canEdit||state.locked;i.onchange=()=>{item[key]=i.checked;itemApply(item);changed();select(pid);render()}}
 const opacity=field(form,'位置合わせ用の表示濃度',item.opacity,'range');opacity.min=0;opacity.max=1;opacity.step=.05;opacity.disabled=!canEdit||state.locked;opacity.oninput=()=>{item.opacity=+opacity.value;itemApply(item);changed();render()};
 if(canEdit)button(form,'配置から外す',()=>{if(state.locked)throw Error('配置を解除してください');world.remove(objects.get(pid));dispose(objects.get(pid));objects.delete(pid);state.items=state.items.filter(i=>i.pid!==pid);selected=null;changed();refreshList();select(null)});
 lock();for(const row of list.children)row.classList.toggle('selected',row.dataset.pid===pid);
}
function dispose(object){object?.traverse(o=>{o.geometry?.dispose();for(const m of [].concat(o.material||[])){m.map?.dispose();m.dispose()}})}
function refreshList(){list.replaceChildren();for(const item of state.items){const b=meta.buildings.find(b=>b.id===item.pid),row=button(list,`${b?.name||item.pid} · r${item.n}${b?.head>item.n?' （新版あり）':''}`,()=>select(item.pid));row.dataset.pid=item.pid;row.style.display='block'}}
async function loadItem(item){
 const r=await api(`revision?pid=${item.pid}&n=${item.n}`),object=await buildingInstance(r.spec,r.result,renderer,id=>prefix+`asset?pid=${item.pid}&id=${id}`,world.environment);
 object.traverse(v=>{for(const m of [].concat(v.material||[]))m.userData.originalTransparent=m.transparent});
 const previous=objects.get(item.pid);if(previous){world.remove(previous);dispose(previous)}
 objects.set(item.pid,object);world.add(object);itemApply(item);
}
async function loadAssets(){
 background=state.background?await image(assetURL(wid,state.background)):null;
 foreground=state.foreground?await image(assetURL(wid,state.foreground)):null;
 world.background=background?new T.Texture(background):new T.Color('#dce7ee');if(background){world.background.colorSpace=T.SRGBColorSpace;world.background.needsUpdate=true}
 overlay.src=foreground?assetURL(wid,state.foreground):'';overlay.hidden=!foreground;
 if(referenceMesh){world.remove(referenceMesh);dispose(referenceMesh);referenceMesh=null}
 if(state.reference){reference=await image(assetURL(wid,state.reference));const texture=new T.Texture(reference);texture.needsUpdate=true;texture.colorSpace=T.SRGBColorSpace;const width=state.referenceWidth||100;
 referenceMesh=new T.Mesh(new T.PlaneGeometry(width,width*reference.height/reference.width),new T.MeshBasicMaterial({map:texture,transparent:true,opacity:.65,side:T.DoubleSide}));referenceMesh.rotation.x=-Math.PI/2;referenceMesh.position.y=-.02;world.add(referenceMesh)}
 grid.visible=!background;resize();
}
async function load(nr){
 meta=await api('workspace?wid='+wid);
 const saved=await api('workspace-scene?wid='+wid+(nr?'&n='+nr:''));n=saved.n;state=saved.body;
 for(const o of objects.values()){world.remove(o);dispose(o)}objects.clear();
 for(const item of state.items)await loadItem(item);
 await loadAssets();applyCamera();resultRaw=null;dirty=false;result=null;results.hidden=true;selected=null;refreshList();select(null);lock();message('配置版 s'+n+' を表示しています');
}
function capture(modelOnly=false){
 const ratio=background?background.width/background.height:16/9,w=Math.round(1536*Math.min(1,ratio)),h=Math.round(w/ratio),out=el('canvas');out.width=w;out.height=h;
 const prev=world.background;gizmo.visible=false;grid.visible=false;box.visible=false;if(referenceMesh)referenceMesh.visible=false;
 if(modelOnly)world.background=null;
 // Alignment opacity is not baked into the approved AI input.
 for(const item of state.items)objects.get(item.pid).traverse(o=>{for(const m of [].concat(o.material||[])){m.opacity=1;m.transparent=!!m.userData.originalTransparent}});
 renderer.setPixelRatio(1);renderer.setSize(w,h,false);renderer.render(world,camera);out.getContext('2d').drawImage(renderer.domElement,0,0);
 if(!modelOnly&&foreground)out.getContext('2d').drawImage(foreground,0,0,w,h);
 world.background=prev;for(const item of state.items)itemApply(item);gizmo.visible=true;box.visible=true;grid.visible=!background;if(referenceMesh)referenceMesh.visible=true;resize();return out;
}
async function save(){state.camera=cameraState();const r=await api('workspace-scene',{wid,expectedRevision:n,body:state});n=r.n;dirty=false;message('配置版 s'+n+' を保存しました');await history()}
async function history(){const data=await api('workspace?wid='+wid);versions.replaceChildren(new Option('最新版',''));for(const value of data.scenes)versions.add(new Option('s'+value,value));versions.value=n||''}
async function showResult(r){
 const raw=await image(assetURL(wid,r.id)),saved=await api('workspace-scene?wid='+wid+'&n='+r.n);
 const bg=saved.body.background?await image(assetURL(wid,saved.body.background)):null;
 const ratio=bg?bg.width/bg.height:16/9,c=el('canvas');c.width=Math.round(1536*Math.min(1,ratio));c.height=Math.round(c.width/ratio);
 const k=Math.min(c.width/raw.width,c.height/raw.height),ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(raw,(c.width-raw.width*k)/2,(c.height-raw.height*k)/2,raw.width*k,raw.height*k);
 result=c;resultRaw=assetURL(wid,r.id);resultRevision=r.n;results.src=c.toDataURL();results.hidden=false;
}
async function start(){
 const me=await login();if(!me)return;if(!wid)throw Error('案件を選択してください');meta=await api('workspace?wid='+wid);canEdit=meta.permission.caps.includes('edit');canExport=meta.permission.caps.includes('export');canAI=meta.permission.caps.includes('ai')&&canEdit;
 document.querySelector('#back').href='workspaces.html?wid='+wid;
 host.append(el('h1',meta.workspace.name+' / 全体配置・実景合成'));
 const tools=el('section');host.append(tools);
 const building=el('select'),revision=el('select');for(const b of meta.buildings)building.add(new Option(b.name,b.id));const buildingLabel=el('label','建物'),revisionLabel=el('label','建物の保存版');buildingLabel.append(building);revisionLabel.append(revision);tools.append(buildingLabel,revisionLabel);
 async function revisions(){revision.replaceChildren();if(!building.value)return;const p=await api('project?pid='+building.value);for(const r of p.revisions)revision.add(new Option('r'+r.n,r.n))}building.onchange=()=>revisions().catch(e=>message(e.message));await revisions();
 if(canEdit){button(tools,'保存版を配置・更新',async()=>{if(state.locked)throw Error('配置ロックを解除してください');if(!revision.value)throw Error('単棟設計で版を保存してください');const old=state.items.find(i=>i.pid===building.value);if(!old&&state.items.length>=30)throw Error('配置できる建物は30棟までです');const item=old?structuredClone(old):{pid:building.value,position:[0,0,0],angle:0,visible:true,locked:false,opacity:1};item.n=+revision.value;form.inert=true;message('建物の保存版を読み込み中…');try{await loadItem(item);if(old)state.items=state.items.map(v=>v.pid===item.pid?item:v);else state.items.push(item);changed();refreshList();select(item.pid);render()}finally{form.inert=false}})}
 versions=el('select');const sceneVersionLabel=el('label','全体配置の保存版');sceneVersionLabel.append(versions);tools.append(sceneVersionLabel);button(tools,'配置版を開く',async()=>{if(dirty&&!confirm('未保存の配置変更を破棄しますか？'))return;await load(+versions.value);syncSettings()});
 const layout=el('div',undefined,{className:'scene-layout'}),side=el('div');list=el('div');form=el('div');side.append(list,form);stage=el('div',undefined,{className:'stage'});layout.append(side,stage);host.append(layout);
 renderer=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});renderer.setPixelRatio(1);stage.append(renderer.domElement);overlay=el('img',undefined,{className:'foreground',alt:'写真の前景'});stage.append(overlay);
 world=new T.Scene();camera=new T.PerspectiveCamera(40,16/9,.1,10000);camera.position.set(100,80,150);orbit=new OrbitControls(camera,renderer.domElement);orbit.target.set(20,10,10);
 world.add(new T.HemisphereLight(0xffffff,0x8798a9,2.5));const sun=new T.DirectionalLight(0xfff7ed,2);sun.position.set(80,120,100);world.add(sun);
 const envScene=new T.Scene();envScene.background=new T.Color('#d7e1e9');envScene.add(new T.HemisphereLight(0xffffff,0x667788,3));const pmrem=new T.PMREMGenerator(renderer);world.environment=pmrem.fromScene(envScene).texture;pmrem.dispose();
 grid=new T.GridHelper(500,50);world.add(grid);box=new T.BoxHelper(undefined,0xff8300);world.add(box);
 control=new TransformControls(camera,renderer.domElement);gizmo=control.getHelper();world.add(gizmo);
 control.addEventListener('dragging-changed',e=>{orbit.enabled=!e.value&&!state.locked&&!busy;if(!e.value&&selected)select(selected)});
 control.addEventListener('objectChange',()=>{const item=state.items.find(i=>i.pid===selected),o=objects.get(selected);if(item&&o){item.position=o.position.toArray();item.angle=o.rotation.y*180/Math.PI;changed();render()}});
 orbit.addEventListener('change',()=>{if(canEdit&&!state?.locked)changed();render()});control.addEventListener('change',render);
 renderer.domElement.addEventListener('pointerup',e=>{if(control.dragging||control.axis||e.button!==0)return;const rect=renderer.domElement.getBoundingClientRect(),ray=new T.Raycaster();ray.setFromCamera(new T.Vector2((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2),camera);const hit=ray.intersectObjects([...objects.values()],true)[0];if(hit)for(const [pid,group] of objects){let o=hit.object;while(o){if(o===group){select(pid);return}o=o.parent}}});
 const actions=el('section');host.append(actions);
 const locked=field(actions,'全体配置・視点をロック','','checkbox');locked.disabled=!canEdit;locked.onchange=()=>{state.locked=locked.checked;changed();select(selected);lock()};
 if(canEdit){button(actions,'平面移動',()=>{control.setMode('translate');control.showX=control.showZ=true;control.showY=false;lock()});button(actions,'高さ調整',()=>{control.setMode('translate');control.showX=control.showZ=false;control.showY=true;lock()});button(actions,'方位回転',()=>{control.setMode('rotate');control.showX=control.showZ=false;control.showY=true;lock()});button(actions,'配置版を保存',save)}
 button(actions,'全棟を画面に収める',()=>{if(state.locked)throw Error('配置ロックを解除してください');const bounds=new T.Box3();for(const object of objects.values())if(object.visible)bounds.expandByObject(object);if(bounds.isEmpty())return;const center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3()).length();orbit.target.copy(center);camera.position.copy(center).add(new T.Vector3(.7,.55,1).normalize().multiplyScalar(size/Math.sin(camera.fov*Math.PI/360)));camera.far=Math.max(10000,size*10);camera.updateProjectionMatrix();orbit.update();if(canEdit)changed();render()});
 const fov=field(actions,'画角（°）',40,'number');fov.min=10;fov.max=100;fov.disabled=!canEdit;fov.onchange=()=>{if(state.locked)return message('配置ロックを解除してください');camera.fov=Math.max(10,Math.min(100,+fov.value));camera.updateProjectionMatrix();changed();render()};
 const files=el('section');host.append(files);files.append(el('h2','写真・配置図・前景マスク'));
 for(const [key,title] of [['background','実景の背景写真'],['reference','配置図（地面に表示）']]){const i=field(files,title,'','file');i.accept='image/*';i.disabled=!canEdit;i.onchange=async()=>{try{if(state.locked)throw Error('配置ロックを解除してください');if(!i.files[0])return;state[key]=await uploadImage(wid,i.files[0]);if(key==='background')delete state.foreground;await loadAssets();changed()}catch(e){message(e.message)}}}
 const refWidth=field(files,'配置図の実幅（m）',100,'number');refWidth.disabled=!canEdit;refWidth.onchange=async()=>{try{if(state.locked)throw Error('配置ロックを解除してください');const width=Number(refWidth.value);if(!Number.isFinite(width)||width<=0||width>100000)throw Error('配置図の実幅は0より大きく100000m以下で入力してください');state.referenceWidth=width;await loadAssets();changed()}catch(e){message(e.message)}};
 if(canEdit){button(files,'写真の前景マスクを編集',async()=>{if(!background)throw Error('背景写真を選択してください');const model=capture(true),base=el('canvas');base.width=model.width;base.height=model.height;base.getContext('2d').drawImage(background,0,0,base.width,base.height);
  const editor=occlusionEditor(background,base,{image:model,rect:[0,0,base.width,base.height]},base.width,base.height,foreground,null),dialog=el('dialog');dialog.append(editor.root);host.append(dialog);
  button(dialog,'マスクを適用',async()=>{if(editor.unfinished)throw Error('描画中の範囲を確定してください');state.foreground=(await api('workspace-asset',{wid,image:editor.result().toDataURL()})).id;await loadAssets();changed();dialog.close();dialog.remove()});button(dialog,'閉じる',()=>{dialog.close();dialog.remove()});dialog.showModal()});button(files,'前景マスクを解除',async()=>{delete state.foreground;await loadAssets();changed()})}
 const brief=el('section');host.append(brief);brief.append(el('h2','AI写真の演出'));
 const tags={};for(const [key,title] of [['sunny','晴天'],['greenery','周辺の植栽を豊かに'],['truck','物流トラックを追加']])tags[key]=field(brief,title,'','checkbox');const note=field(brief,'撮影の補足（200文字以内）');note.maxLength=200;
 const source=field(brief,'写真・前景画像の利用根拠'),consent=field(brief,'配置済み合成画像を設定済みAIへ送信することを許可','','checkbox');
 for(const i of [...Object.values(tags),note,source,consent]){i.disabled=!canEdit;i.onchange=()=>{state.renderBrief={presets:Object.keys(tags).filter(k=>tags[k].checked),note:note.value};state.permissionSource=source.value;state.externalConsent=consent.checked;changed()}}
 const progress=el('p','', {className:'pending',hidden:true});host.insertBefore(progress,layout);
 results=el('img',undefined,{className:'result',hidden:true,alt:'AI生成画像'});host.append(results);
 if(canAI)button(brief,'配置した建物を保持してAI合成',async()=>{
  if(dirty)throw Error('配置版を保存してください');if(!state.locked)throw Error('配置をロックして保存してください');busy=true;lock();progress.hidden=false;progress.textContent='建物の配置を保持してAI合成中…';
  // Prevent changes while binding an external result to this immutable scene revision.
  const controls=[...host.querySelectorAll('button,input,select')],disabled=controls.map(i=>i.disabled);controls.forEach(i=>i.disabled=true);
  try{const composite=capture().toDataURL(),reply=await api('workspace-ai',{wid,n,composite});result=await image(assetURL(wid,reply.id));await showResult(reply);message('AI合成が完了しました。配置版 s'+reply.n+' に保存済みです。');await resultHistory()}finally{busy=false;controls.forEach((i,k)=>i.disabled=disabled[k]);progress.hidden=true;lock()}
 });
 if(canExport)button(brief,'受信したAI原画像を保存',()=>{if(!resultRaw)throw Error('AI画像を選択してください');download(`Marq-AI-original-s${resultRevision}.png`,resultRaw)});
 const historyBox=el('section');host.append(historyBox);
 async function resultHistory(){historyBox.replaceChildren(el('h2','保存済みAI結果'));for(const r of await api('workspace-results?wid='+wid)){button(historyBox,`配置版 s${r.n} のAI画像${r.n!==n||dirty?'（旧配置）':''}`,async()=>{await showResult(r);message(`配置版 s${r.n} の画像を表示中。${r.n!==n||dirty?'現在の配置とは異なります。':''}`)})}}
 if(canExport){button(actions,'位置合わせ図 PNG',()=>download(`Marq-site-s${n}.png`,capture().toDataURL()));button(actions,'表示中のAI画像を保存',()=>{if(!result)throw Error('AI画像を選択してください');download(`Marq-AI-s${resultRevision}.png`,result.toDataURL())})}
 function syncSettings(){locked.checked=!!state.locked;refWidth.value=state.referenceWidth||100;fov.value=camera.fov;note.value=state.renderBrief?.note||'';source.value=state.permissionSource||'';consent.checked=!!state.externalConsent;for(const k in tags)tags[k].checked=(state.renderBrief?.presets||[]).includes(k)}
 control.showY=false;new ResizeObserver(resize).observe(stage);await load();syncSettings();await history();await resultHistory();
 window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
}
start().catch(e=>message(e.message));
