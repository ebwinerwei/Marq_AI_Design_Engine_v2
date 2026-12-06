import {elevation} from './intent-candidates.js';

const node=(tag,text)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;return e};
const names={berth:'バース扉',entrance:'入口',band:'連窓',opening:'開口',logo:'ロゴ',smoke:'排煙窓',equipment:'設備・外階段',future:'将来開口',ramp:'ランプ腰壁',road:'軒下車路',column:'柱',slope:'斜路',return:'雁行小面',notch:'切欠き'};
export function heightDialog({catalog,spec,face,floors,parapet,call,context,confirm,isCurrent,colors,logo}){
 const root=node('section');root.className='height-editor';let latest=null,epoch=0,closed=false;
 const heading=node('p','元版を保持し、新寸法の基準案を作成します。案件の配色は基準案として再計算され、旧AI配色・評価・モジュール調整は引き継ぎません。AIは自動送信しません。');root.append(heading);
 const line=(title,input)=>{const label=node('label',title);label.append(input);root.append(label);return input};
 const input=(id,value)=>{const e=node('input');e.id=id;e.value=value;return e};
 const floorInput=line('選択面の各階高（1階から、mm）',input('heightFloors',floors.join(',')));
 const paraInput=line('選択面のパラペット高さ（mm）',input('heightParapet',parapet));paraInput.type='number';paraInput.min=0;
 root.append(node('p','変更範囲を選択してください。初期選択は現在面のみです。連続展開グループは同じ階高が必要です。'));
 const selections=[];
 for(const f of catalog.faces){
  const field=node('fieldset'),legend=node('legend'),enabled=node('input');enabled.type='checkbox';enabled.checked=f.face===face;enabled.dataset.heightFace=f.face;
  const label=node('label',`${f.face} ／ 元高さ ${f.floors.reduce((a,b)=>a+b,0)+f.parapet} mm ／ グループ ${f.group}`);label.prepend(enabled);legend.append(label);field.append(legend);
  const body=node('div');body.hidden=!enabled.checked;const anchors=[];
  for(const feat of f.features){
   const row=node('div');row.className='height-anchor';const title=node('span',`${names[feat.kind]||feat.kind} ${feat.name} ／ 底端高さ ${feat.bottom.toLocaleString()} mm${feat.suggested?'（基準は提案です）':''}`);
   const mode=node('select');mode.dataset.heightAnchor=`${f.face}:${feat.index}`;mode.setAttribute('aria-label',`${f.face} ${feat.name} 高さ基準`);
   for(const [v,t] of [['base','外壁下端からの高さを保持'],['floor','指定階からの高さを保持'],['top','外壁上端からの距離を保持'],['coordinate','現在の上端座標を保持']])mode.add(new Option(t,v));mode.value=feat.anchor.mode;
   const level=node('select');level.setAttribute('aria-label',`${f.face} ${feat.name} 基準階`);level.dataset.heightFloor=`${f.face}:${feat.index}`;
   f.floors.forEach((_,i)=>level.add(new Option(`${i+1}F`,i+1)));level.value=feat.anchor.floor||1;level.hidden=mode.value!=='floor';
   mode.onchange=()=>{level.hidden=mode.value!=='floor';invalidate()};level.onchange=invalidate;
   row.append(title,mode,level);body.append(row);anchors.push({feat,mode,level});
  }
  field.append(body);root.append(field);selections.push({f,enabled,anchors});enabled.onchange=()=>{body.hidden=!enabled.checked;invalidate()};
 }
 const release=node('input');release.type='checkbox';release.id='heightRelease';
 if(catalog.locks.length)line('選択面の旧単板固定を解除する（対応しない固定がある場合のみ選択）',release);
 const baseline=node('input');baseline.type='checkbox';baseline.id='heightBaseline';line('元版を残して、新寸法の基準案へ変更することを確認しました',baseline);
 const acknowledge=node('input');acknowledge.type='checkbox';acknowledge.id='heightAcknowledge';line('プレビューに表示された高さ差・重なり等の確認事項を確認しました',acknowledge);
 const preview=node('button','寸法変更をプレビュー');preview.type='button';preview.id='heightPreview';const detail=node('div');detail.id='heightDetails';detail.setAttribute('role','status');root.append(preview,detail);
 function invalidate(){epoch++;latest=null;confirm.disabled=true;detail.replaceChildren(node('p','未計算です。「寸法変更をプレビュー」で確認してください。'))}
 floorInput.oninput=paraInput.oninput=baseline.onchange=acknowledge.onchange=release.onchange=invalidate;
 function request(){
  const h=floorInput.value.split(/[,、，]/).map(v=>v.trim()?Number(v):NaN),p=paraInput.value.trim()?Number(paraInput.value):NaN;
  if(!h.length||h.some(v=>!Number.isFinite(v)||v<=0)||!Number.isFinite(p)||p<0)throw Error('階高は正の数、パラペットは0以上で指定してください');
  const selected=selections.filter(v=>v.enabled.checked);
  return {faces:selected.map(({f,anchors})=>({id:f.face,floors:h,parapet:p,anchors:anchors.map(({feat,mode,level})=>({index:feat.index,hash:feat.hash,mode:mode.value,floor:mode.value==='floor'?Number(level.value):null}))})),releaseLocks:release.checked?catalog.locks.filter(k=>selected.some(({f})=>k.slice(0,k.lastIndexOf('/'))===f.face)):[],acceptBaseline:baseline.checked,acknowledgeWarnings:acknowledge.checked};
 }
 preview.onclick=async()=>{
  invalidate();const ticket=epoch;preview.disabled=true;detail.textContent='寸法・構件・標準モジュールを確認中…';
  try{
   const out=await call('height-preview',{...context,request:request()});if(closed||ticket!==epoch||!isCurrent())return;
   latest=out;detail.replaceChildren(node('h3','新旧の寸法と構件位置'));
   for(const f of catalog.faces){const v=out.heights[f.face];detail.append(node('p',`${f.face}：${f.floors.reduce((a,b)=>a+b,0)+f.parapet} → ${v.floors.reduce((a,b)=>a+b,0)+v.parapet} mm ／ 各階高 ${f.floors.join('・')} → ${v.floors.join('・')} ／ パラペット ${f.parapet} → ${v.parapet}`))}
   for(const m of out.moves)detail.append(node('p',`${m.face} ${names[m.kind]||m.kind} ${m.index+1}：Y移動 ${m.deltaY} mm ／ 底端高さ ${m.oldBottom} → ${m.newBottom} mm（寸法維持）`));
   for(const warning of out.warnings)detail.append(node('p','確認事項：'+warning));
   detail.append(node('p','配色：寸法変更後の基準案・AI再提案前 ／ P.18標準図块：確認済み'));
   if(out.result.patternCheck.issues.length)detail.append(node('p','配置診断（公式配列は自動変更しません）：'+[...new Set(out.result.patternCheck.issues.map(i=>i.message))].join(' ／ ')));
   for(const changed of out.spec.faces.filter(f=>out.moves.some(m=>m.face===f.id)||request().faces.some(v=>v.id===f.id))){
    detail.append(node('h4',changed.id+'：元版／新寸法基準案'));
    const pair=node('div');pair.className='height-comparison';pair.append(elevation(catalog.base,changed.id,colors(spec),logo),elevation(out.result,changed.id,colors(out.spec),logo));detail.append(pair);
    detail.append(node('p','構件位置の同尺度比較（外壁下端基準）：青灰破線＝元版、橙実線＝変更後'),overlay(changed.id,out));
   }
   confirm.disabled=!out.canApply;
   if(!out.canApply)detail.append(node('p','基準案への変更、および確認事項がある場合はその確認欄を選び、プレビューを更新してください。'));
  }catch(e){if(!closed&&ticket===epoch)detail.textContent=e.message}finally{preview.disabled=false}
 };
 function overlay(fid,out){
  const c=node('canvas');c.width=1000;c.height=440;const ctx=c.getContext('2d'),a=catalog.base.faces.find(f=>f.face===fid),b=out.result.faces.find(f=>f.face===fid),H=Math.max(a.height,b.height),k=Math.min(950/a.width,390/H),x=(1000-a.width*k)/2,y=(440-H*k)/2;
  ctx.translate(x,y);ctx.scale(k,k);ctx.lineWidth=1.4/k;
  for(const [old,h,color] of [[true,a.height,'#506e88'],[false,b.height,'#e97500']]){
   ctx.strokeStyle=color;ctx.setLineDash(old?[5/k,4/k]:[]);ctx.strokeRect(0,H-h,a.width,h);
   for(const m of out.moves.filter(m=>m.face===fid)){ctx.beginPath();(old?m.oldPoly:m.newPoly).forEach(([u,v],i)=>i?ctx.lineTo(u,v+H-h):ctx.moveTo(u,v+H-h));ctx.closePath();ctx.stroke()}
  }return c;
 }
 confirm.disabled=true;
 return {element:root,value:()=>latest,close:()=>{closed=true;epoch++;confirm.disabled=false}};
}
