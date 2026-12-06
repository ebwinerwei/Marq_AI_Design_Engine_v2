import * as T from 'three';

export function paintFacadeDetails(ctx, visual, face) {
 if(!visual)return;
 for(const edge of visual.roof?.coping||[]){
  if(edge.face!==face)continue;
  const [x,y]=edge.poly[0],[X,Y]=edge.poly[2];
  ctx.fillStyle='#c9ced2';ctx.fillRect(x,y,X-x,Y-y);
 }
 for (const window of visual.windows) {
  if (window.face !== face) continue;
  for (const [key,color] of [['frame','#75869b'],['glass','#142438']]) {
   ctx.fillStyle=color;
   ctx.beginPath();
   for (const poly of window[key]) {
    ctx.moveTo(...poly[0]);
    for (const pt of poly.slice(1)) ctx.lineTo(...pt);
    ctx.closePath();
   }
   ctx.fill();
  }
  const [x,y,X,Y]=window.bounds;
  ctx.save();
  ctx.font=Math.min(420,(Y-y)*.38)+'px sans-serif';
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#ced9e4';
  // Clip the annotation to real panes for non-rectangular windows.
  ctx.clip();
  ctx.fillText('連窓',(x+X)/2,(y+Y)/2,(X-x)*.85);
  ctx.restore();
 }
}

function mesh(group,polygons,material,uv) {
 const positions=[],coords=[];
 for (const poly of polygons) {
  for(let i=1;i+1<poly.length;i++)for(const pt of [poly[0],poly[i],poly[i+1]]) {
   positions.push(...pt);
   if(uv)coords.push(...uv(pt));
  }
 }
 if(!positions.length){material.dispose();return}
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
 if(uv)geometry.setAttribute('uv',new T.Float32BufferAttribute(coords,2));
 geometry.computeVertexNormals();
 const surface=new T.Mesh(geometry,material);
 surface.receiveShadow=surface.castShadow=true;
 group.add(surface);
}

// The Canvas fallback maps each triangle affinely. Smaller triangles keep the PV grid in perspective.
function roofTriangles(polys) {
 const triangles=[];
 function split(a,b,c,depth){
  if(!depth){triangles.push([a,b,c]);return}
  const mid=(p,q)=>p.map((v,i)=>(v+q[i])/2);
  const ab=mid(a,b),bc=mid(b,c),ca=mid(c,a);
  split(a,ab,ca,depth-1);split(ab,b,bc,depth-1);split(ca,bc,c,depth-1);split(ab,bc,ca,depth-1);
 }
 const depth=polys.length<=16?3:1;
 for(const poly of polys)for(let i=1;i+1<poly.length;i++)split(poly[0],poly[i],poly[i+1],depth);
 return triangles;
}

function roofSurface(group,roof,anisotropy,software) {
 // One roof texture also keeps coplanar modules in order in the Canvas renderer.
 const corners=roof.deck.flat(),xs=corners.map(p=>p[0]),zs=corners.map(p=>p[2]);
 const x=Math.min(...xs),z=Math.min(...zs),w=Math.max(...xs)-x,h=Math.max(...zs)-z;
 const scale=2048/Math.max(w,h),canvas=document.createElement('canvas');
 canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
 const ctx=canvas.getContext('2d');
 ctx.fillStyle='#c9ced2';ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.scale(canvas.width/w,canvas.height/h);ctx.translate(-x,-z);
 ctx.fillStyle='#132b49';
 for(const poly of roof.solar){
  ctx.beginPath();ctx.moveTo(poly[0][0],poly[0][2]);
  for(const p of poly.slice(1))ctx.lineTo(p[0],p[2]);
  ctx.closePath();ctx.fill();
 }
 const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=anisotropy;
 const material=new T.MeshStandardMaterial({map,side:T.DoubleSide,metalness:.24,roughness:.42});
 mesh(group,software?roofTriangles(roof.deck):roof.deck,material,p=>[(p[0]-x)/w,1-(p[2]-z)/h]);
}

export function addAppearance(group,visual,faces,heights,point,environment,anisotropy,software) {
 if(!visual)return;
 if(visual.floor){
  mesh(group,[...visual.floor.top,...visual.floor.bottom,...visual.floor.sides],
   new T.MeshStandardMaterial({name:'Concrete floor',color:'#a8aaa6',side:T.DoubleSide,metalness:0,roughness:.95}));
 }
 if(visual.roof){
  roofSurface(group,visual.roof,anisotropy,software);
  const coping=visual.roof.coping.map(({face,poly})=>poly.map(([u,v])=>point(faces.get(face),heights.get(face),u,v).toArray()));
  mesh(group,coping,new T.MeshStandardMaterial({color:'#c9ced2',side:T.DoubleSide,metalness:.48,roughness:.4,
   envMap:environment,polygonOffset:true,polygonOffsetFactor:-5,polygonOffsetUnits:-5}));
 }
 for(const [key,color] of [['frame','#65768a'],['glass','#132337']]){
  const polys=[];
  for(const window of visual.windows){
   const face=faces.get(window.face);
   for(const poly of window[key])polys.push(poly.map(([u,v])=>point(face,heights.get(window.face),u,v).toArray()));
  }
  mesh(group,polys,new T.MeshStandardMaterial({color,side:T.DoubleSide,envMap:environment,
   envMapIntensity:key==='glass'?.3:.55,roughness:key==='glass'?.19:.48,metalness:key==='glass'?.35:.6,
   polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-3}));
 }
}
