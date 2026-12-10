/* Select Sky colour growth: blown-out sky is taken, walls are not. Run: node desktop/scripts/sky-check.js */
const src=require('fs').readFileSync(require("path").join(__dirname, "../ui/desk-ai.js"),'utf8');
const a=src.indexOf('function skyGrowByColour'), b=src.indexOf('\n}\n',a)+3;
const skyGrowByColour = eval('('+src.slice(a,b)+')');
function img(tw,th,f){const px=new Uint8ClampedArray(tw*th*4);for(let y=0;y<th;y++)for(let x=0;x<tw;x++){const c=f(x,y),i=(y*tw+x)*4;px[i]=c[0];px[i+1]=c[1];px[i+2]=c[2];px[i+3]=255;}return px;}
const tw=120,th=80; let fails=0;
const count=(m,f)=>{let k=0;for(let y=0;y<th;y++)for(let x=0;x<tw;x++)if(m[y*tw+x]>128&&f(x,y))k++;return k;};
// 1. blue sky top-left, blown white sky strip on the right (rows 0-30), a white wall below with a grey roofline at row 31
let px=img(tw,th,(x,y)=> y<=30 ? (x<70?[120,170,230]:[250,250,252]) : y===31?[90,90,95]: (x>=70?[245,245,245]:[110,100,90]));
let bits=new Uint8Array(tw*th); for(let y=0;y<=30;y++)for(let x=0;x<70;x++)bits[y*tw+x]=255; // AI found only the blue part
let out=skyGrowByColour(bits,px,tw,th);
const strip=count(out,(x,y)=>y<=30&&x>=70), wall=count(out,(x,y)=>y>31);
console.log('blown strip taken',strip,'/',31*50,' wall taken',wall); if(strip<31*50*0.95||wall>0) fails++;
// 2. no edge between blown sky and huge blown wall: growth too large -> keep AI sky
px=img(tw,th,(x,y)=> y<=20&&x<40?[120,170,230]:[250,250,250]);
bits=new Uint8Array(tw*th); for(let y=0;y<=20;y++)for(let x=0;x<40;x++)bits[y*tw+x]=255;
out=skyGrowByColour(bits,px,tw,th); const extra=count(out,(x,y)=>!(y<=20&&x<40));
console.log('leak guard extra',extra); if(extra>0) fails++;
// 3. no sky -> unchanged
out=skyGrowByColour(new Uint8Array(tw*th),px,tw,th); if(out.some(v=>v)) fails++;
console.log(fails?'FAIL':'Sky growth checks passed'); process.exit(fails?1:0);
