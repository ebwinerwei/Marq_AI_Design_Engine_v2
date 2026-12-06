import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const source=(await readFile(new URL('../web/facade-skin.js',import.meta.url),'utf8')).replace("import * as T from 'three';",'');
const {facadeContours}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const area=polygon=>Math.abs(polygon.reduce((sum,point,index)=>{
 const next=polygon[(index+1)%polygon.length];return sum+point[0]*next[1]-point[1]*next[0];
},0))/2;
const rectangle=(left,top,width,height)=>[[left,top],[left+width,top],[left+width,top+height],[left,top+height]];

const triangles=[[[0,0],[4,0],[4,4]],[[0,0],[4,4],[0,4]]];
const joined=facadeContours(triangles);
assert.equal(joined.length,1);assert.equal(joined[0].length,4);assert.equal(area(joined[0]),16);
const junction=facadeContours([rectangle(0,0,2,4),rectangle(2,0,2,2),rectangle(2,2,2,2)]);
assert.equal(junction.length,1);assert.equal(area(junction[0]),16);
const window=facadeContours([rectangle(0,0,4,1),rectangle(0,3,4,1),rectangle(0,1,1,2),rectangle(3,1,1,2)]);
assert.deepEqual(window.map(area).sort((first,second)=>first-second),[4,16]);
const separate=facadeContours([rectangle(0,0,1,1),rectangle(3,0,1,1)]);
assert.equal(separate.length,2);
assert.deepEqual(facadeContours([]),[]);
console.log('PASS facade contours: diagonal removal, T junction, window hole, disconnected regions');
