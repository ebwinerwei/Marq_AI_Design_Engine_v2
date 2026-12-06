export function logoCorners(polygon){
 const horizontal=polygon.map(point=>point[0]),vertical=polygon.map(point=>point[1]);
 const left=Math.min(...horizontal),right=Math.max(...horizontal),top=Math.min(...vertical),bottom=Math.max(...vertical);
 return [[left,top],[right,top],[right,bottom],[left,bottom]];
}

export function resizeLogo(polygon,corner,pointer,width,height,clearance=0){
 const corners=logoCorners(polygon),anchor=corners[(corner+2)%4],handle=corners[corner];
 const horizontal=handle[0]-anchor[0],vertical=handle[1]-anchor[1];
 const wanted=((pointer[0]-anchor[0])*horizontal+(pointer[1]-anchor[1])*vertical)/(horizontal*horizontal+vertical*vertical);
 const horizontalLimit=(horizontal>0?width-anchor[0]:anchor[0])/Math.abs(horizontal);
 const verticalLimit=(vertical>0?height-anchor[1]:anchor[1]-clearance)/Math.abs(vertical);
 const minimum=Math.min(1,10/Math.max(Math.abs(horizontal),Math.abs(vertical)));
 const scale=Math.max(minimum,Math.min(wanted,horizontalLimit,verticalLimit));
 return polygon.map(point=>point.map((value,axis)=>anchor[axis]+(value-anchor[axis])*scale));
}
