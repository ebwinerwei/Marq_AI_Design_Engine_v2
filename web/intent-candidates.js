import {fillFacadePieces} from './facade-skin.js';
import {paintFacadeDetails} from './facade-appearance.js';
import {drawFacadeLogo} from './facade-logo.js';

const node=(tag,text)=>{const el=document.createElement(tag);if(text!=null)el.textContent=text;return el};
const copy=value=>JSON.parse(JSON.stringify(value));

export function elevation(result,face,colors,logo,changed=false){
 const canvas=node('canvas');canvas.width=1000;canvas.height=440;
 canvas.setAttribute('aria-label',face+'面の候補プレビュー');
 const ctx=canvas.getContext('2d'),s=result.faces.find(f=>f.face===face);
 const k=Math.min(950/s.width,390/s.height);
 ctx.fillStyle='#eff3f5';ctx.fillRect(0,0,1000,440);
 ctx.translate((1000-k*s.width)/2,(440-k*s.height)/2);ctx.scale(k,k);
 fillFacadePieces(ctx,result.pieces.filter(p=>p.face===face),colors);
 ctx.beginPath();for(const seam of result.seams||[])if(seam.face===face)
  for(const [a,b] of seam.segments){ctx.moveTo(...a);ctx.lineTo(...b)}
 ctx.strokeStyle='#677783';ctx.lineWidth=.5/k;ctx.stroke();
 paintFacadeDetails(ctx,result.appearance,face);
 for(const label of result.labels.filter(l=>l.face===face)){
  const [x,y]=label.poly[0],w=label.poly[2][0]-x,h=label.poly[2][1]-y;
  if(label.kind==='logo')drawFacadeLogo(ctx,x,y,w,h,label.text,logo(label.asset));
  else{ctx.fillStyle='#15202d';ctx.fillRect(x,y-h*.2,w,h*.2);ctx.fillStyle='white';ctx.font=`bold ${h*.14}px sans-serif`;ctx.textAlign='center';ctx.fillText(label.text,x+w/2,y-h*.04,w*.94)}
 }
 if(changed){
  const panels=new Set(result.intentFacts?.changedPanels||[]);
  ctx.beginPath();for(const seam of result.seams||[])if(seam.face===face&&panels.has(seam.panel))
   for(const [a,b] of seam.segments){ctx.moveTo(...a);ctx.lineTo(...b)}
  ctx.setLineDash([4/k,3/k]);ctx.strokeStyle='#df6700';ctx.lineWidth=1.6/k;ctx.stroke();
 }
 return canvas;
}

// All edits live in this detached dialog. The caller commits only the selected, solved draft.
export function candidateDialog({response,base,face,colors,logo,solve,isCurrent,confirm}){
 const form=confirm.form,previousValidation=form.noValidate;
 // Only the selected, explicitly recalculated candidate is applied. An invalid field
 // in another draft must not block cancellation or adoption of a valid candidate.
 form.noValidate=true;
 const root=node('div');root.className='intent-candidates';
 root.append(node('p',response.source==='ai'?'AIによる設計提案':'ローカルの定型案（AI未使用）'),
  node('p',response.interpretation),node('p',response.scope));
 for(const question of response.questions)root.append(node('p','確認事項：'+question));
 const comparison=node('div');comparison.className='intent-comparison';
 const baseline=node('section');baseline.className='intent-baseline';baseline.append(node('h3','現在の保存版 r'+response.revision),elevation(base,face,colors,logo));
 const options=node('div');comparison.append(baseline,options);root.append(comparison);
 const states=response.candidates.map(c=>({candidate:copy(c),valid:true}));
 let selected=0,closed=false;
 function updateConfirm(){if(!closed)confirm.disabled=!isCurrent()||!states[selected]?.valid}
 states.forEach((state,index)=>{
  const card=node('section');card.className='intent-candidate';
  const label=node('label'),radio=node('input');radio.type='radio';radio.name='intentCandidate';radio.value=index;radio.checked=index===0;
  label.append(radio,document.createTextNode((index===0?'推奨案：':'代替案：')+state.candidate.title));
  radio.onchange=()=>{selected=index;updateConfirm()};
  card.append(label,node('p','設計方針（提案）：'+state.candidate.rationale));
  const view=node('div'),facts=node('p'),issues=node('div'),highlight=node('input');highlight.type='checkbox';
  const highlightLabel=node('label');highlightLabel.append(highlight,document.createTextNode('変更した板をオレンジで表示'));
  function draw(){
   const c=state.candidate,f=c.result.intentFacts;
   view.replaceChildren(elevation(c.result,face,colors,logo,highlight.checked));
   facts.textContent='計算結果：アクセント '+(f.accentMM2/1e6).toFixed(2)+' m² ／ '+
    (f.denominatorMM2?100*f.accentMM2/f.denominatorMM2:0).toFixed(2)+'% ／ 変更 '+f.changedPanels.length+' 枚 ／ 上限 '+f.limitStatus;
   if(f.designVersion===2)facts.textContent+=' ／ 比較元 '+(f.baseAccentMM2/1e6).toFixed(2)+' m² ／ 可視変更 '+(f.changedVisibleMM2/1e6).toFixed(2)+' m² ／ 公式配列との差分 '+(f.officialSequence==='difference'?'あり':'なし')+' ／ ブランド確認前';
   issues.replaceChildren(node('p',c.result.meaning),...c.unmet.map(t=>node('p','確認・未達事項：'+t)));
   for(const region of f.heightRegions||[])issues.append(node('p','高さ範囲 '+(region.top*100).toFixed(0)+'〜'+(region.bottom*100).toFixed(0)+'%：'+(region.before==null?'対象なし':(region.before*100).toFixed(1)+'%')+' → '+(region.actual==null?'対象なし':(region.actual*100).toFixed(1)+'%')+'（'+region.basis+'）'));
  }
  highlight.onchange=draw;draw();card.append(view,highlightLabel,facts,issues);
  const details=node('details');details.append(node('summary','調整する（詳細調整）'));
  details.append(node('p','位置は立面の左端0%、右端100%。変更後は「調整内容を再計算」でプレビューを更新してください。'));
  const draft=copy(state.candidate.draft),inputs=[];
  const error=node('p');error.setAttribute('role','status');
  function invalidate(){state.valid=false;error.textContent='調整内容は未計算です。';updateConfirm()}
  function number(title,item,key,min=0){
   const l=node('label',title+'（%）'),input=node('input');input.type='number';input.min=min;input.max=100;input.step='any';input.value=+(item[key]*100).toFixed(4);
   input.oninput=invalidate;l.append(input);details.append(l);inputs.push(()=>{
    if(input.value===''||!input.checkValidity())throw Error(title+'を確認してください');item[key]=Number(input.value)/100;
   });
  }
  draft.quietIntervals.forEach((q,i)=>{number('余白 '+(i+1)+' 開始',q,'start');number('余白 '+(i+1)+' 終了',q,'end')});
  draft.peaks.forEach((q,i)=>{number('強調 '+(i+1)+' 中心',q,'center');number('強調 '+(i+1)+' 幅',q,'width',.0001);number('強調 '+(i+1)+' 強さ',q,'strength')});
  number('上層への強調加算',draft,'layerBias');
  for(const [i,region] of (draft.heightRegions||[]).entries())for(const [key,title] of Object.entries({start:'左端',end:'右端',top:'上端',bottom:'下端',density:'目標密度'}))number('領域 '+(i+1)+' '+title,region,key);
  if(draft.version===2){
   const label=node('label','全体の強調色面積の方針'),trend=node('select');
   for(const [value,text] of [['reduce','減らす'],['increase','増やす'],['balance','再配置する']]){const option=node('option',text);option.value=value;trend.append(option)}
   trend.value=draft.overallTrend;trend.onchange=()=>{draft.overallTrend=trend.value;invalidate()};label.append(trend);details.append(label);
  }
  const strict=node('input');strict.type='checkbox';strict.checked=draft.strictLayers;strict.disabled=draft.version!==2&&!draft.approvedEditable.length;strict.onchange=invalidate;
  const strictLabel=node('label');strictLabel.append(strict,document.createTextNode('上下の強調モジュールで同じ番手を禁止する'));details.append(strictLabel);
  const recalc=node('button','調整内容を再計算');recalc.type='button';
  recalc.onclick=async()=>{
   recalc.disabled=true;state.valid=false;updateConfirm();
   try{
    inputs.forEach(read=>read());draft.strictLayers=strict.checked;
    if(!isCurrent())throw Error('対象版が変更されました。閉じて再作成してください。');
    error.textContent='調整内容を計算しています…';
    // Disable fields while solving so the preview cannot be mistaken for newer edits.
    const fields=[...details.querySelectorAll('input,select')],disabled=fields.map(f=>f.disabled);fields.forEach(f=>f.disabled=true);
    let result;try{result=await solve(copy(draft))}finally{fields.forEach((f,i)=>f.disabled=disabled[i])}
    if(closed||!isCurrent())return;
    if(result.status!=='feasible')throw Error(result.issues.join(' ／ ')||'条件を満たす候補がありません');
    state.candidate={...state.candidate,draft:copy(draft),result,
     unmet:['手動調整後の案です。設計方針と実際の配色をプレビューで確認してください。',
      ...(result.intentFacts.limitStatus==='未設定'?['アクセント面積の上限は未設定です。']:[])]};
    state.valid=true;error.textContent='再計算しました。プレビューを確認して採用してください。';draw();
   }catch(e){error.textContent=e.message}finally{recalc.disabled=false;updateConfirm()}
  };
  details.append(recalc,error);card.append(details);options.append(card);
 });
 for(const failure of response.failures)root.append(node('p',failure));
 if(!states.length)root.append(node('p','採用できる候補がありません。現在案は保持されています。条件を確認してください。'));
 updateConfirm();
 return {element:root,selected:()=>states[selected]?.valid?states[selected].candidate:null,
  close:()=>{closed=true;confirm.disabled=false;form.noValidate=previousValidation}};
}
