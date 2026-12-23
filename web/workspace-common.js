export const prefix='/api/made/v1/';
export async function api(route,body){
 const response=await fetch(prefix+route,{method:body===undefined?'GET':'POST',headers:{'X-Made-Request':'1','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 const value=await response.json();if(!response.ok)throw Error(value.error||'処理に失敗しました');return value;
}
export function el(tag,text,attrs={}){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;Object.assign(e,attrs);return e}
export function field(parent,label,value='',type='text'){const l=el('label',label),i=el('input',undefined,{type,value});l.append(i);parent.append(l);return i}
export function button(parent,label,fn){const b=el('button',label,{type:'button'});b.onclick=async()=>{b.disabled=true;try{await fn()}catch(e){message(e.message)}finally{b.disabled=false}};parent.append(b);return b}
export function message(text){document.querySelector('#status').textContent=text}
export async function login(){
 const me=await api('me');if(me.user)return me;
 const host=document.querySelector('#content');host.replaceChildren();host.append(el('h2','メール認証でログイン'));
 const address=field(host,'登録済みメールアドレス','','email'),code=field(host,'認証コード');code.autocomplete='one-time-code';code.inputMode='numeric';
 button(host,'認証コードを送信',async()=>{const r=await api('email-code',{email:address.value});message(r.message)});
 button(host,'ログイン',async()=>{await api('email-login',{email:address.value,code:code.value});location.reload()});
 return null;
}
export function assetURL(wid,id){return prefix+'workspace-asset?wid='+encodeURIComponent(wid)+'&id='+encodeURIComponent(id)}
export function image(url){return new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error('画像を読み込めません'));i.src=url})}
export async function uploadImage(wid,file){
 const url=URL.createObjectURL(file);try{const im=await image(url),scale=Math.min(1,1536/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(im.width*scale));c.height=Math.max(1,Math.round(im.height*scale));c.getContext('2d').drawImage(im,0,0,c.width,c.height);return (await api('workspace-asset',{wid,image:c.toDataURL()})).id}finally{URL.revokeObjectURL(url)}
}
export function download(name,url){const a=el('a',undefined,{href:url,download:name});a.click()}
