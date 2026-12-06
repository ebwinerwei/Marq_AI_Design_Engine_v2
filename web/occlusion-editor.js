// The mask lives in photo coordinates. Only the alpha channel selects foreground pixels.
export function occlusionEditor(photo, backdrop, model, w, h, existing, foreground){
 const root=document.createElement('div');root.className='occlusion-editor';
 function canvas(){
  const c=document.createElement('canvas');c.width=w;c.height=h;return c;
 }
 const mask=canvas(),base=canvas(),work=canvas(),cut=canvas(),screen=canvas();
 const tools=document.createElement('div');tools.className='tools';
 function select(label,options,parent=tools){
  const l=document.createElement('label'),s=document.createElement('select');
  for(const [v,t] of options)s.add(new Option(t,v));
  l.append(label,s);parent.append(l);return s;
 }
 const tool=select('描画',[['brush','ブラシ'],['line','直線'],['pen','ペン（閉じた範囲）']]);
 const action=select('マスク',[['add','追加'],['remove','消去']]);
 const view=select('表示',[['mask','レイヤー編集'],['preview','合成プレビュー']]);
 const zoom=select('倍率',[['1','全体'],['2','2倍'],['4','4倍']]);
 const layers=document.createElement('fieldset');layers.className='mask-layers';
 const legend=document.createElement('legend');legend.textContent='編集用レイヤー表示';layers.append(legend);
 const order=select('重ね順', [['model','建物が手前'],['photo','写真が手前']],layers);
 function opacity(title,initial){
  const l=document.createElement('label'),input=document.createElement('input'),value=document.createElement('span');
  input.type='range';input.min=0;input.max=100;input.value=initial;input.setAttribute('aria-label',title);
  value.textContent=initial+'%';input.oninput=()=>{value.textContent=input.value+'%';draw()};
  l.append(title,input,value);layers.append(l);return input;
 }
 const photoOpacity=opacity('写真',100),modelOpacity=opacity('建物',65),maskOpacity=opacity('マスク（最前面）',50);
 order.onchange=draw;
 const label=document.createElement('label'),width=document.createElement('input');
 width.type='range';width.min=1;width.max=120;width.value=18;
 const value=document.createElement('span');function size(){value.textContent='線幅 '+width.value+' px'}size();
 width.oninput=size;label.append(value,width);tools.append(label);
 function button(title,fn){
  const b=document.createElement('button');b.type='button';b.textContent=title;b.onclick=fn;tools.append(b);return b;
 }
 const scroll=document.createElement('div');scroll.className='mask-scroll';scroll.append(screen);
 const help=document.createElement('small');
 help.textContent='ブラシと直線はドラッグ。ペンはクリックで角、ドラッグで曲線を指定し、「範囲を閉じる」で確定します。';
 root.append(tools,layers,help,scroll);
 // Flatten older undo steps into base to bound editing history.
 if(existing)base.getContext('2d').drawImage(existing,0,0,w,h);
 const history=[];let pending=null,pointer=null,flattened=false;
 function path(ctx,s,close){
  const [a,...rest]=s.points;ctx.beginPath();ctx.moveTo(a.x,a.y);let prev=a;
  function segment(p){
   if(s.tool==='pen')ctx.bezierCurveTo(prev.x+prev.dx,prev.y+prev.dy,p.x-p.dx,p.y-p.dy,p.x,p.y);
   else ctx.lineTo(p.x,p.y);
   prev=p;
  }
  rest.forEach(segment);if(close){segment(a);ctx.closePath()}
 }
 function stroke(target,s){
  const ctx=target.getContext('2d');ctx.save();
  ctx.globalCompositeOperation=s.remove?'destination-out':'source-over';
  ctx.strokeStyle=ctx.fillStyle='#ff7300';ctx.lineWidth=s.width;ctx.lineJoin=ctx.lineCap='round';
  const a=s.points[0];
  if(s.tool==='pen'){path(ctx,s,true);ctx.fill()}
  else if(s.points.every(p=>p.x===a.x&&p.y===a.y)){ctx.beginPath();ctx.arc(a.x,a.y,s.width/2,0,2*Math.PI);ctx.fill()}
  else{path(ctx,s,false);ctx.stroke()}
  ctx.restore();
 }
 function commit(){
  stroke(mask,pending);history.push(pending);pending=null;
  if(history.length>64){stroke(base,history.shift());flattened=true}
 }
 function rebuild(){
  const ctx=mask.getContext('2d');ctx.clearRect(0,0,w,h);ctx.drawImage(base,0,0);history.forEach(s=>stroke(mask,s));
 }
 function extract(alpha){
  const ctx=cut.getContext('2d');ctx.clearRect(0,0,w,h);ctx.drawImage(alpha,0,0);
  ctx.globalCompositeOperation='source-in';ctx.drawImage(photo,0,0,w,h);ctx.globalCompositeOperation='source-over';return cut;
 }
 function draw(){
  const ctx=screen.getContext('2d'),wc=work.getContext('2d');wc.clearRect(0,0,w,h);wc.drawImage(mask,0,0);
  if(pending&&pending.tool!=='pen')stroke(work,pending);
  ctx.clearRect(0,0,w,h);
  if(view.value==='preview'){
   ctx.drawImage(backdrop,0,0,w,h);ctx.drawImage(model.image,...model.rect);ctx.drawImage(extract(work),0,0);if(foreground)ctx.drawImage(foreground,0,0,w,h);
  }else{
   function drawPhoto(){ctx.globalAlpha=Number(photoOpacity.value)/100;ctx.drawImage(backdrop,0,0,w,h)}
   function drawModel(){ctx.globalAlpha=Number(modelOpacity.value)/100;ctx.drawImage(model.image,...model.rect)}
   if(order.value==='model'){drawPhoto();drawModel()}else{drawModel();drawPhoto()}
   ctx.globalAlpha=1;
   if(foreground)ctx.drawImage(foreground,0,0,w,h);
   wc.globalCompositeOperation='source-in';wc.fillStyle='#ff7300';wc.fillRect(0,0,w,h);wc.globalCompositeOperation='source-over';
   ctx.globalAlpha=Number(maskOpacity.value)/100;ctx.drawImage(work,0,0);ctx.globalAlpha=1;
  }
  if(pending?.tool==='pen'){
   path(ctx,pending,false);ctx.strokeStyle='#ff7100';ctx.lineWidth=2;ctx.stroke();
   for(const p of pending.points){ctx.fillStyle='#ff7100';ctx.fillRect(p.x-3,p.y-3,6,6)}
  }
  close.disabled=pending?.tool!=='pen'||pending.points.length<3;
  undo.disabled=!history.length&&!pending;width.disabled=tool.value==='pen';
 }
 const close=button('範囲を閉じる',()=>{if(!close.disabled){commit();draw()}});
 const undo=button('1手戻す',()=>{
  if(pending?.tool==='pen'){pending.points.pop();if(!pending.points.length)pending=null}
  else{history.pop();rebuild()}draw();
 });
 function resize(){
  const k=Number(zoom.value);
  screen.style.width='min('+100*k+'%, '+56*w/h*k+'vh)';
 }
 zoom.onchange=resize;resize();
 view.onchange=()=>{layers.disabled=view.value==='preview';draw()};tool.onchange=action.onchange=()=>{pending=null;pointer=null;draw()};
 function point(e){const b=screen.getBoundingClientRect();return {x:(e.clientX-b.left)*w/b.width,y:(e.clientY-b.top)*h/b.height,dx:0,dy:0}}
 screen.onpointerdown=e=>{
  if(e.button!==0||pointer!==null)return;
  pointer=e.pointerId;screen.setPointerCapture(pointer);
  pending||={tool:tool.value,remove:action.value==='remove',width:Number(width.value),points:[]};
  pending.points.push(point(e));draw();
 };
 function update(e){
  const p=point(e),last=pending.points.at(-1);
  if(pending.tool==='pen'){last.dx=p.x-last.x;last.dy=p.y-last.y}
  else if(pending.tool==='line')pending.points[1]=p;
  else if(p.x!==last.x||p.y!==last.y)pending.points.push(p);
 }
 screen.onpointermove=e=>{if(pointer===e.pointerId){update(e);draw()}};
 screen.onpointerup=e=>{if(pointer!==e.pointerId)return;update(e);pointer=null;if(pending.tool!=='pen')commit();draw()};
 screen.onlostpointercapture=screen.onpointercancel=e=>{
  if(pointer!==e.pointerId)return;pointer=null;
  if(pending.tool==='pen')pending.points.pop();
  if(pending.tool!=='pen'||!pending.points.length)pending=null;draw();
 };
 rebuild();draw();
 return {root,get unfinished(){return !!pending},get changed(){return flattened||history.length>0},result:()=>extract(mask)};
}
