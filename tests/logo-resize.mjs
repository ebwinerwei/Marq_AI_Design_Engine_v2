import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
async function moduleAt(path){return import('data:text/javascript;base64,'+Buffer.from(await readFile(new URL(path,import.meta.url),'utf8')).toString('base64'))}
const {resizeLogo,logoCorners}=await moduleAt('../web/logo-resize.js');
const {depthCamera}=await moduleAt('../web/site-photo.js');
const polygon=[[100,100],[500,100],[500,250],[100,250]];
for(let corner=0;corner<4;corner++){
 const anchor=polygon[(corner+2)%4],target=polygon[corner].map((value,axis)=>anchor[axis]+(value-anchor[axis])*1.2);
 const resized=resizeLogo(polygon,corner,target,1000,800,20),bounds=logoCorners(resized);
 assert.deepEqual(resized[(corner+2)%4],anchor);
 assert(Math.abs((bounds[1][0]-bounds[0][0])/(bounds[2][1]-bounds[1][1])-400/150)<1e-10);
 assert(resized.every(point=>point[0]>=0&&point[0]<=1000&&point[1]>=20&&point[1]<=800));
}
const capped=resizeLogo(polygon,0,[-10000,-10000],1000,800,90);
assert(Math.abs(capped[0][1]-90)<1e-8);
assert.deepEqual(polygon,[[100,100],[500,100],[500,250],[100,250]]);
const original={position:[30,20,50],target:[10,10,10]};
const far=depthCamera(original,0,50);
assert.deepEqual(far,{position:[40,25,70],target:[10,10,10]});
assert.deepEqual(depthCamera(far,50,0),original);
assert.throws(()=>depthCamera(original,0,-100));
console.log('PASS proportional logo corners, wall bounds, clearance, depth roundtrip');
