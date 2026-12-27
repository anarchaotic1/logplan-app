/** The pictures of space: the sky, the edge of the planet, and one drawing with two scores for the flights up and down. Plain canvas, no app code. */
type C = CanvasRenderingContext2D;
export type Make = (w: number, h: number) => HTMLCanvasElement;
/** Where things stand on the screen when a flight starts and ends. */
export interface Place {
  w: number; h: number; /** Top of the horizon. */ hz: number; light: boolean; sky: [string, string]; land: [string, string, string];
  /** The sun or the moon, the launch pad, and the ship's place on the flight path (with its size and heading). */ disc: [number, number]; pad: [number, number]; s0: number; dock: [number, number, number, number]; /** Radius of the planet. */ R: number;
}
interface Shot {
  space: number; air: number; tint: number; disc?: number; fall: number; shift: number; drift: number; speed: number; dir: number; clouds(i: number): number; giant: number; edge: number; big: number; flare: number; lights: number;
  ship: [number, number, number, number]; flame: number; shake: number; heat: number; smoke: number; hint: number;
}
/** Star dart, the ship of the logo, nose up around its centre: four folded planes. */
export const SHIP_D: [string, [string, string]][] = [['M0 -34L-18.2 18.2L0 12.1Z',['#FFFFFF','#C9D6F7']],['M0 -34L18.2 18.2L0 12.1Z',['#A6F6F8','#38C6DC']],['M0 -34L0 12.1L4.9 21.9L8.5 12.1Z',['#A78BFF','#6A48F2']],['M0 -34L0 12.1L8.5 12.1Z',['#C4D2F6','#7D93CC']]];
const rnd = (n: number) => {const x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x)};
const HUES=['#FFFFFF','#BFEFFF','#D6C6FF','#FFD0EC'];
const SKYSTARS=[...Array(170)].map((_,i)=>({x:rnd(i)*460,y:rnd(i+200)*920,r:.45+Math.pow(rnd(i+400),4)*1.5,a:.35+rnd(i+600)*.65,z:[1,1.7,2.6][i%3],c:HUES[i*7%4]}));
/* one nebula, worked out once at low size and enlarged: drifting clouds of violet, rose and blue on black */
function nebula(make: Make, W = 130, H = 260) {
  const c=make(W,H),x=c.getContext('2d')!,im=x.createImageData(W,H),d=im.data,g=(i: number,j: number,s: number)=>rnd(i*57.3+j*131.7+s*17.1),
    vn=(u: number,v: number,s: number)=>{const i=Math.floor(u),j=Math.floor(v),f=u-i,k=v-j,a=f*f*(3-2*f),b=k*k*(3-2*k);return(g(i,j,s)*(1-a)+g(i+1,j,s)*a)*(1-b)+(g(i,j+1,s)*(1-a)+g(i+1,j+1,s)*a)*b},
    fbm=(u: number,v: number,s: number)=>{let t=0,a=.5;for(let o=0;o<5;o++){t+=a*vn(u,v,s+o);u=u*2.03+1.7;v=v*2.03+9.2;a*=.5}return t};
  for(let j=0;j<H;j++)for(let i=0;i<W;i++){const u=i/W*3.1,v=j/W*3.1,q=fbm(u,v,1),n=fbm(u+q*1.9,v+q*1.4,5),m=fbm(u*1.3-q,v*1.3+q,9),band=Math.exp(-Math.pow((j/H-.24-(i/W-.5)*.34)/.2,2))+.34*Math.exp(-Math.pow((j/H-.86+(i/W-.5)*.2)/.16,2)),
      k=Math.max(0,n-.36)*2.7*band,r=Math.max(0,m-.42)*2.6*band,dust=1-Math.max(0,q-.5)*1.7,o=(j*W+i)*4;
    d[o]=Math.min(255,(k*112+r*170)*dust);d[o+1]=Math.min(255,(k*52+r*34+Math.pow(k,2)*60)*dust);d[o+2]=Math.min(255,(k*215+r*118)*dust);d[o+3]=255}
  x.putImageData(im,0,0);return c}
const dots = (w: number, h: number, f: (s: (typeof SKYSTARS)[number], x: number, y: number) => void) => {for(let X=0;X<w;X+=460)for(let Y=0;Y<h;Y+=920)for(const s of SKYSTARS){const x=X+s.x,y=Y+s.y;if(x<w&&y<h)f(s,x,y)}};
/* the edge of the planet: a thin bright line, air that glows in cyan, violet and rose, and the sun just coming round */
export const LIMB = {y:142};
function planetEdge(c: C, w: number, y: number, R: number, o: { flare?: number; solid?: boolean; lights?: number } = {}) {
  const cx=w/2,cy=y+R,{flare=1,solid=true,lights=1}=o;
  let g=c.createRadialGradient(cx,cy,R-3,cx,cy,R+74);g.addColorStop(0,'rgba(120,240,255,.85)');g.addColorStop(.07,'rgba(86,196,255,.5)');g.addColorStop(.24,'rgba(123,92,255,.3)');g.addColorStop(.55,'rgba(226,80,190,.12)');g.addColorStop(1,'rgba(226,80,190,0)');
  c.fillStyle=g;c.beginPath();c.arc(cx,cy,R+74,0,2*Math.PI);c.moveTo(cx+R-2,cy);c.arc(cx,cy,R-2,0,2*Math.PI,true);c.fill();
  g=c.createRadialGradient(cx,cy,R-(solid?230:64),cx,cy,R);if(solid){g.addColorStop(0,'#000');g.addColorStop(.55,'#03040F');g.addColorStop(.86,'#0B1140')}else{g.addColorStop(0,'rgba(0,0,0,0)');g.addColorStop(.4,'rgba(2,3,12,.8)');g.addColorStop(.7,'#0A0F3A')}g.addColorStop(1,'#2A3CB4');
  c.fillStyle=g;c.beginPath();if(solid)c.arc(cx,cy,R,0,7);else{c.arc(cx,cy,R,-2.2,-.94);c.arc(cx,cy,R-64,-.94,-2.2,true)}c.fill();
  if(lights)for(let i=0;i<26;i++){const a=-Math.PI/2+(rnd(i+40)-.5)*.62*Math.min(1,700/R)*(w/400),q=R-7-rnd(i+70)*26;c.globalAlpha=lights*(.25+rnd(i+90)*.6);c.fillStyle=i%3?'#FFC98A':'#9FE8FF';c.fillRect(cx+Math.cos(a)*q,cy+Math.sin(a)*q,1.4,1)}
  c.globalAlpha=1;g=c.createLinearGradient(0,0,w,0);g.addColorStop(0,'#8F6BFF');g.addColorStop(.38,'#6FEFFF');g.addColorStop(.72,'#FFFFFF');g.addColorStop(.86,'#FF9BD8');g.addColorStop(1,'#B06BFF');
  c.strokeStyle=g;c.lineWidth=1.8;c.beginPath();c.arc(cx,cy,R,-2.4,-.74);c.stroke();
  if(flare>0){const fx=w*.72,fy=cy-Math.sqrt(R*R-(fx-cx)**2);c.save();c.globalCompositeOperation='lighter';c.translate(fx,fy);const s=(sx: number,sy: number,k: number)=>{c.save();c.scale(sx,sy);const q=c.createRadialGradient(0,0,0,0,0,60);q.addColorStop(0,`rgba(255,255,255,${.95*k*flare})`);q.addColorStop(.12,`rgba(190,240,255,${.6*k*flare})`);q.addColorStop(.42,`rgba(150,110,255,${.2*k*flare})`);q.addColorStop(1,'rgba(150,110,255,0)');c.fillStyle=q;c.beginPath();c.arc(0,0,60,0,7);c.fill();c.restore()};s(.62,.62,.9);s(1.7,.05,1);s(.05,.8,.6);c.restore()}
}
/** On a wide screen the planet is larger, so that its edge stays as flat. */
/** The edge falls 18 px from the middle to the sides at any width, so it stays above the date. */
export const radius = (w: number) => (w * w) / 144;
/* the pictures behind the app: drawn once, then only shown. Never drawn again while something moves. */
export const SKYPIC: { w: number; h: number; neb: HTMLCanvasElement | null } = { w: 0, h: 0, neb: null };
/** The night behind every screen, and the edge of the planet behind the top of Today (`tw` wide). `r` is pixels per point. */
export function skyPictures(w: number, h: number, tw: number, r: number, make: Make, wide = 1.26) { const W = Math.ceil(w * wide); SKYPIC.neb??=nebula(make);
  const a=make(W*r,h*r),x=a.getContext('2d')!;x.scale(r,r);x.imageSmoothingQuality='high';x.fillStyle='#000';x.fillRect(0,0,W,h);x.drawImage(SKYPIC.neb,0,0,W,h);dots(W,h,(s,X,Y)=>{x.globalAlpha=s.a;x.fillStyle=s.c;x.beginPath();x.arc(X,Y,s.r,0,7);x.fill()});
  const b=make(tw*r,214*r),y=b.getContext('2d')!;y.scale(r,r);planetEdge(y,tw,LIMB.y,radius(tw),{solid:false});SKYPIC.w=w;SKYPIC.h=h;return [a, b] as const; }

/* ---------- the two flights: one drawing, two scores ---------- */
const cl = (x: number) => x<0?0:x>1?1:x,part=(t: number,a: number,b: number)=>cl((t-a)/(b-a)),io=(x: number)=>x*x*x*(x*(6*x-15)+10),out3=(x: number)=>1-Math.pow(1-x,3),lp=(a: number,b: number,t: number)=>a+(b-a)*t;
let shipPaths: [Path2D, [string, string]][] | null = null;
function shipOn(c: C, x: number, y: number, s: number, rot: number, fl: number, T: number, day: boolean) {
  shipPaths ??= SHIP_D.map(([d, k]) => [new Path2D(d), k]);c.save();c.translate(x,y);c.rotate(rot*Math.PI/180);c.scale(s,s);
  if(fl>.02){const f=1+.09*Math.sin(T*61)+.06*Math.sin(T*97),L=16+66*fl*f;c.save();c.globalCompositeOperation=day?'source-over':'lighter';
    let g=c.createRadialGradient(0,18,0,0,18,34+24*fl);g.addColorStop(0,`rgba(140,235,255,${.5*Math.min(1,fl)})`);g.addColorStop(.4,`rgba(123,92,255,${.22*Math.min(1,fl)})`);g.addColorStop(1,'rgba(123,92,255,0)');c.fillStyle=g;c.fillRect(-60,-42,120,120);
    // three trails, like the three lines of the logo: a long one in the middle, a shorter one under each wing
    for(const[o,y0,W,q]of[[0,11,4.6,1],[-8.2,14.5,2,.52],[8.2,14.5,2,.52]]){const l=L*q;g=c.createLinearGradient(0,y0,0,y0+l);g.addColorStop(0,'rgba(255,255,255,1)');g.addColorStop(.18,'rgba(150,240,255,.95)');g.addColorStop(.5,'rgba(123,92,255,.7)');g.addColorStop(.78,'rgba(255,95,196,.35)');g.addColorStop(1,'rgba(255,95,196,0)');c.fillStyle=g;
      c.beginPath();c.moveTo(o-W*.7,y0);c.bezierCurveTo(o-W*1.3,y0+l*.3,o-W*.4,y0+l*.7,o,y0+l);c.bezierCurveTo(o+W*.4,y0+l*.7,o+W*1.3,y0+l*.3,o+W*.7,y0);c.fill()}c.restore()}
  for(const[p,k]of shipPaths){const g=c.createLinearGradient(0,-34,0,20);g.addColorStop(0,k[0]);g.addColorStop(1,k[1]);c.fillStyle=g;c.fill(p)}
  c.strokeStyle='rgba(255,255,255,.85)';c.lineWidth=.5;c.beginPath();c.moveTo(-18,18);c.lineTo(0,-34);c.lineTo(18,18);c.stroke();c.restore()}
const HILLS: [number, number, number[]][] = [[98,62,[26,4,8,26,46,30,10,20]],[112,52,[34,44,20,16,20,38,44,30]],[134,40,[18,8,14,22,24,14,8,16]]];
function hillOn(c: C, g: Place, n: number, off: number, k = 1) {const[y,H,s]=HILLS[n],W=g.w*1.24,x=-g.w*.12,X=(v: number)=>x+v/400*W,Y=(v: number)=>g.hz+y+v/60*H+off*k;c.fillStyle=g.land[n];c.beginPath();c.moveTo(X(0),g.h+4);c.lineTo(X(0),Y(s[0]));c.bezierCurveTo(X(60),Y(s[1]),X(100),Y(s[2]),X(160),Y(s[3]));c.bezierCurveTo(X(220),Y(2*s[3]-s[2]),X(270),Y(s[4]),X(320),Y(s[5]));c.bezierCurveTo(X(370),Y(2*s[5]-s[4]),X(380),Y(s[6]),X(400),Y(s[7]));c.lineTo(X(400),g.h+4);c.fill()}
/* a ringed giant that slides past on the way up */
function giant(c: C, x: number, y: number, r: number) {c.save();c.translate(x,y);c.rotate(-.36);const ring=(a: number,b: number)=>{for(const[q,w,k]of[[1.95,.16,'rgba(255,190,225,.75)'],[1.68,.22,'rgba(170,140,255,.8)'],[2.2,.07,'rgba(120,230,255,.6)']] as [number,number,string][]){c.strokeStyle=k;c.lineWidth=r*w*.55;c.beginPath();c.ellipse(0,0,r*q,r*q*.27,0,a,b);c.stroke()}};
  ring(Math.PI,2*Math.PI);c.save();c.beginPath();c.arc(0,0,r,0,7);c.clip();const g=c.createLinearGradient(0,-r,0,r);([[0,'#FFB6D9'],[.2,'#E06BC0'],[.34,'#FFC9A0'],[.46,'#B65CD6'],[.6,'#7B5CFF'],[.74,'#F08AC8'],[1,'#4A3BC0']] as [number, string][]).forEach(([o,k])=>g.addColorStop(o,k));c.fillStyle=g;c.fillRect(-r,-r,2*r,2*r);
  c.fillStyle='rgba(255,240,250,.35)';c.beginPath();c.ellipse(-r*.25,r*.2,r*.3,r*.1,0,0,7);c.fill();const s=c.createRadialGradient(-r*.5,-r*.5,r*.3,0,0,r*1.15);s.addColorStop(0,'rgba(5,2,25,0)');s.addColorStop(.6,'rgba(5,2,25,.45)');s.addColorStop(1,'rgba(3,1,16,.96)');c.fillStyle=s;c.fillRect(-r,-r,2*r,2*r);c.restore();ring(0,Math.PI);c.restore()}
/* between day and black the sky goes through a violet dusk, so it never turns grey */
const DUSK=[[22,14,78],[124,58,190],[240,120,170]],rgbOf=(k: string)=>k[0]==='#'?[1,3,5].map(i=>parseInt(k.slice(i,i+2),16)):k.match(/[\d.]+/g)!.slice(0,3).map(Number),dusk=(k: string,i: number,t: number)=>`rgb(${rgbOf(k).map((v,n)=>Math.round(lp(v,DUSK[i][n],t)))})`;
/** One picture of a flight: `p` says where everything is, `T` is the clock for what flickers. */
export function scene(c: C, g: Place, p: Shot, T: number) {
  const{w,h}=g;c.globalAlpha=1;c.globalCompositeOperation='source-over';c.fillStyle='#000';c.fillRect(0,0,w,h);
  if(p.space>.01&&p.edge>-g.hz-260){c.globalAlpha=p.space;const n=SKYPIC.neb,W=w*1.26;if(n){c.imageSmoothingEnabled=true;c.drawImage(n,0,p.drift,W,h);if(p.drift>0)c.drawImage(n,0,p.drift-h,W,h)}
    // the stars stand still at the end exactly where the app shows them, and are drawn out into lines while the ship is fast
    for(const s of SKYSTARS){const len=Math.min(210,p.speed*s.z),H=Math.max(920,h);for(let X=0;X<w;X+=460){const x=X+s.x;if(x>w)break;let y=((s.y+p.shift*s.z)%H+H)%H;if(y-len>h)continue;c.globalAlpha=p.space*s.a*(len>8?.8:1);c.fillStyle=s.c;
      if(len>3)c.fillRect(x-s.r*.8,y-(p.dir>0?len:0),s.r*1.6,len+s.r);else{c.beginPath();c.arc(x,y,s.r,0,7);c.fill()}}}
    c.globalAlpha=1}
  if(p.giant>0&&p.giant<1)giant(c,w*.93,lp(-w*.55,h+w*.55,p.giant),w*.24);
  if(p.edge<h+90)planetEdge(c,w,p.edge,g.R*p.big,{flare:p.flare,lights:p.lights});
  if(p.edge<-g.hz-60){const k=cl((-g.hz-60-p.edge)/200);let q=c.createLinearGradient(0,0,w*.5,h);q.addColorStop(0,'#0C1356');q.addColorStop(.5,'#1C0F52');q.addColorStop(1,'#07163E');c.globalAlpha=k;c.fillStyle=q;c.fillRect(0,0,w,h);
    for(let i=0;i<150;i++){const m=i%15,cx=w*rnd(m+301),a=rnd(i+320)*6.28,d=Math.pow(rnd(i+500),1.6)*70,z=1.25,y=((rnd(m+340)*1100+Math.sin(a)*d*.6+p.shift*z*.8)%1100+1100)%1100-90;if(y>h)continue;c.globalAlpha=k*(.35+rnd(i+90)*.65);c.fillStyle=i%5?(i%2?'#FFC27A':'#FFE3B0'):'#8FEFFF';const l=Math.min(60,p.speed*.5);c.fillRect(cx+Math.cos(a)*d,y,1.7,1.7+l)}c.globalAlpha=1}
  if(p.air>.004){c.globalAlpha=p.air;const s=c.createLinearGradient(0,g.hz+p.fall*.2,0,g.hz+173+p.fall*.5);s.addColorStop(0,dusk(g.sky[0],0,p.tint));s.addColorStop(.62,dusk(g.sky[1],1,p.tint));s.addColorStop(1,dusk(g.sky[1],2,p.tint));c.fillStyle=s;c.fillRect(0,0,w,h);
    if(p.fall<h*1.3){c.globalAlpha=p.disc??p.air;const[x,y]=g.disc,Y=y+p.fall*.3;if(g.light){const q=c.createRadialGradient(x,Y,8,x,Y,44);q.addColorStop(0,'rgba(255,190,90,.6)');q.addColorStop(1,'rgba(255,190,90,0)');c.fillStyle=q;c.fillRect(x-44,Y-44,88,88);c.fillStyle='#FFD27A'}else c.fillStyle='#E8EDFB';c.beginPath();c.arc(x,Y,16,0,7);c.fill();if(!g.light){c.fillStyle='rgba(120,135,180,.45)';for(const[a,b,r]of[[-5,-5,3.5],[4,3.5,5],[3.5,-7,2.5]]){c.beginPath();c.arc(x+a,Y+b,r,0,7);c.fill()}}}c.globalAlpha=1}
  if(p.clouds)for(let i=0;i<7;i++){const u=p.clouds(i);if(u<=0||u>=1)continue;const y=lp(-90,h+90,u),x=w*rnd(i+11),s=.7+rnd(i+21)*.9;c.globalAlpha=(g.light?.75:.3)*Math.sin(Math.PI*u);c.fillStyle=g.light?'#fff':'#7F86D8';c.beginPath();for(const[a,b,q,e]of[[0,0,90,17],[-34,-13,40,20],[28,-16,48,24]]){c.moveTo(x+(a+q)*s,y+b*s);c.ellipse(x+a*s,y+b*s,q*s,e*s*1.2,0,0,2*Math.PI)}c.fill()}
  c.globalAlpha=1;const land=p.fall<h*1.6;if(land){hillOn(c,g,0,p.fall,.86);hillOn(c,g,1,p.fall,.93)}
  const dust=(s: number)=>{if(s<=0||s>=1)return;for(let i=0;i<16;i++){const u=cl(s*1.25-rnd(i+5)*.25);if(!u)continue;const d=i%2?1:-1,x=g.pad[0]+d*(6+rnd(i+31)*86)*out3(u),y=g.pad[1]+20+p.fall-(6+rnd(i+51)*26)*u,r=(7+rnd(i+61)*13)*(.4+u);c.globalAlpha=.5*(1-u);c.fillStyle=g.light?(i%3?'#fff':'#FFE3C2'):(i%3?'#8C97D8':'#D9A6E8');c.beginPath();c.arc(x,y,r,0,7);c.fill()}c.globalAlpha=1};
  dust(p.smoke);const[x,y,s,r]=p.ship;
  if(p.heat>.01){c.save();c.globalCompositeOperation='lighter';c.translate(x,y);c.scale(s,s);const f=1+.05*Math.sin(T*53);c.save();c.translate(0,8);c.scale(.72,1.1);const q=c.createRadialGradient(0,14,2,0,0,76*f);q.addColorStop(0,`rgba(255,250,225,${.95*p.heat})`);q.addColorStop(.2,`rgba(255,178,92,${.72*p.heat})`);q.addColorStop(.5,`rgba(255,80,150,${.32*p.heat})`);q.addColorStop(1,'rgba(123,92,255,0)');c.fillStyle=q;c.fillRect(-90,-90,180,180);c.restore();
    for(let i=0;i<22;i++){const a=(rnd(i+3)-.5)*92,l=60+rnd(i+13)*110,o=((T*2.6+rnd(i+23))%1);c.globalAlpha=p.heat*(1-o)*.8;c.fillStyle=i%3?'#FFB35C':'#FF6FC0';c.fillRect(a-.6,30-Math.abs(a)*.4-o*170-l*.4,1.3,l*.4)}c.restore()}
  shipOn(c,x+p.shake*Math.sin(T*71),y,s,r,p.flame,T,g.light&&p.air>.5&&p.tint<.4);
  if(land){hillOn(c,g,2,p.fall);c.fillStyle=g.land[2];c.fillRect(0,g.hz+172+p.fall,w,h)}
  if(p.hint>0){c.globalAlpha=p.hint*.8;c.fillStyle='#fff';c.font='500 14px Inter, sans-serif';c.textAlign='center';c.fillText('Tap to skip',w/2,h-34);c.globalAlpha=1}
}
export const FLIGHTS: Record<'up' | 'down', { ms: number; at(t: number, g: Place): Shot }> = {
  up:{ms:5600,at(t,g){const{w,h}=g,D=2900,f=(q: number)=>1-io(part(q,.17,.93)),shift=-D*f(t),lift=part(t,.13,.5),near=io(part(t,.12,.46)),go=io(part(t,.73,.955)),[px,py]=g.pad,[tx,ty,ts,tr]=g.dock,cx=w*.5,cy=h*.5;
    return{space:io(part(t,.26,.48)),air:1-io(part(t,.29,.47)),tint:io(part(t,.17,.33)),fall:Math.pow(lift,2.3)*h*2.4,shift,drift:0,speed:Math.max(0,f(t-.006)-f(t+.006))*D*1.25,dir:1,clouds:(i)=>part(t,.2+i*.022,.4+i*.022),giant:part(t,.44,.79),edge:lp(h+110,g.hz+LIMB.y,go),big:1,flare:io(part(t,.86,.99)),lights:part(t,.85,.98),
      ship:[lp(lp(px,cx,near),tx,go)+Math.sin(go*Math.PI)*-w*.07,lp(lp(py,cy,near),ty,go),lp(lp(g.s0,w/185,near),ts,go),lp(Math.sin(near*Math.PI)*(cx>px?9:-9),tr,io(part(t,.76,.955)))],flame:part(t,.04,.1)*lp(1+.5*io(part(t,.4,.55)),.12,io(part(t,.72,.94))),shake:.7*part(t,.05,.1)*(1-part(t,.2,.34)),heat:0,smoke:part(t,.05,.4),hint:part(t,.32,.4)*(1-part(t,.82,.9))}}},
  down:{ms:4700,at(t,g){const{w,h}=g,D=2100,f=(q: number)=>io(part(q,.03,.66)),leave=io(part(t,.02,.27)),home=io(part(t,.62,.93)),[px,py]=g.pad,[tx,ty,ts,tr]=g.dock,cx=w*.5,cy=h*.44,dive=io(part(t,.08,.4)),hot=io(part(t,.3,.4))*(1-io(part(t,.5,.64)));
    return{space:1-io(part(t,.42,.6)),air:io(part(t,.44,.58)),tint:1-io(part(t,.52,.7)),disc:io(part(t,.76,.92)),fall:(1-out3(part(t,.6,.92)))*h*1.7,shift:-D*f(t),drift:0,speed:Math.max(0,f(t+.006)-f(t-.006))*D*1.1,dir:-1,clouds:(i)=>1-part(t,.46+i*.022,.68+i*.022),giant:0,edge:lp(g.hz+LIMB.y,-g.hz-330,dive),big:lp(1,2.1,dive),flare:1-part(t,.02,.2),lights:1-part(t,.2,.36),
      ship:[lp(lp(tx,cx,leave),px,home),lp(lp(ty,cy,leave),py,home)+46*io(part(t,.955,1)),lp(lp(ts,w/185,leave),g.s0,home),lp(lp(tr,0,leave),0,home)+Math.sin(home*Math.PI)*(px<cx?-7:7)],flame:(1-part(t,.2,.3))*.35+io(part(t,.64,.74))*.75*(1-part(t,.925,.95)),shake:hot*.8,heat:hot,smoke:part(t,.82,1.04),hint:part(t,.08,.16)*(1-part(t,.46,.52))}}}
};

