import * as T from 'three';

export function facadeContours(polygons){
 const lines=new Map();
 for(const polygon of polygons)for(let index=0;index<polygon.length;index++){
  const start=polygon[index],end=polygon[(index+1)%polygon.length];
  let horizontal=end[0]-start[0],vertical=end[1]-start[1];
  const length=Math.hypot(horizontal,vertical);if(length<.00001)continue;
  horizontal/=length;vertical/=length;
  if(horizontal<-.00000001||Math.abs(horizontal)<.00000001&&vertical<0){horizontal=-horizontal;vertical=-vertical}
  const normal=-vertical*start[0]+horizontal*start[1];
  const key=[horizontal.toFixed(8),vertical.toFixed(8),normal.toFixed(4)].join(',');
  if(!lines.has(key))lines.set(key,{horizontal,vertical,normal,events:new Map()});
  const events=lines.get(key).events;
  const interval=[start,end].map(point=>+(horizontal*point[0]+vertical*point[1]).toFixed(5)).sort((first,second)=>first-second);
  events.set(interval[0],(events.get(interval[0])||0)+1);events.set(interval[1],(events.get(interval[1])||0)-1);
 }
 const segments=[];
 for(const {horizontal,vertical,normal,events} of lines.values()){
  let count=0,begin=null;
  for(const [distance,change] of [...events].sort(([first],[second])=>first-second)){
   count+=change;
   if(count%2&&begin===null)begin=distance;
   else if(count%2===0&&begin!==null){
    segments.push([begin,distance].map(value=>[horizontal*value-vertical*normal,vertical*value+horizontal*normal]));begin=null;
   }
  }
 }
 const pointKey=point=>point.map(value=>Math.round(value*1000)).join(','),adjacent=new Map();
 segments.forEach((segment,index)=>segment.forEach(point=>{const key=pointKey(point);if(!adjacent.has(key))adjacent.set(key,[]);adjacent.get(key).push(index)}));
 const used=new Set(),contours=[];
 segments.forEach((segment,index)=>{
  if(used.has(index))return;
  used.add(index);const contour=[segment[0]],start=pointKey(segment[0]);let end=segment[1];
  while(pointKey(end)!==start){
   contour.push(end);const next=adjacent.get(pointKey(end))?.find(candidate=>!used.has(candidate));
   if(next===undefined)return;
   used.add(next);const edge=segments[next];end=pointKey(edge[0])===pointKey(end)?edge[1]:edge[0];
  }
  contours.push(contour);
 });
 return contours;
}

// Fill touching fragments together so raster antialiasing does not expose their clip edges.
export function fillFacadePieces(ctx,pieces,colors){
 const fills=new Map();
 for(const piece of pieces){
  const key=piece.finish+(piece.hidden?' hidden':'');
  if(!fills.has(key))fills.set(key,{path:new Path2D(),color:colors[piece.finish],opacity:piece.hidden?.25:1});
  const {path}=fills.get(key),poly=piece.poly;
  path.moveTo(...poly[0]);for(const pt of poly.slice(1))path.lineTo(...pt);path.closePath();
 }
 ctx.save();
 for(const {path,color,opacity} of fills.values()){ctx.fillStyle=color;ctx.globalAlpha=opacity;ctx.fill(path)}
 ctx.restore();
}

// Use solved panel boundaries for both the WebGL facade texture and the
// triangle-clipped strokes in the Canvas fallback.
export function addFacadePanels(group, project, layout, colors, maxTextureSize, anisotropy, point, software = false, environment = null) {
 const faces = new Map(project.faces.map(face => [face.id, face]));
 const byFace = new Map(layout.faces.map(face => [face.face, {face, pieces: [], seams: []}]));
 for (const piece of layout.pieces) {
  if (!piece.hidden) byFace.get(piece.face).pieces.push(piece);
 }
 for (const seam of layout.seams || []) byFace.get(seam.face).seams.push(seam);

 const areaBudget = 16 * 1024 * 1024 / Math.max(1, byFace.size);
 for (const {face, pieces, seams} of byFace.values()) {
  if (!pieces.length) continue;
  const {width, height} = face;
  const scale = Math.min(3072 / Math.max(width, height), maxTextureSize / Math.max(width, height),
                         Math.sqrt(areaBudget / (width * height)));
  const panelEdges = new Map();
  if (software) {
   for (const {panel, segments} of seams) {
    if (!panelEdges.has(panel)) panelEdges.set(panel, []);
    const dest = panelEdges.get(panel);
    for (const segment of segments) dest.push(segment.map(([u,v]) => point(faces.get(face.face),height,u,v)));
   }
  }
  const canvas = software ? null : document.createElement('canvas');
  const ctx = canvas?.getContext('2d');
  if (canvas) {
   canvas.width = Math.max(1, Math.round(width * scale));
   canvas.height = Math.max(1, Math.round(height * scale));
   ctx.scale(canvas.width / width, canvas.height / height);
   ctx.fillStyle = colors.Silver;
   ctx.fillRect(0, 0, width, height);
   fillFacadePieces(ctx,pieces,colors);
  }
  const batches = new Map();
  const source = faces.get(face.face);
  for (const {poly, finish, panel} of pieces) {
   if (!batches.has(finish)) batches.set(finish, {positions: [], uvs: [], edges: []});
   const batch = batches.get(finish);
   for (let i = 1; i + 1 < poly.length; i++) {
    if (software) batch.edges.push(panelEdges.get(panel) || []);
    for (const [u, v] of [poly[0], poly[i], poly[i+1]]) {
     batch.positions.push(...point(source, height, u, v).toArray());
     if (!software) batch.uvs.push(u / width, 1 - v / height);
    }
   }
  }
  let map = null;
  if (ctx) {
   ctx.beginPath();
   for (const seam of seams) {
    for (const [a, b] of seam.segments) {
     ctx.moveTo(...a);
     ctx.lineTo(...b);
    }
   }
   ctx.strokeStyle = '#68747c';
   // A drafting line in display space, independent of fabrication dimensions.
   ctx.lineWidth = Math.min(project.pitch * .10, Math.max(1.5 / scale, Math.max(width,height) / 850));
   ctx.stroke();
   map = new T.CanvasTexture(canvas);
   map.colorSpace = T.SRGBColorSpace;
   map.anisotropy = anisotropy;
  }
  for (const [finish, {positions, uvs, edges}] of batches) {
   const geometry = new T.BufferGeometry();
   geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
   if (software) geometry.userData.panelEdges = edges;
   else geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
   const wallNormal = point(source,height,1,0).sub(point(source,height,0,0))
    .cross(point(source,height,0,1).sub(point(source,height,0,0))).normalize();
   const normals=[];
   for(let index=0;index<positions.length;index+=3)normals.push(...wallNormal.toArray());
   geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
   const metalPanel = ['Silver','Slate Navy','White'].includes(finish);
   const material = new T.MeshStandardMaterial({map, color:software ? colors[finish] : 0xffffff, side:T.DoubleSide, roughness:metalPanel ? .33 : .8, metalness:metalPanel ? .56 : .1,
    envMap:metalPanel ? environment : null,
    polygonOffset:true, polygonOffsetFactor:-2, polygonOffsetUnits:-2});
   material.userData.facadeFinish = finish;
   material.userData.facadeCenter = point(source,height,width/2,height/2);
   const finishPieces=pieces.filter(piece=>piece.finish===finish),finishPanels=new Set(finishPieces.map(piece=>piece.panel));
   if(software)geometry.userData.facadeSurface={
    polygons:facadeContours(finishPieces.map(piece=>piece.poly)).map(polygon=>polygon.map(([horizontal,vertical])=>point(source,height,horizontal,vertical))),
    seams:seams.filter(seam=>finishPanels.has(seam.panel))
     .flatMap(seam=>seam.segments.map(segment=>segment.map(([horizontal,vertical])=>point(source,height,horizontal,vertical)))),
    center:material.userData.facadeCenter,normal:wallNormal.clone().negate()
   };
   const mesh = new T.Mesh(geometry, material);
   mesh.castShadow = mesh.receiveShadow = true;
   group.add(mesh);
  }
 }
}
