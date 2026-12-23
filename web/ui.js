import {heightDialog} from './height-editor.js';
import {moduleEditor} from './module-editor.js';
import {patternDialog} from './intent-patterns.js';
import {intentImage,conceptFor} from './intent-context.js';
import {paintFacadeDetails} from './facade-appearance.js';
import {candidateDialog} from './intent-candidates.js';
import {logoCorners,resizeLogo} from './logo-resize.js';
import {fillFacadePieces} from './facade-skin.js';
import {occlusionEditor} from './occlusion-editor.js';
import {drawFacadeLogo} from './facade-logo.js';
import {propertyForm} from './property-form.js';
import {masterForm,patternComparison} from './master-form.js';
import {rectangularProject,field} from './project-forms.js';
import {siteSize,placement,checkpointResidual,depthCamera} from './site-photo.js';
import {colors,accentFinish,projectColors,draw3,frameBuilding,render,lighting,loadModel,bindSurface,calibration,capture,capturePass,getCamera,setCamera,captureAlignmentLayer,projectWorldMM,resetModel,spaceView} from './view.js';
const $=id=>document.getElementById(id),prefix='/api/made/v1/',clone=v=>JSON.parse(JSON.stringify(v));
const box=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
function example(){
 const faces=['南','東','北','西'].map((id,i)=>({id,spans:Array(i%2?3:5).fill(9000),origin:[[0,0,0],[45000,0,0],[45000,0,-27000],[0,0,-27000]][i],azimuth:[0,-90,180,90][i],features:[]}));
 faces[0].features=[{kind:'logo',text:'Marq',corner:'left',poly:box(1000,800,4000,1500)},{kind:'band',shift:false,poly:box(13000,7900,18000,1300)},...Array.from({length:4},(_,i)=>({kind:'berth',number:i+1,poly:box(3500+i*9000,16100,4000,4000)}))];
 return {schema:'made-project-3',name:'Marq 外装計画',mode:'H',stock:'dry',pitch:750,floors:[7000,6500,6600],faces,scan:'auto',rules:'p18-baseline',wave:'234565432',seed:0,assets:[],light:{sky:'day',ambient:2.5,az:42,alt:45,shadow:true},spaces:{},prices:{},intent:''};
}
let moduleUI,redo=[],heightFieldsReady=false;
let p=example(),r,faceIndex=0,pid=null,head=0,opened=0,record,dirty=true,serial=0,undo=[],planDrag=null,outline=null,transform,refImg,background,plate,protectedLayer,foreground,user,active='elevation',modelLoaded=null;
const status=s=>$('status').textContent=s;
function heightInputsDiffer(){
 const f=p?.faces?.[faceIndex];if(!heightFieldsReady||!f||!$('floors'))return false;
 const h=$('floors').value.split(/[,、，]/).map(v=>v.trim()?Number(v):NaN);
 return JSON.stringify(h)!==JSON.stringify(f.floors||p.floors)||$('parapet').value.trim()===''||Number($('parapet').value)!==(f.parapet||0);
}
function requireHeightApplied(){if(heightInputsDiffer())throw Error('階高の変更は未適用です。「階高変更を確認」または「寸法入力を取消」を選んでください。')}
async function call(route,b){
 if(b!==undefined&&!['height-source','height-preview'].includes(route))requireHeightApplied();
 const res=await fetch(prefix+route,b===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-Made-Request':'1'},body:JSON.stringify(b)});
 if([502,503,504].includes(res.status))throw Object.assign(Error('サーバーに接続できません'),{status:res.status});
 const d=await res.json();if(!res.ok)throw Error(d.error||res.statusText);return d;
}
function handle(id,fn){$(id).onclick=async e=>{try{requireHeightApplied();if(['png','snap','photoOut','compose','aiImage'].includes(id))requireCalculatedSpans();await fn(e)}catch(err){status(err.message)}}}
async function withAIStatus(buttonId,noticeId,message,run){
 const trigger=$(buttonId),notice=$(noticeId);
 if(trigger.disabled)return;
 trigger.disabled=true;notice.textContent=message;notice.hidden=false;notice.scrollIntoView({block:'nearest'});
 try{return await run()}finally{trigger.disabled=false;notice.hidden=true;notice.textContent=''}
}
function node(tag,txt){const n=document.createElement(tag);if(txt!=null)n.textContent=txt;return n}
function button(txt,fn){const b=node('button',txt);b.type='button';b.onclick=async()=>{try{if(!['heightChange','heightCancel','rectChange','patternHistory'].includes(b.id))requireHeightApplied();await fn()}catch(e){status(e.message)}};return b}
function selectOptions(el,rows){el.replaceChildren(...rows.map(([v,t])=>new Option(t,v)))}
function download(name,data){const a=node('a');const local=data instanceof Blob;a.href=local?URL.createObjectURL(data):data;a.download=name;a.click();if(local)setTimeout(()=>URL.revokeObjectURL(a.href),2000)}
const fileData=f=>new Promise((ok,no)=>{const fr=new FileReader();fr.onload=()=>ok(fr.result);fr.onerror=no;fr.readAsDataURL(f)});
const image=url=>new Promise((ok,no)=>{const im=new Image();im.onload=()=>ok(im);im.onerror=()=>no(Error('画像を読み込めません'));im.src=url});
async function modal(title,content,yes='適用'){
 const d=document.querySelector('dialog');d.returnValue='cancel';$('dialogTitle').textContent=title;$('dialogContent').replaceChildren(content);$('confirm').textContent=yes;
 d.querySelector('[value="cancel"]').hidden=yes==='閉じる';
 d.showModal();return new Promise(ok=>d.addEventListener('close',()=>ok(d.returnValue==='ok'),{once:true}));
}
async function editText(title,value,cb){const el=node('textarea');el.value=value;if(await modal(title,el))await cb(el.value)}
async function editProperties(title,value,apply){
 const form=propertyForm(clone(value));
 if(await modal(title,form.element))await apply(form.read());
}
function mark(){dirty=true;if(p.intentPlanVersion)showIntentFacts(null);serial++;$('version').textContent=(opened?'r'+opened+' · ':'')+'編集中'}
function remember(){redo=[];undo.push({spec:clone(p),result:r?clone(r):null});if(undo.length>15)undo.shift();mark()}
function fields(){
 moduleUI?.invalidate();if($('moduleLineLimit'))$('moduleLineLimit').value=p.patternPolicy?.maxHorizontalModules??2;clearRange();syncAccent();
 for(const box of document.querySelectorAll('[data-scene]'))box.checked=(p.renderBrief?.presets||[]).includes(box.dataset.scene);
 $('sceneNote').value=p.renderBrief?.note||'';
 syncPhotoView();
 syncSurvey();
 $('intentPilot').checked=p.intentPlanVersion===1;
 const f=p.faces[faceIndex];for(const id of ['name','stock','mode','pitch','scan','wave','rules','seed','intent'])$(id).value=p[id]??'';
 $('floors').value=(f.floors||p.floors).join(',');$('spans').value=f.spans.join(',');$('parapet').value=f.parapet||0;$('limit').value=(Object.hasOwn(f,'limit')?f.limit:p.limit)??'';$('limitEnabled').checked=(Object.hasOwn(f,'limit')?f.limit:p.limit)!=null;$('limit').disabled=!$('limitEnabled').checked;$('tenant').checked=!!p.tenantTop;$('consent').checked=!!p.externalConsent;
 selectOptions($('face'),p.faces.map((s,i)=>[i,s.id]));$('face').value=faceIndex;
 for(const id of ['sky','ambient','az','alt'])$(id).value=p.light?.[id]??example().light[id];$('shadow').checked=p.light?.shadow!==false;if($('heightPending'))$('heightPending').hidden=true;heightFieldsReady=true;syncIntentPanel();
}
function read(){
 requireHeightApplied();
 const f=p.faces[faceIndex];for(const id of ['name','stock','mode','scan','wave','rules','intent'])p[id]=$(id).value;
 if($('limitEnabled').checked&&($('limit').value===''||!$('limit').checkValidity()))throw Error('案件の上限を0〜100%で指定するか、追加条件をオフにしてください');
 p.pitch=Number($('pitch').value);p.seed=Number($('seed').value);const list=id=>$(id).value.split(/[,、，]/).map(Number);
 f.spans=list('spans');f.limit=!$('limitEnabled').checked||$('limit').value===''?null:Number($('limit').value);p.tenantTop=$('tenant').checked;p.externalConsent=$('consent').checked;
 p.light=Object.fromEntries(['sky','ambient','az','alt'].map(id=>[id,id==='sky'?$(id).value:Number($(id).value)]));p.light.shadow=$('shadow').checked;
}
const elevationLogos=new Map();
function elevationLogo(asset){
 if(!asset||!pid)return null;
 const url=assetUrl(asset);
 if(!elevationLogos.has(url)){
  const entry={artwork:null};
  elevationLogos.set(url,entry);
  entry.ready=image(url).then(im=>{
   entry.artwork=im;paint();return true;
  }).catch(()=>{status('登録ロゴを読み込めません。素材を確認してください');return false});
 }
 return elevationLogos.get(url);
}
function paint(){
 if(!r)return;const c=$('plan'),ctx=c.getContext('2d'),s=r.faces.find(s=>s.face===p.faces[faceIndex].id);if(!s)return;
 const k=Math.min((c.width-92)/s.width,(c.height-80)/s.height),ox=(c.width-k*s.width)/2,oy=(c.height-k*s.height)/2;transform={ox,oy,k};
 ctx.clearRect(0,0,c.width,c.height);ctx.fillStyle='#eff3f5';ctx.fillRect(0,0,c.width,c.height);ctx.save();ctx.translate(ox,oy);ctx.scale(k,k);
 function path(poly){ctx.beginPath();for(let i=0;i<poly.length;i++)ctx[i?'lineTo':'moveTo'](...poly[i]);ctx.closePath()}
 fillFacadePieces(ctx,r.pieces.filter(a=>a.face===s.face),projectColors(p));
 ctx.globalAlpha=1;ctx.beginPath();for(const seam of r.seams||[])if(seam.face===s.face)for(const [a,b] of seam.segments){ctx.moveTo(...a);ctx.lineTo(...b)}ctx.strokeStyle='#677783';ctx.lineWidth=.45/k;ctx.stroke();
 paintFacadeDetails(ctx,r.appearance,s.face);
 for(const m of r.labels.filter(m=>m.face===s.face)){
  const [x,y]=m.poly[0],w=m.poly[2][0]-x,h=m.poly[2][1]-y;
  if(m.kind==='logo'){drawFacadeLogo(ctx,x,y,w,h,m.text,elevationLogo(m.asset)?.artwork);continue}
  const height=h*.2;ctx.fillStyle='#15202d';ctx.fillRect(x,y-height,w,height);
  ctx.font='bold '+Math.max(1,height*.7)+'px sans-serif';ctx.textAlign='center';ctx.fillStyle='#fff';
  ctx.fillText(m.text,x+w/2,y-height*.2,w*.94);
 }
 if(p.intentPlanVersion&&r.intentFacts?.faceId===s.face&&$('intentDiff').checked){
  const changed=new Set(r.intentFacts.changedPanels);ctx.save();
  ctx.strokeStyle='#dd661d';ctx.lineWidth=2/k;
  ctx.beginPath();
  for(const seam of r.seams||[])if(seam.face===s.face&&changed.has(seam.panel))
   for(const [a,b] of seam.segments){ctx.moveTo(...a);ctx.lineTo(...b)}
  ctx.stroke();
  ctx.fillStyle='rgba(33,112,174,.12)';
  for(const q of r.intentFacts.quietIntervals||[])ctx.fillRect(q.start*s.width,0,(q.end-q.start)*s.width,s.height);
  ctx.restore();
 }
 if(refImg){ctx.globalAlpha=.25;ctx.drawImage(refImg,0,0,s.width,s.height);ctx.globalAlpha=1}
 if(outline?.length){path(outline);ctx.strokeStyle='#e3482e';ctx.lineWidth=2/k;ctx.stroke()}
 ctx.restore();moduleUI?.draw();ctx.fillStyle='#38526a';ctx.font='18px sans-serif';ctx.textAlign='left';ctx.fillText(s.face+'立面  /  '+s.width.toLocaleString()+' × '+s.height.toLocaleString()+' mm',20,c.height-14);
}
function metrics(){if(p.intentPlanVersion)showIntentFacts(r.intentFacts);const s=r.faces.find(v=>v.face===p.faces[faceIndex].id)||r.faces[0];$('metric').replaceChildren(...[['モジュール',r.type],['原板 ID',s.panels],['仕上純量',(Object.values(s.finishes).reduce((a,b)=>a+b,0)/1e6).toFixed(2)+' m²'],['アクセント',s.ratio.toFixed(2)+' %'],['制約',r.status==='feasible'?(r.intentFacts?'計算済み':'適合候補'):'要確認']].map(([a,b])=>{const d=node('div');d.append(node('small',a),node('strong',b));return d}));$('meaning').textContent=r.meaning}
let need3=true,fitRevision=null;
async function calc({preservePhotoLayer=false}={}){
 read();const n=++serial;const result=await call('solve',{spec:p,pid});if(n!==serial)return false;
 if(!preservePhotoLayer||result.resultId!==r?.resultId)protectedLayer=null;
 r=result;need3=true;paint();metrics();if(active==='scene')view3();
 status(r.issues.join('\n')||'計算済み · '+r.resultId);return true;
}
function view3(){if(!r)return;try{if(need3){draw3(p,r,assetUrl);if(fitRevision===r.resultId){frameBuilding();fitRevision=null}else if(p.camera)setCamera(p.camera);need3=false}else render()}catch(e){status('3D表示：'+e.message+'。展開立面を利用できます。')}}
function spansAwaitCalculation(){
 return !!r?.spanSource && p.faces.some(f=>JSON.stringify(f.spans)!==JSON.stringify(r.spanSource[f.id]));
}
function requireCalculatedSpans(){
 if(spansAwaitCalculation())throw Error('柱スパンが未計算です。「割付を計算」で立面を更新してください。');
}
async function page(id){
 if(['scene','photo'].includes(id)){requireHeightApplied();requireCalculatedSpans()}
 if(active==='elevation'&&id!==active)clearRange();active=id;document.querySelectorAll('.page').forEach(s=>s.hidden=s.id!==id);document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.view===id));if(id==='scene')view3();if(id==='review')await history()}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>page(b.dataset.view).then(()=>{if(active==='photo'&&b.dataset.view==='photo'&&background)return compose()}).catch(e=>status(e.message)));
$('spans').onchange=()=>{
 try{
  requireHeightApplied();
  const face=p.faces[faceIndex],next=$('spans').value.split(/[,、，]/).map(Number);
  if(next.some(v=>!Number.isFinite(v)||v<=0))throw Error('正の柱スパンを指定してください');
  const delta=next.reduce((a,b)=>a+b,0)-face.spans.reduce((a,b)=>a+b,0);
  if(p.faces.length===4 && r?.appearance?.floor && Math.abs(delta)>25){
   if(!window.confirm(`${face.id}面の終端が${Math.abs(delta)} mm移動し、隣接する壁の角が離れます。この面だけ変更しますか？ 全棟を変更する場合はキャンセルし「矩形建物の寸法を変更」を選んでください。`)){
    $('spans').value=face.spans.join(',');return;
   }
  }
  remember();
  if(r&&!r.spanSource)r={...r,spanSource:Object.fromEntries(p.faces.map(f=>[f.id,[...f.spans]]))};
  read();status('この面の柱スパンを変更しました。「割付を計算」で結果を更新してください。');
 }catch(e){$('spans').value=p.faces[faceIndex].spans.join(',');status(e.message)}
};
for(const id of ['name','stock','mode','pitch','scan','wave','tenant','limit','rules','seed','intent','consent'])$(id).onchange=()=>{try{requireHeightApplied();remember();read();if(id==='stock')syncAccent();status('条件変更済み。「割付を計算」で結果を更新します。')}catch(error){status(error.message)}};
function syncAccent(){
 const silver=projectColors(p).Silver.toUpperCase();
 $('silverPreset').value=['#E0E1E5','#BEC5CC'].includes(silver)?silver:'custom';
 $('silverPicker').value=$('silverHex').value=silver;
 $('silverRGB').value=silver.slice(1).match(/../g).map(value=>parseInt(value,16)).join(', ');
 $('silverError').textContent='';
 const hex=(p.accentHex||colors[accentFinish(p.stock)]).toUpperCase();
 $('accentPreset').value=p.accentHex?(hex==='#CADCF1'?hex:'custom'):'';
 $('accentHex').value=hex;$('accentPicker').value=hex;
 $('accentRGB').value=hex.slice(1).match(/../g).map(pair=>parseInt(pair,16)).join(', ');
 $('accentError').textContent='';
}
function applyAccent(hex,key='accentHex'){
 if(hex!==(p[key]||null)){
  remember();
  if(hex)p[key]=hex;else delete p[key];
  need3=true;protectedLayer=null;
  paint();const camera=getCamera();
  if(camera){draw3(p,r,assetUrl);setCamera(camera);need3=false}
  if(active==='photo'&&background)compose().catch(e=>status(e.message));
 }
 syncAccent();
}
$('silverPreset').onchange=event=>{
 if(event.target.value==='custom'){$('silverHex').focus();$('silverHex').select();return}
 applyAccent(event.target.value,'silverHex');
};
$('silverPicker').onchange=event=>applyAccent(event.target.value.toUpperCase(),'silverHex');
$('silverHex').onchange=event=>{
 const hex=event.target.value.trim().replace(/^#/,'');
 if(/^[0-9a-f]{6}$/i.test(hex))applyAccent('#'+hex.toUpperCase(),'silverHex');
 else $('silverError').textContent='HEXは6桁で入力してください。直前の色を使用しています。';
};
$('silverRGB').onchange=event=>{
 const rgb=event.target.value.trim().split(/[,，、]/).map(value=>value.trim());
 if(rgb.length===3&&rgb.every(value=>/^\d{1,3}$/.test(value)&&Number(value)<=255))
  applyAccent('#'+rgb.map(value=>Number(value).toString(16).padStart(2,'0')).join('').toUpperCase(),'silverHex');
 else $('silverError').textContent='RGBは0〜255の整数をカンマで3つ区切ってください。直前の色を使用しています。';
};
$('accentPreset').onchange=e=>{
 if(e.target.value==='custom'){$('accentHex').focus();$('accentHex').select();return}
 applyAccent(e.target.value||null);
};
$('accentPicker').onchange=e=>applyAccent(e.target.value.toUpperCase());
$('accentHex').onchange=e=>{
 const hex=e.target.value.trim().replace(/^#/,'');
 if(/^[0-9a-f]{6}$/i.test(hex))applyAccent('#'+hex.toUpperCase());
 else{$('accentError').textContent='HEXは6桁で入力してください。直前の色を使用しています。'}
};
$('accentRGB').onchange=e=>{
 const rgb=e.target.value.trim().split(/[,，、]/).map(s=>s.trim());
 if(rgb.length===3&&rgb.every(s=>/^\d{1,3}$/.test(s)&&Number(s)<=255))
  applyAccent('#'+rgb.map(v=>Number(v).toString(16).padStart(2,'0')).join('').toUpperCase());
 else $('accentError').textContent='RGBは0〜255の整数をカンマで3つ区切ってください。直前の色を使用しています。';
};
for(const id of ['sky','ambient','az','alt','shadow'])$(id).oninput=()=>{read();mark();lighting(p.light)};
$('face').onchange=async()=>{try{read();faceIndex=+$('face').value;fields();refImg=null;await restoreReference();paint();if(r)metrics();applyWorkspacePermissions()}catch(e){$('face').value=faceIndex;status(e.message)}};
async function restoreEdit(from,to){
 if(!from.length)return;
 const next=from.pop(),rectBefore=p.heightEdit,rectAfter=next.spec.heightEdit;
 const rectangleChanged=(rectBefore?.version===2||rectAfter?.version===2)&&JSON.stringify(rectBefore)!==JSON.stringify(rectAfter);
 to.push({spec:clone(p),result:r?clone(r):null});
 p=next.spec;r=next.result;faceIndex=Math.min(faceIndex,p.faces.length-1);
 fields();mark();need3=true;protectedLayer=null;paint();
 if(!r)return;
 metrics();
 if(rectangleChanged){
  fitRevision=p.camera?null:r.resultId;
  if(active==='scene')view3();
  if(active==='photo'&&background)await compose();
 }
 status('計算済み · '+r.resultId);
}
handle('calc',calc);handle('undo',()=>restoreEdit(undo,redo));
const redoButton=button('やり直す',()=>restoreEdit(redo,undo));redoButton.id='redo';$('undo').after(redoButton);
function uv(e){const b=$('plan').getBoundingClientRect(),t=transform,c=$('plan');return [Math.round(((e.clientX-b.left)*c.width/b.width-t.ox)/t.k),Math.round(((e.clientY-b.top)*c.height/b.height-t.oy)/t.k)]}
const hit=(pt,poly)=>{let yes=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const [x,y]=poly[i],[X,Y]=poly[j];if((y>pt[1])!==(Y>pt[1])&&pt[0]<(X-x)*(pt[1]-y)/(Y-y)+x)yes=!yes}return yes};
function clearRange(){
 selectedLogo=null;if(deleteLogo)deleteLogo.disabled=true;
 selectedFeature=null;if(deleteEntrance)deleteEntrance.disabled=true;
 planDrag=null;
 $('editRange').getContext('2d').clearRect(0,0,$('editRange').width,$('editRange').height);
 $('rangeSize').textContent='';$('plan').style.cursor='';
}
function drawRange(poly,point,panelPieces=null){
 const layer=$('editRange'),ctx=layer.getContext('2d'),{ox,oy,k}=transform;
 ctx.clearRect(0,0,layer.width,layer.height);ctx.save();
 ctx.translate(ox,oy);ctx.scale(k,k);ctx.strokeStyle='#df5600';ctx.fillStyle='rgba(255,132,0,.15)';
 ctx.lineWidth=2.5/k;
 if(poly.length){
  ctx.beginPath();
  for(const shape of panelPieces?panelPieces.map(q=>q.poly):[poly]){
   shape.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();
  }
  ctx.fill();
  if(panelPieces){
   ctx.beginPath();
   for(const seam of r.seams||[])if(seam.panel===panelPieces[0].panel)
    for(const [a,b] of seam.segments){ctx.moveTo(...a);ctx.lineTo(...b)}
  }
  ctx.setLineDash([9/k,5/k]);ctx.stroke();ctx.setLineDash([]);
 }
 ctx.fillStyle='#ff7400';ctx.strokeStyle='#fff';
 if(selectedLogo&&poly.length&&!panelPieces){
  for(const [horizontal,vertical] of logoCorners(poly)){
   ctx.fillRect(horizontal-5/k,vertical-5/k,10/k,10/k);
   ctx.strokeRect(horizontal-5/k,vertical-5/k,10/k,10/k);
  }
 }
 for(const marker of planDrag?[planDrag.from,point]:[point]){
  ctx.beginPath();ctx.arc(...marker,4/k,0,2*Math.PI);ctx.fill();ctx.stroke();
 }
 ctx.restore();
 const {x,y,w,h}=rangeBounds(poly.length?poly:[point]);
 $('rangeSize').textContent='左 '+x+' mm ／ 上 '+y+' mm ／ 幅 '+w+' mm ／ 高さ '+h+' mm';
}
function rangeBounds(poly){
 let [x,y]=poly[0],right=x,bottom=y;
 for(const [u,v] of poly){
  x=Math.min(x,u);right=Math.max(right,u);y=Math.min(y,v);bottom=Math.max(bottom,v);
 }
 return {x,y,w:right-x,h:bottom-y};
}
function featureAt(face,point,brush){
 const b=$('plan').getBoundingClientRect(),pad=3*$('plan').width/(b.width*transform.k);
 for(let i=face.features.length-1;i>=0;i--){
  const item=face.features[i];if(brush!=='inspect'&&item.kind!==brush)continue;
  if(hit(point,item.poly))return item;
  const {x,y,w,h}=rangeBounds(item.poly);
  if(item.kind==='berth'&&point[0]>=x&&point[0]<=x+w&&point[1]>=y-h*.2&&point[1]<=y)return item;
  if(item.kind==='logo'&&point[0]>=x-pad&&point[0]<=x+w+pad&&point[1]>=y-pad&&point[1]<=y+h+pad)return item;
 }
 return null;
}
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
let selectedLogo=null,selectedFeature=null;
const deleteLogo=button('選択したロゴを削除',async()=>{
 const selection=selectedLogo;
 if(!selection||pendingPlacement)return;
 const owner=p,stamp=serial,face=p.faces[faceIndex],index=face.features.indexOf(selection);
 if(index<0)return;
 const next=clone(p);next.faces[faceIndex].features.splice(index,1);
 deleteLogo.disabled=true;
 try{
  pendingPlacement=call('solve',{spec:next,pid});const result=await pendingPlacement;
  if(owner!==p||stamp!==serial||face!==p.faces[faceIndex])return;
  remember();p=next;r=result;protectedLayer=null;need3=true;clearRange();paint();metrics();
  status('ロゴを削除しました。「戻す」で復元できます。版を保存してください');
 }finally{pendingPlacement=null;deleteLogo.disabled=!selectedLogo}
});
deleteLogo.id='deleteLogo';deleteLogo.disabled=true;$('undo').before(deleteLogo);
const featureNames={opening:'窓・扉',entrance:'入口',band:'連窓',smoke:'排煙窓',future:'将来開口',equipment:'設備・外階段',berth:'バース'};
function mayEditDesign(){
 return record?.permission?record.permission.caps.includes('edit'):['admin','designer'].includes(user?.role);
}
function featureName(item){
 return featureNames[item.kind]+(item.kind==='berth'?' '+String(item.number).padStart(3,'0'):'');
}
function selectFeature(item){
 selectedFeature=item;
 deleteEntrance.textContent='選択した'+featureName(item)+'を削除';
 deleteEntrance.disabled=!mayEditDesign();
}
const deleteEntrance=button('選択した入口を削除',async()=>{
 const selection=selectedFeature;
 if(!selection||pendingPlacement||!mayEditDesign())return;
 const owner=p,project=pid,stamp=serial,face=p.faces[faceIndex],brush=$('brush').value,index=face.features.indexOf(selection);
 const current=()=>owner===p&&project===pid&&stamp===serial&&face===p.faces[faceIndex]&&selection===selectedFeature&&brush===$('brush').value&&active==='elevation'&&mayEditDesign();
 if(index<0)return;
 const name=featureName(selection),next=clone(p);
 const bindings=['intentDraft','intentDesignV2','intentDesignV3','forkedIntentResult','moduleEdits'];
 if(bindings.some(key=>next[key])){
  const detail=next.moduleEdits?'手動モジュール調整も解除されます。':'';
  if(!await modal('意図計画を解除して'+name+'を削除',node('p','部材を削除して通常の配列で再計算します。'+detail+'配色も変わる可能性があります。「戻す」で復元できます。')))return;
  for(const key of [...bindings,'aiNarrative','designConcept'])delete next[key];
 }
 if(!current()||pendingPlacement)return;
 next.faces[faceIndex].features.splice(index,1);
 deleteEntrance.disabled=true;
 try{
  status(name+'の削除を確認中…');
  pendingPlacement=call('solve',{spec:next,pid});const result=await pendingPlacement;
  if(!current())return;
  remember();p=next;r=result;protectedLayer=null;need3=true;clearRange();paint();metrics();syncIntentPanel();
  $('inspect').textContent=name+'を削除しました。';
  status(name+'を削除しました。「戻す」で復元できます。版を保存してください');
 }finally{pendingPlacement=null;deleteEntrance.disabled=!selectedFeature||!mayEditDesign()}
});
deleteEntrance.id='deleteEntrance';deleteEntrance.disabled=true;$('undo').before(deleteEntrance);
function logoHandle(point){
 if(!selectedLogo)return -1;
 const rect=$('plan').getBoundingClientRect(),tolerance=8*$('plan').width/(rect.width*transform.k);
 return logoCorners(selectedLogo.poly).findIndex(corner=>Math.hypot(point[0]-corner[0],point[1]-corner[1])<=tolerance);
}
function dragShape(d,to){
 const {from,s,item,brush}=d;
 if(d.resizeCorner>=0)return resizeLogo(item.poly,d.resizeCorner,to,s.width,s.height,item.clearanceM||0);
 if(item){
  const {x,y,w,h}=rangeBounds(item.poly);
  const dx=clamp(to[0]-from[0],-x,s.width-w-x);
  const dy=clamp(to[1]-from[1],(item.clearanceM||0)-y,s.height-h-y);
  return item.poly.map(([u,v])=>[u+dx,v+dy]);
 }
 const x=clamp(Math.min(from[0],to[0]),0,s.width),y=clamp(Math.min(from[1],to[1]),0,s.height);
 const w=clamp(Math.max(from[0],to[0]),0,s.width)-x,h=clamp(Math.max(from[1],to[1]),0,s.height)-y;
 return brush==='slope'?[[x,y],[x+w,y+h*.7],[x+w,y+h],[x,y+h]]:box(x,y,w,h);
}
$('brush').onchange=()=>{clearRange()};
$('plan').onpointerdown=e=>{
 if(pendingPlacement||!transform||!e.isPrimary||e.button!==0)return;
 const from=uv(e),f=p.faces[faceIndex],s=r.faces.find(item=>item.face===f.id);
 if(outline){outline.push(from);paint();drawRange(outline,from);return}
 const resizeCorner=logoHandle(from),resizeItem=selectedLogo;
 clearRange();
 const brush=$('brush').value,item=resizeCorner>=0?resizeItem:featureAt(f,from,brush);
 if(item?.kind==='logo'){selectedLogo=item;deleteLogo.disabled=false;drawRange(item.poly,from)}
 if(item&&featureNames[item.kind]&&(brush!=='inspect'||item.kind==='entrance')){selectFeature(item);drawRange(item.poly,from)}
 planDrag={id:e.pointerId,from,f,s,brush,item,resizeCorner,owner:p,stamp:serial,clientX:e.clientX,clientY:e.clientY};
 $('plan').setPointerCapture(e.pointerId);
 if(brush!=='inspect')drawRange(item?.poly||[],from);
};
$('plan').onpointermove=e=>{
 if(!transform)return;
 const to=uv(e),d=planDrag;
 if(!d){
  const corner=logoHandle(to);
  if(corner>=0){$('plan').style.cursor=corner%2?'nesw-resize':'nwse-resize';return}
  const brush=$('brush').value,onItem=featureAt(p.faces[faceIndex],to,brush);
  $('plan').style.cursor=onItem?'grab':brush==='inspect'?'':'crosshair';return;
 }
 if(d.id!==e.pointerId||(d.brush==='inspect'&&!d.item))return;
 $('plan').style.cursor=d.resizeCorner>=0?(d.resizeCorner%2?'nesw-resize':'nwse-resize'):d.item?'grabbing':'crosshair';
 drawRange(dragShape(d,to),to);
};
$('plan').onlostpointercapture=$('plan').onpointercancel=e=>{if(planDrag?.id===e.pointerId)clearRange()};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&planDrag)clearRange()});
let pendingPlacement=null;
$('plan').onpointerup=async e=>{let solving=false;try{
 const d=planDrag;
 if(!d||e.pointerId!==d.id)return;
 planDrag=null;
 const {brush:b,f,s,item}=d,to=uv(e);
 if(d.owner!==p||d.stamp!==serial||f!==p.faces[faceIndex]){clearRange();return}
 if(!item&&featureNames[b]&&Math.hypot(e.clientX-d.clientX,e.clientY-d.clientY)<4){clearRange();return}
 const inspectClick=b==='inspect'&&(!item||Math.hypot(e.clientX-d.clientX,e.clientY-d.clientY)<4);
 if(item?.kind==='logo'&&Math.hypot(e.clientX-d.clientX,e.clientY-d.clientY)<4){
  drawRange(item.poly,to);$('inspect').textContent='ロゴを選択しました。四隅をドラッグして等比拡大・縮小、本体をドラッグして移動できます。';return;
 }
 if(item&&selectedFeature===item&&Math.hypot(e.clientX-d.clientX,e.clientY-d.clientY)<4){
  drawRange(item.poly,to);$('inspect').textContent=featureName(item)+'を選択しました。本体をドラッグして移動できます。';return;
 }
 if(inspectClick){const a=r.pieces.find(a=>a.face===f.id&&hit(to,a.poly));if(a){
  const panel=r.pieces.filter(q=>q.panel===a.panel),net=panel.reduce((sum,q)=>sum+q.area,0);
  drawRange(panel.flatMap(q=>q.poly),to,panel);
  const review=panel.some(q=>q.trace.includes('P21.logoBoundary'))?' ／ ロゴ銀地の境界：原板単位で仕上を確認':'';
  $('inspect').replaceChildren(node('span',a.panel+' ／ '+a.finish+' ／ 原板正味 '+(net/1e6).toFixed(3)+' m² ／ '+a.trace.join(' → ')+review),button('モジュールを調整',async()=>{$('brush').value='module';await moduleUI.load()}))}return}
 const poly=dragShape(d,to),{x,y,w,h}=rangeBounds(poly);
 if(!w||!h){drawRange([],to);return}
 drawRange(poly,to);
 if(item&&item.poly.every(([u,v],i)=>u===poly[i][0]&&v===poly[i][1]))return;
 const feature=item?{...item,poly}:{kind:b,poly};
 if(!item&&b==='berth')feature.number=1+Math.max(0,...p.faces.flatMap(f=>f.features.filter(a=>a.kind==='berth').map(a=>+a.number)));
 if(feature.kind==='logo'){
  if(!item)feature.text='Marq';
  feature.corner=x<s.width*.12?'left':x+w>s.width*.88?'right':false;
 }
 read();const next=clone(p),index=f.features.indexOf(item),features=next.faces[faceIndex].features;
 if(item)features[index]=feature;else features.push(feature);
 status('配置を確認中…');solving=true;pendingPlacement=call('solve',{spec:next,pid});
 const result=await pendingPlacement;
 if(d.owner!==p||d.stamp!==serial||f!==p.faces[faceIndex]||active!=='elevation'||d.brush!==$('brush').value)return;
 remember();if(item)f.features[index]=feature;else f.features.push(feature);
 if(feature.kind==='logo')selectedLogo=feature;
 if(featureNames[feature.kind]&&(b!=='inspect'||feature.kind==='entrance'))selectFeature(feature);
 r=result;protectedLayer=null;need3=true;paint();metrics();status(r.issues.join('／')||'配置を更新しました。版を保存してください');
 if(feature.kind==='logo'||selectedFeature===feature)drawRange(feature.poly,to);
 }catch(e){clearRange();status(e.message)}finally{if(solving)pendingPlacement=null}};
handle('outline',()=>{outline=[];status('展開図で輪郭頂点を順番に指定し、「輪郭を確定」を押してください')});
handle('finishOutline',async()=>{if(!outline||outline.length<3)throw Error('3点以上指定してください');remember();p.faces[faceIndex].outline=outline;outline=null;clearRange();await calc()});
handle('png',async()=>{
 const owner=p,face=p.faces[faceIndex].id,result=r;
 const logos=r.labels.filter(m=>m.face===face&&m.asset);
 const loaded=await Promise.all(logos.map(m=>elevationLogo(m.asset)?.ready));
 if(loaded.some(ok=>!ok))throw Error('登録ロゴ画像を確認してからPNGを保存してください');
 if(owner!==p||result!==r||face!==p.faces[faceIndex].id)return;
 paint();download('Marq-'+r.resultId+'.png',$('plan').toDataURL());
});
async function ensureProject(){if(!pid){const v=await call('new',{name:p.name});pid=v.id;head=0}}
async function uploadFile(file){
 await ensureProject();const owner=p,projectId=pid;const rr=await fetch(prefix+'file?pid='+projectId+'&name='+encodeURIComponent(file.name),{method:'POST',headers:{'X-Made-Request':'1'},body:file});const d=await rr.json();if(!rr.ok)throw Error(d.error);if(owner!==p||projectId!==pid)throw Error('案件が切り替わりました');(p.assets||=[]).push(d.id);mark();return d.id;
}
const assetUrl=id=>prefix+'asset?pid='+pid+'&id='+id;
async function restoreReference(){const k=p.faces[faceIndex].reference;if(k&&pid)refImg=await image(assetUrl(k));else refImg=null}
function onfile(id,fn){$(id).onchange=async e=>{const f=e.target.files[0];e.target.value='';try{if(f)await fn(f)}catch(er){status(er.message)}}}
onfile('ref',async f=>{const k=await uploadFile(f);p.faces[faceIndex].reference=k;await restoreReference();paint()});
async function showModel(bytes,name,key){await page('scene');const report=await loadModel(bytes,name,key,p.model?.transform);modelLoaded=key;if(p.camera)setCamera(p.camera);status(report.triangles.toLocaleString()+' triangles · 基準面の2点で実寸を合わせてください')}
onfile('model',async f=>{if(f.size>50*1024*1024)throw Error('50 MB以下の静的モデルを選択してください');const key=await uploadFile(f);p.model={key,name:f.name};await showModel(await f.arrayBuffer(),f.name,key)});
handle('sampleModel',async()=>{const data=await(await fetch('building01.json')).json();const div=node('p','実測4立面を独立した新規案件として開きます。現在の未保存作業は先に保存してください。');if(!await modal('building01 実モデル検証',div,'開く'))return;const samplePid=record?.permission?(await call('workspace-building',{wid:record.workspace.id,name:data.name})).id:null;resetModel();pid=samplePid;head=opened=faceIndex=0;refImg=plate=protectedLayer=background=null;undo=[];redo=[];p=data;mark();fields();await calc();await showModel(await (await fetch('building01_facade_clean.glb')).arrayBuffer(),p.model.name,'sample')});
handle('bind',async()=>{await page('scene');const f=p.faces[faceIndex],s=r.faces.find(a=>a.face===f.id);calibration(f,s.height,tr=>{p.model.transform=tr;mark();status('2点の基準を保存しました。別の軸距と高さも確認してください')},status)});
handle('snap',()=>download('Marq-view.png',capture()));
onfile('background',async f=>{plate=null;protectedLayer=null;p.photo={background:await uploadFile(f)};background=await image(await fileData(f));syncPhotoView();await compose()});
function showingResult(){return !!p.photo?.final && $('photoView').value==='result'}
function syncPhotoView(){
 $('cz').value=p.photo?.depth||0;syncDepthValue();
 $('photoViewLabel').hidden=!p.photo?.final;
 const photo=p.photo;
 syncAlignmentLock();
 $('photoView').options[1].textContent=photo?.aiOriginal
  ?(photo.final===photo.aiOriginal?'AI生成画像':'AI生成画像（合成図と同じ縦横比・透明余白あり）'):'保存済み合成図（旧版）';
 $('photoView').value=p.photo?.final&&p.photo.view!=='design'?'result':'design';
 let notice=$('heightPhotoReview');if(!notice){notice=node('p');notice.id='heightPhotoReview';notice.className='height-pending';$('photoViewLabel').after(notice)}
 notice.hidden=!photo?.heightReviewRequired&&!photo?.heightAIStale;notice.textContent=photo?.heightReviewRequired?'寸法変更後：建物の位置・縮尺・前景Maskを確認して「現在の視点で合成」を実行してください。保存済みAI画像は旧寸法です。':'保存済みAI画像は旧寸法です。新寸法の合成図を保存後、必要に応じてAI合成を実行してください。';
 if(photo?.heightAIStale||photo?.heightReviewRequired)$('photoView').options[1].textContent='旧寸法のAI画像（現在の建物とは異なります）';
 syncRawButton();
}
$('photoView').onchange=()=>compose().catch(e=>status(e.message));
let occlusion=null;
let layerCamera=null;
function capturePhotoLayer(){
 protectedLayer=captureAlignmentLayer();layerCamera=getCamera();
}
async function prepareAlignmentLayers(){
 if(p.photo.occlusion&&occlusion?.id!==p.photo.occlusion){
  const target=p.photo,id=target.occlusion,layer=await image(assetUrl(id));
  if(p.photo!==target||id!==target.occlusion)throw Error('写真が変更されました');
  occlusion={id,layer};
 }
 if(!protectedLayer){
  await page('scene');view3();
  const camera=getCamera();
  if(p.photo.lockedCamera)setCamera(p.photo.lockedCamera);
  try{capturePhotoLayer()}finally{if(p.photo.lockedCamera&&camera)setCamera(camera);await page('photo')}
 }
}
async function compose(output,designOnly=false){
 if(!background)throw Error('計画地写真を指定してください');
 const c=output||$('composition');
 if(!designOnly&&showingResult()){
  const project=p,id=p.photo.final,im=await image(assetUrl(id));
  if(project===p&&showingResult()&&id===p.photo.final){
   c.width=im.naturalWidth;c.height=im.naturalHeight;c.getContext('2d').drawImage(im,0,0);
  }
  return c;
 }
 await prepareAlignmentLayers();
 const [w,h]=siteSize(background);c.width=w;c.height=h;
 const ctx=c.getContext('2d'),settings=photoSettings();
 Object.assign(p.photo,settings);showCheckpoints();
 const opacity=output?1:Number($('modelOpacity').value)/100;
 ctx.drawImage(plate||background,0,0,w,h);
 ctx.save();ctx.globalAlpha=opacity;ctx.drawImage(protectedLayer,...placement(w,h,protectedLayer,settings));ctx.restore();
 if(p.photo.occlusion)ctx.drawImage(occlusion.layer,0,0,w,h);
 if(foreground&&p.photo.foreground)ctx.drawImage(foreground,0,0,w,h);
 if(!output)drawSurvey(ctx);return c;
}
function syncAlignmentLock(){
 const locked=!!p.photo?.lockedCamera,btn=$('alignmentLock');
 btn.disabled=!p.photo?.background;
 btn.textContent=locked?'配置ロック中・解除':'配置をロック';
 btn.setAttribute('aria-pressed',String(locked));
 for(const id of ['cx','cy','cz','scale','compose'])$(id).disabled=locked;
}
handle('alignmentLock',async()=>{
 const photo=p.photo;
 if(!photo||!background)return;
 if(photo.lockedCamera){
  setCamera(photo.lockedCamera);p.camera=photo.lockedCamera;delete photo.lockedCamera;
 }
 else{
  await prepareAlignmentLayers();
  if(photo!==p.photo||!layerCamera)return;
  photo.lockedCamera=clone(layerCamera);
  pointers.clear();gesture=null;
 }
 mark();syncAlignmentLock();
});
function photoSettings(){return {cx:+$('cx').value,cy:+$('cy').value,scale:+$('scale').value}}
const depthLabel=node('label','奥行 Z（%）'),depthControl=node('input'),depthValue=node('span');
depthControl.id='cz';depthControl.type='range';depthControl.min=-40;depthControl.max=200;depthControl.step=1;depthControl.value=0;
depthControl.title='0＝基準距離。マイナスは手前、プラスは奥へ移動。';
depthValue.id='depthValue';depthLabel.append(depthControl,depthValue);$('cy').parentElement.after(depthLabel);
function syncDepthValue(){const value=Number($('cz').value);$('depthValue').textContent=(value>0?'+':'')+value+'%（− 手前／＋ 奥）'}
depthControl.oninput=()=>{
 const previous=p.photo?.depth||0,oldCamera=getCamera();
 if(p.photo?.lockedCamera||!background||!protectedLayer||!oldCamera){depthControl.value=previous;syncDepthValue();return}
 const oldLayer=protectedLayer,oldLayerCamera=layerCamera;
 try{
  const next=Number(depthControl.value);setCamera(depthCamera(oldCamera,previous,next));capturePhotoLayer();
  p.camera=getCamera();p.photo.depth=next;$('photoView').value='design';syncDepthValue();updateAlignment();
 }catch(error){
  setCamera(oldCamera);protectedLayer=oldLayer;layerCamera=oldLayerCamera;depthControl.value=previous;syncDepthValue();status(error.message);
 }
};
const alignment=$('composition');
let pick=null,firstHorizonPoint=null;
const surveyInputs=[...document.querySelectorAll('[data-survey]')];
function points(){
 const list=p.photoSurvey?.groundControl;
 return Array.isArray(list)?list:[];
}
function isPoint(v){return Array.isArray(v)&&v.length===2&&v.every(Number.isFinite)}
function syncSurvey(){
 const survey=p.photoSurvey||{};
 for(const input of surveyInputs)input.value=survey[input.dataset.survey]??(input.dataset.survey==='exposure'?1:'');
 pick=null;updateSurveyMarks();
}
function updateSurveyMarks(){
 const s=p.photoSurvey||{},out=$('surveyMarks');
 $('cancelSurveyPick').hidden=!pick;
 alignment.style.cursor=pick?'crosshair':'';
 out.replaceChildren();
 if(pick)out.append(node('p',pick==='horizonLine'?(firstHorizonPoint?'地平線上の2点目をクリックしてください。':'地平線上の1点目をクリックしてください。'):'合成写真の対象位置をクリックしてください。'));
 function row(label,remove){
  const line=node('div',label);line.append(button('削除',()=>{remember();remove();updateSurveyMarks();if(background)return compose()}));out.append(line);
 }
 if(s.horizonLine?.length===2&&s.horizonLine.every(isPoint))row('地平線 '+s.horizonLine.map(pt=>'('+pt.join(', ')+')').join(' → ')+' px ',()=>delete s.horizonLine);
 else if(Number.isFinite(s.horizonY))row('地平線 Y '+s.horizonY+' px ',()=>delete s.horizonY);
 if(isPoint(s.vanishingPoint))row('消失点 '+s.vanishingPoint.join(' / ')+' px ',()=>delete s.vanishingPoint);
 points().forEach((pt,i)=>row('基準点 '+(i+1)+(isPoint(pt)?'　'+pt.join(' / ')+' px ':'（既存記録）'),()=>s.groundControl.splice(i,1)));
}
function drawSurvey(ctx){
 if(!$('surveyPanel').open)return;
 const s=p.photoSurvey||{},w=ctx.canvas.width;
 ctx.save();ctx.strokeStyle='#ff8038';ctx.lineWidth=3;ctx.beginPath();
 if(s.horizonLine?.length===2&&s.horizonLine.every(isPoint)){
  const [a,b]=s.horizonLine,angle=Math.atan2(b[1]-a[1],b[0]-a[0]);
  const reach=Math.hypot(w,ctx.canvas.height),dx=reach*Math.cos(angle),dy=reach*Math.sin(angle);
  ctx.moveTo(a[0]-dx,a[1]-dy);ctx.lineTo(a[0]+dx,a[1]+dy);
 }else if(Number.isFinite(s.horizonY)){ctx.moveTo(0,s.horizonY);ctx.lineTo(w,s.horizonY)}
 for(const v of [pick==='horizonLine'?firstHorizonPoint:null,s.vanishingPoint,...points()].filter(isPoint)){
  ctx.moveTo(v[0]-10,v[1]);ctx.lineTo(v[0]+10,v[1]);ctx.moveTo(v[0],v[1]-10);ctx.lineTo(v[0],v[1]+10);
 }
 ctx.stroke();ctx.restore();
}
for(const input of surveyInputs)input.onchange=()=>{
 if(!input.reportValidity()){input.value=p.photoSurvey?.[input.dataset.survey]??'';return}
 remember();(p.photoSurvey||={})[input.dataset.survey]=input.type==='number'?(input.value===''?null:input.valueAsNumber):input.value;
};
for(const btn of document.querySelectorAll('[data-pick]'))btn.onclick=()=>{
 if(!background){status('先に写真を読み込んでください');return}
 if(showingResult()){status('位置合わせ図に切り替えてから指定してください');return}
 firstHorizonPoint=null;pick=btn.dataset.pick;updateSurveyMarks();alignment.scrollIntoView({block:'nearest'});
};
$('cancelSurveyPick').onclick=()=>{pick=null;updateSurveyMarks();if(background&&protectedLayer)compose().catch(e=>status(e.message))};
$('surveyPanel').ontoggle=()=>{if(!$('surveyPanel').open)pick=null;updateSurveyMarks();if(background&&protectedLayer)compose().catch(e=>status(e.message))};
$('modelOpacity').oninput=()=>{$('photoView').value='design';$('opacityValue').textContent=$('modelOpacity').value+'%';if(background)compose().catch(e=>status(e.message))};

let gesture=null;
function setPlacement(id,value){
 const control=$(id);
 control.value=Math.round(Math.max(+control.min,Math.min(+control.max,value)));
}
function updateAlignment(){
 delete p.photo.binding;
 mark();compose().catch(e=>status(e.message));
}
const pointers=new Map();
function pointerFrame(){
 const [a,b]=pointers.values();
 if(!b)return {...a,distance:0};
 return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,distance:Math.hypot(b.x-a.x,b.y-a.y)};
}
function startDrag(mode){
 gesture={...pointerFrame(),rect:alignment.getBoundingClientRect(),owner:p,photo:p.photo,
          mode,camera:getCamera(),...photoSettings()};
}
alignment.oncontextmenu=e=>{if(background)e.preventDefault()};
function redrawSurvey(){
  if(protectedLayer)compose().catch(err=>status(err.message));
  else{
   const ctx=alignment.getContext('2d');
   ctx.drawImage(background,0,0,alignment.width,alignment.height);drawSurvey(ctx);
  }
}
alignment.onpointerdown=e=>{
 if(showingResult()||!background||active!=='photo'||![0,2].includes(e.button))return;
 if(pick&&e.button===0){
  const rect=alignment.getBoundingClientRect(),point=[Math.round((e.clientX-rect.left)*alignment.width/rect.width),Math.round((e.clientY-rect.top)*alignment.height/rect.height)];
  if(pick==='horizonLine'){
   if(!firstHorizonPoint){firstHorizonPoint=point;updateSurveyMarks();redrawSurvey();status('1点目を指定しました。離れた位置に2点目を指定してください。');return}
   if(point.every((v,i)=>v===firstHorizonPoint[i])){status('1点目と異なる位置を指定してください。');return}
  }
  remember();const survey=p.photoSurvey||={};
  if(pick==='groundControl'){if(!Array.isArray(survey.groundControl))survey.groundControl=[];survey.groundControl.push(point)}
  else if(pick==='horizonLine'){survey.horizonLine=[firstHorizonPoint,point];delete survey.horizonY;firstHorizonPoint=null}
  else survey[pick]=point;
  pick=null;updateSurveyMarks();
  redrawSurvey();
  status('写真上の位置を記録しました。「版を保存」で保存できます。');return;
 }
 if(p.photo.lockedCamera||!protectedLayer||!getCamera())return;
 if(pointers.size&&(e.pointerType!=='touch'||gesture.mode==='mouseOrbit'||pointers.size>=2))return;
 pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
 startDrag(pointers.size===2?'touchOrbit':e.button===2||e.shiftKey?'mouseOrbit':'move');
 alignment.setPointerCapture(e.pointerId);e.preventDefault();
};
alignment.onpointermove=e=>{
 const g=gesture;
 if(!g||p.photo?.lockedCamera||!pointers.has(e.pointerId)||p!==g.owner||p.photo!==g.photo||active!=='photo')return;
 pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
 const frame=pointerFrame(),dx=(frame.x-g.x)/g.rect.width,dy=(frame.y-g.y)/g.rect.height;
 if(g.mode==='move'){
  setPlacement('cx',g.cx+100*dx);setPlacement('cy',g.cy+100*dy);
 }else{
  if(g.mode==='touchOrbit'&&g.distance>0)setPlacement('scale',g.scale*frame.distance/g.distance);
  const t=g.camera.target,[x,y,z]=g.camera.position.map((v,i)=>v-t[i]);
  const radius=Math.hypot(x,y,z),yaw=Math.atan2(x,z)-dx*2*Math.PI;
  const pitch=Math.max(-1.55,Math.min(1.55,Math.atan2(y,Math.hypot(x,z))+dy*Math.PI));
  const horizontal=radius*Math.cos(pitch);
  setCamera({target:t,position:[t[0]+horizontal*Math.sin(yaw),t[1]+radius*Math.sin(pitch),t[2]+horizontal*Math.cos(yaw)]});
  p.camera=getCamera();capturePhotoLayer();
 }
 updateAlignment();
};
alignment.onlostpointercapture=alignment.onpointercancel=alignment.onpointerup=e=>{
 if(!pointers.delete(e.pointerId))return;
 if(pointers.size&&gesture.owner===p&&gesture.photo===p.photo)startDrag('move');
 else{pointers.clear();gesture=null}
};
alignment.addEventListener('wheel',e=>{
 if(p.photo?.lockedCamera||showingResult()||!protectedLayer||!background||gesture)return;
 e.preventDefault();
 const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?alignment.clientHeight:1);
 setPlacement('scale',Number($('scale').value)*Math.exp(-delta*.002));updateAlignment();
},{passive:false});
handle('compose',async()=>{if(p.photo?.heightReviewRequired&&!await modal('新寸法の合成を確認',node('p','建物の寸法が変わっています。位置・縮尺・前景Maskを確認しましたか？旧AI画像は旧寸法のまま保存されます。'),'確認して合成'))return;$('photoView').value='design';protectedLayer=null;p.camera=getCamera()||p.camera;delete p.photo?.binding;await compose();if(p.photo)delete p.photo.heightReviewRequired;syncPhotoView();mark()});
for(const id of ['cx','cy','scale'])$(id).oninput=()=>{$('photoView').value='design';mark();compose().catch(e=>status(e.message))};
function registrationBinding(){
 const frame=protectedLayer.alignmentFrame;
 return JSON.stringify([r.resultId,p.photo.background,photoSettings(),p.camera,p.model,frame?.sourceWidth||protectedLayer.width,frame?.sourceHeight||protectedLayer.height]);
}
handle('recordCheck',async()=>{
 $('photoView').value='design';
 if(!background)throw Error('写真を読み込んでください');
 await page('scene');view3();if(p.photo.lockedCamera)setCamera(p.photo.lockedCamera);p.camera=getCamera();capturePhotoLayer();await page('photo');await compose();
 const current=p,stamp=serial,binding=registrationBinding(),div=node('div'),canvas=$('composition');
 const [w,h]=[canvas.width,canvas.height];
 div.append(node('p',w+' × '+h+' px ／ 立面モデルの世界座標は Y が上です。カメラの調整に使っていない点を独立検査点に指定してください。'));
 const role=field(div,'点の用途','check',[['check','独立検査点'],['control','位置合わせに使用した点']]);
 const inputs=['世界 X mm','世界 Y mm','世界 Z mm','画像 X px','画像 Y px'].map(label=>field(div,label,''));
 for(const input of inputs){input.type='number';input.step='any'}
 if(!await modal('写真の対応点を記録',div,'再投影誤差を計算'))return;
 if(p!==current||serial!==stamp||binding!==registrationBinding())throw Error('視点または写真が変わりました');
 if(inputs.some(input=>!input.value.trim()))throw Error('5つの座標を入力してください');
 const numbers=inputs.map(input=>Number(input.value));
 const result=checkpointResidual(projectWorldMM,numbers.slice(0,3),numbers.slice(3),w,h,protectedLayer,photoSettings());
 const existing=p.photo.registration?.binding===binding?p.photo.registration.points:[];
 if(existing.length>=64)throw Error('対応点は1視点64点までです');
 remember();p.photo.registration={binding,width:w,height:h,points:[...existing,{...result,role:role.value}]};
 showCheckpoints();status('この視点の対応点を記録しました。版を保存してください');
});
function showCheckpoints(){
 if(!p.intentPlanVersion||!background||!protectedLayer)return;
 const registration=p.photo?.registration,out=$('checkResidual');
 if(!registration){out.textContent='目視合わせ';return}
 if(registration.binding!==registrationBinding()){out.textContent='視点・画幅が変わりました。再校正してください。';return}
 const checks=registration.points.filter(q=>q.role==='check');
 const rms=checks.length?Math.sqrt(checks.reduce((total,q)=>total+q.errorPX**2,0)/checks.length):null;
 out.textContent='対応点 '+registration.points.length+' 点 ／ 独立検査点 '+checks.length+' 点'+(rms===null?' ／ 目視合わせ':' ／ RMS '+rms.toFixed(2)+' px');
}
handle('photoRights',async()=>{
 if(!p.photo?.background)throw Error('背景写真を読み込んでください');
 const div=node('div'),source=field(div,'権利者・利用根拠（許諾番号等）',p.photo.rights?.source||'');
 const consent=node('input');consent.type='checkbox';const label=node('label');
 label.append(consent,document.createTextNode('位置合わせ済みの合成図を承認済み端点に送信できる'));div.append(label);
 if(!await modal('写真と前景の使用許諾',div))return;
 if(!source.value.trim()||source.value.length>300)throw Error('利用根拠を300文字以内で記入してください');
 remember();p.photo.rights={source:source.value.trim(),external:consent.checked,background:p.photo.background,foreground:p.photo.foreground||null};
 status('許諾範囲を記録しました。版を保存してください');
});
handle('photoOut',async()=>{if(showingResult()){download('Marq-site-'+r.resultId+'.png',assetUrl(p.photo.final));return}const frame=await compose(node('canvas'));download('Marq-site-'+r.resultId+'.png',frame.toDataURL())});
for(const el of document.querySelectorAll('[data-scene],#sceneNote'))el.onchange=()=>{
 remember();p.renderBrief={presets:[...document.querySelectorAll('[data-scene]:checked')].map(box=>box.dataset.scene),note:$('sceneNote').value.trim()};
 status('撮影演出を変更しました。版を保存してからAI合成してください');
};
let receivedImage=null;
function syncRawButton(){
 const available=!!p.photo?.aiOriginal||!!receivedImage&&receivedImage.photo===p.photo;
 const btn=$('recoverRaw');
 btn.disabled=!available;
 btn.textContent=available?'受信したAI原画像を保存':'受信したAI原画像を保存（原画像なし）';
}
handle('recoverRaw',()=>{const url=receivedImage&&receivedImage.photo===p.photo?receivedImage.url:p.photo?.aiOriginal&&assetUrl(p.photo.aiOriginal);if(url)download('AI-original.png',url)});
handle('aiImage',()=>renderSiteImage());
onfile('reuseAI',async file=>{
 const url=file.name.toLowerCase().endsWith('.json')?JSON.parse(await file.text()).image:await fileData(file);
 if(typeof url!=='string'||!url.startsWith('data:image/png;base64,'))throw Error('同じ構図のPNGまたは保存したAI応答を選択してください');
 await renderSiteImage(url);
});
async function renderSiteImage(existingImage){
 requireHeightApplied();if(p.photo?.heightReviewRequired)throw Error('寸法変更後の位置とMaskを確認し「現在の視点で合成」を実行してから、新しい版を保存してください');
 if($('aiImage').disabled)return;
 if(!background)throw Error('計画地の空撮写真を指定してください');
 const owner=p,photo=p.photo,btn=$('aiImage');
 btn.disabled=true;
 $('imageProgress').hidden=!!existingImage;
 if(!existingImage)$('imageProgress').scrollIntoView({block:'nearest'});
 try{
  read();await ensureProject();
  if(!existingImage&&(!p.externalConsent||!head))throw Error('外部送信を許可して案件版を保存してください');
  const stamp=serial;
  const [width,height]=siteSize(background);
  let url=existingImage;
  if(!url){
   if(photo.foreground&&!foreground)throw Error('指定した前景画像の読み込みを待ってください');
   const frame=await compose(node('canvas'),true);
   const coverage=node('canvas');
   coverage.width=frame.width;coverage.height=frame.height;
   const ctx=coverage.getContext('2d');
   ctx.drawImage(protectedLayer,...placement(frame.width,frame.height,protectedLayer,photoSettings()));
   if(!ctx.getImageData(0,0,frame.width,frame.height).data.some((v,i)=>i%4===3&&v>0))
    throw Error('建物を写真内に配置してください');
   if(owner!==p||photo!==p.photo||stamp!==serial)throw Error('構図が変更されました');
   status('位置合わせ済みの合成図を1枚送信してAI合成中…');
   const response=await call('ai',{pid,n:opened,kind:'image',spec:p,payload:{composite:frame.toDataURL('image/png')}});
   url=response.image;
  }
  if(typeof url!=='string'||!url.startsWith('data:image/png;base64,'))throw Error('AI応答にPNG画像がありません');
  const rendered=await image(url);
  if(owner!==p||photo!==p.photo)throw Error('案件または写真が切り替わりました');
  receivedImage={photo,url};syncRawButton();
  const blob=await (await fetch(url)).blob();
  let expected=stamp;
  function checkPlacement(){
   if(expected!==serial||owner!==p||photo!==p.photo)throw Error('配置が変更されました。受信したAI原画像を保存できます');
  }
  async function savePNG(data,name){
   checkPlacement();
   const id=await uploadFile(new File([data],name,{type:'image/png'}));
   expected++;checkPlacement();return id;
  }
  const original=await savePNG(blob,'AI-original.png');
  let final=original;
  if(rendered.naturalWidth*height!==rendered.naturalHeight*width){
   const canvas=node('canvas');canvas.width=width;canvas.height=height;
   const scale=Math.min(width/rendered.naturalWidth,height/rendered.naturalHeight);
   const w=rendered.naturalWidth*scale,h=rendered.naturalHeight*scale;
   canvas.getContext('2d').drawImage(rendered,(width-w)/2,(height-h)/2,w,h);
   const framed=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
   if(!framed)throw Error('合成PNGを書き出せません。受信したAI原画像を保存できます');
   final=await savePNG(framed,'AI-site-frame.png');
  }
  photo.final=final;photo.aiOriginal=original;photo.view='result';
  delete photo.pixelCheck;delete photo.binding;delete photo.heightAIStale;
  syncPhotoView();
  await compose();alignment.scrollIntoView({block:'nearest'});status('AI合成が完了しました。PNG出力または版を保存してください')
 }finally{btn.disabled=false;$('imageProgress').hidden=true}
}
$('intentDiff').onchange=paint;
function syncIntentPanel(){
 $('jsonOut').textContent=(p.heightEdit||p.moduleEdits||p.intentPlanVersion&&(p.intentDraft||p.intentDesignV2||p.intentDesignV3||p.forkedIntentResult))?'保存版の参照ファイル（同じ環境用）':'案件ファイルを保存';
 $('intentPanel').hidden=p.intentPlanVersion!==1;
 $('photoChecks').hidden=p.intentPlanVersion!==1;
 $('pilotExportScope').hidden=p.intentPlanVersion!==1;
 $('clearIntent').hidden=!p.moduleEdits&&!p.intentDraft&&!p.intentDesignV2&&!p.intentDesignV3&&!p.forkedIntentResult;
 $('keepOfficial').checked=p.intentKeepOfficial===true;
 const heightsMatch=r&&p.faces.every(f=>r.faces.find(v=>v.face===f.id)?.height===(f.floors||p.floors).reduce((a,b)=>a+b,0)+(f.parapet||0));
 const ai=!!r?.intentFacts&&heightsMatch&&!!(p.intentDraft||p.intentDesignV2||p.intentDesignV3||p.forkedIntentResult);
 const suffix=heightInputsDiffer()?'寸法未適用':ai?'AI配色提案':p.moduleEdits?'モジュール調整':p.heightEdit?'寸法変更後の基準案・AI再提案前':'公式配列';
 for(const option of $('mode').options)option.textContent=(option.value==='H'?'横貼':option.value==='V'?'縦貼':'縦貼・波形')+'・'+suffix;
}
function showIntentFacts(facts){
 syncIntentPanel();
 if(r?.moduleEdit){$('density').hidden=true;$('planFacts').textContent=r.meaning+' ／ P.18標準図块：確認済み ／ 配置：'+(r.patternCheck?.status==='passed'?'確認済み':'元版の確認事項あり')+' ／ 視覚評価：変更後未評価';return}
 const current=facts?.faceId===p.faces[faceIndex]?.id, chart=$('density');
 chart.hidden=!current;
 $('planFacts').textContent=current
  ? r.meaning+' 分母 '+(facts.denominator==='visible'?'可視':'純面積')+' '+(facts.denominatorMM2/1e6).toFixed(2)+' m² ／ '+facts.source.join('・')+
    (facts.search==='budgetFeasible'?' ／ 計算予算内の検証済み候補':'')+' ／ 青線：目標、黒線：実面積'
  : (p.intentDraft||p.intentDesignV2||p.intentDesignV3?'保存版の対象面と計算結果を確認してください。':'この案件を保存後、設計意図から配色候補を作成できます。');
 if(current&&facts.visualStatus==='stale')$('planFacts').textContent+=' ／ 色・意図変更のため視覚評価は期限切れです。新条件で再提案してください。';
 if(!current)return;
 const ctx=chart.getContext('2d');ctx.clearRect(0,0,chart.width,chart.height);
 for(const [key,color] of [['target','#2866ba'],['actual','#202c37']]){
  ctx.strokeStyle=ctx.fillStyle=color;ctx.lineWidth=2;ctx.beginPath();
  facts.profile.forEach((v,i)=>{const x=5+v.u*(chart.width-10),y=chart.height-5-v[key]*(chart.height-10);
   if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);
   ctx.fillRect(x-2,y-2,4,4);
  });ctx.stroke();
 }
}
function releaseIntent(){
 delete p.moduleEdits;
 delete p.intentDraft;delete p.intentDesignV2;delete p.intentDesignV3;delete p.forkedIntentResult;
 $('clearIntent').hidden=true;
}
$('intentPilot').onchange=async()=>{
 try{
  remember();
  if($('intentPilot').checked){p.intentPlanVersion=1;await ensureProject()}
  else{releaseIntent();delete p.intentPlanVersion}
  fields();await calc();
 }catch(e){status(e.message)}
};
handle('clearIntent',async()=>{remember();releaseIntent();fields();await calc()});
handle('channelSettings',async()=>{
 await ensureProject();const owner=p,channels=await call('pilot-channels',{pid});
 const div=node('div'),entries=[];
 for(const [kind,ch] of Object.entries(channels)){
  const label=node('label'),box=node('input');box.type='checkbox';box.checked=p.channelGrants?.[kind]===ch.id;
  label.append(box,document.createTextNode([kind==='text'?'意図の範囲':kind==='intent'?'立面の多模態提案':'写真編集',ch.account,ch.model].join(' ／ ')));
  div.append(label);entries.push([kind,ch.id,box]);
 }
 if(!entries.length)div.append(node('p','利用可能な接続先がありません。サーバーのAPIキー、モデル名、接続設定を確認してください。'));
 if(!await modal('案件で許可する接続先',div)||p!==owner)return;
 remember();p.channelGrants=Object.fromEntries(entries.filter(row=>row[2].checked).map(([kind,id])=>[kind,id]));
 status('接続先を記録しました。外部送信の許可とともに版を保存してください');
});
$('limitEnabled').onchange=()=>{remember();$('limit').disabled=!$('limitEnabled').checked;if($('limitEnabled').checked&&$('limit').value===''){status('この面の上限を0〜100%で入力してください。0は強調色なしです。');return}read();status('案件の追加条件を変更しました。版を保存してください。')};
let intentBusy=false;
const keepOfficial=node('input');keepOfficial.type='checkbox';keepOfficial.id='keepOfficial';
const keepOfficialLabel=node('label');keepOfficialLabel.className='check';keepOfficialLabel.append(keepOfficial,document.createTextNode('公式配列を固定して検討する'));
$('intentApply').before(keepOfficialLabel);
keepOfficial.onchange=()=>{const checked=keepOfficial.checked;remember();p.intentKeepOfficial=checked;keepOfficial.checked=checked;status('候補の固定条件を変更しました。版を保存してください。')};
function intentModal(title,content,yes){
 const answer=modal(title,content,yes);document.querySelector('dialog').scrollTop=0;return answer;
}
async function planIntent(via){
 if(intentBusy)return;
 await page('elevation');
 if(!p.intentPlanVersion){
  const help=node('p','意図計画を有効にすると、保存版を基準に候補を比較できます。有効化後、設計意図と送信許可を確認して版を保存してください。');
  if(await intentModal('意図計画を開始',help,'意図計画を有効にする')){
   remember();p.intentPlanVersion=1;await ensureProject();fields();await calc();status('意図計画を有効にしました。設計意図と接続設定を確認し、版を保存してください。');
  }return;
 }
 if(!pid||!opened||dirty)throw Error('先に現在の設計条件・設計意図・送信許可を版として保存してください');
 if(via==='text'&&!p.intent?.trim())throw Error('設計意図を入力して版を保存してください');
 const owner=p,project=pid,revision=opened,stamp=serial,face=p.faces[faceIndex].id,base=r;
 const current=()=>p===owner&&pid===project&&opened===revision&&serial===stamp&&p.faces[faceIndex].id===face;
 const triggers=['intentApply','intentLegacy','aiText','planIntent'].map($);
 intentBusy=true;triggers.forEach(b=>b.disabled=true);
 const progress=$('intentProgress');progress.hidden=false;
 progress.textContent=via==='text'?'AIが設計意図と立面条件を読み取り、候補の配色と面積を検証しています…':'ローカルの定型案を計算しています（AI未使用）…';
 progress.scrollIntoView({block:'nearest'});
 let panel;
 try{
  let response,keep=p.intentKeepOfficial===true,release=false;
  while(current()){
   progress.hidden=false;
   response=await call('intent-candidates',{pid:project,n:revision,faceId:face,goal:$('intentGoal').value,via,designVersion:2,keepOfficial:keep,releaseWaveSequence:release});
   if(!current())return;
   progress.hidden=true;
   if(!response.canExplore&&!response.canReleaseWave)break;
   const notice=node('div');notice.append(...response.failures.map(t=>node('p',t)),node('p','現在版は保持されます。比較案を採用するまで固定条件は変わりません。'));
   if(!await intentModal('配色の固定条件',notice,response.canExplore?'貼り方向を保ったAI配色案を比較する':'領域波形の固定を外した比較案を作成'))return;
   if(response.canExplore)keep=false;else release=true;
  }
  if(!current())return;
  progress.hidden=true;
  if(response.needsEntrance){
   const content=node('div');content.append(node('p',response.interpretation),...response.questions.map(q=>node('p',q)));
   if(await intentModal('入口の位置を指定してください',content,'立面で入口を指定')&&current()){
    $('brush').value='entrance';clearRange();$('plan').scrollIntoView({block:'center'});
    status('立面上で入口の範囲をドラッグして登録してください。登録後に版を保存し、もう一度候補を作成してください。');
   }return;
  }
  panel=candidateDialog({response,base,face,colors:projectColors(p),logo:asset=>elevationLogo(asset)?.artwork,
   isCurrent:current,confirm:$('confirm'),solve:draft=>{const spec={...owner,intentDesignV2:draft};delete spec.intentDraft;delete spec.intentDesignV3;delete spec.forkedIntentResult;return call('solve',{pid:project,spec})}});
  const accepted=await intentModal('立面の意図計画',panel.element,'この配色案を適用');
  const chosen=panel.selected();panel.close();panel=null;
  if(!current())throw Error('対象版または立面が変更されました。候補を再作成してください。');
  if(!accepted||!chosen)return;
  remember();p={...p,intentDesignV2:chosen.draft,intentKeepOfficial:chosen.draft.keepOfficial,aiNarrative:chosen.rationale};delete p.moduleEdits;delete p.intentDraft;delete p.intentDesignV3;delete p.forkedIntentResult;r=chosen.result;
  need3=true;protectedLayer=null;fields();paint();metrics();
  status('選択した意図案を適用しました。3Dで確認し、版を保存してください。「戻す」で採用前へ戻せます。');
 }catch(error){
  status((via==='text'?'AI候補を作成できませんでした。':'候補を作成できませんでした。')+error.message+' 現在案は保持されています。');
 }finally{
  panel?.close();intentBusy=false;triggers.forEach(b=>b.disabled=false);progress.hidden=true;
 }
}
handle('planIntent',()=>planIntent('local'));
handle('intentApply',()=>planPatterns());
handle('intentLegacy',()=>planIntent('text'));
handle('aiText',()=>planIntent('text'));
handle('jsonOut',()=>{
 read();let document=p;
 if((p.heightEdit||p.moduleEdits||p.intentPlanVersion&&(p.intentDraft||p.intentDesignV2||p.intentDesignV3||p.forkedIntentResult))){
  if(!pid||!opened||dirty)throw Error('意図案を版として保存してから参照を書き出してください');
  document={schema:'made-revision-reference-v1',project:pid,revision:opened,resultId:r.resultId,name:p.name};
 }
 download('Marq-project.json',new Blob([JSON.stringify(document,null,2)],{type:'application/json'}))
});
handle('edit',()=>editProperties('案件条件・立面・構件（mm）',p,async next=>{await call('solve',{spec:next,pid});remember();p=next;faceIndex=0;fields();await calc()}));
handle('spaces',async()=>{const menu=node('div'),items=['アプローチ・歩車分離','外構・植栽の視認性','エントランスホール','エレベーターホール','共用廊下','事務室','休憩室・カフェテリア','トイレ'];const boxes=[];for(const s of items){const l=node('label',s+' '),v=node('input');v.value=p.spaces?.[s]||'';v.placeholder='素材・照明・サイン・確認者';l.append(v);menu.append(l);boxes.push([s,v])}if(await modal('Marq Aura / Inspire　空間別仕様',menu)){remember();p.spaces=Object.fromEntries(boxes.map(([s,v])=>[s,v.value]))}});
const tourButton=button('外構・共用空間の3D検討',async()=>{
 const sel=node('select');selectOptions(sel,['アプローチ','エントランスホール','エレベーターホール','共用廊下','事務室','休憩室・カフェテリア','トイレ'].map(v=>[v,v]));
 if(!await modal('検討する空間',sel))return;
 const title=sel.value,item=p.spaceScenes?.[title]||{category:title==='アプローチ'?'approach':'interior',dimensions:[12000,3500,8000],wall:'#dedbd4',floor:'#999895',accent:'#2452b2',lighting:'昼白色',sign:'入口サイン',review:{CONTINUITY:'',DURABILITY:'',COST_CONSCIOUS:'',USER_CENTRIC:'',FLEXIBILITY:''}};
 await editProperties(title+' · 仕上・寸法・照明・サイン・照査',item,async v=>{if(!Array.isArray(v.dimensions)||v.dimensions.length!==3||!v.dimensions.every(x=>x>0&&x<1e6))throw Error('寸法は正のmm値');remember();(p.spaceScenes||={})[title]=v;await page('scene');spaceView(v);status(title+' · 基本仕上モデル')})
});
$('spaces').after(tourButton);$('snap').parentElement.append(button('外観へ戻る',()=>spaceView(null)));
function legacy(d){
 if(d.schema==='made-project-3')return d;
 const q=example();q.name='既存案からの検討';
 if(d.schema==='marq-pattern-v1'){if(!Array.isArray(d.cells)||!d.params||d.cells.length!==d.params.cols*d.params.rows||d.cells.length>200000)throw Error('自由図案の形式が不正です');q.visualReference=d;q.importReview='自由図案は検討参考。ルールとの対応は未確認です';return q}
 return call('migrate',{document:d,pid});
}
onfile('jsonIn',async f=>{
 const doc=JSON.parse(await f.text());
 if(doc.schema==='made-revision-reference-v1'){
  const project=encodeURIComponent(doc.project),n=Number(doc.revision);
  if(!Number.isSafeInteger(n)||n<1)throw Error('保存版の番号が不正です');
  const source=await call('revision?pid='+project+'&n='+n);
  if(source.result.resultId!==doc.resultId)throw Error('参照先の意図案と結果IDが一致しません');
  const branch=await call('fork',{pid:doc.project,n,name:source.spec.name+' 複製'});
  resetModel();modelLoaded=null;pid=branch.id;await history();await openRev(1);return;
 }
 const q=await legacy(doc);const importedPid=record?.permission?(await call('workspace-building',{wid:record.workspace.id,name:q.name})).id:null;await call('solve',{spec:q,pid:importedPid});resetModel();modelLoaded=null;p=q;pid=importedPid;opened=head=faceIndex=0;undo=[];redo=[];refImg=background=plate=protectedLayer=null;fields();mark();await calc();status('新しい草案として読込。'+(q.importReview||'素材は再関連付けが必要です。'))});
async function history(){
 if(!pid){$('history').textContent='版を保存すると比較・出力できます。';$('jobs').replaceChildren();return}
 const owner=pid,latest=await call('project?pid='+owner);if(owner!==pid)return;record=latest;const list=node('select');list.id='revSelect';selectOptions(list,record.revisions.map(v=>[v.n,'r'+v.n+' · '+v.state+' · '+v.author]));if(opened)list.value=opened;
 $('history').replaceChildren(list,button('この版を開く',()=>openRev(+list.value)));
 $('audit').textContent=record.audit.map(a=>a.ts+'  '+a.actor+'  '+a.action).join('\n');
 $('jobs').replaceChildren(...record.jobs.map(j=>{const el=node('div',j.kind.toUpperCase()+' · r'+j.n+' · '+j.status+'  ');if(['ready','accepted','proof','changes','delivered','verified'].includes(j.status)){const a=node('a','ダウンロード');a.href=prefix+'download?pid='+pid+'&id='+j.id;el.append(a)}
 const actions={queued:['cancelled'],running:['cancelled'],failed:['queued'],cancelled:['queued'],ready:['accepted'],accepted:['proof'],proof:['changes','delivered'],changes:['proof'],delivered:['verified']}[j.status]||[];
 for(const state of actions){if(j.kind!=='cg'&&!['queued','cancelled'].includes(state))continue;el.append(button(state,async()=>{let asset;if(state==='delivered'){const f=node('input');f.type='file';if(!await modal('納品画像を添付',f)||!f.files[0])return;asset=await uploadFile(f.files[0])}await call('jobStatus',{pid,id:j.id,state,asset});await history()}))}
 if(j.kind==='cg'&&j.msg&&['delivered','verified'].includes(j.status)){const a=node('a','納品画像を保存');a.href=assetUrl(j.msg);a.download='Marq-r'+j.n+'-CG.png';el.append(a)}
 else if(j.msg&&j.status!=='running')el.append(node('span',j.msg));return el}));
}
async function openRev(n){
 const owner=pid,rr=await call('revision?pid='+owner+'&n='+n);if(owner!==pid)return;p=rr.spec;r=rr.result;fitRevision=p.heightEdit?.version===2&&!p.camera?r.resultId:null;opened=n;head=record?.project?.head??n;faceIndex=0;dirty=false;need3=true;undo=[];redo=[];fields();await restoreReference();paint();metrics();$('version').textContent='r'+n+' · '+rr.state;applyWorkspacePermissions();
 protectedLayer=plate=background=null;occlusion=p.photo?.occlusion?{id:p.photo.occlusion,layer:await image(assetUrl(p.photo.occlusion))}:null;if(p.photo?.edited)plate=await image(assetUrl(p.photo.edited));foreground=p.photo?.foreground?await image(assetUrl(p.photo.foreground)):null;if(p.photo?.background){background=await image(assetUrl(p.photo.background));for(const id of ['cx','cy','scale'])$(id).value=p.photo[id]??$(id).value}
 if(modelLoaded&&modelLoaded!==p.model?.key){resetModel();modelLoaded=null}
 if(p.model?.key){const k=p.model.key,src=k==='sample'?'building01_facade_clean.glb':assetUrl(k);await showModel(await (await fetch(src)).arrayBuffer(),p.model.name,k)}
 if(active==='scene')view3();status('保存版を読み込みました');await history()
}
handle('save',async()=>{if(pendingPlacement)await pendingPlacement;read();if(p.photo?.final)p.photo.view=$('photoView').value;if(fitRevision!==r.resultId)p.camera=getCamera()||p.camera||null;await ensureProject();const s=await call('save',{pid,expectedRevision:head,spec:p});opened=head=s.n;dirty=false;await calc({preservePhotoLayer:active==='photo'});$('version').textContent='r'+opened+' · draft';await history();status('r'+opened+' を保存しました')});
handle('projectList',async()=>{const list=await call('projects'),el=node('select');selectOptions(el,[['','＋ 新規案件'],...list.map(v=>[v.id,v.name+' · r'+v.head])]);if(await modal('案件を開く',el)){if(!el.value)return actualProject();if(record?.permission){location.href='index.html?pid='+encodeURIComponent(el.value);return}resetModel();modelLoaded=null;pid=el.value||null;faceIndex=opened=head=0;
 if(pid){await history();head=record.project.head;if(head){await openRev(head);return}}p=example();undo=[];redo=[];refImg=plate=protectedLayer=background=null;fields();mark();await calc();await history()}});
function chosen(){const n=Number($('revSelect')?.value||opened);if(!pid||!n)throw Error('先に版を保存してください');return n}
handle('submit',async()=>{await call('review',{pid,n:chosen(),state:'review'});await history();status('照査に回しました')});
handle('approve',async()=>{
 const owner=pid,n=chosen(),rr=await call('revision?pid='+owner+'&n='+n),spec=rr.spec,result=rr.result;
 const div=node('div');div.append(node('p',spec.name+' ／ '+(spec.drawingSource||'図番未記入')+' ／ r'+n+' ／ '+rr.state),node('p','結果 '+result.resultId+' ／ '+spec.rules));
 const table=node('table');table.className='master-table';
 for(const [i,row] of [['立面','原板数','純面積 m²','アクセント %'],...result.faces.map(f=>[f.face,f.panels,(Object.values(f.finishes).reduce((a,b)=>a+b,0)/1e6).toFixed(2),f.ratio.toFixed(2)])].entries()){
  const tr=table.insertRow();for(const item of row)tr.append(node(i?'td':'th',item))
 }
 div.append(table,node('p','ルール／カタログ／景観の承認版：'+['rules','catalog','landscape'].map(k=>spec.policyRefs?.[k]||'未適用').join(' ／ ')));
 if(result.issues.length)div.append(node('p',result.issues.join(' ／ ')));
 const evidence=field(div,'照合した図面、例外と判断根拠（前後の空白を除いて4文字以上）','');
 evidence.placeholder='照合した立面・寸法と、その判断を記入';
 const confirm=$('confirm');
 function checkEvidence(){confirm.disabled=Array.from(evidence.value.trim()).length<4}
 evidence.addEventListener('input',checkEvidence);checkEvidence();
 try{
  if(!await modal('保存版 r'+n+' の設計照査',div,'承認を記録'))return;
 }finally{confirm.disabled=false}
 if(owner!==pid)throw Error('案件が切り替わりました');
 await call('review',{pid:owner,n,state:'approved',evidence:evidence.value.trim()});await history();status('r'+n+' の承認を記録しました')
});
handle('compare',async()=>{if(!record?.permission||record.permission.caps.includes('edit'))await calc();const rr=await call('revision?pid='+pid+'&n='+chosen()),old=new Map(rr.result.pieces.map(a=>[a.id,a])),curr=new Map(r.pieces.map(a=>[a.id,a]));let add=0,del=0,change=0;
 for(const [k,v] of curr){if(!old.has(k))add++;else if(JSON.stringify(v)!==JSON.stringify(old.get(k)))change++}for(const k of old.keys())if(!curr.has(k))del++;
 $('diff').textContent='追加 '+add+' / 削除 '+del+' / 変更 '+change+' 図形片\n'+r.faces.map(f=>f.face+'　'+(rr.result.faces.find(v=>v.face===f.face)?.ratio||0).toFixed(2)+'% → '+f.ratio.toFixed(2)+'%').join('\n')});
document.querySelectorAll('[data-export]').forEach(b=>b.onclick=async()=>{try{const n=chosen(),kind=b.dataset.export;let args={};
 if(dirty && !await modal('保存版 r'+n+' を出力',node('p','画面に未保存の変更があります。編集内容はこの出力には入りません。最新案を出す場合は閉じて版を保存してください。'),'r'+n+' で続行'))return;
 if(kind==='cg'){const t=node('input'),d=node('input'),msg=node('textarea'),div=node('div');t.placeholder='制作チーム';d.type='date';msg.placeholder='用途・色空間・撮影条件・納品仕様';div.append(t,d,msg);const rev=await call('revision?pid='+pid+'&n='+n);const allowed=[];for(const id of rev.spec.assets||[]){const l=node('label'),check=node('input');check.type='checkbox';l.append(check,document.createTextNode(record.files.find(f=>f.id===id)?.name||id));div.append(l);allowed.push([id,check])}const consent=node('label',' 宛先・選択素材の利用条件を確認しました'),ack=node('input');ack.type='checkbox';consent.prepend(ack);div.append(consent);if(!await modal('r'+n+' の8K制作を依頼',div,'発注'))return;if(!ack.checked)throw Error('委託条件を確認してください');args={team:t.value,due:d.value,brief:msg.value,assets:allowed.filter(a=>a[1].checked).map(a=>a[0]),rightsConfirmed:true}}
 if(p.intentPlanVersion&&$('exportScope').value==='approved')args.approvedOnly=true;
 const job=await call('job',{pid,n,kind,args});status('受付 '+job.id+' · r'+n);
 for(let i=0;i<40;i++){await new Promise(ok=>setTimeout(ok,300));await history();const j=record.jobs.find(x=>x.id===job.id);if(j&&!['queued','running'].includes(j.status))break}
 }catch(e){status(e.message)}});
handle('refresh',history);handle('member',()=>editText('登録済みユーザー名','',async name=>{await call('member',{pid,name});await history()}));
async function init(){
 const me=await call('me');if(!me.user&&me.emailLogin){location.href='workspaces.html';return}if(!me.user){const div=node('div'),u=node('input'),pw=node('input');pw.type='password';u.placeholder='ユーザー名';pw.placeholder='パスワード';div.append(u,pw);if(!await modal('ログイン',div))throw Error('再読み込みでログインできます');await call('login',{name:u.value,password:pw.value});return init()}
 user=me.user;if(me.team){document.querySelector('header div').append(button('ログアウト',async()=>{await call('logout',{});location.reload()}))}
 const requested=new URLSearchParams(location.search).get('pid');
 if(requested){pid=requested;await history();if(record.project.head){await openRev(record.project.head)}else{p.name=record.project.name;fields();if(!record.permission||record.permission.caps.includes('edit'))await calc();else status('保存版がありません。設計担当者が版を保存すると表示できます。')}applyWorkspacePermissions();return}
 if(me.emailLogin){location.href='workspaces.html';return}
 fields();await calc();
}
function applyWorkspacePermissions(){
 const permissions=record?.permission;if(!permissions)return;
 const caps=permissions.caps||[],edit=caps.includes('edit');
 if(!edit){
  document.querySelectorAll('aside input,aside select,aside button,#elevation input,#elevation select,#elevation button,#photo input,#photo button,#photo select').forEach(e=>e.disabled=true);
  $('patternHistory').disabled=false;$('face').disabled=false;$('plan').style.pointerEvents='none';$('editRange').style.pointerEvents='none';$('save').disabled=true;
 }
 for(const id of ['aiImage','aiText','intentApply'])if($(id)&&!caps.includes('ai'))$(id).disabled=true;
 document.querySelectorAll('[data-export]').forEach(e=>e.disabled=!caps.includes('export'));
 for(const id of ['png','snap','photoOut','recoverRaw','jsonOut'])if($(id)&&!caps.includes('export'))$(id).disabled=true;
 $('approve').disabled=!caps.includes('review');$('submit').disabled=!edit;$('member').hidden=true;
}

init().catch(e=>status(e.message));
const managePolicy=button('基準・カタログ版の管理',async()=>{
 const rows=await call('policies'),div=node('div');
 const sel=node('select');selectOptions(sel,rows.map(x=>[x.id,x.type+' · '+JSON.parse(x.contents).version+' · '+(x.reviewer?'承認済':'照査待ち')]));
 const action=node('select');selectOptions(action,[['attach','承認版を案件へ適用'],['publish','照査して公開'],['rules','ルール案を登録'],['catalog','カタログ案を登録'],['landscape','景観条件案を登録']]);
 div.append(sel,action);if(!await modal('基準・カタログ管理',div))return;
 const selected=rows.find(x=>x.id===sel.value);
 if(action.value==='attach'){if(!selected?.reviewer)throw Error('承認済みの版を選択してください');remember();const item=JSON.parse(selected.contents);(p.policyRefs||={})[selected.type]=selected.id;
 if(selected.type==='rules')p.rules=item.bitsVersion;
 if(selected.type==='catalog'){p.catalog=item.products||{};p.prices=item.prices||{};p.approvedSamples=item.approvedSamples||{};p.priceSource=item.source;p.fabrication=item.fabrication||{}}
 if(selected.type==='landscape'){p.limit=item.limit??null;p.landscape=item;for(const f of p.faces){f.limit=item.limit??null;f.denominator=item.denominator||'net'}}
 fields();await calc();return}
 if(action.value==='publish'){if(!selected)throw Error('版を選択してください');const preview=node('div'),values=JSON.parse(selected.contents);preview.append(node('p',values.version+' ／ '+values.source+' ／ 起案者 '+selected.author),propertyForm(values,true).element);if(selected.type==='rules')patternComparison(preview,await call('patterns'));if(!await modal('公開する基準の内容を確認',preview,'根拠を記入'))return;await editText('照査・承認根拠','',async evidence=>{await call('policy',{id:selected.id,action:'publish',evidence});status('公開しました')});return}
 const master=await call('patterns'),contents=await masterForm(action.value,p,master,master.catalog,modal);
 if(contents){await call('policy',{type:action.value,contents});status('照査待ちとして登録しました')}

});
$('edit').parentElement.append(managePolicy);
const geometryButton=button('立面・連続面を設定',async()=>{
 const div=node('div'),form={};const f=p.faces[faceIndex];
 for(const [key,title,initial] of [['id','面名',f.id],['group','展開グループ',f.group||f.id],['origin','基準点 X,Y,Z mm',(f.origin||[0,0,0]).join(',')],['azimuth','平面方位 °',f.azimuth||0],['evidence','雁行投影の判断根拠',f.projectionEvidence||'']]){const l=node('label',title),i=node('input');i.value=initial;l.append(i);div.append(l);form[key]=i}
 const action=node('select');selectOptions(action,[['edit','この面を更新'],['add','新しい面を追加'],['remove','この面を削除']]);div.append(action);
 if(!await modal('立面形状・展開順（リスト順）',div))return;
 const next=clone(p);if(action.value==='remove'){if(next.faces.length===1)throw Error('最後の面は削除できません');next.faces.splice(faceIndex,1)}
 else{const q={...clone(f),id:form.id.value,group:form.group.value,origin:form.origin.value.split(',').map(Number),azimuth:+form.azimuth.value,projectionEvidence:form.evidence.value};if(action.value==='add'){q.features=[];for(const k of ['mesh','surfaceTriangles','reference','outline'])delete q[k];next.faces.push(q)}else next.faces[faceIndex]=q}
 await call('solve',{spec:next,pid});remember();p=next;faceIndex=Math.min(faceIndex,p.faces.length-1);fields();await calc()
});$('face').parentElement.append(geometryButton);
const costsButton=button('単価・加工・予算条件',async()=>{
 const div=node('div'),budget=field(div,'案件予算（円、未設定は空欄）',p.budget??''),source=field(div,'見積書の番号・版',p.priceSource||'');
 const rows=[];
 for(const col of Object.keys(colors)){
  const d=node('details');d.append(node('summary',col));div.append(d);
  const price=field(d,'単価（円/m²、未入力は未確定）',p.prices?.[col]??'');
  const spec=p.fabrication?.[col]||{},confirmed=field(d,'加工条件',spec.confirmed?'yes':'no',[['no','要深化'],['yes','確認済']]);
  const values={};for(const [key,title] of [['maxLength','最大素材長 mm'],['fold','片端の折返し mm'],['kerf','切断代 mm'],['wastePct','予備率 %'],['pack','梱包単位 枚']])values[key]=field(d,title,spec[key]??'');
  rows.push({col,price,confirmed,values});
 }
 if(!await modal('予算・材料見積と加工条件',div))return;
 function number(input,label){if(!input.value.trim())return null;const v=Number(input.value);if(!Number.isFinite(v)||v<0)throw Error(label+' を確認してください');return v}
 const next=clone(p);next.budget=number(budget,'予算');next.priceSource=source.value.trim();next.prices={...p.prices};next.fabrication={...p.fabrication};
 for(const row of rows){const {col,price,confirmed,values}=row;const unit=number(price,col);if(unit===null)delete next.prices[col];else next.prices[col]=unit;
  const spec={};for(const [k,i] of Object.entries(values)){const v=number(i,col);if(v!==null)spec[k]=v}
  if(confirmed.value==='yes'&&(Object.keys(spec).length!==5||!Number.isInteger(spec.pack)||spec.pack<1||spec.maxLength<=2*spec.fold+spec.kerf))throw Error(col+' の加工確認には有効な5項目が必要です');
  if(Object.keys(spec).length)next.fabrication[col]={...spec,confirmed:confirmed.value==='yes'};else delete next.fabrication[col];
 }
 await call('solve',{spec:next,pid});remember();p=next;fields();await calc()
});$('limit').parentElement.append(costsButton);
const passButton=button('CG用の視点・深度・色領域を記録',async()=>{
 await page('scene');view3();const list={};
 for(const [key,url] of [['rgba',capture(true)],['depth',capturePass('depth')],['finish',capturePass('finish')]]){
 const blob=await (await fetch(url)).blob();list[key]=await uploadFile(new File([blob],key+'.png',{type:'image/png'}))}
 if(background&&protectedLayer){const frame=await compose(node('canvas'));const blob=await new Promise(ok=>frame.toBlob(ok));list.composite=await uploadFile(new File([blob],'composition.png',{type:'image/png'}))}
 p.camera=getCamera();p.passes={...list,camera:p.camera,resultId:r.resultId};mark();status('CG素材を登録しました。「版を保存」で案件版に固定します。')
});$('snap').parentElement.append(passButton);
$('bind').after(button('実モデルの面・開口を取り込む',async()=>{await page('scene');const f=p.faces[faceIndex],s=r.faces.find(s=>s.face===f.id);bindSurface(f,s.height,async(tris,name)=>{try{remember();f.surfaceTriangles=tris;f.mesh=name;await calc();status(name+' / '+tris.length+' 三角形を展開図へ反映しました')}catch(e){status(e.message)}},status)}));
const conceptHeadings={site:'立地と視点',client:'顧客要望と設計寓意',facade:'外装・色彩計画',landscape:'景観への配慮',review:'稟議・協議の確認事項'};
function currentConcept(){
 const book=p.designConcept;
 return book&&(!book.appearanceKey||book.appearanceKey===JSON.stringify(projectColors(p)))&&book.name===p.name&&book.intent===(p.intent||'')&&book.resultId===r.resultId&&
  Object.keys(conceptHeadings).every(key=>typeof book.sections?.[key]==='string')?book:null;
}
function conceptText(book){
 const el=node('section');el.append(node('h2','意匠概念書（協議案）'),node('p','根拠版 r'+book.revision+' ／ '+book.resultId));
 for(const [key,title] of Object.entries(conceptHeadings))el.append(node('h3',title),node('p',book.sections[key]));
 return el;
}
handle('conceptAI',async()=>{
 read();let book=currentConcept();
 if(dirty)throw Error('現在の設計条件を版に保存してから概念書を確認してください');
 if(!book){
  if(!p.externalConsent||!opened||head!==opened)throw Error('設計意図と外部送信の許可を最新版に保存してください');
  const owner=p,stamp=serial;
  book=await withAIStatus('conceptAI','conceptProgress','AIが保存版の設計意図と立面集計から意匠概念書を執筆しています…',
   ()=>call('design-concept',{pid,n:opened}));
  if(!book||owner!==p||stamp!==serial)return;
  if(await modal('意匠概念書の確認',conceptText(book),'案件に反映')){
   remember();p.designConcept=book;status('意匠概念書を反映しました。版を保存し、提案シートからPDFを出力できます');
  }
 }else await modal('保存済み意匠概念書',conceptText(book),'閉じる');
});
const summaryButton=button('提案シートを印刷 / PDF保存',async()=>{
 const win=window.open('','_blank');if(!win)throw Error('ポップアップを許可してください');
 try{if(!await calc()){win.close();return}}catch(e){win.close();throw e}
 const doc=win.document,h=doc.createElement('h1');h.textContent=p.name;doc.body.append(h);doc.documentElement.lang='ja';
 const style=doc.createElement('style');style.textContent='body{font:16px/1.7 sans-serif;color:#173044;margin:32px}img{width:100%}section{break-inside:avoid}h1{border-bottom:3px solid #244cd0}';doc.head.append(style);
 function para(el,t){const v=doc.createElement(el);v.textContent=t;return v}
 doc.body.append(para('p',(dirty?'検討用':$('version').textContent)+' · '+r.resultId),para('p',currentConcept()?r.meaning:p.aiNarrative||r.meaning));
 const book=currentConcept();if(book)doc.body.append(conceptText(book));
 const prev=faceIndex;for(const [i,f] of p.faces.entries()){faceIndex=i;paint();const section=doc.createElement('section'),im=doc.createElement('img');im.src=$('plan').toDataURL();section.append(para('h2',f.id+'立面'),im);const v=r.faces.find(v=>v.face===f.id);section.append(para('p','原板 '+v.panels+'　アクセント '+v.ratio.toFixed(2)+'%'));doc.body.append(section)}
 faceIndex=prev;paint();await Promise.all([...doc.images].map(i=>i.decode().catch(()=>{})));win.focus();win.print();
});
$('refresh').after(summaryButton);
$('compare').after(button('同じ方向の立面を並べて比較',async()=>{
 const rr=await call('revision?pid='+pid+'&n='+chosen());await calc();const cur=r,current=p,i=faceIndex,id=p.faces[i].id;
 const div=node('div');function stamp(text){const im=node('img');im.style.width='100%';im.src=$('plan').toDataURL();div.append(node('p',text),im)}
 try{const ix=rr.spec.faces.findIndex(f=>f.id===id);if(ix<0)throw Error('旧版にこの立面はありません');r=rr.result;p=rr.spec;faceIndex=ix;paint();stamp('r'+chosen()+' / '+id)}finally{r=cur;p=current;faceIndex=i;paint()}stamp('編集中 / '+id);await modal('立面比較',div,'確認')
}));
$('spaces').after(button('実案件の工数・費用を比較',async()=>{
 const {evaluate,annualReturn}=await import('./benchmark.js');
 if(p.intentPlanVersion){
  const div=node('div'),items=[
   ['manualHours','手作業の実働時間 h'],['systemHours','システム利用時の実働時間 h'],['hourlyRate','社内時間単価 円/h'],
   ['manualVendor','手作業時の外注費 円/件'],['systemVendor','利用時の外注費 円/件'],['running','モデル等の従量費 円/件'],
   ['investment','初期投資 円'],['projects','年間適用件数'],['fixed','年間固定運用費 円']];
  const source=field(div,'比較した案件・同じ作業の記録',p.evaluation?.source||'');
  const inputs=items.map(([key,title])=>{const input=field(div,title,p.evaluation?.[key]??'');input.type='number';input.step='any';input.min=0;return [key,input]});
  if(!await modal('実測値による年間効果',div,'試算を保存'))return;
  if(!source.value.trim()||inputs.some(([,i])=>!i.value.trim()||!i.checkValidity()))throw Error('実測値と比較元を入力してください');
  const values=Object.fromEntries(inputs.map(([key,i])=>[key,Number(i.value)]));
  if(!Number.isSafeInteger(values.projects))throw Error('年間件数は整数で入力してください');
  const result=annualReturn(values,values.projects,values.fixed);remember();p.evaluation={...values,...result,source:source.value.trim()};
  status('年間純効果 '+result.annualNet.toLocaleString()+' 円 ／ 回収年数 '+(result.years===null?'算出不可':result.years.toFixed(2)+' 年'));return;
 }
 const values=p.measurement||{manualHours:0,systemHours:0,hourlyRate:0,manualVendor:0,systemVendor:0,running:0,manualDays:0,systemDays:0,investment:0};
 await editProperties('実測値（時間・円・日）',values,async v=>{if(!Object.keys(values).every(k=>Number.isFinite(v[k])&&v[k]>=0))throw Error('0以上の実測値を入力してください');remember();p.measurement=v;p.roi=evaluate(v);status('削減 '+p.roi.hoursSaved+' 時間 / '+p.roi.netSaving+' 円、回収目安 '+(p.roi.breakEven??'算出不可')+' 案件')})
}));
$('bind').parentElement.append(button('正式ロゴ画像とM字幅を登録',async()=>{
 const f=p.faces[faceIndex],logos=f.features.filter(a=>a.kind==='logo');if(!logos.length)throw Error('先に展開立面でブランドロゴ範囲をドラッグしてください');
 const sel=node('select'),file=node('input'),m=node('input'),ext=node('input'),div=node('div');selectOptions(sel,logos.map((q,i)=>[i,q.text||'Marq']));file.type='file';file.accept='image/png';m.type='number';m.placeholder='M字クリアランス mm';ext.type='number';ext.placeholder='縦並びテナント銀色範囲の高さ mm';div.append(sel,file,m,ext);if(!await modal('正式ロゴ・背面寸法',div)||!file.files[0])return;
 const logo=logos[+sel.value];if(!(+m.value>0))throw Error('M字幅を入力してください');remember();logo.asset=await uploadFile(file.files[0]);logo.clearanceM=+m.value;logo.extend=+ext.value||0;await calc()
}));
$('edit').parentElement.append(button('移行元を照合・確認',async()=>{
 if(!p.importReview)throw Error('移行元確認項目はありません');
 const div=node('div');div.append(node('p',p.importReview));
 if(p.visualReference){const d=p.visualReference,c=node('canvas');c.width=d.params.cols*6;c.height=d.params.rows*6;const ctx=c.getContext('2d');d.cells.forEach((v,i)=>{ctx.fillStyle=v<0?'#eee':[d.params.base,d.params.mid,d.params.dark][v];ctx.fillRect(i%d.params.cols*6,Math.floor(i/d.params.cols)*6,6,6)});div.append(c)}
 const evidence=node('input');evidence.placeholder='照合した図面・確認者';div.append(evidence);
 if(await modal('移行元・図面を照合',div,'確認済みにする')){if(!evidence.value.trim())throw Error('照合根拠を記入してください');remember();p.migrationConfirmed=evidence.value.trim()}
}));
$('brush').after(button('構件の座標・種別を編集',async()=>{
 const f=p.faces[faceIndex];await editProperties(f.id+' · 構件リスト（左上原点 mm）',f.features,async features=>{const q=clone(p);q.faces[faceIndex].features=features;await call('solve',{spec:q,pid});remember();p=q;fields();await calc()})
}));
const fgInput=node('input');fgInput.type='file';fgInput.accept='image/png';const fgLabel=node('label','前景遮蔽（任意・透過PNG）');fgLabel.append(fgInput,node('span','手前の樹木などを建物に重ねる場合に追加します。未指定なら建物のみを保護します。'));$('background').parentElement.after(fgLabel);
const editMask=button('写真の前景マスクを編集',async()=>{
 if(!background)throw Error('先に計画地写真を選んでください');
 const owner=p,target=p.photo,photo=background;
 await prepareAlignmentLayers();
 if(owner!==p||target!==p.photo)return;
 const [w,h]=siteSize(photo);
 const model={image:protectedLayer,rect:placement(w,h,protectedLayer,photoSettings())};
 const editor=occlusionEditor(photo,plate||photo,model,w,h,target.occlusion?occlusion?.layer:null,target.foreground?foreground:null);
 const dialog=document.querySelector('dialog');
 function checkPath(e){
  if(e.submitter===$('confirm')&&editor.unfinished){
   e.preventDefault();editor.root.querySelector('small').textContent='「範囲を閉じる」で確定するか、「1手戻す」で点を取り消してください。';
  }
 }
 dialog.addEventListener('submit',checkPath);
 let applied;
 try{applied=await modal('写真の前景マスク',editor.root,'マスクを適用')}
 finally{dialog.removeEventListener('submit',checkPath)}
 if(!applied||!editor.changed)return;
 const layer=editor.result(),blob=await new Promise(ok=>layer.toBlob(ok,'image/png'));
 if(!blob||owner!==p||target!==p.photo)throw Error('写真が変わりました。もう一度編集してください');
 const id=await uploadFile(new File([blob],'site-foreground-mask.png',{type:'image/png'}));
 if(owner!==p||target!==p.photo)return;
 occlusion={id,layer};target.occlusion=id;target.view='design';$('photoView').value='design';
 await compose();status('前景マスクを適用しました。版を保存してください');
});
fgLabel.after(editMask);
fgInput.onchange=async()=>{try{const f=fgInput.files[0];if(!f)return;if(!background)throw Error('先に背景写真を指定してください');const target=p.photo,loaded=await image(await fileData(f)),id=await uploadFile(f);if(target!==p.photo)return;foreground=loaded;target.foreground=id;$('photoView').value='design';await compose()}catch(e){status(e.message)}};

$('approve').after(button('保存した版から案件を複製',async()=>{const oldPid=pid,n=chosen(),v=await call('revision?pid='+pid+'&n='+n);const newName=node('input');newName.value=v.spec.name+' 複製';if(!await modal('新規案件名',newName))return;
 const q=await call('fork',{pid:oldPid,n,name:newName.value});pid=q.id;await history();await openRev(1);status('素材と版を新規案件へ複製しました')}));

async function actualProject(){
 const div=node('div'),inputs={};
 for(const [key,label,v,opts] of [
  ['name','案件名',''],['source','基準図の図番・改訂',''],['x','桁行スパン（西から東、mm、カンマ区切り）','9000,9000,9000'],
  ['z','梁間スパン（南から北、mm）','9000,9000'],['floors','階高（1階から順に、mm）','6500,7100'],
  ['stock','倉庫用途','dry',[['dry','ドライ'],['cs','冷凍冷蔵']]],
  ['mode','割付方法','H',[['H','横貼・公式配列'],['V','縦貼・公式配列'],['wave','縦貼・3ステップ']]]]){
  inputs[key]=field(div,label,v,opts);
 }
 div.append(node('p','矩形の4立面を作成します。現在の編集を残す場合は先に版を保存してください。'));
 if(!await modal('基準図から新規案件を作成',div,'新規作成'))return;
 const spec=rectangularProject(example(),Object.fromEntries(Object.entries(inputs).map(([k,i])=>[k,i.value])));
 let nextPid=null;
 if(record?.permission){
  const root=record.workspace.id;
  nextPid=head===0?pid:(await call('workspace-building',{wid:root,name:spec.name})).id;
 }
 await call('solve',{spec,pid:nextPid});resetModel();modelLoaded=null;p=spec;r=null;pid=nextPid;record=null;opened=head=faceIndex=0;
 refImg=background=plate=protectedLayer=foreground=outline=null;undo=[];redo=[];fields();mark();await calc();await page('elevation');await history();status('新規案件を開始しました。開口・ロゴを入力して版を保存してください')
}
$('projectList').before(button('基準図から新規',actualProject));
$('brush').after(button('構件を寸法で入力',async()=>{
 const f=p.faces[faceIndex],div=node('div'),kind=field(div,'構件','opening',[['opening','単窓・開口'],['band','1階層のみの連窓'],['stack','各階連窓・窓上端で割付調整'],['future','将来開口'],['smoke','排煙窓'],['entrance','入口'],['logo','ロゴ'],['berth','バース扉'],['equipment','設備遮蔽']]);
 const vals=['左端 X','上端 Y','幅','高さ'].map((v,i)=>field(div,v+'（立面左上基準 mm）',i<2?'0':'1000'));
 const name=field(div,'ロゴ文字／バース番号',''),corner=field(div,'ロゴ位置','center',[['center','中央・角以外'],['left','左角'],['right','右角']]);
 const remove=field(div,'操作','add',[['add','追加'],...f.features.map((v,i)=>[String(i),String(i+1)+' '+v.kind+' を削除'])]);
 if(!await modal(f.id+'立面の構件',div))return;
 const next=clone(p),target=next.faces[faceIndex];
 if(remove.value==='add'){
  const [x,y,w,h]=vals.map(v=>v.value.trim()?Number(v.value):NaN);
  if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0)throw Error('座標と正の幅・高さを入力してください');
  const feat={kind:kind.value==='stack'?'band':kind.value,poly:box(x,y,w,h)};
  if(feat.kind==='band')feat.shift=kind.value==='stack';
  if(feat.kind==='logo'){feat.corner=corner.value==='center'?false:corner.value;feat.text=name.value.trim()||'Marq'}
  if(feat.kind==='berth'){if(!/^\d{1,3}$/.test(name.value)||Number(name.value)<1)throw Error('バース番号は1〜999');feat.number=Number(name.value)}
  target.features.push(feat);
 }else target.features.splice(Number(remove.value),1);
 await call('solve',{spec:next,pid});remember();p=next;fields();await calc()
}));
$('wave').after(button('余白・領域別の波形',async()=>{
 const div=node('div'),choices=[['','指定なし'],...[...$('wave').options].map(o=>[o.value,o.text])];
 const boxes=Array.from({length:4},(_,i)=>field(div,'アクセント領域 '+(i+1),p.waveSequence?.[i]||'',choices));
 const blank=field(div,'余白モジュール列（展開の開始側から1始まり、空欄で自動）',(p.blankCols||[]).map(j=>j+1).join(','));
 if(!await modal('縦貼り3ステップ｜別冊 P.31–33',div))return;
 const next=clone(p);next.mode='wave';next.waveSequence=boxes.map(i=>i.value).filter(Boolean);
 if(blank.value.trim())next.blankCols=blank.value.split(/[,、，]/).map(v=>Number(v)-1);else delete next.blankCols;
 await call('solve',{spec:next,pid});remember();p=next;fields();await calc()
}));

$('rules').parentElement.after(button('A/B/C 位図・公式配列を照合',async()=>{const div=node('div');patternComparison(div,await call('patterns'));await modal('主指南 P.18・20 と提案書の照合',div,'閉じる')}));

// V3 runs only from a saved baseline; late completions never replace another draft.
function adoptPattern(run,chosen){
 const owner=p;
 remember();p={...p,intentDesignV3:{runId:run.id,candidateId:chosen.candidateId,basisHash:run.provenance.basisHash},intentKeepOfficial:false,aiNarrative:chosen.visual?.reason||chosen.rationale,designConcept:conceptFor(owner,chosen)};
 for(const key of ['moduleEdits','intentDraft','intentDesignV2','forkedIntentResult'])delete p[key];
 r=chosen.result;need3=true;protectedLayer=null;fields();paint();metrics();
 status('選択した図案を適用しました。2D・3Dと意匠概念書を確認し、版を保存してください。「戻す」で採用前に戻せます。');
}
async function planPatterns(){
 if(intentBusy)return;
 await page('elevation');
 if(!p.intentPlanVersion)throw Error('「この案件で意図計画を使う」を有効にして保存してください');
 if(!pid||!opened||dirty)throw Error('現在の設計意図・条件・送信許可を版として保存してください');
 if(!p.intent?.trim())throw Error('設計意図を入力して保存してください');
 const owner=p,project=pid,revision=opened,stamp=serial,face=p.faces[faceIndex].id,base=r;
 const current=()=>p===owner&&pid===project&&opened===revision&&serial===stamp&&p.faces[faceIndex].id===face;
 const settings=node('div');settings.append(node('p','保存版の設計意図、立面図、寸法・開口・固定板・色を設定済みAIへ送信します。通常2回のAPI処理です。現場写真は送信しません。'));
 if(owner.moduleEdits)settings.append(node('p','採用すると、基準版の手動モジュール調整は候補の配色に置き換わります。'));
 const label=node('label'),permit=node('input');permit.type='checkbox';label.append(permit,document.createTextNode('この検討で立面図の外部送信を許可する'));settings.append(label);
 const policy=node('select');for(const [v,t] of [['auto','自由に図案を探索'],['keep','現在の色量を保つ'],['increase','強調面積を増やす'],['reduce','強調面積を減らす']])policy.append(new Option(t,v));
 const tolerance=node('input');tolerance.type='number';tolerance.min=0;tolerance.max=100;tolerance.placeholder='保持の許容差 %（自分で指定）';tolerance.hidden=true;policy.onchange=()=>tolerance.hidden=policy.value!=='keep';
 const policyLabel=node('label','色量の方針');policyLabel.append(policy);settings.append(policyLabel,tolerance);
 const release=owner.intentKeepOfficial||owner.waveSequence;
 if(release)settings.append(node('p','固定された公式配列／領域波形は比較案だけ解除します。採用するまで現在案は保持します。'));
 if(!await intentModal('AIパターン提案の送信範囲',settings,'3案の比較を開始')||!current())return;
 if(!permit.checked)throw Error('立面図の送信許可をチェックしてください');
 if(policy.value==='keep'&&(tolerance.value===''||!tolerance.checkValidity()))throw Error('色量保持の許容差を0〜100%で指定してください');
 const areaPolicy={mode:policy.value,tolerance:policy.value==='keep'?Number(tolerance.value)/100:null};
 const colors=projectColors(owner),logo=asset=>elevationLogo(asset)?.artwork;
 const logoReady=await Promise.all(base.labels.filter(mark=>mark.asset).map(mark=>elevationLogo(mark.asset)?.ready));
 if(logoReady.some(ready=>ready===false))throw Error('登録ロゴを読み込めません。素材を確認して再実行してください');
 if(!current())return;
 const sourceImage=intentImage(base,face,colors,logo),triggers=['intentApply','intentLegacy','aiText','planIntent'].map($),progress=$('intentProgress');
 const disabledBefore=triggers.map(b=>b.disabled);
 intentBusy=true;triggers.forEach(b=>b.disabled=true);
 let cancelled=false,run,panel,direction=null,reviewing=false;
 const cancelButton=button('検討を中止',()=>{cancelled=true;status('検討を中止しました。送信済みの処理は取り消せない場合があります。')});progress.after(cancelButton);
 const alive=()=>!cancelled&&current()&&active==='elevation';const pause=()=>new Promise(resolve=>setTimeout(resolve,700));
 const showProgress=text=>{if(progress.textContent!==text)progress.textContent=text};
 const temporary=err=>err instanceof TypeError||[502,503,504].includes(err.status);
 const lookup=key=>'intent-run?'+new URLSearchParams({pid:project,id:key});
 async function poll(route,waiting,lost){
  while(waiting()){
   await pause();if(!waiting())return null;
   try{return await call(route)}
   catch(err){if(!temporary(err))throw err;lost()}
  }
  return null;
 }
 try{
  while(alive()){
   run=null;progress.hidden=false;progress.classList.add('pattern-working');showProgress('提案の準備中です…');
   const nonce=crypto.randomUUID(),lost=()=>showProgress('進捗を取得できません。再接続を待っています…');
   try{
    run=await call('intent-run-start',{pid:project,n:revision,faceId:face,nonce,image:sourceImage,imageConsent:true,areaPolicy,releaseOfficial:!!release,releaseWaveSequence:!!release,direction});
   }catch(err){
    if(!temporary(err))throw err;
    lost();
    run=await poll('intent-run?'+new URLSearchParams({pid:project,n:revision,nonce}),alive,lost);
    if(!run)break;
   }
   while(alive()&&['queued','proposing'].includes(run.status)){
    showProgress(run.phase==='solver'?'数理モデルが標準モジュールを配置し、設計条件と案の違いを確認しています…':
     run.phase==='ai'?'AIが設計意図と立面図から配色方針を検討しています…':'提案の準備中です…');
    const next=await poll(lookup(run.id),alive,lost);
    if(next)run=next;
   }
   if(!alive())break;
   if(!['candidates','complete','reviewFailed'].includes(run.status))throw Error(run.error||'候補を取得できませんでした');
   progress.hidden=true;
   panel=patternDialog({run,base,spec:owner,face,colors,logo,confirm:$('confirm'),isCurrent:alive,
    reference:mode=>call('intent-reference',{pid:project,n:revision,mode}),retryReview:()=>runReview(),
    stopReview:()=>{cancelled=true;status('視覚評価を中止します。保存済みの候補は提案履歴から確認できます。');document.querySelector('dialog').close('cancel')}});
   const activePanel=panel,key=run.id;
   reviewing=true;
   // Engineering results are already in the dialog before review is requested.
   const answer=intentModal('立面の意図計画 — 3案比較',panel.element,'この案を採用');
   async function runReview(){if(!reviewing||!alive()||!run.response.candidates.length)return;
    const images=run.response.candidates.map(c=>({id:c.candidateId,image:intentImage(c.result,face,colors,logo)}));
    try{
     const watching=()=>reviewing&&alive()&&panel===activePanel;
     let next;
     try{next=await call('intent-run-review',{pid:project,id:key,image:sourceImage,images})}
     catch(err){
      if(!temporary(err))throw err;
      activePanel.connectionLost();next=await poll(lookup(key),watching,()=>activePanel.connectionLost());
      if(!next)return;
     }
     while(watching()&&['reviewQueued','reviewing'].includes(next.status)){
      activePanel.update(next);
      next=await poll(lookup(key),watching,()=>activePanel.connectionLost());if(!next)return;
     }
     if(watching())activePanel.update(next);
    }catch(e){if(reviewing&&alive()&&panel===activePanel)activePanel.update({...run,status:'reviewFailed',error:'視覚評価を取得できませんでした。図案は採用できます。'+e.message})}
   }
   runReview();
   const accepted=await answer,chosen=panel.selected();reviewing=false;panel.close();panel=null;
   if(!accepted||!chosen||!alive())break;
   if(chosen.variation){direction=chosen.variation;continue}
   const latest=await call('intent-history-select',{pid:project,id:key,candidateId:chosen.candidateId,n:revision,resultId:base.resultId,spec:owner,replaceSourceModules:!!owner.moduleEdits});
   if(alive())adoptPattern(run,latest);
   break;
  }
 }catch(e){status('AIパターン提案：'+e.message+' 現在案は保持されています。')}
 finally{
  reviewing=false;panel?.close();
  if(cancelled&&run){
   try{await call('intent-run-stop',{pid:project,id:run.id})}
   catch(err){status('中止を確認できません。提案履歴を確認してください。'+err.message)}
  }
  cancelButton.remove();progress.classList.remove('pattern-working');progress.hidden=true;
  intentBusy=false;triggers.forEach((b,i)=>b.disabled=disabledBefore[i]);applyWorkspacePermissions();
 }
}

$('conceptAI').after(button('意匠概念書をAIで推敲',async()=>{
 if(dirty||!opened||head!==opened)throw Error('最新版として保存してください');
 const owner=p,stamp=serial;
 const book=await withAIStatus('conceptAI','conceptProgress','AIが保存版の説明を推敲しています…',()=>call('design-concept',{pid,n:opened}));
 if(owner!==p||serial!==stamp)return;
 if(await modal('意匠概念書の推敲案',conceptText(book),'案件に反映')){remember();p.designConcept=book;status('推敲案を反映しました。版を保存してください。')}
}));

const historyButton=button('提案履歴',async()=>{
 if(historyButton.disabled)return;
 historyButton.disabled=true;
 try{await openPatternHistory()}finally{historyButton.disabled=false}
});historyButton.id='patternHistory';$('intentApply').after(historyButton);
async function openPatternHistory(){
 if(intentBusy)throw Error('現在の検討を完了するか中止してください');
 if(!pid||!opened)throw Error('保存版を開いてください');
 const owner=p,project=pid,face=p.faces[faceIndex].id,revision=opened,stamp=serial;
 const current=()=>owner===p&&pid===project&&opened===revision&&serial===stamp&&p.faces[faceIndex].id===face;
 const params=new URLSearchParams({pid:project,faceId:face});
 let before=null,allFaces=false;
 while(current()){
  if(allFaces)params.delete('faceId');else params.set('faceId',face);
  if(before)params.set('before',before);else params.delete('before');
  const listing=await call('intent-history?'+params);if(!current())return;
  const list=node('div');let choice=null;
  const choose=(label,value)=>{const b=node('button',label);b.type='button';b.onclick=()=>{choice=value;document.querySelector('dialog').close()};return b};
  list.append(node('p',(allFaces?'全立面':face+'立面')+'の提案履歴。開くだけで追加のAI料金は発生しません。'),
   choose(allFaces?'現在の立面に絞る':'この建物の全立面を表示','scope'));
  for(const row of listing.items){
   const entry=node('p'),date=row.created?' ／ '+row.created+' UTC':'';
   entry.append(choose('基準 r'+row.revision+' ／ '+row.count+'案 ／ '+row.face+date+' ／ '+(row.intent||'提案を開く'),row.id));list.append(entry);
  }
  if(!listing.items.length)list.append(node('p','この立面の保存済み候補はありません。'));
  if(listing.next)list.append(choose('以前の提案を表示','older'));
  if(before)list.append(choose('最新の提案へ','latest'));
  await intentModal('提案履歴',list,'閉じる');if(!choice||!current())return;
  if(choice==='scope'){allFaces=!allFaces;before=null;continue}
  if(choice==='older'||choice==='latest'){before=choice==='older'?listing.next:null;continue}
  const run=await call('intent-history-detail?'+new URLSearchParams({pid:project,id:choice}));if(!current())return;
  const source=run.spec,sourceFace=run.provenance.faceId,editable=mayEditDesign();
  const canAdopt=editable&&sourceFace===face&&!!p.intentPlanVersion&&!!run.response.candidates.length;
  let removed=false,back=false;
  await Promise.all(run.base.labels.filter(v=>v.asset).map(v=>elevationLogo(v.asset)?.ready));
  if(!current())return;
  const panel=patternDialog({run,base:run.base,spec:source,face:sourceFace,colors:projectColors(source),logo:asset=>elevationLogo(asset)?.artwork,
   confirm:$('confirm'),isCurrent:current,allowVariations:false,canAdopt,
   reference:editable?mode=>call('intent-reference',{pid:project,n:run.revision,mode}):null,
   removeCandidate:editable?async candidate=>{
    if(!window.confirm(owner.name+' ／ '+sourceFace+'立面 ／ 基準 r'+run.revision+' ／ '+candidate.title+' を共有の提案履歴から削除しますか？ 保存済みの設計版は保持されます。'))return;
    await call('intent-history-remove',{pid:project,id:choice,candidateId:candidate.candidateId});
    if(current()&&panel.element.isConnected){removed=true;document.querySelector('dialog').close()}
   }:null});
  const backButton=node('button','履歴一覧に戻る');backButton.type='button';
  backButton.onclick=()=>{back=true;document.querySelector('dialog').close()};panel.element.prepend(backButton);
  let accepted,chosen;
  try{accepted=await intentModal('保存済みの候補',panel.element,canAdopt?'この案を採用':'閉じる');chosen=panel.selected()}finally{panel.close()}
  if(removed){before=null;continue}
  if(back)continue
  if(!accepted||!canAdopt||!chosen||!current())return;
  let replaceSourceModules=false;
  if(p.moduleEdits&&source.moduleEdits&&r.resultId===run.base.resultId){
   replaceSourceModules=window.confirm('基準版の手動モジュール調整を候補の配色に置き換えますか？');
   if(!replaceSourceModules)return;
  }
  const verified=await call('intent-history-select',{pid:project,id:choice,candidateId:chosen.candidateId,n:revision,resultId:r.resultId,spec:p,replaceSourceModules});
  if(current())adoptPattern(run,verified);
  return;
 }
}

const modulePanel=node('section');modulePanel.id='modulePanel';modulePanel.hidden=true;modulePanel.className='module-panel';$('inspect').after(modulePanel);
$('brush').add(new Option('モジュールを調整','module'),1);
moduleUI=moduleEditor({canvas:$('plan'),overlay:$('editRange'),brush:$('brush'),panel:modulePanel,call,status,colors:projectColors,logo:elevationLogo,
 getState:()=>({spec:clone(p),result:r,pid,revision:opened,face:p.faces[faceIndex].id,transform}),
 apply:async(spec,result)=>{remember();p=spec;r=result;need3=true;protectedLayer=null;fields();paint();metrics();status('標準モジュールを適用しました。2D・3Dを確認して版を保存してください。旧AI合成画像は旧版です。')}});
const rhythmLimit=node('input');rhythmLimit.type='number';rhythmLimit.min=2;rhythmLimit.max=8;rhythmLimit.value=2;rhythmLimit.id='moduleLineLimit';
const rhythmLabel=node('label','横ライン連続上限（新AI案の設計設定・GLP規定値ではありません）');rhythmLabel.append(rhythmLimit);$('intentPanel').append(rhythmLabel);
rhythmLimit.onchange=()=>{const n=Number(rhythmLimit.value);if(!Number.isInteger(n)||n<2||n>8){status('連続上限は2〜8です');return}remember();p.patternPolicy={version:1,maxHorizontalModules:n};status('配置条件を変更しました。保存後に新案を生成してください。')};

function resetHeightInputs(){const f=p.faces[faceIndex];$('floors').value=(f.floors||p.floors).join(',');$('parapet').value=f.parapet||0;if($('heightPending'))$('heightPending').hidden=true;syncIntentPanel()}
const heightNotice=node('p','階高は未適用です。構件の高さ基準を確認してください。');heightNotice.id='heightPending';heightNotice.className='height-pending';heightNotice.hidden=true;
async function changeDimensions(wholeBuilding=false){
 const owner=p,stamp=serial,project=pid,revision=opened,currentFace=p.faces[faceIndex].id;
 let panel,applied=false;
 try{
  if(!pid||!opened||dirty||head!==opened)throw Error('先に元の設計を最新版として保存し、階高を入力し直してください。元の設計は保持されています。');
  const floors=$('floors').value.split(/[,、，]/).map(v=>v.trim()?Number(v):NaN),parapet=$('parapet').value.trim()?Number($('parapet').value):NaN;
  if(floors.some(v=>!Number.isFinite(v)||v<=0)||!Number.isFinite(parapet)||parapet<0)throw Error('階高は正の数、パラペットは0以上で指定してください');
  const context={pid:project,n:revision,resultId:r.resultId};
  if(wholeBuilding){
   const menu=node('div'),label=node('label','矩形の基準版 '),choice=node('select');
   for(const rev of record.revisions)choice.add(new Option('r'+rev.n,rev.n));
   choice.value=String(opened);label.append(choice);menu.append(label,node('p','通常は最新版を使用します。壁が離れている場合は、同じ基準点・方位で閉合していた版を選択してください。構件は現在の保存版を使用します。'));
   if(!await modal('建物の基準角・柱軸を確認',menu,'寸法入力へ'))return;
   context.rectangleReference=Number(choice.value);
  }
  const catalog=await call('height-source',context);const current=()=>p===owner&&serial===stamp&&pid===project&&opened===revision;
  if(!current())return;
  await Promise.all(catalog.base.labels.filter(m=>m.asset).map(m=>elevationLogo(m.asset)?.ready));
  if(!current())return;
  panel=heightDialog({catalog,spec:owner,face:currentFace,floors,parapet,call,context,confirm:$('confirm'),isCurrent:current,colors:projectColors,logo:asset=>elevationLogo(asset)?.artwork});
  const accepted=await modal(wholeBuilding?'矩形建物の寸法を変更':'階高変更の確認',panel.element,'寸法変更を適用'),out=panel.value();
  if(!accepted||!out?.canApply||!current())return;
  // Verify the head again after a long-lived preview; never apply a stale source.
  await call('height-source',context);if(!current())return;
  remember();p=out.spec;r=out.result;need3=true;protectedLayer=plate=null;clearRange();fields();paint();metrics();if(wholeBuilding)fitRevision=r.resultId;
  applied=true;if(active==='scene')view3();
  if(wholeBuilding&&active==='photo'&&background)await compose();
  status('寸法変更後の基準案を適用しました。構件と3Dを確認して版を保存してください。AI案は保存後に再提案できます。実景画像・位置・Maskは再確認が必要です。');
 }finally{panel?.close();if(!applied&&p===owner){resetHeightInputs();paint()}}
}
const heightButton=button('階高変更を確認',()=>changeDimensions());heightButton.id='heightChange';
const rectButton=button('矩形建物の寸法を変更',()=>changeDimensions(true));rectButton.id='rectChange';
const heightCancel=button('寸法入力を取消',()=>{resetHeightInputs();status('寸法入力を取り消しました。元の設計を保持しています。')});heightCancel.id='heightCancel';
$('parapet').parentElement.after(rectButton,heightButton,heightCancel,heightNotice);
for(const id of ['floors','parapet'])$(id).oninput=$(id).onchange=()=>{heightNotice.hidden=!heightInputsDiffer();syncIntentPanel();if(!heightNotice.hidden)status('寸法入力は未適用です。「階高変更を確認」で構件位置と新基準案を確認してください。')};
