import {drawFacadeLogo} from './facade-logo.js';
import * as T from 'three';
import {addAppearance} from './facade-appearance.js';
import {addFacadePanels} from './facade-skin.js';
import {SoftwareRenderer} from './software-renderer.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {normalizeStaticModel} from './rendering-fixes.js';
export const colors={Silver:'#bec5cc','Slate Navy':'#607895',White:'#f8f8f5','Dark Gray':'#44433f','Electric Blue':'#0744f7','Medium Gray':'#898782',Column:'#353431'};
export const accentFinish=stock=>stock==='cs'?'White':'Slate Navy';
export function projectColors(project){
 return {...colors,Silver:project.silverHex||'#E0E1E5',[accentFinish(project.stock)]:project.accentHex||colors[accentFinish(project.stock)]};
}
const target=document.querySelector('#viewport');
let renderer,camera,scene,orbit,sun,ambient,skin,model,ground,pick,modelKey,interior,first=true,last=[];
const rad=d=>d*Math.PI/180;
export function point(f,h,u,v){let a=rad(f.azimuth||0),o=f.origin||[0,0,0];return new T.Vector3((o[0]+u*Math.cos(a))/1000,(o[1]+h-v)/1000,(o[2]+u*Math.sin(a))/1000)}
function init(){
 if(renderer)return;
 try{renderer=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true})}catch{renderer=new SoftwareRenderer()}renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.shadowMap.enabled=true;target.replaceChildren(renderer.domElement);
 scene=new T.Scene();camera=new T.PerspectiveCamera(40,1,.1,3000);orbit=new OrbitControls(camera,renderer.domElement);orbit.addEventListener('change',render);
 ambient=new T.HemisphereLight(0xffffff,0xb1c2cb,2.1);sun=new T.DirectionalLight(0xfff5df,2);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);
 sun.shadow.normalBias=.04;sun.shadow.bias=-.0001;
 Object.assign(sun.shadow.camera,{left:-130,right:130,top:130,bottom:-130,far:650});scene.add(ambient,sun);
 ground=new T.Mesh(new T.PlaneGeometry(1200,1200),new T.MeshStandardMaterial({color:0xd0d6d7}));ground.rotation.x=-Math.PI/2;ground.position.y=-.025;ground.receiveShadow=true;scene.add(ground);
 renderer.domElement.addEventListener('click',e=>{
  if(!pick||!model)return;
  const b=renderer.domElement.getBoundingClientRect(),ray=new T.Raycaster();ray.setFromCamera(new T.Vector2((e.clientX-b.left)/b.width*2-1,1-(e.clientY-b.top)/b.height*2),camera);
  const hit=ray.intersectObject(model,true)[0];if(hit)pick(hit);
 });
 new ResizeObserver(render).observe(target);
}
function clear(group){if(!group)return;scene.remove(group);group.traverse(m=>{m.geometry?.dispose();if(m.material){for(const v of [].concat(m.material)){v.map?.dispose();v.dispose()}}})}
function frame(group){const box=new T.Box3().setFromObject(group);if(box.isEmpty())return;const center=box.getCenter(new T.Vector3()),s=box.getSize(new T.Vector3()).length();orbit.target.copy(center);camera.position.copy(center).add(new T.Vector3(.74,.45,1).multiplyScalar(Math.max(5,s*.95)));camera.far=Math.max(3000,s*14);camera.updateProjectionMatrix();orbit.update()}
export function frameBuilding(){if(skin){frame(skin);render()}}
export function render(){if(!renderer||!target.clientWidth||!target.clientHeight)return;const w=target.clientWidth,h=target.clientHeight;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();renderer.render(scene,camera)}
function label(text,kind,f,h,poly){
 const lo=poly[0],hi=poly[2];const w=Math.abs(hi[0]-lo[0])/1000,hh=Math.abs(hi[1]-lo[1])/1000;
 const logo=kind==='logo',c=document.createElement('canvas');c.width=512;c.height=160;
 if(logo){
  const scale=768/Math.max(w,hh);c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(hh*scale));
  drawFacadeLogo(c.getContext('2d'),0,0,c.width,c.height,text);
 }else{
  const ctx=c.getContext('2d');ctx.fillStyle='#14191c';ctx.fillRect(0,0,512,160);
  ctx.fillStyle='white';ctx.font='bold 100px sans-serif';ctx.textAlign='center';ctx.fillText(text,256,116,500);
 }
 const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;
 const mesh=new T.Mesh(new T.PlaneGeometry(w,hh),new T.MeshBasicMaterial({map:tex,side:T.DoubleSide,transparent:logo,alphaTest:logo ? .01 : 0,polygonOffset:true,polygonOffsetFactor:-5}));
 mesh.material.userData.facadeLogo=logo;
 mesh.material.userData.surfaceCenter=point(f,h,f.spans.reduce((sum,width)=>sum+width,0)/2,h/2);
 mesh.position.copy(point(f,h,(lo[0]+hi[0])/2,(lo[1]+hi[1])/2-(kind==='berth'?(hi[1]-lo[1])*.6:0)));mesh.rotation.y=-rad(f.azimuth||0);if(kind==='berth')mesh.scale.y=.2;return mesh;
}
export function draw3(p,r,assetURL){
 init();clear(skin);skin=new T.Group();const faces=new Map(p.faces.map(f=>[f.id,f])),hs=new Map(r.faces.map(f=>[f.face,f.height]));
 const env=renderer.isSoftware?null:panelReflection().texture,anisotropy=renderer.capabilities.getMaxAnisotropy();
 addFacadePanels(skin,p,r,projectColors(p),renderer.capabilities.maxTextureSize||3072,anisotropy,point,renderer.isSoftware,env);
 addAppearance(skin,r.appearance,faces,hs,point,env,anisotropy,renderer.isSoftware);
 for(const mark of r.labels){
  const m=label(mark.text,mark.kind,faces.get(mark.face),hs.get(mark.face),mark.poly);skin.add(m);
  if(mark.asset&&assetURL){
   const group=skin;
   new T.ImageLoader().load(assetURL(mark.asset),im=>{
    if(skin!==group)return;
    const tex=m.material.map,canvas=tex.image,ctx=canvas.getContext('2d');
    ctx.clearRect(0,0,canvas.width,canvas.height);drawFacadeLogo(ctx,0,0,canvas.width,canvas.height,mark.text,im);
    tex.needsUpdate=true;render();
   });
  }
 }
 scene.add(skin);if(first){frame(skin);first=false}lighting(p.light);if(renderer.isSoftware)renderer.last=0;render();
}
export function lighting(l={}){if(!renderer)return;ambient.intensity=+(l.ambient??2.5);sun.position.set(160*Math.sin(rad(l.az??42))*Math.cos(rad(l.alt??45)),160*Math.sin(rad(l.alt??45)),160*Math.cos(rad(l.az??42))*Math.cos(rad(l.alt??45)));sun.castShadow=l.shadow!==false;sun.color.set(l.sky==='dusk'?0xffbb88:0xffffff);sun.intensity=l.sky==='night'?.5:2;renderer.setClearColor(l.sky==='night'?0x25384c:l.sky==='dusk'?0xe0c5b6:0xdce7ee,1);render()}
export async function loadModel(bytes,name,key,transform){
 init();const manager=new T.LoadingManager();manager.setURLModifier(u=>/^(data:|blob:)/.test(u)?u:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==');
 let obj=/\.fbx$/i.test(name)?new FBXLoader(manager).parse(bytes,''):(await new GLTFLoader(manager).parseAsync(bytes,'')).scene;
 let tris=0;obj.traverse(m=>{if(m.isMesh)tris+=(m.geometry.index?.count??m.geometry.attributes.position.count)/3});if(renderer.isSoftware&&tris>30000)throw Error('互換3D表示は3万三角形までです。現在の工程立面を軽量モデルとして表示します。');if(tris>500000)throw Error('50万三角形を超えています');
 const prep=normalizeStaticModel(obj);clear(model);model=new T.Group();model.add(prep.group);scene.add(model);modelKey=key;
 if(transform){model.position.fromArray(transform.position);model.rotation.y=transform.angle;model.scale.setScalar(transform.scale)}
 frame(model);render();return prep.report;
}
export function calibration(f,H,done,status){if(!model)throw Error('先に3Dモデルを読み込んでください');skin.visible=false;last=[];render();
 pick=hit=>{const pos=hit.object.geometry.attributes.position;const choices=[hit.face.a,hit.face.b,hit.face.c].map(i=>new T.Vector3().fromBufferAttribute(pos,i).applyMatrix4(hit.object.matrixWorld));choices.sort((a,b)=>a.distanceToSquared(hit.point)-b.distanceToSquared(hit.point));last.push(choices[0]);if(last.length===1){status('続いて同じ壁の右下端を選択してください');return}
 const a=last[0],b=last[1],v=b.clone().sub(a);try{
 if(Math.hypot(v.x,v.z)<.001)throw Error('異なる2点を指定してください');
 const width=f.spans.reduce((s,v)=>s+v,0)/1000,ratio=width/Math.hypot(v.x,v.z),delta=Math.atan2(v.z,v.x)-rad(f.azimuth||0);
 const dest=point(f,H,0,H);model.position.sub(a).multiplyScalar(ratio).applyAxisAngle(new T.Vector3(0,1,0),delta).add(dest);model.scale.multiplyScalar(ratio);model.rotation.y+=delta;
 done({key:modelKey,position:model.position.toArray(),angle:model.rotation.y,scale:model.scale.x});
 }finally{pick=null;skin.visible=true;render()}};status('モデル上で対象壁の左下端を選択してください')}
export function capture(transparent=false){init();if(transparent){ground.visible=false;renderer.setClearAlpha(0)}renderer.last=0;renderer.render(scene,camera);const url=renderer.domElement.toDataURL();if(transparent){ground.visible=true;renderer.setClearAlpha(1)}render();return url}
// A neutral sky/horizon reflection for coated panels in the viewport and site-photo captures.
let panelEnvironment;
function panelReflection(){
 if(panelEnvironment)return panelEnvironment;
 const sky=document.createElement('canvas');sky.width=256;sky.height=128;
 const ctx=sky.getContext('2d'),gradient=ctx.createLinearGradient(0,0,0,128);
 for(const [height,color] of [[0,'#8099b0'],[.42,'#d5e2e9'],[.49,'#fffaf0'],[.54,'#848786'],[1,'#6c6864']])gradient.addColorStop(height,color);
 ctx.fillStyle=gradient;ctx.fillRect(0,0,256,128);
 // A bright sky opening and a shaded horizon give each wall a different reflection as the camera turns.
 for(const [x,y,r,color] of [[72,47,50,'rgba(255,252,235,.95)'],[181,69,48,'rgba(49,66,82,.85)']]){
  const patch=ctx.createRadialGradient(x,y,0,x,y,r);
  patch.addColorStop(0,color);patch.addColorStop(1,'transparent');
  ctx.fillStyle=patch;ctx.fillRect(x-r,y-r,2*r,2*r);
 }
 const tex=new T.CanvasTexture(sky);tex.mapping=T.EquirectangularReflectionMapping;tex.colorSpace=T.SRGBColorSpace;
 const generator=new T.PMREMGenerator(renderer);
 try{panelEnvironment=generator.fromEquirectangular(tex)}finally{generator.dispose();tex.dispose()}
 return panelEnvironment;
}
// Copy the transparent frame before restoring the regular 3D viewport.
export function captureAlignmentLayer(){
 init();scene.updateMatrixWorld(true);camera.updateMatrixWorld(true);
 const sourceWidth=renderer.domElement.width,sourceHeight=renderer.domElement.height;
 const bounds=new T.Box3();
 for(const group of [skin,model])if(group?.visible)group.traverseVisible(object=>{
  if(!object.isMesh)return;
  object.geometry.computeBoundingBox();
  bounds.union(object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld));
 });
 let left=0,right=sourceWidth,top=0,bottom=sourceHeight;
 if(!bounds.isEmpty())for(const horizontal of [bounds.min.x,bounds.max.x])for(const vertical of [bounds.min.y,bounds.max.y])for(const depth of [bounds.min.z,bounds.max.z]){
  const corner=new T.Vector3(horizontal,vertical,depth).applyMatrix4(camera.matrixWorldInverse);
  if(corner.z>=-camera.near)throw Error('視点が建物に近すぎます。全周3Dで建物から少し離して再合成してください');
  corner.applyMatrix4(camera.projectionMatrix);
  const pixelX=(corner.x+1)*sourceWidth/2,pixelY=(1-corner.y)*sourceHeight/2;
  left=Math.min(left,Math.floor(pixelX)-8);right=Math.max(right,Math.ceil(pixelX)+8);
  top=Math.min(top,Math.floor(pixelY)-8);bottom=Math.max(bottom,Math.ceil(pixelY)+8);
 }
 const captureWidth=right-left,captureHeight=bottom-top;
 const limit=Math.min(4096,renderer.capabilities.maxTextureSize||4096);
 const reduction=Math.min(1,limit/captureWidth,limit/captureHeight);
 const pixelRatio=renderer.isSoftware?1:renderer.getPixelRatio();
 const captureCamera=camera.clone();
 captureCamera.setViewOffset(sourceWidth,sourceHeight,left,top,captureWidth,captureHeight);
 captureCamera.aspect=camera.aspect;captureCamera.updateProjectionMatrix();
 const layer=document.createElement('canvas');
 const visible=ground.visible,alpha=renderer.getClearAlpha();
 try{
  renderer.setSize(Math.max(1,Math.floor(captureWidth*reduction))/pixelRatio,Math.max(1,Math.floor(captureHeight*reduction))/pixelRatio,false);
  layer.width=renderer.domElement.width;layer.height=renderer.domElement.height;
  layer.alignmentFrame={x:-left*layer.width/captureWidth,y:-top*layer.height/captureHeight,
   width:sourceWidth*layer.width/captureWidth,height:sourceHeight*layer.height/captureHeight,sourceWidth,sourceHeight};
  ground.visible=false;renderer.setClearAlpha(0);renderer.last=0;renderer.render(scene,captureCamera);
  layer.getContext('2d').drawImage(renderer.domElement,0,0);
 }finally{
  renderer.setSize(sourceWidth/pixelRatio,sourceHeight/pixelRatio,false);
  ground.visible=visible;renderer.setClearAlpha(alpha);renderer.last=0;render();
 }
 return layer;
}
export function getCamera(){return camera?{position:camera.position.toArray(),target:orbit.target.toArray()}:null}
export function setCamera(v){if(camera&&v){camera.position.fromArray(v.position);orbit.target.fromArray(v.target);orbit.update();if(renderer.isSoftware)renderer.last=0;render()}}
export function resetModel(){if(renderer){clear(model);clear(interior);model=interior=null;pick=null;first=true}}
export function capturePass(which){
 init();if(which==='siteDepth'&&(interior||pick||!skin?.visible))throw Error('全周 3D で外観表示に戻り、面の指定を完了してください');if(renderer.isSoftware)throw Error('深度・IDパスはWebGL対応端末で出力してください');const originals=[],was=renderer.getClearColor(new T.Color()),alpha=renderer.getClearAlpha(),oldGround=ground.visible;
 ground.visible=false;renderer.setClearColor(0,0);const wasModel=model?.visible;
 if(which==='finish'&&model)model.visible=false;
 const palette=Object.fromEntries(Object.keys(colors).map((n,i)=>[colors[n],i+1]));
 try{
  scene.traverse(o=>{
    if(!o.isMesh&&!o.isLineSegments)return;
    originals.push([o,o.material,o.visible]);
    if(o.isLineSegments){o.visible=false;return}
    if(which==='siteDepth'){
      const range=Math.max(1,camera.position.distanceTo(orbit.target));
      o.material=new T.ShaderMaterial({side:T.DoubleSide,uniforms:{range:{value:range}},
       vertexShader:'varying float dist; void main(){vec4 v=modelViewMatrix*vec4(position,1.0);dist=-v.z;gl_Position=projectionMatrix*v;}',
       fragmentShader:'uniform float range; varying float dist; void main(){float d=clamp(1.0-dist/(2.0*range),0.0,1.0);gl_FragColor=vec4(vec3(d),1.0);}'});
    }else if(which==='depth')o.material=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,side:T.DoubleSide});
    else{let name=o.material?.color?.getHexString();let id=palette[colors[o.material?.userData?.facadeFinish]||'#'+name]||20;o.material=new T.MeshBasicMaterial({color:new T.Color().setRGB(id/255,0,0,T.SRGBColorSpace),side:T.DoubleSide,toneMapped:false})}
  });
  renderer.render(scene,camera);return renderer.domElement.toDataURL()
 }finally{for(const [o,m,v] of originals){if(o.material!==m)o.material.dispose();o.material=m;o.visible=v}ground.visible=oldGround;if(model)model.visible=wasModel;renderer.setClearColor(was,alpha);render()}
}
export function bindSurface(f,H,done,status){
 if(!model)throw Error('先に校正済みモデルを開いてください');
 skin.visible=false;render();const w=f.spans.reduce((a,b)=>a+b,0);
 pick=h=>{pick=null;skin.visible=true;try{
 const a=rad(f.azimuth||0),o=point(f,H,0,H),U=new T.Vector3(Math.cos(a),0,Math.sin(a)),N=new T.Vector3(-Math.sin(a),0,Math.cos(a));
 if(Math.abs(h.point.clone().sub(o).dot(N))>.15)throw Error('選択面が登録立面から150mm以上離れています。基準2点と方位を確認してください');
 const geom=h.object.geometry,pos=geom.attributes.position,idx=geom.index,tri=[];
 for(let i=0;i<(idx?.count||pos.count);i+=3){
  const pts=[0,1,2].map(k=>new T.Vector3().fromBufferAttribute(pos,idx?idx.getX(i+k):i+k).applyMatrix4(h.object.matrixWorld).sub(o));
  if(pts.some(q=>Math.abs(q.dot(N))>.15))continue;
  const poly=pts.map(q=>[Math.round(q.dot(U)*1000),Math.round(H-q.y*1000)]);
  if(poly.every(q=>q[0]<0||q[0]>w||q[1]<0||q[1]>H))continue;
  const [l,m,n]=poly;if(Math.abs((m[0]-l[0])*(n[1]-l[1])-(n[0]-l[0])*(m[1]-l[1]))>0)tri.push(poly)
 }
 if(!tri.length||tri.length>4000)throw Error('対象三角形が0または4000超です。外壁メッシュを分割してください');
 done(tri,h.object.name);
 }catch(e){status(e.message)}finally{render()}};
 status('対応付ける外壁メッシュをクリックしてください。投影形状を材料域に使用します。')
}
export function spaceView(item){
 init();clear(interior);interior=null;if(!item){if(skin)skin.visible=true;if(model)model.visible=true;if(skin)frame(skin);render();return}
 if(skin)skin.visible=false;if(model)model.visible=false;
 interior=new T.Group();const [w,h,d]=item.dimensions.map(v=>v/1000);
 function box(size,pos,col){const m=new T.Mesh(new T.BoxGeometry(...size),new T.MeshStandardMaterial({color:col,roughness:.8}));m.position.set(...pos);m.receiveShadow=m.castShadow=true;interior.add(m)}
 box([w,.1,d],[0,0,0],item.floor);box([w,h,.12],[0,h/2,-d/2],item.wall);box([.12,h,d],[-w/2,h/2,0],item.wall);
 if(item.category==='approach'){box([w*.28,.08,d],[w*.28,.06,0],item.accent);for(let i=0;i<4;i++){const m=new T.Mesh(new T.SphereGeometry(.6,12,8),new T.MeshStandardMaterial({color:'#517753'}));m.position.set(-w*.33,1,-d*.32+i*d*.20);interior.add(m)}}
 else{box([w,.09,.08],[0,h*.64,-d/2+.1],item.accent);for(let i=0;i<3;i++)box([.12,.08,d*.65],[(i-1)*w*.28,h-.08,0],'#fff4d6')}
 scene.add(interior);frame(interior);render()
}

export function projectWorldMM(xyz){
 if(!camera)throw Error('全周3Dで確認視点を選択してください');
 const point=new T.Vector3(...xyz).multiplyScalar(.001).applyMatrix4(camera.matrixWorldInverse);
 if(point.z>=-camera.near)throw Error('基準点がカメラの背面または手前にあります');
 point.applyMatrix4(camera.projectionMatrix);
 return [(point.x+1)/2,(1-point.y)/2];
}

// Read-only candidate viewport, independent of every interactive scene/photo state.
export function previewPattern3D(p,r,assetArtwork){
 const local=new SoftwareRenderer(),group=new T.Group(),world=new T.Scene();
 const faces=new Map(p.faces.map(f=>[f.id,f])),hs=new Map(r.faces.map(f=>[f.face,f.height]));
 addFacadePanels(group,p,r,projectColors(p),2048,1,point,true,null);
 addAppearance(group,r.appearance,faces,hs,point,null,1,true);
 for(const mark of r.labels){
  const mesh=label(mark.text,mark.kind,faces.get(mark.face),hs.get(mark.face),mark.poly);
  if(mark.asset&&assetArtwork){const canvas=mesh.material.map.image;drawFacadeLogo(canvas.getContext('2d'),0,0,canvas.width,canvas.height,mark.text,assetArtwork(mark.asset));mesh.material.map.needsUpdate=true}
  group.add(mesh);
 }
 world.add(group,new T.HemisphereLight(0xffffff,0xb1c2cb,2.5));
 const light=new T.DirectionalLight(0xffffff,2);light.position.set(80,100,120);world.add(light);
 const box=new T.Box3().setFromObject(group),center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3()).length();
 const view=new T.PerspectiveCamera(40,1000/440,.1,Math.max(3000,size*14));
 view.position.copy(center).add(new T.Vector3(.74,.45,1).multiplyScalar(Math.max(5,size)));view.lookAt(center);view.updateMatrixWorld();
 local.setPixelRatio(1);local.setSize(1000,440);local.setClearColor(0xdce7ee,1);local.render(world,view);
 const canvas=document.createElement('canvas');canvas.width=1000;canvas.height=440;canvas.getContext('2d').drawImage(local.domElement,0,0);
 group.traverse(m=>{m.geometry?.dispose();for(const mat of [].concat(m.material||[])){mat.map?.dispose();mat.dispose()}});
 return canvas;
}

// Independent instance for a workspace scene; never touches the single-building viewport state.
export async function buildingInstance(p,r,renderer,assetURL,environment=null){
 if(p.model?.key&&!p.model.transform)throw Error('取り込みモデルは単棟3Dで2点の実寸合わせを行い、版を保存してください');
 const group=new T.Group(),faces=new Map(p.faces.map(f=>[f.id,f])),hs=new Map(r.faces.map(f=>[f.face,f.height]));
 const anisotropy=renderer.capabilities.getMaxAnisotropy();
 addFacadePanels(group,p,r,projectColors(p),Math.min(3072,renderer.capabilities.maxTextureSize),anisotropy,point,false,environment);
 addAppearance(group,r.appearance,faces,hs,point,environment,anisotropy,false);
 await Promise.all(r.labels.map(async mark=>{
  const mesh=label(mark.text,mark.kind,faces.get(mark.face),hs.get(mark.face),mark.poly);group.add(mesh);
  if(mark.asset){const im=await new T.ImageLoader().loadAsync(assetURL(mark.asset)),tex=mesh.material.map,ctx=tex.image.getContext('2d');ctx.clearRect(0,0,tex.image.width,tex.image.height);drawFacadeLogo(ctx,0,0,tex.image.width,tex.image.height,mark.text,im);tex.needsUpdate=true}
 }));
 if(p.model?.key){
  const key=p.model.key,url=key==='sample'?'building01_facade_clean.glb':assetURL(key);
  const response=await fetch(url);if(!response.ok)throw Error('元モデルを読み込めません');const bytes=await response.arrayBuffer();
  const manager=new T.LoadingManager();manager.setURLModifier(u=>/^(data:|blob:)/.test(u)?u:'data:application/octet-stream;base64,');
  const object=/\.fbx$/i.test(p.model.name||'')?new FBXLoader(manager).parse(bytes,''):(await new GLTFLoader(manager).parseAsync(bytes,'')).scene;
  const prep=normalizeStaticModel(object),root=new T.Group();root.add(prep.group);
  if(p.model.transform){root.position.fromArray(p.model.transform.position);root.rotation.y=p.model.transform.angle;root.scale.setScalar(p.model.transform.scale)}
  group.add(root);
 }
 return group;
}
