// Build controls from existing records so older project fields survive an edit.
const labels={
 name:'案件名',mode:'割付方式',stock:'倉庫用途',pitch:'働き幅（mm）',faces:'立面',floors:'階高（mm）',
 spans:'柱スパン（mm）',features:'構件',kind:'構件種別',poly:'輪郭頂点（X・Y mm）',origin:'立面原点（mm）',
 azimuth:'方位角（°）',parapet:'パラペット高（mm）',limit:'アクセント上限（%）',id:'識別名',
 category:'用途区分',dimensions:'寸法（幅・高さ・奥行 mm）',wall:'壁の色',floor:'床の色',accent:'アクセント色',
 lighting:'照明',sign:'サイン',review:'照査',version:'版',source:'出典',products:'製品',prices:'単価',
 manualHours:'手作業時間（h）',systemHours:'システム利用時間（h）',hourlyRate:'時間単価（円/h）',
 manualVendor:'手作業の外注費（円）',systemVendor:'システム利用時の外注費（円）',running:'運用費（円）',
 manualDays:'手作業日数（日）',systemDays:'システム利用日数（日）',investment:'初期投資（円）'
};
export function propertyForm(data,readonly=false){
 const element=document.createElement('div'),changes=[];
 function fill(parent,obj){
  for(const [key,value] of Object.entries(obj)){
   // Source records and anchor metadata are edited only in the height workflow.
   if(key==='heightEdit'||key==='heightAnchor')continue;
   const title=Array.isArray(obj)?String(Number(key)+1):labels[key]||key;
   if(value!==null&&typeof value==='object'){
    const group=document.createElement('details'),summary=document.createElement('summary');
    summary.textContent=title;group.append(summary);parent.append(group);
    group.addEventListener('toggle',()=>{if(group.open&&group.childElementCount===1)fill(group,value)});
    continue;
   }
   const label=document.createElement('label'),input=document.createElement('input');
   label.textContent=title;label.append(input);parent.append(label);input.disabled=readonly;
   input.type=typeof value==='boolean'?'checkbox':typeof value==='number'?'number':'text';
   if(input.type==='number')input.step='any';
   if(input.type==='checkbox')input.checked=value;else input.value=value??'';
   changes.push(()=>{
    if(!input.checkValidity()||(input.type==='number'&&!input.value))throw Error(title+'を確認してください');
    if(input.type==='checkbox')obj[key]=input.checked;
    else if(input.type==='number')obj[key]=input.valueAsNumber;
    else if(value!==null||input.value!=='')obj[key]=value===null&&Number.isFinite(Number(input.value))?Number(input.value):input.value;
   });
  }
 }
 fill(element,data);
 return {element,read(){changes.forEach(apply=>apply());return data}};
}
