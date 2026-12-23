import {api,el,field,button,message,login} from './workspace-common.js';
const host=document.querySelector('#content'),wid=new URLSearchParams(location.search).get('wid');
function link(parent,label,url){parent.append(el('a',label,{href:url}))}
async function start(){
 const me=await login();if(!me)return;
 button(document.querySelector('#account'),'ログアウト',async()=>{await api('logout',{});location.reload()});
 if(!wid){
  const list=await api('workspaces');host.append(el('h1','プロジェクト一覧'));
  for(const w of list.items){const box=el('section');box.append(el('h2',w.name),el('p',w.managed?`${w.start} ～ ${w.end} ／ ${w.active?'有効':'停止・アーカイブ'}`:'既存案件（利用期間・メンバーを設定して管理を開始）'));link(box,'開く',!w.managed&&!list.glp?'index.html?pid='+w.id:'?wid='+w.id);host.append(box)}
  if(list.glp){const box=el('section');box.append(el('h2','新規プロジェクト'));const name=field(box,'案件名'),start=field(box,'開始日','','date'),end=field(box,'終了日','','date');button(box,'プロジェクトを作成',async()=>{const w=await api('workspace-new',{name:name.value,start:start.value,end:end.value});location.href='?wid='+w.id});host.append(box)}
  return;
 }
 const data=await api('workspace?wid='+wid),w=data.workspace,m=data.permission;
 link(host,'← プロジェクト一覧','workspaces.html');host.append(el('h1',w.name),el('p',`${w.start||'未設定'} ～ ${w.end||'未設定'} ／ ${w.active?'有効':'停止'}`));
 if(m.role==='glp'){
  const box=el('section');box.append(el('h2','利用期間・プロジェクト設定'));
  const name=field(box,'案件名',w.name),start=field(box,'開始日',w.start||'','date'),end=field(box,'終了日',w.end||'','date'),active=field(box,'プロジェクトを有効にする','','checkbox');active.checked=!!w.active;
  box.append(el('p','停止・アーカイブすると建築会社の全メンバーがアクセスできなくなります。データは削除しません。'));
  button(box,'設定を保存',async()=>{await api('workspace-update',{wid,name:name.value,start:start.value,end:end.value,active:active.checked,version:w.version});location.reload()});host.append(box);
 }
 const buildings=el('section');buildings.append(el('h2','建築一覧'));
 for(const b of data.buildings){const row=el('p');link(row,`${b.name} · r${b.head}`,`index.html?pid=${b.id}&wid=${wid}`);buildings.append(row)}
 if(m.caps.includes('edit')){const name=field(buildings,'追加する棟名');button(buildings,'建物を追加',async()=>{const b=await api('workspace-building',{wid,name:name.value});location.href=`index.html?pid=${b.id}&wid=${wid}`})}
 link(buildings,'全体配置・実景合成',`workspace-scene.html?wid=${wid}`);host.append(buildings);
 if(!['glp','manager'].includes(m.role))return;
 const members=el('section');members.append(el('h2','プロジェクトメンバー'),el('p','同じメールアドレスを指定すると権限を更新します。会社管理者は自社の一般メンバーのみ変更できます。'));
 const address=field(members,'メールアドレス','','email'),company=field(members,'契約会社名',m.company);company.disabled=m.role==='manager';
 const role=el('select');role.add(new Option('一般メンバー','member'));if(m.role==='glp')role.add(new Option('建築会社管理者','manager'));members.append(role);
 const caps={};for(const [k,t] of [['edit','設計・配置を編集'],['ai','AI機能を使用'],['export','成果物を出力'],['review','設計照査・承認']])caps[k]=field(members,t,'','checkbox');
 const active=field(members,'メンバーを有効にする','','checkbox');active.checked=true;
 button(members,'追加・権限を保存',async()=>{await api('workspace-member',{wid,email:address.value,company:company.value,role:role.value,caps:Object.keys(caps).filter(k=>caps[k].checked),active:active.checked});location.reload()});
 const table=el('table');for(const member of data.members){const tr=el('tr');for(const value of [member.email,member.company,member.role==='manager'?'会社管理者':'一般',member.active?'有効':'停止'])tr.append(el('td',value));const td=el('td');button(td,'設定を読み込む',()=>{address.value=member.email;company.value=member.company;role.value=member.role;active.checked=!!member.active;for(const k in caps)caps[k].checked=JSON.parse(member.caps).includes(k)});tr.append(td);table.append(tr)}members.append(table);host.append(members);
}
start().catch(e=>message(e.message));
