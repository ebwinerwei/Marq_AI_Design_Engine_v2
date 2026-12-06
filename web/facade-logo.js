// Front elevation reconstruction from the facade reference. Registered artwork takes precedence.
const frame = new Path2D('M0 0H62V8H8V68H0Z M71 0H174V100H0V77H8V92H166V8H71Z');
const letters = new Path2D([
 'M17 73V26H27L38 54L49 26H59V73H50V43L40 66H35L26 43V73Z',
 'M66 48C67 39 73 35 82 35C93 35 99 40 99 50V73H91L90 69C87 73 83 74 78 74C70 74 65 70 65 63C65 54 73 51 90 50V49C90 44 87 42 82 42C78 42 75 44 75 48Z M90 56C79 56 74 58 74 62C74 65 76 67 80 67C86 67 90 63 90 59Z',
 'M107 73V36H115L116 42C119 37 123 34 130 35V44C121 43 116 48 116 56V73Z',
 'M151 39L152 36H160V86H151V69C148 72 145 74 140 74C130 74 124 66 124 55C124 43 130 35 140 35C145 35 148 36 151 39Z M151 55C151 47 148 43 143 43C137 43 134 47 134 55C134 62 137 66 143 66C148 66 151 62 151 55Z',
].join(' '));

export function drawFacadeLogo(ctx,x,y,w,h,text,artwork){
 ctx.save();
 if(artwork){
  const k=Math.min(w/artwork.width,h/artwork.height);
  const iw=artwork.width*k,ih=artwork.height*k;
  ctx.drawImage(artwork,x+(w-iw)/2,y+(h-ih)/2,iw,ih);
 }else if(text.trim().toLowerCase()==='marq'){
  const k=Math.min(w/174,h/100);
  ctx.translate(x+(w-174*k)/2,y+(h-100*k)/2);
  ctx.scale(k,k);ctx.fillStyle='#0744F7';ctx.fill(frame);ctx.fill(letters,'evenodd');
 }else{
  ctx.fillStyle='#0744F7';ctx.textAlign='center';ctx.font='bold '+h*.7+'px sans-serif';
  ctx.fillText(text,x+w/2,y+h*.78,w*.94);
 }
 ctx.restore();
}
