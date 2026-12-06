// Detached drawings: never touch the viewport camera, photo alignment or masks.
import {projectColors} from './view.js';
import {elevation} from './intent-candidates.js';
export function intentImage(result,face,colors,logo){return elevation(result,face,colors,logo).toDataURL('image/png')}
export function conceptFor(spec,candidate){
 const f=candidate.result.intentFacts,reason=candidate.visual?.reason||candidate.rationale;
 return {appearanceKey:JSON.stringify(projectColors(spec)),revision:f.baseRevision,resultId:candidate.result.resultId,name:spec.name,intent:spec.intent,sections:{
  site:'設計者の立地・外観に関する要望：'+spec.intent+'。現場写真・現地視点は本評価に含まれません。',
  client:'要望に対する構成方針：'+candidate.rationale+'。顧客の事業・沿革等の未提示事項は推定していません。',
  facade:reason+'\n計算事実：'+candidate.result.meaning,
  landscape:'建物形状、目地、開口、ロゴおよび固定板を保持しています。'+(f.limitPercent==null?'本案件は数値上限を指定していません。':'本面の案件上限 '+f.limitPercent+'%、分母 '+f.denominator+'。')+' 現地の景観条件は別途確認してください。',
  review:'工程条件を計算照合した比較草案です。P20公式配列適合・ブランド承認を示すものではありません。視覚評価：'+(candidate.visualStatus==='reviewed'?'実施済み。'+(candidate.visual?.caution||''):'未完了。設計者の目視確認が必要です。')+' 保存版の照査で最終判断してください。'
 }};
}
