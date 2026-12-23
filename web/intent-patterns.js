import {elevation} from './intent-candidates.js';
import {previewPattern3D} from './view.js';
const node=(tag,text)=>{const el=document.createElement(tag);if(text!=null)el.textContent=text;return el};
const button=(text,fn)=>{const b=node('button',text);b.type='button';b.onclick=fn;return b};
export function patternDialog({run,base,spec,face,colors,logo,confirm,isCurrent,reference,retryReview,allowVariations=true,canAdopt=true,removeCandidate,stopReview}){
 const root=node('div');root.className='intent-patterns';
 root.append(node('p',run.response.interpretation),node('p',run.response.scope));
 const notice=node('p');notice.setAttribute('role','status');root.append(notice);
 const retry=button('視覚確認を再試行（追加API処理）',()=>{retry.hidden=true;retryReview()});retry.hidden=true;root.append(retry);
 const stop=stopReview?button('視覚評価を中止',stopReview):null;if(stop){stop.hidden=true;root.append(stop)}
 const original=node('section');original.append(node('h3','比較元 r'+run.response.revision),elevation(base,face,colors,logo));root.append(original);
 const refs=node('div'),referenceView=node('div');root.append(refs,referenceView);
 if(reference)for(const [mode,title] of [[spec.mode==='H'?'H':'V','P.20公式配列と比較'],['wave','縦貼3ステップと比較']]){
  refs.append(button(title,async()=>{try{
   if(mode==='wave'&&spec.mode==='H'&&!window.confirm('縦貼へ変える比較副本を表示します。現在の板割と作業案は変更しません。'))return;
   const result=await reference(mode);if(!isCurrent())return;
   referenceView.replaceChildren(node('p',title+'（読み取り専用の比較副本）'),elevation(result,face,colors,logo));
  }catch(e){notice.textContent=e.message}}));
 }
 const board=node('div');board.className='pattern-board';const comparison=node('div');comparison.className='pattern-comparison';comparison.append(original,board);root.append(comparison);
 let selected=0,action=null,closed=false;
 const candidates=run.response.candidates;
 const renders=[];
 candidates.forEach((c,i)=>{
  const card=node('section');card.className='pattern-card';const label=node('label'),radio=node('input');
  radio.type='radio';radio.name='patternCandidate';radio.checked=i===0;radio.onchange=()=>{selected=i;action=null};label.append(radio,document.createTextNode(c.title));card.append(label);
  const why=node('p',c.rationale),view=node('div'),state=node('p'),facts=c.result.intentFacts;
  let dimension=2,highlight=false;
  const draw=()=>view.replaceChildren(dimension===2?elevation(c.result,face,colors,logo,highlight):previewPattern3D(spec,c.result,logo));draw();
  if(!allowVariations&&c.visual?.reason&&c.rationale!==c.visual.reason)card.append(node('p',c.rationale));
  card.append(why,view,node('p','アクセント '+(facts.baseAccentMM2/1e6).toFixed(2)+' → '+(facts.accentMM2/1e6).toFixed(2)+' m² ／ '+(100*facts.accentMM2/(facts.denominatorMM2||1)).toFixed(2)+'% ／ 可視変更 '+facts.changedPanels.length+'枚'),
   ...c.unmet.map(text=>node('p',text)),node('p',facts.limitPercent==null?'色率制限：なし（案件未指定）':'案件の上限：'+facts.limitPercent+'%（'+facts.denominator+'）'),state);
  card.append(button('2D / 3D',()=>{dimension=dimension===2?3:2;draw()}),button('変更箇所',()=>{highlight=!highlight;dimension=2;draw()}),button('拡大',()=>{card.classList.toggle('pattern-expanded')}));
  if(canAdopt)card.append(button('この案を採用',()=>{selected=i;action=null;confirm.click()}));
  if(removeCandidate)card.append(button('この候補を履歴から削除',async e=>{
   const trigger=e.currentTarget;trigger.disabled=true;
   try{await removeCandidate(c)}catch(err){notice.textContent=err.message}finally{trigger.disabled=false}
  }));
  if(allowVariations)for(const text of ['この方向で別案','方向・リズムを変える','強調を強く','強調を弱く'])card.append(button(text,()=>{selected=i;action={variation:c.title+'：'+c.rationale+'。追加要望：'+text};confirm.click()}));
  renders.push(()=>{state.textContent='形状・固定条件：確認済み ／ P.18標準図块：'+(c.result.moduleIntegrity?.status==='passed'?'適合':'旧版・未復核')+' ／ 配置：'+(c.result.patternCheck?.status==='passed'?'確認済み':'旧版・未復核')+' ／ P.20：'+(facts.officialSequence==='same'?'一致':'独自提案')+' ／ 視覚評価：'+(c.visualStatus==='reviewed'?'完了':run.status==='reviewFailed'?'取得失敗（採用可）':['stopped','interrupted'].includes(run.status)?'未完了（草案を採用可）':!allowVariations?'未評価':'確認中（草案を採用可）');why.textContent=c.visual?.reason||c.rationale;if(c.result.patternCheck)state.textContent+=' ／ '+c.result.patternCheck.note+(spec.mode==='H'?'（横ライン上限 '+c.result.patternCheck.policy.maxHorizontalModules+' モジュール／設計設定）':'');if(c.visual?.caution)state.textContent+=' ／ '+c.visual.caution});board.append(card);
 });
 for(const failure of run.response.failures)root.append(node('p',failure));
 confirm.disabled=canAdopt&&!candidates.length;
 function update(next){
  if(closed)return;
  run=next;
  for(const c of candidates){
   const other=next.response.candidates?.find(v=>v.candidateId===c.candidateId);
   if(other){c.visual=other.visual;c.visualStatus=other.visualStatus}
  }
  renders.forEach(fn=>fn());
  retry.hidden=!retryReview||next.status!=='reviewFailed'||(next.provenance?.reviewAttempts||0)>=2;
  const evaluating=['reviewQueued','reviewing'].includes(next.status);
  if(stop)stop.hidden=!evaluating;
  const stage={reviewQueued:'AIによる視覚評価を待っています…',reviewing:'AIが生成案を視覚評価しています。',complete:'AIの視覚評価が完了しました。'};
  let message=next.error||stage[next.status]||'';
  if(evaluating&&!allowVariations)message+='（履歴を開いた時点）';
  if(candidates.length){
   message+=(message?' ':'')+'保存済み '+candidates.length+'案。'+(canAdopt?'比較・採用できます。':'比較できます。');
  }else if(!message)message='現在の条件で採用できる候補はありません。';
  notice.classList.toggle('pattern-working',allowVariations&&evaluating);
  if(notice.textContent!==message)notice.textContent=message;
 }

 update(run);
 return {element:root,update,connectionLost:()=>{notice.classList.remove('pattern-working');notice.textContent='進捗を取得できません。再接続を待っています…'},selected:()=>action||candidates[selected],close:()=>{closed=true;confirm.disabled=false}};
}
