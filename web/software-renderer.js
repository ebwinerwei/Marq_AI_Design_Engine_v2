import * as THREE from 'three';

function shadedColor(material,normal,center,camera,light,ambient){
 const eye=camera.position.clone().sub(center).normalize();
 if(normal.dot(eye)<0)normal.negate();
 const direction=light?light.position.clone().normalize():new THREE.Vector3(1,1,1).normalize();
 const intensity=light?.intensity||0;
 const ambientFactor=material.userData.facadeFinish ? .26 : .18;
 const shade=material.userData.facadeLogo?1:Math.min(1,Math.max(.12,(ambient?.intensity||0)*ambientFactor+intensity*.19*Math.max(0,normal.dot(direction))));
 let highlight=0;
 if(material.userData.facadeFinish&&material.metalness>=.5){
  const half=eye.clone().add(direction).normalize();
  highlight=Math.min(.32,intensity*(.09*Math.pow(Math.max(0,normal.dot(half)),14)+.055*Math.pow(1-Math.max(0,normal.dot(eye)),3)));
 }
 const color=material.color?.getHex()??0xcdd3cf;
 const channels=[color>>16,(color>>8)&255,color&255];
 return {shade,color:'rgb('+channels.map((value,index)=>Math.round(value*shade*(1-highlight)+[239,246,255][index]*highlight)).join(',')+')'};
}

function pathFor(context,polygon){
 context.moveTo(...polygon[0]);
 for(const point of polygon.slice(1))context.lineTo(...point);
 context.closePath();
}

function paintTexture(context,triangle){
 const {points,uvs,material}=triangle,image=material.map?.image;
 if(!image||!uvs||!image.width||!image.height)return false;
 const texturePoints=uvs.map(point=>[point[0]*image.width,point[1]*image.height]);
 const [[leftX,leftY],[middleX,middleY],[rightX,rightY]]=texturePoints;
 const determinant=leftX*(middleY-rightY)+middleX*(rightY-leftY)+rightX*(leftY-middleY);
 if(Math.abs(determinant)<.0001)return false;
 const transform=axis=>[
  (points[0][axis]*(middleY-rightY)+points[1][axis]*(rightY-leftY)+points[2][axis]*(leftY-middleY))/determinant,
  (points[0][axis]*(rightX-middleX)+points[1][axis]*(leftX-rightX)+points[2][axis]*(middleX-leftX))/determinant,
  (points[0][axis]*(middleX*rightY-rightX*middleY)+points[1][axis]*(rightX*leftY-leftX*rightY)+points[2][axis]*(leftX*middleY-middleX*leftY))/determinant
 ];
 const horizontal=transform(0),vertical=transform(1);
 context.save();context.clip();context.transform(horizontal[0],vertical[0],horizontal[1],vertical[1],horizontal[2],vertical[2]);
 context.drawImage(image,0,0);context.restore();return true;
}

export class SoftwareRenderer{
 constructor(){
  this.domElement=document.createElement('canvas');this.ctx=this.domElement.getContext('2d');
  this.shadowMap={};this.capabilities={getMaxAnisotropy:()=>1};this.isSoftware=true;this.last=0;this.bg='#e9ede7';
 }
 setPixelRatio(){}
 setClearAlpha(value){this.alpha=value}
 getClearAlpha(){return this.alpha??1}
 getClearColor(output){return output.set(this.bg)}
 setClearColor(color){this.bg='#'+new THREE.Color(color).getHexString()}
 setSize(width,height){if(this.domElement.width!==width)this.domElement.width=width;if(this.domElement.height!==height)this.domElement.height=height}
 render(scene,camera){
  this.last=performance.now();
  scene.updateMatrixWorld();camera.updateMatrixWorld();
  const width=this.domElement.width,height=this.domElement.height,context=this.ctx;
  if(this.alpha===0)context.clearRect(0,0,width,height);
  else{context.fillStyle=this.bg;context.fillRect(0,0,width,height)}
  const light=scene.children.find(object=>object.isDirectionalLight),ambient=scene.children.find(object=>object.isHemisphereLight);
  const screen=point=>[(point.x+1)*width/2,(1-point.y)*height/2];
  const faces=[];let total=0;
  scene.traverseVisible(object=>{
   if(!object.isMesh||object.geometry.type==='PlaneGeometry'&&object.geometry.parameters.width>500)return;
   const geometry=object.geometry,positions=geometry.attributes.position;
   if(!positions)return;
   const surface=geometry.userData.facadeSurface;
   if(surface){
    const project=point=>point.clone().applyMatrix4(object.matrixWorld).project(camera);
    const polygons=surface.polygons.map(polygon=>polygon.map(project)).filter(polygon=>polygon.every(point=>point.z>=-1&&point.z<=1));
    if(!polygons.length)return;
    const center=surface.center.clone().applyMatrix4(object.matrixWorld);
    const normal=surface.normal.clone().transformDirection(object.matrixWorld);
    faces.push({polygons:polygons.map(polygon=>polygon.map(screen)),segments:surface.seams.map(segment=>segment.map(point=>screen(project(point)))),
     depth:center.clone().project(camera).z,material:object.material,...shadedColor(object.material,normal,center,camera,light,ambient)});
    return;
   }
   const indices=geometry.index,uv=geometry.attributes.uv,count=indices?indices.count:positions.count;
   if(total+count/3>30000)return;total+=count/3;
   for(let offset=0;offset<count;offset+=3){
    let material=object.material;
    if(Array.isArray(material)){
     const group=geometry.groups.find(group=>offset>=group.start&&offset<group.start+group.count);
     material=material[group?group.materialIndex:0];
    }
    if(!material?.visible)continue;
    const vertices=[0,1,2].map(index=>indices?indices.getX(offset+index):offset+index);
    const world=vertices.map(index=>new THREE.Vector3().fromBufferAttribute(positions,index).applyMatrix4(object.matrixWorld));
    const projected=world.map(point=>point.clone().project(camera));
    if(projected.some(point=>point.z<-1||point.z>1))continue;
    const points=projected.map(screen);
    const area=(points[1][0]-points[0][0])*(points[2][1]-points[0][1])-(points[1][1]-points[0][1])*(points[2][0]-points[0][0]);
    if(Math.abs(area)<.000001||material.side===THREE.FrontSide&&area>0)continue;
    const normal=world[1].clone().sub(world[0]).cross(world[2].clone().sub(world[0])).normalize();
    const center=world[0].clone().add(world[1]).add(world[2]).multiplyScalar(1/3);
    const depth=material.userData.surfaceCenter?material.userData.surfaceCenter.clone().project(camera).z-.000001:projected.reduce((sum,point)=>sum+point.z,0)/3;
    faces.push({points,depth,material,uvs:uv?vertices.map(index=>[uv.getX(index),1-uv.getY(index)]):null,...shadedColor(material,normal,center,camera,light,ambient)});
   }
  });
  faces.sort((first,second)=>second.depth-first.depth);
  for(const face of faces){
   context.save();context.beginPath();
   if(face.polygons){
    for(const polygon of face.polygons)pathFor(context,polygon);
    context.fillStyle=face.color;context.fill('evenodd');context.clip('evenodd');context.beginPath();
    for(const [start,end] of face.segments){context.moveTo(...start);context.lineTo(...end)}
    context.strokeStyle='#68747c';context.lineWidth=1.25;context.stroke();
   }else{
    pathFor(context,face.points);
    if(paintTexture(context,face)){
     if(face.shade<1&&!face.material.userData.facadeLogo){context.globalCompositeOperation='multiply';context.fillStyle='rgba(0,0,0,'+(1-face.shade)+')';context.fill()}
    }else{context.fillStyle=face.color;context.fill()}
   }
   context.restore();
  }
 }
}
