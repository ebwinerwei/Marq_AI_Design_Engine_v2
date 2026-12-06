import {elevation} from './intent-candidates.js';

// Whole-module editor. Server owns source, grid, standard bits and validation.
export function moduleEditor({canvas,overlay,brush,panel,getState,call,apply,status,colors,logo=()=>null}){
 let catalog=null,selection=new Set(),drag=null,epoch=0,preview=null,stamp=null;
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n};
 const button=(text,fn)=>{const b=el('button',text);b.type='button';b.onclick=fn;return b};
 const copy=v=>JSON.parse(JSON.stringify(v));
 const active=()=>brush.value==='module';
 const equal=()=>stamp&&JSON.stringify(getState().spec)===stamp;
 function point(e){const s=getState(),b=canvas.getBoundingClientRect(),{ox,oy,k}=s.transform;return [((e.clientX-b.left)*canvas.width/b.width-ox)/k,((e.clientY-b.top)*canvas.height/b.height-oy)/k]}
 function draw(){
  const ctx=overlay.getContext('2d');ctx.clearRect(0,0,overlay.width,overlay.height);
  if(!catalog||!active())return;const {transform:t,face}=getState();if(!t)return;
  ctx.save();ctx.translate(t.ox,t.oy);ctx.scale(t.k,t.k);ctx.lineWidth=2/t.k;ctx.strokeStyle='#ef7700';ctx.fillStyle='rgba(255,140,0,.16)';ctx.setLineDash([7/t.k,4/t.k]);
  for(const c of catalog.cells)if(selection.has(c.id))for(const p of c.parts)if(p.face===face){const a=p.poly[0],b=p.poly[2];for(const q of getState().result.pieces){const [row,col]=q.panel.split('/').at(-1).split('.').map(Number);if(q.face!==face||q.hidden||row!==c.row+1||col!==c.col+1)continue;ctx.beginPath();q.poly.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.fill()}ctx.strokeRect(a[0],a[1],b[0]-a[0],b[1]-a[1])}
  if(drag){const [x,y]=drag.from,[X,Y]=drag.to;ctx.strokeRect(Math.min(x,X),Math.min(y,Y),Math.abs(x-X),Math.abs(y-Y))}ctx.restore();
 }
 function invalidate(){epoch++;catalog=null;selection.clear();preview=null;stamp=null;panel.replaceChildren();panel.hidden=true;draw()}
 async function load(){
  invalidate();if(!active())return;const id=epoch,s=getState();panel.hidden=false;panel.textContent='保存版のモジュールを読み込み中…';
  try{
   if(!s.pid||!s.revision)throw Error('先に「版を保存」してください。履歴の元版は保持されます。');
   const result=await call('modules',{pid:s.pid,n:s.revision,spec:s.spec,resultId:s.result.resultId});if(id!==epoch||!active())return;
   catalog=result;stamp=JSON.stringify(s.spec);panel.textContent='壁面をクリックしてモジュール全体を選択。Shiftで追加、ドラッグで複数選択できます。';
   if(result.integrity.status!=='passed')panel.append(el('p',result.integrity.message));
   if(result.patternCheck.issues.length){panel.append(el('p','元版の配置確認事項（自動変更しません）：'));for(const issue of result.patternCheck.issues.slice(0,20))panel.append(button(issue.message+'（'+issue.modules.join('・')+'）',()=>{selection=new Set(issue.modules);render()}));if(result.patternCheck.issues.length>20)panel.append(el('p',`ほか${result.patternCheck.issues.length-20}件。修正後に再確認してください。`))}
  }catch(e){if(id===epoch)panel.textContent=e.message}
 }
 function thumbnail(bits,type,spec){
  const c=el('canvas');c.width=112;c.height=84;const ctx=c.getContext('2d'),palette=colors(spec),accent=spec.stock==='cs'?'White':'Slate Navy';
  bits.forEach((v,i)=>{const x=type==='C'?i*c.width/bits.length:0,y=type==='C'?0:i*c.height/bits.length,w=type==='C'?c.width/bits.length:c.width,h=type==='C'?c.height:c.height/bits.length;ctx.fillStyle=palette[v?accent:'Silver'];ctx.fillRect(x,y,w,h);ctx.strokeStyle='#697789';ctx.lineWidth=.5;ctx.strokeRect(x,y,w,h)});return c;
 }
 function picture(result,spec,face,artwork){
  const c=elevation(result,face,colors(spec),artwork);
  c.className='module-preview';c.setAttribute('aria-label',face+'面のモジュール変更プレビュー');
  return c;
 }
 function render(){
  if(!catalog||!active())return;epoch++;const id=epoch;preview=null;panel.hidden=false;panel.replaceChildren();
  const selected=catalog.cells.filter(c=>selection.has(c.id));if(!selected.length){panel.textContent='モジュールを選択してください';draw();return}
  const s=getState(),types=new Set(selected.map(c=>c.type));if(types.size!==1){panel.textContent='同じ系列のモジュールを選択してください';return}
  const type=selected[0].type;panel.append(el('h3',`Module ${type} ／ 選択 ${selected.length} モジュール ／ 現在 ${[...new Set(selected.map(c=>c.level))].join('・')}`));
  panel.append(el('p','対象面：'+[...new Set(selected.flatMap(c=>c.parts.map(p=>p.face)))].join('・')+'。標準図块の全体を置換します。窓・板割は保持します。'));
  const release=el('input');release.type='checkbox';release.id='moduleRelease';const rl=el('label','選択モジュールの旧単板固定を解除して標準化する ');rl.prepend(release);panel.append(rl);
  const independent=el('input');independent.type='checkbox';independent.id='moduleIndependent';independent.checked=!!catalog.record.allowIndependent;const il=el('label','P.20配列を変更する場合、元版を保持して独立提案として調整する ');il.prepend(independent);panel.append(il);
  const grid=el('div');grid.className='module-choices';panel.append(grid);const detail=el('div');panel.append(detail);
  const done=button('選択したモジュールに適用',async()=>{
   if(!preview||!equal()){status('設計条件が変わりました。モジュールを選び直してください');return}
   done.disabled=true;try{await apply(preview.spec,preview.result);await load()}catch(e){status(e.message);done.disabled=false}
  });done.id='moduleApply';done.disabled=true;panel.append(done,button('プレビューを取消',()=>{preview=null;detail.replaceChildren();done.disabled=true;for(const b of grid.querySelectorAll('button'))b.classList.remove('selected')}));
  function value(n,restore=false){const v=copy(catalog.record);v.allowIndependent=independent.checked;
   for(const c of selected){if(restore){delete v.edits[c.id];v.releaseModules=v.releaseModules.filter(x=>x!==c.id)}else{v.edits[c.id]=n;if(release.checked&&!v.releaseModules.includes(c.id))v.releaseModules.push(c.id)}}return v}
  let requestVersion=0;
  async function choices(){
   const rv=++requestVersion;preview=null;done.disabled=true;detail.replaceChildren();grid.replaceChildren();
   const entries=catalog.bits[type].map((bits,n)=>({n,bits}));entries.push({restore:true});
   await Promise.all(entries.map(async entry=>{
    const card=el('div');card.className='module-choice';const b=button(entry.restore?'採用時に戻す':`${type}${entry.n}`,()=>{});b.disabled=true;b.dataset.level=entry.restore?'restore':String(entry.n);
    if(entry.bits)b.prepend(thumbnail(entry.bits,type,s.spec));if(!entry.restore&&selected.every(c=>c.level===entry.n))card.append(el('strong','現在の番手'));const note=el('small','条件を確認中…');card.append(b,note);grid.append(card);
    try{
     const out=await call('module-preview',{pid:s.pid,n:s.revision,spec:s.spec,record:value(entry.n,entry.restore)});
     if(id!==epoch||rv!==requestVersion||!equal())return;b.disabled=false;note.textContent='適用可能';
     b.onclick=()=>{
      preview=out;for(const e of grid.querySelectorAll('button'))e.classList.toggle('selected',e===b);
      // The same drawing pipeline as AI candidate elevations: fills, solved seams,
      // this preview's windows and labels. Never stroke individual clip fragments.
      const resources=new Map(),artwork=asset=>{
       if(!asset)return null;if(!resources.has(asset))resources.set(asset,logo(asset));
       return resources.get(asset)?.artwork;
      };
      const image=picture(out.result,out.spec,s.face,artwork);
      detail.replaceChildren(el('p',`プレビュー：${out.result.moduleEdit.changedModules.length}モジュール変更 ／ ${out.result.moduleEdit.changedPanels}枚の仕上変更`),image);
      if(!Array.isArray(out.result.seams))detail.append(el('p','この保存結果には板目地データがありません。計算裁片の辺は表示していません。元の設計図で目地を確認してください。'));
      if(out.result.patternCheck.issues.length)detail.append(el('p','元版から残る配置確認事項：'+out.result.patternCheck.issues.map(v=>v.message).join(' ／ ')));
      done.disabled=false;
      const current=()=>id===epoch&&rv===requestVersion&&preview===out&&active()&&equal()&&getState().face===s.face&&image.isConnected;
      // A late asset must not resurrect a cancelled or superseded preview.
      if(resources.size)Promise.all([...resources.values()].map(v=>v?.ready)).then(loaded=>{
       if(!current())return;
       if(loaded.some(v=>v===false))detail.append(el('p','登録ロゴを読み込めません。代替表示です。素材を確認してください。'));
       image.replaceWith(picture(out.result,out.spec,s.face,artwork));
      }).catch(()=>{if(current())detail.append(el('p','登録ロゴを読み込めません。素材を確認してください。'))});
     };
    }catch(e){if(id===epoch&&rv===requestVersion){note.textContent=e.message;b.title=e.message}}
   }));
  }
  release.onchange=independent.onchange=choices;choices().catch(e=>status(e.message));draw();
 }
 brush.addEventListener('change',()=>{load().catch(e=>status(e.message))});
 canvas.addEventListener('pointerdown',e=>{
  if(!active())return;e.stopImmediatePropagation();e.preventDefault();
  if(!catalog||!equal()){status('保存版と条件を確認し、モジュール調整を開き直してください');return}
  if(e.button!==0)return;drag={from:point(e),to:point(e),shift:e.shiftKey,id:e.pointerId};canvas.setPointerCapture(e.pointerId);
 },true);
 canvas.addEventListener('pointermove',e=>{if(!active())return;e.stopImmediatePropagation();if(drag&&drag.id===e.pointerId){drag.to=point(e);draw()}},true);
 canvas.addEventListener('pointerup',e=>{
  if(!active())return;e.stopImmediatePropagation();if(!drag||drag.id!==e.pointerId)return;
  const d=drag;drag=null;const to=point(e),face=getState().face,click=Math.hypot(to[0]-d.from[0],to[1]-d.from[1])*getState().transform.k<4;
  if(!d.shift)selection.clear();
  const x=Math.min(d.from[0],to[0]),X=Math.max(d.from[0],to[0]),y=Math.min(d.from[1],to[1]),Y=Math.max(d.from[1],to[1]);
  for(const c of catalog.cells){if(c.visible&&c.parts.some(p=>p.face===face&&(click?to[0]>=p.poly[0][0]&&to[0]<=p.poly[2][0]&&to[1]>=p.poly[0][1]&&to[1]<=p.poly[2][1]:X>p.poly[0][0]&&x<p.poly[2][0]&&Y>p.poly[0][1]&&y<p.poly[2][1]))){if(click&&d.shift&&selection.has(c.id))selection.delete(c.id);else selection.add(c.id)}}
  render();
 },true);
 canvas.addEventListener('pointercancel',()=>{drag=null;draw()},true);
 return {invalidate,load,draw};
}
