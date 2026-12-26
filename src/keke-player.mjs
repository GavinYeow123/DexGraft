// S05 player. The bridge fills lossless WebP slots (outcome & ext plates may be hydrated lazily).
export default function player(globalThis) {
(function(root){
"use strict";
function create(canvas5){
const scope5={};
'use strict'
const $=id=>document.getElementById(id), art=new Image(),under=new Image();
art.src="data:image/webp;base64,__KEKE_art__";under.src="data:image/webp;base64,__KEKE_skin__";
const {sin,cos,PI,exp,pow,sqrt,abs,round,floor,min,max}=Math,T=14,tau=2*PI,unit=x=>max(0,min(1,x)),S=x=>unit(x)**2*(3-2*unit(x)),mix=(x,y,a)=>x+(y-x)*a;
const vec=(x,y,r)=>[x*cos(r)-y*sin(r),x*sin(r)+y*cos(r)];
function surf(w,h=w){return Object.assign(document.createElement('canvas'),{width:w,height:h})}
const view=canvas5,gl=view.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:true,preserveDrawingBuffer:true});
const parts=[],film=surf(1080),f=film.getContext('2d',{willReadFrequently:true});let texCtx,facePart,program,uTintLoc,uRimLoc,uRimDirLoc;
let tintU=[1,1,1],rimU=[0,0,0],rimDirU=[0,1];
const resize=w=>{view.width=film.width=w;view.height=film.height=w;return w};
let C;
function path(d){return typeof d==='string'?new Path2D(d):d}
function fill(d,col){C.fillStyle=col;C.fill(path(d))}
function stroke(d,col,w){C.lineWidth=w;C.strokeStyle=col;C.stroke(path(d))}
function oval(x,y,w,h,col,r=0){C.beginPath();C.ellipse(x,y,w,h,r,0,tau);C.fillStyle=col;C.fill()}
function clip(d){C.save();C.clip(path(d))}
function save(x=0,y=0,a=0,sx=1,sy=1){C.save();C.translate(x,y);C.rotate(a);C.scale(sx,sy)}
function pop(){C.restore()}
function grad(x,y,x1,y1,...cols){let g=C.createLinearGradient(x,y,x1,y1);cols.forEach((k,i)=>g.addColorStop(i/(cols.length-1),k));return g}
function glow(x,y,rx,ry,a,b){save(x,y,0,rx,ry);let g=C.createRadialGradient(0,0,0,0,0,1);g.addColorStop(0,a);g.addColorStop(1,b);oval(0,0,1,1,g);pop()}
const raw=()=>C.drawImage(art,0,0,620,620,0,0,1240,1240),cut=d=>{clip(d);raw();pop()};
const blueblack='#111331',ink='#170f24';
function initGL(){
 if(!gl)throw Error('需要 WebGL 2，请开启浏览器硬件加速。');
 program=gl.createProgram();
 for(let [type,src] of [[gl.VERTEX_SHADER,`#version 300 es
 layout(location=0) in vec3 p;
 layout(location=1) in vec2 uv;
 layout(location=2) in float light;
 out vec2 v;out float k;out vec2 sp;
 void main(){
 float d=1.-p.z/6100.;
 vec2 q=(p.xy-vec2(611.,626.))/655.;
 gl_Position=vec4(q.x,-q.y,0.,d);v=uv;k=light;sp=q;}`],
 [gl.FRAGMENT_SHADER,`#version 300 es
 precision highp float;
 in vec2 v;in float k;in vec2 sp;uniform sampler2D tex;
 uniform vec3 uTint;uniform vec3 uRim;uniform vec2 uRimDir;
 out vec4 color;
 void main(){
 vec4 s=texture(tex,v,-1.15);
 vec3 rgb=s.rgb*k*uTint;
 float rimAmt=clamp(dot(sp,uRimDir)*0.62+0.40,0.0,1.0);
 float lum=dot(s.rgb,vec3(0.299,0.587,0.114));
 float hi=smoothstep(0.08*s.a,0.72*s.a,lum);
 rgb+=uRim*(rimAmt*(0.35+0.65*hi))*s.a;
 color=vec4(min(rgb,vec3(s.a)),s.a);}`]]){
 const sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);
 if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));gl.attachShader(program,sh)
 }
 gl.linkProgram(program);gl.useProgram(program);
 uTintLoc=gl.getUniformLocation(program,'uTint');
 uRimLoc=gl.getUniformLocation(program,'uRim');
 uRimDirLoc=gl.getUniformLocation(program,'uRimDir');
 gl.uniform3fv(uTintLoc,tintU);gl.uniform3fv(uRimLoc,rimU);gl.uniform2fv(uRimDirLoc,rimDirU);
 gl.enable(gl.BLEND);
 gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
 gl.clearColor(0,0,0,0)
}
// Retain the original lattice. Empty texture cells are omitted with a
// 2 texel guard on each side for bilinear sampling. Dynamic plates stay full.
const dynamic5=new Set(['face','expression','cast','features','nape','extFace','extNeck'])
function coverage5(ctx,w,h,nx,ny){
 const rgba=ctx.getImageData(0,0,w,h).data,used=new Uint8Array(nx*ny)
 for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
   const x0=max(0,floor(i*w/nx)-2), x1=min(w,Math.ceil((i+1)*w/nx)+2)
   const y0=max(0,floor(j*h/ny)-2), y1=min(h,Math.ceil((j+1)*h/ny)+2)
   rows:for(let y=y0;y<y1;y++)for(let k=(y*w+x0)*4+3;k<(y*w+x1)*4;k+=4)
     if(rgba[k]){used[j*nx+i]=1;break rows}
 }
 return used
}
function layer(name,box,fn,step=23){
 const [x,y,w,h]=box,im=surf(w,h);C=im.getContext('2d',{willReadFrequently:true});C.lineCap='round';C.lineJoin='round';C.translate(-x,-y);C.imageSmoothingQuality='high';fn();
 const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);
 for(let p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im);
 gl.generateMipmap(gl.TEXTURE_2D);
 const va=gl.createVertexArray();gl.bindVertexArray(va);
 const buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);for(let i=0;i<3;i++){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,[3,2,1][i],gl.FLOAT,false,24,[0,12,20][i])}
 const nx=Math.ceil(w/step),ny=Math.ceil(h/step),N=(nx+1)*(ny+1),v=new Float32Array(6*N),ind=[],rest=[];
 const dyn=dynamic5.has(name),used=dyn||name==='query'||name==='review'?null:coverage5(C,w,h,nx,ny)
 const live=new Uint8Array(N)
 for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
 let n=j*(nx+1)+i,X=x+i*w/nx,Y=y+j*h/ny;
 rest.push(anchor(name,X,Y));v[6*n+3]=i/nx;v[6*n+4]=j/ny;
 if(j<ny&&i<nx&&(!used||used[j*nx+i])){ind.push(n,n+1,n+nx+2,n,n+nx+2,n+nx+1);live[n]=live[n+1]=live[n+nx+2]=live[n+nx+1]=1}
 }
 const indexBuffer=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indexBuffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(ind),gl.STATIC_DRAW);
 // Standalone action inspection retains access to the source canvas.
 const retain=dyn||!assembling
 let p={indexBuffer,nx,ny,name,rest,v,buf,va,tex,len:ind.length,live,im:retain?im:null};if(!retain)im.width=0;parts.push(p);return p
}
function anchor(name,x,y){
 const u=(x-602)/510,l=(y-595)/431,surface=sqrt(max(.035,1-u*u-l*l));
 return {x,y,u,l,z:352*surface,w:S((y-295)/560),arm:S((1174-y)/238),left:S((608-x)/526),right:S((x-585)/503),edge:S((y-600)/318)}
}
const bend=(t,a,b)=>S((t-a)/(b-a));
function curve(t,...knots){
 let a=knots[0];for(let i=2;i<knots.length;i+=2){
 if(t<=knots[i])return mix(knots[i-1],knots[i+1],bend(t,a,knots[i]));a=knots[i]
 }return knots.at(-1)
}
function strand(arr,i,w){
 const ww=unit(w)*3,j=min(2,floor(ww));return mix(j?arr[i][j-1]:0,arr[i][j],ww-j)
}
function localSkin(part,p,hair,adjust){
 const projected=['portrait','features','crown','expression','extFace'].includes(part.name)
 return skin(part,p,hair,adjust,!projected)
}
function skin(part,p,hair,adjust,local=false){
 const {rest,name,v}=part,cy=cos(p.yaw),sy=sin(p.yaw),cp=cos(p.pitch),sp=sin(p.pitch),cr=cos(p.roll),sr=sin(p.roll);
 const digit=['index','middle','ring','little'].indexOf(name);
 const palm=name==='hand'||digit>=0;
 const arm=name==='sleeves'||palm||name==='foreShadow'||name==='touch'||name==='seam',shirt=name==='hood'||name==='backstop'||name==='neck';
 for(let k=0;k<rest.length;k++){
 if(collecting&&!part.live[k])continue;let a=rest[k],{x,y,u,l,w,edge}=a,X=x,Y=y,Z=0,light=1;
 if(local){/* local bindings replace the full projection */}else if(arm||shirt){
 const top=1-S((y-956)/211),pressure=exp(-(((x-588)/186)**2));
 const right=S((x-402)/393),side=a.left+a.right;
 const shoulder=mix(p.leftY,p.rightY,right);
 if(shirt){
 const fix=1-S((y-860)/271);
 X+=(p.sway*(1-.18*side)+u*p.sternum*.39+.14*shoulder*u)*fix;
 Y+=(shoulder+.033*(x-593)*p.roll)*fix;
 Z=(p.sternum+.2*p.brace)*fix;
 if(name==='neck'){X+=.32*(p.chinX-p.sway);Y+=.21*(p.chinY-shoulder)}
 }else{
 const cuff=S((x-145)/320)*(1-S((x-665)/373));
 const elbow=top*(1-cuff);
 const elbowRoll=(x-592)*p.roll*.105;
 X+=p.wristX*top*cuff+(p.sway*.52+u*p.sternum*.36+.14*p.brace*u)*elbow;
 Y+=p.restY*top*cuff+(.42*shoulder+elbowRoll)*elbow;
 Z=top*(.25*p.sternum-.31*p.load);
 if(palm){
 const arch=S((x-449)/132),knuckle=S((x-548)/91);
 X+=arch*(.13*p.chinX+.13*p.load)-p.tap*knuckle*1.2;
 Y+=arch*(p.weight*2.3-p.tap*3.4-p.wake*2.3);
 if(digit>=0){
 // Proximal and distal rotations overlap. Attenuate at the metacarpal seam.
 const [base,middle,tip]=[[592,653,703],[571,637,689],[546,614,655],[519,572,612]][digit];
 const curl=p.fingers[digit],k=S((x-base)/(middle-base)),dist=S((x-middle)/(tip-middle));
 const rad=curl*[-.123,-.094,-.071,-.045][digit]*k;
 const hinge=[949,966,985,1000][digit];
 X+=-(y-hinge)*sin(rad)-dist*curl*(7-digit)-k*p.sink*1.6;
 Y+=(x-base)*sin(rad)+dist*curl*(4.8-digit*.4)+p.weight*k*1.18;
 Z+=curl*6*k;
 }
 }else if(name==='sleeves'||name==='seam'){
 const fold=top*exp(-(((x-618)/119)**2+((y-1000)/84)**2));
 Y+=fold*(p.weight*4.4-p.tap*2.65);
 X+=fold*(p.load*.31-p.tap*2.72)+top*side*u*p.brace*.3;
 }else if(name==='touch'){
 Y+=p.weight*2+p.tap*3;
 }
 }
 light=1+.0018*p.sternum*top-.036*pressure*p.weight*top;
 if(palm)light+=.032*top-.025*p.weight*pressure;
 }else{
 let z=a.z,dx=0,dy=0;
 if(name==='tuft'){
 let n=unit((Math.hypot(x-441,y-286)-40)/178),j=strand(hair,7,n);
 dx=j*1.54-(p.physical?16*p.sink*n:0);dy=(x-464)*j*.006-.18*j+(p.physical?p.sink*33*n*n-9*p.wake*n:0);
 // Only bend the free end. Keep its root sewn into the fringe.
 dx+=(p.comb||0)*24*n*n;
 dy+=(p.comb||0)*7*n*n;
 z=mix(a.z,145,n);
 }else if(name==='brows'){
 dy=-p.wake*12+p.sink*9-p.smile*5+p.brow*(x<610?-4:5)+sin(p.t*tau/T*4+u*2)*2;
 z+=39;
 }else if(name==='silk'){
 dx=mix(mix(strand(hair,6,w),strand(hair,2,w),S((x-340)/153)),strand(hair,4,w),S((x-705)/160))*1.37+(p.physical?5*sin(p.t*tau/3.5+u*4)*w:0);dy=dx*u*.3;z+=25*w;
 }else if(name==='locks'){
 const t=S((y-354)/380),lr=S((x-531)/100),mid=S((x-365)/125)*(1-S((x-741)/127));
 const fringe=mix(strand(hair,0,t),strand(hair,1,t),lr);
 const side=mix(strand(hair,4,w),strand(hair,5,w),lr);
 const ring=mix(strand(hair,2,w),strand(hair,6,w),lr);
 const sk=mix(side,ring,S((abs(x-604)-340)/121));
 dx=mix(sk*1.19,fringe,mid);
 const hem=S((y-790)/117);
 dy=dx*(u*.34)+w*p.pitch*15-hem*p.weight*(5.2+max(0,p.roll*(x-610))*.31);
 dx+=hem*u*p.weight*8;
 z+=27*t;
 }else if(name==='wispL'||name==='wispR'){
 const lr=name==='wispR',end=S((y-583)/310);
 dx=strand(hair,lr?3:6,end)*.97+(lr?1:-1)*end*p.weight*8;
 dy=dx*u*.31-end*p.weight*6;z+=23*w
 }else if(name==='fringe'||name==='topcoat'){
 let outer=S((abs(x-603)-245)/126),root=S((y-310)/420),ii=x<510?0:1;
 let n=(1-outer)*strand(hair,ii,root)+outer*strand(hair,x<590?2:3,w);
 dx=n*(.67+.17*edge);dy=(x<600?-.18:.22)*dx;
 z+=28*root
 }else if(name==='left'||name==='right'||name==='outer'||name==='ribbon'){
 let index={left:4,right:5,outer:6,ribbon:3}[name],s=strand(hair,index,w);
 dx=s*(name==='outer'?1.28:.83);dy=(x<600?-.28:.21)*dx;
 if(name==='outer'){dx+=p.yaw*(x-600)*.14;dy+=p.pitch*26*w}
 z+=name==='outer'?-32:21
 }else if(name==='face'){z+=24}
 let qx=x+dx-611,qy=y+dy-958;
 // Rotate the curved cranial surface about the jaw contact, with limited depth at the scarf.
 let depth=z-118;
 let rx=qx*cy+depth*sy,rz=-qx*sy+depth*cy;
 let ry=qy*cp-rz*sp;
 Z=(qy*sp+rz*cp-depth)*.68;
 X=611+p.chinX+rx*cr-ry*sr;
 Y=958+p.chinY+rx*sr+ry*cr;
 if(name==='face'){
 const contact=S((y-809)/154),pad=p.weight*contact;
 const cheek=S((y-755)/116)*(1-S((y-887)/83));
 const floorY=962+p.restY+.022*(x-601);
 Y-=pad*max(0,Y-floorY)*.64;
 X+=u*pad*(14+.57*p.load)+u*cheek*(p.weight*9+5*p.smile);
 Y-=cheek*(p.smile*5+p.weight*2.3);
 }
 light=1-.15*p.yaw*u-.15*p.pitch*l+.003*p.lungs;
 }
 if(adjust)[X,Y,Z,light]=adjust(a,X,Y,Z,light,p,hair);
 if(p.stow&&name!=='terminal')Y+=p.stow*bend(1190-y,0,300);
 let n=k*6;v[n]=X;v[n+1]=Y;v[n+2]=Z;v[n+5]=light;
 }
 if(collecting)return;gl.bindVertexArray(part.va);gl.bindBuffer(gl.ARRAY_BUFFER,part.buf);gl.bufferData(gl.ARRAY_BUFFER,v,gl.DYNAMIC_DRAW);
 gl.bindTexture(gl.TEXTURE_2D,part.tex);
 if(part===facePart||part.dynamic)gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,part.im);
 gl.drawElements(gl.TRIANGLES,part.len,gl.UNSIGNED_SHORT,0)
}

;
// Shared rig. All times are in seconds and all poses are sampled without advancing a global clock.
const clips=new Map(),models=new Map();
function registerModel(key,definition){models.set(key,definition)}
function register(name,create){if(clips.has(name))throw Error('Duplicate clip '+name);clips.set(name,create)}
register('demo',()=>({sample:demo,duration:T}));
register('daily',idleSource);
function body(sample,t){
 const p=sample(t),lead=sample(t+.097),lag=sample(t-.124);
 // Clavicles lift around a shared sternum. The elbows bear the delayed load.
 const sternum=.72*p.inhale+.28*lead.inhale;
 const sway=.64*lead.shift+.36*p.shift;
 const brace=p.wake*12+5*p.stretch+4*p.glance;
 const torque=144*(.55*lead.roll+.45*p.roll)+.16*sway;
 const load=.72*p.press+.28*lag.press-1.8*p.lungs+1.6*p.smile;
 const restY=1.17*load-.19*lag.inhale-.13*brace;
 const neckY=.74*p.chinY+.26*lag.chinY+1.75*(lead.inhale-lag.inhale);
 const lift=max(0,restY-neckY-7);
 const weight=unit(.75+.032*load-.031*lift);
 const bones={
 chest:[602+sway,934-sternum],neck:[610+p.chinX,903+neckY],
 shoulderL:[280+sway,923-1.25*sternum-.65*torque+2*load],
 shoulderR:[980+sway,838-1.38*sternum+.58*torque+1.4*load],
 elbowL:[184,1168],elbowR:[1027,1168],
 wrist:[475+.46*lag.shift+.26*p.chinX+.062*torque,996+restY]
 };
 return {...p,bones,sternum,sway,brace,torque,load,weight,lift,restY,
 chinX:.78*p.chinX+.22*lag.chinX+.14*sway,
 chinY:mix(neckY,restY+.23*load,.58*weight),
 roll:mix(p.roll,lag.roll,.19),pitch:mix(p.pitch,lag.pitch,.21),
 leftY:bones.shoulderL[1]-923,rightY:bones.shoulderR[1]-838,
 wristX:bones.wrist[0]-475,
 brow:.23*sin(3*tau*p.t/T)+p.glance*.59-p.sink*.4+p.wake,
 fingers:p.fingers||Array(4).fill(p.tap)}
}
const hz=120,samples=hz*T,hairCache=[],tuning=[[17,.49,1.4],[13,.54,1.2],[16,.56,1],[12,.52,1.26],[10,.50,1.28],[14,.51,1.17],[12,.52,1.21],[9,.43,1.5]];

function chains(){return tuning.map(()=>[[0,0],[0,0],[0,0]])}
function advance(all,j,sample,periodic){
 const t=j/hz,h=1/hz,pr=sample(t-h),p=sample(t),ne=sample(t+h);
 const acc=k=>(ne[k]+pr[k]-p[k]*2)*hz*hz;
 const frame=[];
 all.forEach((links,i)=>{
 let [k,d,m]=tuning[i];
 let force=-(acc('chinX')+acc('roll')*(i===7?659:306)+acc('yaw')*182+acc('chinY')*(i%2?.34:-.3))*.46;
 let want=-p.roll*(i===7?104:89)+(i%2?1:-1)*p.pitch*36+(periodic?1.8*sin(tau*t/T*(i%3+3)+i*1.3):1.4*sin(t*(1.35+i*.17)+i*1.3));
 for(let n=0;n<links.length;n++){
 let state=links[n],freq=k*(1-.11*n);
 let accn=(want-state[0])*freq**2-d*2*freq*state[1]+force*(.45+.17*n);
 state[1]+=accn*h;state[0]+=state[1]*h;want=state[0];
 }
 const bound=i===7?47:i<2?13:29;frame.push(links.map(s=>bound*Math.tanh(s[0]*m/bound)))
 });

 return frame
}
function simulate(){
 const all=chains();
 for(let j=-2*samples;j<=samples;j++){
 const frame=advance(all,j,demoRig,true);
 if(j>=0)hairCache.push(frame)
 }
}
const demoRig=t=>body(demo,t);
function interpolate(a,b,f){return a.map((row,i)=>row.map((x,k)=>mix(x,b[i][k],f)))}
function dynamics(t){
 if(!hairCache.length)simulate();
 const n=(t%T+T)%T*hz,j=floor(n);
 return interpolate(hairCache[j],hairCache[j+1],n-j)
}
// Seekable spring simulation. Use the same integration step for export and interactive playback.
function createPlayer(id='demo',seed=73,stable=false,meta=null){
 const clip=clips.get(id)?.(seed,meta);
 if(!clip)throw Error('Unknown clip '+id);
 let last=-Infinity,all,a,b;
 const sample=t=>{const p=body(clip.sample,t);return clip.solve?clip.solve(p,clip.sample(t)):p};
 function hair(t){
 if(id==='demo')return dynamics(t);
 const n=t*hz,j=floor(n);
 // Deterministic short seeks. For long jumps, integrate the last 8 s
 // instead of replaying hours of physics. Preserve exact 120 Hz stepping.
 if(stable){
   if(j+1<last||last===-Infinity||j-last>hz*12){last=max(-hz*4,j-hz*8);all=chains()}
 }else if(j+1<last||j-last>hz*4){last=j-hz*4;all=chains()}
 while(last<j+1){a=b;b=advance(all,++last,sample,false)}
 return interpolate(a,b,n-j)
 }
 return {id,seed,clip,sample,frame(t){if(clip.once)t=max(0,min(t,clip.duration));return {model:clip.model||"rest",pose:sample(t),hair:hair(t)}},
 input(t){clip.input?.(t);last=-Infinity},
 pet(t,opts){return clip.pat?.(t,opts)===true},
 sleep(night,idleSec){clip.setSleep?.(night,idleSec)},
 draw(t,options){return drawFrame(this.frame(t),options)}}
}


;
// A score emits controls only. Torso, contacts, face and physics live in the shared rig.
// Timed acting beats drive the sternum and hands before the neck responds.
function score(t){
 t=(t%T+T)%T;
 let beat=(a,b,c,d)=>bend(t,a,b)-bend(t,c,d);
 const glance=beat(1.21,2.52,4.44,5.64),sink=beat(5.72,7.97,9.02,9.72),wake=beat(9.01,9.51,9.58,10.55),
 settle=beat(9.61,10.05,10.12,10.66),smile=beat(2.03,3.12,3.64,4.81)+.82*beat(10.14,11.18,11.81,13.32),
 stretch=beat(1.68,2.49,3.45,4.54),peek=beat(10.1,11.2,11.55,12.94);
 const phase=tau*t/T;
 const lungs=sin(3*phase-.62+.23*sin(phase))+.22*sin(6*phase-.22)+.10*sin(phase*5+1.8);
 const inhale=7.7*lungs+15*glance-10*sink+20*wake+7*peek+2.1*smile;
 const shift=6.2*sin(phase*2-.4)+17*glance-15*sink+14*wake-12*peek;
 let roll=.012*sin(phase*3-1.4)+.112*glance-.079*sink+.126*wake-.043*settle-.086*peek+.018*stretch;
 const yaw=.016*sin(phase*2)-.092*glance+.079*sink-.075*wake+.053*peek;
 const pitch=.018*sin(3*phase-1)+.051*glance-.059*sink+.099*wake-.025*settle+.02*peek;
 let press=7*sink+2.6*lungs-3*glance-6*wake-1*peek;
 const chinX=shift*.82+glance*6-sink*7+peek*4;
 const chinY=-.57*inhale+press*.98-9*stretch-24*wake+6*settle-2*peek;
 const tap=beat(.62,.82,.86,1.08)+beat(4.47,4.77,4.89,5.26)+.95*beat(9.17,9.37,9.46,9.78)+.48*beat(11.82,12.13,12.17,12.55);
 return {t,lungs,inhale,shift,roll,yaw,pitch,press,chinX,chinY,tap,glance,sink,wake,smile,peek,stretch,settle}
}

function demo(t){
 const p=score(t),pre=score(t+.105),tail=score(t-.14);
 // Eyes find a target before turning. Transfer the weight back in two beats.
 p.shift+=5.6*(pre.glance-pre.peek)-9*pre.sink+10*pre.wake;
 p.inhale+=6.4*pre.glance+9*pre.wake-3.7*pre.sink;
 p.chinY+=3.4*tail.lungs-28*p.wake+6*p.settle;
 p.roll+=.024*(tail.glance-p.glance)+.019*(tail.wake-p.wake);
 p.gaze=gaze(p.t);
 p.lids=[cue(p,-1),cue(p,1)];
 p.fingers=[p.tap,score(t-.044).tap,score(t-.084).tap,tail.tap];
 return p
}
function random32(seed){
 let state=seed>>>0;
 return ()=>{let n=state=(state+0x6D2B79F5)>>>0;
 n=Math.imul(n^n>>>15,n|1);n^=n+Math.imul(n^n>>>7,n|61);
 return ((n^n>>>14)>>>0)/4294967296}
}
function lastBefore(events,t){
 let a=0,b=events.length;
 while(a<b){let m=(a+b)>>>1;if(events[m].at<=t)a=m+1;else b=m}
 return events[a-1]
}
function randomTrack(seed,low,high,generate){
 const random=random32(seed),events=[];
 let at=0;
 return {events,read(t){
 while(at<=t){at+=low+(high-low)*random();events.push({at,...generate(random,events.at(-1))})}
 return lastBefore(events,t)
 }}
}
function idleSource(seed){
 const blink=randomTrack(seed^213,2,6,r=>({repeat:r()<.19,width:.8+.55*r()}));
 const eyes=randomTrack(seed^883,4,12,(r,old)=>({from:old?.to||[-.34,.51],to:[1.55*r()-.78,1.06*r()-.46],turn:r()*.67+.25}));
 const tilt=randomTrack(seed^345,7,16,r=>({angle:(r()<.5?-1:1)*(.032+.047*r()),length:2.7+r()*3.4}));
 const grin=randomTrack(seed^675,8,22,r=>({amount:.38+.58*r(),length:1.5+r()*2.1}));
 const curl=randomTrack(seed^67,4.8,13,r=>({amount:.35+.65*r(),twice:r()<.27}));
 const sigh=randomTrack(seed^451,15,35,r=>({amount:.43+.57*r()}));
 const micro=randomTrack(seed^3,.95,2.4,r=>({x:r()*.18-.09,y:r()*.13-.065}));
 const inputs=[],pats=[];
 const sleepy={live:false,night:false,idleSec:0};
 function setSleep(night,idleSec=0){
 sleepy.live=true;sleepy.night=!!night;sleepy.idleSec=max(0,Number(idleSec)||0);
 }
 function rest(t){
 const last=lastBefore(inputs,t);
 const rawAge=t-(last?.at||0),r=random32((seed^1271)+Math.round((last?.at||0)*1e3));
 const age=sleepy.live?max(rawAge,sleepy.idleSec):rawAge;
 const nod=sleepy.live?(sleepy.night?78+r()*42:165+r()*65):(122+r()*57);
 const nap=sleepy.live?(sleepy.night?155+r()*65:300+r()*110):(243+95*r());
 // The short doze uses the same face-only score as the approved preview.
 // Keep deep sleep, sleepy pats and waking on the existing rest rig.
 const down=sleepy.live?0:bend(age,nod,nod+3.2)-bend(age,nod+5,nod+7.4);
 const sleep=bend(age,nap,nap+5);
 const drowsy=sleepy.live?(sleepy.night?bend(age,28,130)*.11:bend(age,110,240)*.055):0;
 return {age:rawAge,idleAge:age,nod,nap,sink:max(sleep,down),sleep,drowsy}
 }
 function input(at,soft=false){
 while(inputs.length&&inputs.at(-1).at>at)inputs.pop();
 const r=rest(at),last=inputs.at(-1);
 if(last&&at-last.at<2.4&&last.power>0)return;
 sleepy.idleSec=0;
 inputs.push({at,power:soft?r.sink*.55:r.sink})
 }
 function pat(at,opts={}){
 while(pats.length&&pats.at(-1).at>at)pats.pop();
 const r=rest(at),last=pats.at(-1);
 if(last&&at-last.at<1.5)return false;
 const dozing=r.sink>.08;
 const dir=opts?.dir===1||opts?.dir===-1?opts.dir:(pats.length%2?-1:1);
 const nuzzle=!dozing&&opts?.consecutive===true;
 pats.push({at,dir,sleepy:dozing,nuzzle,sink:r.sink});
 if(dozing)input(at+.52,true);
 return true
 }
 function patting(t){
 const h=pats.length?lastBefore(pats,t):null;
 return !!h&&t-h.at>=0&&t-h.at<1.7
 }
 function sample(t){
 const r=rest(t),b=blink.read(t),e=eyes.read(t),h=tilt.read(t),m=grin.read(t),c=curl.read(t),s=sigh.read(t),q=micro.read(t);
 const pulse=(x,a,b,c,d)=>bend(x,a,b)-bend(x,c,d);
 const age=r.age,hit=lastBefore(inputs,t),power=hit?.power||0;
 const ph=pats.length?lastBefore(pats,t):null,pt=ph?t-ph.at:-1;
 const isSleepyPat=!!ph?.sleepy;
 const isNuzzle=!!ph?.nuzzle;
 const patSink=isSleepyPat&&pt>=0&&pt<.6?(ph.sink||0)*(1-bend(pt,.38,.6)):0;
 const sink=max(patSink,r.sink+power*(1-bend(age,.04,.65)));
 const wake=power*pulse(age,.08,.62,.69,1.88),settle=power*pulse(age,.71,1.16,1.17,1.91);
 const free=1-S(sink*1.32),awake=free*(1-wake);
 const patEnv=pt>=0&&pt<1.65?pulse(pt,0,.24,1.02,1.55)*(isSleepyPat?1:awake):0;
 const patWave=pt>=0&&pt<1.3?sin(pt*(isSleepyPat?11.5:14.5))*pulse(pt,.02,.15,.55,1.18)*(isSleepyPat?.75:awake):0;
 const patDir=ph?ph.dir:1;
 const nuzzleAmt=isNuzzle?patEnv:0;
 const gt=t-e?.at,turn=e?e.turn*pulse(gt,.18,1.09,2.34,3.93)*awake:0;
 const follow=turn*(e?.to[0]||0);
 const roll=(h?h.angle*pulse(t-h.at,0,.93,h.length-.97,h.length)*awake:0)+patDir*(isNuzzle?.112:isSleepyPat?.054:.076)*patEnv+.028*patWave;
 const baseSmile=m?m.amount*pulse(t-m.at,0,.64,m.length-.7,m.length)*awake:0;
 const smile=patEnv>0?min(1,baseSmile+(isNuzzle?1:isSleepyPat?.42:.88)*patEnv):baseSmile;
 const stretch=s?s.amount*pulse(t-s.at,0,1.31,1.63,3.41)*awake:0;
 const fingers=[0,.046,.096,.156].map(lag=>{
 const x=t-c?.at-lag;
 return c?c.amount*awake*(pulse(x,0,.19,.27,.53)+(c.twice?.65*pulse(x,.56,.72,.75,1.04):0)):0
 });
 const phase=1.417*t+.38*sin(.45*t)+.41*sin(.19*t)-.62+(seed%17)*.26;
 const lungs=sin(phase)+.201*sin(phase*2+.97)+.071*sin(.88*t);
 const heave=8.3*lungs+12*stretch+6*turn+4*smile-14*sink+34*wake+(isSleepyPat?3.5:5.5)*patEnv;
 const shift=6*sin(t*.77)+3.5*sin(t*.31)+20*follow+156*roll-22*sink+21*wake;
 const gaze=e?e.to.map((v,i)=>mix(e.from[i],v,bend(gt,0,.148))+(q?[q.x,q.y][i]*pulse(t-q.at,0,.09,.43,.59):0)):[-.34,.51];
 const bt=(t-b?.at)/b?.width;
 const patBlink=!isSleepyPat&&patEnv>0?wink(pt,.04,.07,.06,.16)*awake:0;
 const lids=[-.005,.005].map(o=>{
 const k=bt+o,close=b?max(wink(k,0,.073,.022,.146),b.repeat?wink(k,.28,.074,.018,.144):0):0;
 return mix(.066+.046*sin(.85*t)+.126*smile+.082*stretch-.127*wake+(isNuzzle?.36:isSleepyPat?.14:.22)*patEnv+(r.drowsy||0),1,max(close*awake,S((sink-.08)/.72),hit&&!power?wink(age,0,.062,.018,.15):0,patBlink))
 });
 return {t,lungs,inhale:heave,shift,roll:roll+.058*follow+.013*sin(phase-.58)-.088*sink+.116*wake-.041*settle,
 yaw:.072*follow+.012*sin(.73*t)+.068*sink-.071*wake,pitch:.015*sin(phase-.24)+.027*turn+.024*stretch-.057*sink+.106*wake-.02*settle+.024*patEnv,
 press:8*sink-2.7*lungs-3*turn-7*wake+2.2*patEnv,chinX:.83*shift-5*sink+patDir*(isNuzzle?9:6)*patEnv+2.5*patWave,chinY:-.57*heave+2.2*sin(phase-.41)+7*sink-47*wake+7*settle-4*turn+4.2*patWave-2.5*patEnv,
 tap:fingers[0],fingers,glance:turn,sink,wake,settle,smile,stretch,peek:0,nuzzle:nuzzleAmt,lids,gaze:[mix(gaze[0],.12,wake),mix(gaze[1],-.47,wake)],state:wake>.05?'醒来':r.sleep>.84?'熟睡':sink>.08?'打盹':'清醒',age}
 }
 return {sample,input,pat,patting,rest,setSleep,tracks:{blink,eyes,tilt,grin,curl,sigh,micro}}
}

;
const pockets='M15 1061 L87 994 L150 929 Q224 838 364 853 L425 797 L922 684 L1018 766 Q1120 775 1160 845 L1210 1106 L1146 1179 H40Z';
const shoulder='M22 1106 L139 936 L224 918 L297 921 L388 913 L484 933 L519 957 L736 968 L859 948 L980 842 L1041 818 L1066 797 L1081 785 H1202 V1200 H23Z';
const cuff='M12 1017 L128 1009 Q183 994 244 954 Q357 880 466 924 Q494 929 530 947 L555 951 Q666 945 704 954 Q763 934 795 935 Q910 916 1023 1003 L1176 1110 L1197 1200 H28Z';
const hand='M426 1055 Q435 991 470 967 Q504 945 542 945 Q586 936 613 943 Q671 938 698 973 Q714 988 694 996 Q700 1021 677 1023 Q653 1036 643 1030 L617 1028 Q599 1045 563 1032 Q547 1025 515 1042 Q476 1058 452 1051Z';
const tuft='M287 288 L378 274 L407 289 Q433 305 465 307 Q479 308 477 293 Q434 250 445 187 H595 V15 H280Z';
const bottomHair='M76 812 C97 929 190 954 226 913 Q279 927 318 890 L370 913 Q475 903 567 926 Q712 912 796 884 Q831 899 856 882 L815 935 Q923 942 975 829 L996 852 L1057 789 L1147 766';
const outerL='M60 638 L223 405 L317 361 L242 570 L201 667 Q153 820 289 859 L312 866 Q299 907 256 894 L269 930 L203 919 L140 934 L100 878 L38 830Z';
const leftBang='M235 531 L414 438 L422 538 Q388 662 381 782 C435 838 418 856 472 882 L498 881 Q489 913 423 911 L345 897 C259 864 220 812 216 650Z';
const sideR='M864 505 L950 475 Q1044 602 1003 712 L973 689 Q994 807 924 884 L939 843 Q907 923 814 934 Q835 921 847 896 Q825 903 797 889 Q835 862 855 799 Q823 807 801 801 Q862 763 855 644Z';
const fringe='M395 370 L551 294 L909 463 L845 619 Q801 621 745 597 L780 619 Q695 593 607 493 L621 612 Q627 672 677 710 Q661 723 619 714 L643 733 Q564 734 507 675 Q525 711 568 735 Q480 721 421 567Z';
const headCap='M90 487 L374 223 L406 277 Q439 265 493 238 L588 141 H1022 L1155 438 L1161 717 L1095 756 L1042 620 L984 553 L896 510 L867 628 L817 609 L765 580 L617 480 L548 515 L469 473 L425 525 L395 644 L311 725 L242 546 L137 651Z';
const lockR='M828 312 L1038 278 L1149 458 L1160 800 L1004 773 L975 625 L892 540Z';
const cutFace='M322 615 Q370 418 506 399 Q779 292 900 592 Q915 750 843 842 Q793 917 689 965 Q550 1017 440 887 Q323 888 321 731 L322 615Z';
function build(){
 layer('backstop',[90,560,1060,624],()=>{
 const collar='M178 1007 Q164 892 286 852 L814 672 Q920 644 1030 786 L1113 1030Z';
 fill(collar,'#101333');
 clip(collar);C.drawImage(under,791,856,276,194,717,773,356,221);pop();
 fill('M195 966 Q255 867 352 855 L852 741 Q1008 729 1074 812 L1016 919 L449 989Z',grad(470,772,545,970,'#0a0f31','#232b59'));
 fill('M373 924 L340 834 Q526 790 739 776 L898 866 L672 1012Z','#172047');

 });
 layer('hood',[20,686,1190,505],()=>{
 cut(shoulder);
 fill('M166 994 Q228 878 405 891 L608 966 L762 938 L903 914 L978 947 L1113 1085 L883 1150 L196 1129Z','#151b40');
 stroke('M185 959 Q215 899 309 915 L385 891','#0c1330',12);
 fill('M170 990 Q206 916 281 920 L318 930 L212 1022Z',grad(221,924,269,991,'#1c2757','#101435'));
 fill('M866 890 Q984 729 1077 802 Q996 798 928 916Z','#171f49');stroke('M921 842 Q1012 762 1077 801','#0b1330',8);
 fill('M732 964 Q835 936 912 871 L961 860 L852 976Z','#101431');
 });
 layer('neck',[457,752,346,260],()=>{
 const throat='M485 846 Q595 890 755 802 L719 926 Q683 967 632 984 Q578 957 519 942Z';
 fill(throat,grad(576,871,604,982,'#662e3c','#b55450','#f39a79'));stroke(throat,ink,9);
 fill('M525 886 Q604 942 721 867 Q676 935 620 951Z','#7b3343aa');
 stroke('M471 922 Q563 931 636 984 Q730 920 784 924','#090f2a',14)
 },11);
 layer('outer',[90,230,1045,720],()=>{
 const b='M218 629 Q328 390 616 326 Q891 296 996 612 Q1047 814 828 899 L383 885 Q199 919 218 629Z';
 fill(b,grad(420,590,484,928,'#5f58a5','#1633b4','#0a1449'));
 });
 layer('skull',[82,186,1060,755],()=>{
 const back='M259 595 Q267 357 560 251 Q821 198 937 521 Q990 688 885 838 L754 865 L443 843 Q214 817 259 595Z';
 clip(back);C.drawImage(under,72,109,1074,812,165,229,887,675);pop();
 });

 facePart=layer('face',[309,351,634,664],()=>{},9);
 texCtx=facePart.im.getContext('2d',{willReadFrequently:true});
 layer('brows',[328,510,503,246],()=>{
 fill('M354 728 Q414 623 481 660 Q420 643 354 728','#322849');
 fill('M623 600 Q681 510 806 556 Q680 530 623 600','#302548');
 stroke('M643 576 Q701 525 777 549','#79749a',3.1);
 stroke('M379 696 Q420 652 453 656','#777295',3)
 },14);
 // The outer, temporal and central locks share a scalp boundary and have separate chain weights.
 layer('locks',[52,179,1125,786],()=>{
 const shell='M54 80 H1188 V773 L1053 795 Q1034 796 992 839 L975 817 Q950 877 884 917 Q850 934 813 935 L852 894 Q826 904 794 889 Q841 859 857 801 Q826 807 801 801 C846 779 869 712 849 624 Q787 611 744 597 L779 617 Q685 590 606 493 L617 600 Q625 675 677 710 Q661 721 620 715 L643 733 Q566 733 507 678 Q532 717 568 731 Q469 710 421 557 Q388 648 377 780 Q403 865 470 883 L498 881 Q485 923 362 900 L312 883 Q275 929 224 917 L187 925 L60 917Z';
 C.save();let keep=path('M0 0H1250 V1250H0Z');keep.addPath(path(tuft));C.clip(keep,'evenodd');clip(shell);raw();
 fill('M312 728 Q367 792 383 771 Q397 821 432 865 Q372 845 337 812 Q318 776 312 728Z',grad(353,763,349,837,'#ded8ec','#dfdaec','#dcd6ea'));
 fill('M791 592 Q850 618 887 593 Q863 640 857 691 Q836 633 809 605Z',grad(856,598,841,651,'#e0dcef','#ded9ec'));
 fill('M304 724 Q341 762 378 750 L417 845 Q330 825 304 724Z',grad(334,772,354,835,'#dfd9ed','#ded8ec'));stroke('M420 556 Q390 639 377 780 Q388 822 410 845','#1b1127',6);
 fill('M622 502 Q668 523 681 517 C717 523 762 492 786 511 L824 603 Q808 586 784 609 Q748 592 700 562 L628 594Z',grad(685,504,674,602,'#e3dff1','#d9d5eb','#d3cfe5'));
 stroke('M638 458 Q694 550 767 606','#786d91',3.3);
 fill('M740 593 Q794 617 847 619 Q867 663 845 729 Q872 682 862 607 L817 599 L783 544 L796 592 L740 568Z',grad(769,564,841,645,'#d2cde6','#dcd7eb','#e5e1f2'));
 fill('M338 630 C355 690 352 707 366 741 L385 762 L406 636 L364 625Z',grad(349,665,399,668,'#d8d5e8','#ded9ec','#e5e2f2'));
 stroke('M337 578 C333 641 349 712 376 763','#827698',3.5);
 stroke('M420 558 Q389 670 377 780 Q399 850 448 879','#180f28',5.9);
 stroke('M641 479 Q702 576 765 606','#635574',3.6);
 fill('M730 575 Q791 615 849 618 Q866 681 849 725 L865 700 Q889 632 864 584 L815 568 L778 548 L792 579Z',grad(806,560,842,641,'#e1deed','#d5d0e7','#e3dfed'));
 fill('M609 474 Q661 562 770 607 Q718 566 712 525 Q758 593 846 625 Q855 678 837 744 Q901 630 863 534 L825 512 Q798 527 776 500 L743 498 Q716 516 687 477 Q636 432 607 409Z',grad(690,419,670,636,'#e7e3f3','#e3dff0','#ddd9eb','#cbc6e3'));
 fill('M622 500 Q679 581 767 606 Q741 572 728 547 Q763 590 839 619 L857 661 L860 607 L844 551 L805 516 L749 510 L693 474 L632 466Z',grad(729,479,712,620,'#e4e0f1','#e0dcee','#d5cfe9'));
 fill('M340 557 Q349 657 372 731 L384 765 L422 553 L390 584Z',grad(367,547,342,751,'#e0dcee','#dfdbed','#cbc6e3'));
 fill('M282 647 Q310 802 394 840 L373 752 Q338 715 333 651Z',grad(332,659,325,836,'#e0dbec','#e1dceb','#d4cfe9'));
 stroke('M337 579 Q340 682 377 781','#9088a9',3);
 stroke('M418 547 Q386 665 378 777 Q392 856 455 880','#1b142a',5.6);
 fill('M600 425 Q634 542 761 606 Q632 560 600 425','#615877');
 fill('M697 494 Q745 583 839 619 Q740 588 697 494','#645778');
 fill('M812 518 Q840 568 849 621 Q833 571 812 518','#8a7da0');
 stroke('M734 583 Q779 613 849 623 Q867 677 851 722','#211731',5.1);
 cut('M686 364 L731 357 L812 382 Q848 395 822 436 L772 503 L734 508 L719 479 L764 432 L701 413Z');
 pop();pop();
 const roof='M379 310 Q438 263 486 258 Q459 276 477 297 Q438 301 379 310Z';
 fill(roof,grad(415,281,439,318,'#dad4ec','#e6e2f2'));stroke('M380 309 Q434 264 483 258',blueblack,9);
 },10);
 layer('silk',[48,277,1136,660],()=>{
 // A few light contour filaments can move beyond the primary bob.
 fill('M288 430 C211 571 72 640 122 748 C62 652 219 542 288 430','#272444ca');
 fill('M277 579 C227 735 288 913 404 904 C273 891 226 735 277 579','#494370ab');
 fill('M867 394 C1020 432 1191 562 1112 707 C1181 565 1014 432 867 394','#272444d5');
 fill('M956 633 Q994 860 831 910 Q1003 863 956 633','#413968bb');
 fill('M419 486 Q418 664 552 700 Q426 658 419 486','#69598f99');
 fill('M525 429 Q542 545 620 581 Q527 541 525 429','#8d76a590');
 },14);
 // Independent temple curls, with a painted return edge over the intact bob.
 layer('wispL',[212,510,252,415],()=>{
 fill('M268 539 C213 696 274 874 408 898 Q378 898 349 882 C242 827 211 659 268 539',grad(235,609,332,881,'#e9e4f5','#cccae8','#aba5d4'));
 fill('M268 539 C217 692 265 833 373 891 C263 844 212 692 268 539','#655d8a');
 fill('M244 624 Q234 804 336 861 Q241 795 244 624','#fffdffb3')
 },9);
 layer('wispR',[834,474,204,466],()=>{
 fill('M920 494 C1010 668 965 865 858 917 C961 880 1024 677 920 494',grad(941,546,971,849,'#f4f0fa','#e1daef','#bab4dc'));
 fill('M920 494 C1024 677 961 880 858 917 C968 883 1029 674 920 494','#39315b');
 fill('M962 658 Q976 797 897 878 Q976 813 962 658','#fffaff9c')
 },9);
 layer('tuft',[280,38,320,309],()=>{
 cut(tuft);
 fill('M400 249 Q422 286 466 300 Q436 267 437 231 Q445 280 464 291 L481 308 Q411 303 400 249',grad(419,250,457,305,'#d9d3ec','#e7e2f2'));

 },8);
 layer('foreShadow',[145,873,902,255],()=>{glow(610,976,292,56,'#9f464556','#a3362200')});
 layer('sleeves',[20,867,1172,330],()=>{
 cut(cuff);
 // Restore the hidden sleeve and continue both turquoise ribbons up beneath the fingers.
 const base='M423 1050 Q433 986 467 962 Q534 939 603 941 Q676 934 699 975 L700 1019 L650 1035 L560 1039 L487 1051Z';
 clip(base);
 fill(base,grad(492,952,498,1061,'#0d1335','#182049','#232b57'));
 fill('M421 1060 Q430 986 469 982 L516 987 Q484 1011 476 1060Z','#0d1231');
 fill('M571 1072 Q572 1035 579 964 L626 965 Q620 992 618 1071Z',grad(575,977,577,1056,'#194879','#3f92d1','#68c1f8'));
 fill('M660 943 Q704 973 726 1054 L780 1046 Q751 947 662 938Z',grad(684,958,713,1016,'#1d558c','#3fa8f2','#48b4ff'));
 pop();
 fill('M651 950 Q691 963 711 1033 L704 1033 Q681 971 651 950Z',grad(674,983,685,1033,'#172044','#202850'));
 fill('M666 950 Q704 977 722 1054 Q734 1025 745 1003 Q714 962 665 950',grad(690,959,723,1037,'#277ec8','#43aaf8','#48affb'));
 fill('M573 1045 L574 1020 L618 1014 L618 1045Z',grad(579,1014,579,1045,'#246490','#448bc8','#65c0fb'));
 stroke('M426 1051 Q438 985 475 964','#080e25',8);
 },10);
 layer('seam',[426,950,338,157],()=>{
 fill('M468 1092 Q480 1020 533 1003 Q483 1027 468 1092','#0a1130');
 fill('M680 961 Q718 1002 726 1088 Q721 1010 680 961','#acf1ff73');
 fill('M523 1046 Q589 1029 664 1037 Q587 1038 523 1046','#0a123353')
 },8);
 layer('touch',[393,904,363,192],()=>{
 glow(567,1018,156,43,'#030720e6','#05082200');
 glow(638,1010,88,32,'#080b23b3','#08081800')
 },9);
 // The four silhouettes overlap at the knuckles. Restore the shaded underside
 // of each digit so that the adjoining finger can drop without exposing the cuff.
 const index='M588 945 Q637 937 668 952 Q718 980 695 993 Q688 1000 669 993 Q626 946 590 955Z';
 const middle='M553 956 L593 946 Q629 947 657 975 Q699 1009 680 1020 Q665 1029 642 1013 Q599 965 561 969Z';
 const ring='M526 967 Q561 956 595 968 Q632 982 655 1010 Q663 1028 638 1030 Q614 1028 588 1005 Q552 982 529 990Z';
 const little='M514 980 Q565 979 603 1008 Q630 1031 596 1037 Q576 1039 555 1031 L513 1039Z';
 const palm='M429 1051 Q442 984 479 962 Q543 938 604 944 L608 953 L572 966 L547 987 L562 1027 Q527 1031 492 1049 Q466 1054 446 1049Z';
 layer('hand',[411,916,222,164],()=>{cut(palm);
 fill('M543 967 L595 956 L562 982 L543 1013 L535 1000Z',grad(524,965,541,1016,'#ffebdf','#ffdfd1'))
 },6);
 for(const [name,mask,shade] of [
 ['index',index,'M603 954 Q637 948 671 981 L672 988 L607 976Z'],
 ['middle',middle,'M570 972 Q618 963 663 1017 L624 1010Z'],
 ['ring',ring,'M552 993 Q591 988 626 1022 L583 1018Z'],
 ['little',little,null]
 ])layer(name,[489,921,237,144],()=>{
 if(shade){fill(shade,'#ea9f88');stroke(shade,'#b66552',1.6)}
 cut(mask);
 // Feather the old lower outlines into the shaded joint, leaving the new
 // top silhouette of the next digit as the only dark edge.
 const join={index:'M636 957 Q651 964 670 985',middle:'M585 968 Q616 977 650 1013',ring:'M559 991 Q585 995 608 1016'}[name];
 if(join){clip(mask);stroke(join,'#d58d7499',5);pop()}
 },5)
}


;
const eyelash='#160e1d';
function wink(t,at,close,hold,rise){
 const u=t-at;return u<0?0:u<close?S(u/close):u<close+hold?1:1-S((u-close-hold)/rise)
}
function cue(p,side){
 const t=p.t+side*.008;
 const blink=max(wink(t,.81,.078,.02,.122),wink(t,3.08,.145,.22,.214),wink(t,5.33,.071,.014,.12),wink(t,5.62,.07,.0,.12),wink(t,7.48,.42,1.13,.151),wink(t,11.24,.13,.19,.177),wink(t,13.33,.08,.024,.16));
 let heavy=curve(t,0,.06,.9,.08,1.4,0,3.23,.14,4.67,.085,5.87,.12,6.94,.35,7.38,.66,8,.76,9.05,.85,9.25,-.12,9.87,0,11,.11,12.89,.04,14,.06);
 return mix(heavy,1,blink)
}
function gaze(t){
 return [
 curve(t,0,-.34,.38,-.32,.48,-.77,1.15,-.75,1.31,.24,1.62,.24,1.73,.14,3.68,.14,3.89,.34,4.5,.35,4.64,.79,5.21,.77,5.45,.04,5.84,.04,6.02,-.52,6.94,-.5,7.21,-.31,8.98,-.25,9.25,.35,9.67,.36,9.8,.01,11.65,.03,11.95,-.16,12.53,-.19,12.66,-.43,13.7,-.34,14,-.34),
 curve(t,0,.51,1.15,.53,1.32,-.36,1.68,-.27,4.51,-.32,4.64,.01,5.24,.02,5.72,.25,7.1,.47,8.94,.74,9.25,-.58,9.88,-.22,11.85,-.19,12.55,.05,12.69,.51,14,.51)
 ]
}
function iris(s,dx,dy,t,p){
 const pupil=1-.064*p.wake+.022*p.smile+.011*sin(tau*t*3/T);
 save(dx,dy,0,pupil,pupil);
 // The iris texture is taken from the large, unclipped central portion of each source eye.
 let r=s<0?49:48;
 const e=new Path2D();e.ellipse(0,0,r,55,0,0,tau);
 fill(e,grad(0,-51,0,54,'#130f31','#292361','#6154cf','#b3abfe','#eee4ff'));
 clip(e);
 save(0,0,.371);
 C.drawImage(art,0,0,620,620,s<0?-484:-738,s<0?-813:-709,1240,1240);pop();
 let tint=grad(0,21,0,53,'#8a80ff00','#b8b0ff96','#ddd5ff');fill('M-53 20 H53 V60 H-53Z',tint);
 glow(0,45,39,23,'#eeebffcf','#c1baff00');
 oval(-2,43,19,11,'#efeaff9c');
 pop();stroke(e,'#17122c',6.2);
 let glint=1.6*sin(tau*t*4/T);
 oval(-6-dx*.16,-21-dy*.17,3.4,3.4,'#fffeffb0');
 oval(12,-24,2.5+glint*.27,2.5+glint*.27,'#fffef77a');
 oval(25,16,3.8,4.3,'#c2c2fff2');glow(1,33,27,18,'rgba(215,204,255,'+(.25+.22*sin(tau*t/7))+')','#dcd4ff00');
 pop()
}
function drawEye(s,p,gx,gy,extra){
 const left=s<0,t=p.t,smile=p.smile,blink=max(-.084,p.lids[left?0:1],extra>0?extra:-.084),open=1-blink;
 const x=left?-137:144,y=left?18:16;
 save(x,y,(left?-.026:.022),s,1);
 // Coordinates go from the tear duct to the temporal corner for both eyes.
 let high=left?-52:-57,low=54-10*smile-2*p.weight-1.5*p.glance*s;
 let start=-79,end=left?80:83,outer=-8+blink*26-smile*4;
 let inner=-6+blink*27-smile*3;
 let shut=53-60*smile-2.6*p.weight;
 let l1=mix(shut,high-15,open),l2=mix(shut,high-24,open),b1=mix(shut,low+16,open),b2=mix(shut,low+16,open);
 let upper='M'+start+' '+inner+' C-52 '+l1+' 45 '+l2+' '+end+' '+outer;
 let aperture=upper+' C66 '+b2+' -49 '+b1+' '+start+' '+inner+'Z';
 if(open>.009){
 fill(aperture,grad(-23,-22,0,55,'#d6bfc3','#fff6ef','#fffefa'));
 clip(aperture);
 iris(s,(left?4:-8)+gx*22*s,4+gy*14,p.t,p);
 stroke(upper,'#32152b38',29);pop();
 stroke('M-48 '+(low*open*.78+shut*blink*.7)+' Q-27 '+(low*open*1.08+shut*blink*.79)+' 1 '+(low*open*.95+shut*blink*.82),'#8f514452',2.3);
 }
 const sw=8+12*open;
 save(0,-sw*.74);
 stroke(upper,'#a646393c',sw*.68);pop();
 const lash=upper+' Q'+(end+10)+' '+(outer-6)+' '+(end+19+15*open)+' '+(outer-12-14*open)+' Q'+(end+10)+' '+(outer-8-4*open)+' '+(end-9)+' '+(outer-sw)+' C41 '+(l2-sw*1.41)+' -55 '+(l1-sw*.85)+' '+start+' '+inner+'Z';
 fill(lash,grad(0,-65,70,20,'#0c0816','#170d18','#471911'));
 stroke(upper,ink,3+open*2);
 save(61,mix(outer-6,l2*.56+outer*.44,.87),-.15*open,1,.56+.44*open);
 fill('M-9 -6 Q8 -12 18 '+(-23-12*open)+' L13 -5 L17 -7 L11 6Z','#180e18');
 pop();
 if(open>.01){
 C.globalAlpha=S(open*1.72);
 fill('M'+(end-2)+' '+(outer-14)+' l10 2 Q95 '+(outer+15)+' '+(end-19)+' '+(outer+36*open)+' Q'+end+' '+outer+' '+(end-11)+' '+(outer-6),'#290e16');
 }
 pop();
}
function paintFace(p,extra,gx,gy){
 C=texCtx;C.clearRect(309,351,634,664);
 clip(cutFace);
 // Use the painted clean plate for continuous skin behind the brows and lids.
 C.drawImage(under,324,390,438,455,320,371,609,642);
 fill(cutFace,grad(612,550,603,975,'#f9c9b94d','#ffe6d5a0','#ffe7d2bd','#ffdbceba'));
 glow(622,918,275,86,'#ffeddfd9','#ffeddf00');
 fill('M357 700 Q401 486 426 591 Q476 696 566 737 Q549 722 544 713 Q617 750 659 750 L632 724 Q656 729 685 721 L623 595 L621 521 Q752 647 859 649 L876 344 L335 336Z','#dc70523d');
 pop();
 stroke('M432 882 Q533 1011 685 964 Q790 922 853 832','#190f21',9);
 save(608,740,-.371);
 for(let s of [-1,1]){
 let ex=s*170,ey=82-p.smile*5-p.weight*3;
 glow(ex,ey,93,48,'rgba(255,121,102,'+(.31+.18*p.smile+.05*p.weight+.20*(p.nuzzle||0))+')','#ff855800');
 for(let j=0;j<4;j++){let xx=ex+j*12-16;stroke('M'+xx+' '+(ey+6)+' l9 '+(-12-6*sin(j)),'#ee7f608c',3.8)}
 }
 let noseX=-4+p.yaw*19;
 oval(noseX,84,7,9,'#f09d7955',-.1);oval(noseX,88,2.4,3.3,'#97433099');oval(noseX-3,79,3,2,'#fff4e5');
 for(let s of [-1,1]){
 drawEye(s,p,gx,gy,extra);
 save(s*146,-74-p.wake*12+p.sink*14+p.smile*3+(s>0?-6*p.glance:0),-.024*s,s,1);
 fill('M-46 11 Q-4 -18 44 6 Q-7 -12 -46 11','#b7584193');
 pop()
 }
 let m=p.smile,open=12*m+6*p.wake+7*p.sink;
 save(6+3*p.glance,139+p.sink*2-2*p.smile-2*p.weight,-.02-.061*p.glance+.053*p.sink,.98+m*.11-p.sink*.46-p.wake*.59,1);
 const o=S(p.wake),ry=(-3-9*m+3*p.sink-4*p.glance)*(1-o);
 // One continuous lip contour from the asymmetric smile to the gasp.
 const edge=48-17*o,rt=56-25*o;
 const top='M'+(-edge)+' 0 C'+(-31+3*o)+' '+(16-5*m-33*o)+' '+(28+2*o)+' '+(16-5*m-33*o)+' '+rt+' '+ry;
 if(open>.02){
 save();C.globalAlpha=S(open/3.5);
 const y=16+open*1.23+1.5*o;
 let lips=top+' C'+(29+3*o)+' '+y+' -30 '+y+' '+(-edge)+' 0Z';fill(lips,'#92383b');clip(lips);
 oval(-1,23-3*o,31,14,'#ff9c8a');pop();pop()
 }
 stroke(top,grad(-48,0,56,0,'#421726','#c6614e','#ffcfaf','#a84631','#471527'),5-2*o);
 save();C.globalAlpha=1-o;
 oval(rt-1,ry,4.8,5.7,'#491121');oval(-edge+1,0,4.2,4,'#68242b');pop();pop();
 if(p.pressure>.02&&p.lids[0]<.82&&p.lids[1]<.82){
   const pa=min(1,p.pressure)*(.82+.18*sin(p.t*2.4));
   save(214,-118,.18,pa,pa);
   C.globalAlpha=.84*pa;
   const drop='M0 -24 C7 -9 16 4 15 15 C14 31 -14 31 -15 15 C-16 4 -7 -9 0 -24Z';
   fill(drop,grad(0,-22,0,28,'#eefbff','#8ad9ff','#5ca8ea'));
   stroke(drop,'#2b4372aa',3.2);
   oval(-4,8,3.2,5.6,'#ffffffcc',-.2);
   pop()
 }
 pop();
}

;
// S02. Each score has an unbounded local clock. Replaying a request is explicit.
const modes={think:1,work:2,type:2,edit:2,run:2,read:2,wait:2,question:3,approval:3};
const beat2=(t,a,b,c,d)=>bend(t,a,b)-bend(t,c,d);
const cycle2=(t,n)=>t-n*floor(t/n);
function continuous(id,seed){
 const kind=modes[id],ask=id==='question';
 const blink=randomTrack(seed^414,2.5,5.7,r=>({pair:r()<.19}));
 const saccade=randomTrack(seed^99,1.2,3.6,r=>({x:(r()-.5)*.32,y:(r()-.5)*.22}));
 const notices=randomTrack(seed^24,17,26,()=>({}));
 const keys=[0,4,1,6,2,5,1,4,3,6,2,4,0,5,2,6,1,4,2,5,1,6,2,4,3,5,2,6];
 const hits=keys.map((k,i)=>[k,.22+i*.145+(i>8?.39:0)+(i>19?.26:0)+.019*sin(5*i)]);
 // Varied 5.2s typing phrases for sustained coding turns (both ends at rest).
 const phraseKeys=[
   keys,
   [1,5,2,6,0,4,2,5,3,6,1,4,2,5,0,6,2,4,1,5,3,6,4],
   [2,6,1,5,0,4,3,6,2,5,1,4,0,6,2,5,3,4,1,6,2,5],
   [0,5,1,4,2,6,3,5,1,4,0,6,2,5,3,4,1,6,2,5,0,4,3,6,1,5]
 ];
 const phraseHits=[
   hits,
   phraseKeys[1].map((k,i)=>[k,.22+i*.135+(i>8?.82:0)+(i>16?.48:0)+(i===22?.34:0)+.016*sin(4*i)]),
   phraseKeys[2].map((k,i)=>[k,.26+i*.155+(i>4?.42:0)+(i>10?.48:0)+(i>16?.38:0)+.018*sin(6*i)]),
   phraseKeys[3].map((k,i)=>[k,.20+i*.132+(i>14?.54:0)+(i>22?.34:0)+.015*sin(3*i)])
 ];
 // Crisp short micro-edit bursts for code editing (both ends at rest).
 const editHits=[
   [[1,.24],[5,.34],[2,.44],[4,.55],[1,.66],[2,1.28],[6,1.39],[3,1.50],[5,1.62],[0,2.56],[4,2.67],[2,2.78],[5,2.89],[1,3.01],[3,3.78],[6,3.89],[2,4.00],[4,4.11],[5,4.23]],
   [[2,.26],[4,.37],[1,.48],[5,.60],[0,1.40],[5,1.51],[2,1.62],[6,1.74],[1,2.62],[4,2.73],[3,2.84],[5,2.95],[2,3.07],[0,3.92],[6,4.03],[2,4.15],[4,4.27]],
   [[0,.22],[5,.33],[1,.44],[6,.55],[2,.66],[4,.77],[2,1.52],[5,1.63],[1,1.74],[4,1.86],[3,2.86],[6,2.97],[2,3.08],[5,3.20],[1,3.31],[0,4.08],[4,4.19],[2,4.31]]
 ];
 // Fast command typing + emphatic Enter strike followed by output scan.
 const runPhrases=[
   {enter:2.04,hits:[[0,.20],[4,.30],[1,.40],[5,.49],[2,.59],[6,.69],[1,.79],[4,.89],[3,.99],[5,1.09],[2,1.19],[6,1.29],[0,1.39],[4,1.49],[2,1.59],[5,1.69],[1,1.79]]},
   {enter:1.88,hits:[[1,.18],[5,.28],[2,.38],[6,.47],[0,.57],[4,.67],[2,.77],[5,.87],[1,.97],[6,1.07],[3,1.17],[4,1.27],[2,1.37],[5,1.47],[0,1.58]]},
   {enter:2.18,hits:[[2,.22],[6,.32],[1,.42],[4,.51],[0,.61],[5,.71],[2,.81],[6,.91],[3,1.01],[4,1.11],[1,1.21],[5,1.31],[2,1.41],[6,1.51],[0,1.61],[4,1.71],[2,1.82],[5,1.92]]}
 ];
 const thinkCycle=new Map();
 function cycleProfile(c){
   if(c<=0)return {dir:1,bulb:1,calm:0,gxBias:0,gyBias:0,tapExtra:0,tiltScale:1};
   if(!thinkCycle.has(c)){
     const r=random32((seed^719)+c*97);
     const deep=c>=2?min(1,(c-1)*.45):0;
     thinkCycle.set(c,{
       dir:r()<.45?-1:1,
       bulb:r()<(deep?.42:.68)?(.55+.45*r()):0,
       calm:deep*.35+.15*r(),
       gxBias:(r()-.5)*.38,
       gyBias:(r()-.5)*.22,
       tapExtra:r()<.6?(.55+.4*r()):0,
       tiltScale:.78+.34*r()
     });
   }
   return thinkCycle.get(c);
 }
 function sample(t){
 const a=t*tau/4.38,b=t*tau/7.62;
 const lungs=sin(a+.2*sin(.61*b))+.21*sin(2*a+.3);
 let inhale=8.7*lungs,shift=6.5*sin(b),roll=.014*sin(b-.56),yaw=.023*sin(b-.7),pitch=.015*sin(a-.86);
 let smile=0,wake=0,glance=0,press=0,nod=0,gx=0,gy=0,chinX=0,chinY=0;
 let fingers=Array(7).fill(0),idea=0,load=0,raised=0,signal=0,wave=0,speak=0,recoil=0;
 let mode=id,ready=0,reading=0,hover=0;
 if(kind===1){
 const u=cycle2(t,12.8),cy=floor(t/12.8),pr=cycleProfile(cy);
 const env=cy>0?beat2(u,.35,1.25,11.35,12.45):0;
 const dir=mix(1,pr.dir,env),tScale=mix(1,pr.tiltScale,env),bulbMix=mix(1,pr.bulb,env),calm=pr.calm*env;
 const consider=beat2(u,.3,1.5,2.45,3.47),find=beat2(u,3.45,4.13,5.94,7.25)*(1-.35*calm),
 ponder=beat2(u,7.62,8.91,10.18,11.89);
 idea=(beat2(u,3.23,3.64,6.06,6.89)+.44*beat2(u,9.32,9.99,10.94,11.58))*bulbMix;
 glance=find;wake=.56*beat2(u,3.24,3.63,3.75,4.57)*(.35+.65*bulbMix);
 gx=curve(u,0,0,.11,0,.28,-.83,2.71,-.73,2.9,.42,3.17,.44,3.3,-.85,4.56,-.72,4.77,.22,7.34,.21,7.49,.8,9.62,.76,9.82,-.21,12.8,0)*dir+pr.gxBias*env;
 gy=-.67*consider-.91*beat2(u,3.12,3.29,4.58,4.79)+.62*ponder+.08+pr.gyBias*env;
 load=.55+.39*consider-.52*find+.36*ponder+.14*calm;
 inhale+=13*find-7*ponder;shift+=(-12*consider+12*find+13*ponder)*dir*tScale;
 roll+=(-0.065*consider+.024*find+.064*ponder)*dir*tScale;
 yaw+=(-0.059*consider-.066*find+.06*ponder)*dir*tScale;pitch+=(.041*consider+.047*find-.043*ponder)*tScale;
 chinX=(-4*consider+6*find)*dir*tScale;chinY=8*load-19*find;press=7*load;
 smile=.63*beat2(u,4.01,4.64,5.7,6.64)*(.4+.6*bulbMix);
 fingers[0]=beat2(u,1.32,1.58,1.65,1.89)+.73*beat2(u,8.36,8.67,8.84,9.11)+pr.tapExtra*env*beat2(u,5.15,5.38,5.48,5.74);
 fingers[1]=beat2(u,3.22,3.48,3.53,3.82)+pr.tapExtra*env*.65*beat2(u,10.42,10.65,10.74,11.02);
 }else if(kind===2){
 const u=cycle2(t,16),j=cycle2(t,5.2),cy=floor(t/5.2);
 if(id==='edit'){
   mode='edit';ready=1;reading=0;hover=0;
   // The hair solver samples several seconds before frame zero. JS remainder
   // would give a negative phrase index for some seeds during that pre-roll.
   const ev=cycle2(cy+seed,editHits.length);
   for(const [k,at] of editHits[ev]){
     const s=j-at;
     if(s<-.12||s>.20)continue;
     const down=beat2(s,-.058,.006,.042,.145);
     fingers[k]+=down-.28*beat2(s,-.115,-.072,-.058,-.024);
     recoil+=down*.82;
   }
   const microScan=.5+.5*sin(j*tau/2.6);
   const check=beat2(j,1.92,2.10,2.48,2.66)+.7*beat2(j,3.24,3.40,3.68,3.84);
   gx=-.60+.16*microScan+.18*check;
   gy=.48+.08*check-.05*microScan;
   nod=.52*beat2(j,2.02,2.28,2.38,2.74);
   inhale+=recoil*.85;shift+=-5+3*sin(j*tau/5.2);
   yaw+=-.022+.014*microScan;roll+=-.018+.012*nod+.01*sin(j*tau/5.2);
   pitch+=-.024-.022*nod;chinY+=5+8*nod+recoil*1.45;
 }else if(id==='run'){
   mode='run';
   const rv=cycle2(cy+seed,runPhrases.length),rp=runPhrases[rv],ea=rp.enter;
   hover=.72*beat2(j,ea+.22,ea+.56,4.38,4.86);
   reading=.78*beat2(j,ea+.26,ea+.64,4.34,4.82);
   ready=1-.65*beat2(j,ea+.24,ea+.52,4.46,4.88);
   for(const [k,at] of rp.hits){
     const s=j-at;
     if(s<-.11||s>.18)continue;
     const down=beat2(s,-.055,.006,.038,.138);
     fingers[k]+=down-.3*beat2(s,-.105,-.068,-.055,-.022);
     recoil+=down*.9;
   }
   // Distinct Enter key strike on right edge keys (5 & 6).
   const es=j-ea;
   const enterHit=es>-.14&&es<.28?beat2(es,-.065,.008,.065,.22):0;
   if(enterHit>0){
     fingers[6]+=enterHit*1.42-.32*beat2(es,-.13,-.075,-.06,-.02);
     fingers[5]+=enterHit*.52;
     recoil+=enterHit*1.35;
   }
   const scan=cycle2(t+.21,1.48),row=bend(scan,.10,1.18)-bend(scan,1.24,1.40);
   gx=-.64+reading*(row*.82-.12)+.18*hover;
   gy=.44-.48*reading-.38*hover+.10*row;
   nod=.58*beat2(es,-.02,.08,.14,.36)+.42*beat2(j,ea+1.05,ea+1.38,ea+1.52,ea+1.92)*reading;
   inhale+=9*reading+13*hover+recoil;shift+=-8*reading+9*hover;
   yaw+=-.022*reading+.052*hover+.024*row*reading;
   roll+=-.028*reading+.042*hover+.016*nod;
   pitch+=.048*reading+.062*hover-.032*nod-.028*enterHit;
   chinX+=5*hover;chinY+=9*enterHit+8*nod-12*reading-11*hover+recoil*1.65;
 }else{
 mode=id==='work'?(u<5?'type':u<9.5?'read':u<13?'wait':'type'):id;
 reading=id==='work'?beat2(u,4.88,5.44,9.13,9.98):+(id==='read');
 hover=id==='work'?beat2(u,9.13,9.98,12.42,12.98):+(id==='wait');
 ready=id==='work'?1-beat2(u,4.91,5.15,12.65,13):+(id==='type');
 // Finite strokes and left/right recovery. Both ends of the work phrase are at rest.
 const local=id==='work'?(u>=13?u-13:u):j;
 const variant=id==='type'&&cy>0?(1+((cy-1+(seed%3))%3)):0;
 const activeHits=phraseHits[variant];
 if(ready>0)for(const [k,at] of activeHits){
 if(id==='work'&&u>=13&&at>2.78)continue;
 let s=local-at;
 if(s<-.14||s>.23)continue;
 let down=beat2(s,-.072,.006,.049,.175);
 fingers[k]+=down-.33*beat2(s,-.135,-.083,-.069,-.03);
 recoil+=down*.95;
 }
 const scan=cycle2(t+.27,1.68),row=bend(scan,.12,1.35)-bend(scan,1.42,1.57);
 const checkStart=[1.74,1.62,2.45,3.52][variant],checkEnd=[2.38,2.42,2.98,4.08][variant];
 const check=variant?beat2(j,checkStart,checkStart+.17,checkEnd-.15,checkEnd):beat2(j,1.74,1.91,2.23,2.38);
 const pEnv=variant>0?beat2(j,.28,.75,4.35,4.92):0;
 const glanceX=[0,.14,-.12,.1][variant]*pEnv;
 gx=-.66+reading*(row*.84-.19)+.54*check*ready+.23*hover+glanceX*ready;
 gy=.46+.27*ready*check-.52*hover-.45*reading+.14*row;
 nod=(variant?beat2(j,checkStart+.15,checkStart+.45,checkStart+.55,checkStart+.98):beat2(j,1.89,2.21,2.29,2.76))*ready+.64*beat2(j,3.6,3.99,4.2,4.64)*reading;
 inhale+=10*reading+18*hover+recoil;shift+=-13*reading+11*hover+([0,5,-6,4][variant]*pEnv*ready);
 yaw+=-.033*reading+.071*hover+.024*row*reading+([0,.018,-.02,.015][variant]*pEnv*ready);
 roll+=-.04*reading+.053*hover+.018*nod+([0,.014,-.016,.012][variant]*pEnv*ready);
 pitch+=.039*reading+.092*hover-.044*nod;chinX+=6*hover;chinY+=13*nod-16*hover-8*reading+recoil*1.84;
 }
 }else{
 const n=notices.read(t-11.9),age=t-(n?n.at+11.9:11.9);
 const reminder=beat2(age,0,.44,.57,1.43);
 const up=bend(t,.14,.72),settle=bend(t,1.44,2.47);
 const qTilt=ask?bend(t,.22,.95):0;
 const aHold=!ask?bend(t,.2,.7):0;
 raised=up-.30*settle+.09*beat2(t,.59,.75,.8,1.07)+.235*reminder;
 signal=beat2(t,.3,.59,1.16,1.95)+.66*reminder;
 wave=(ask?.19:.102)*sin((t-.47)*10.8)*beat2(t,.34,.7,1.09,1.78)+.071*reminder;
 speak=(ask?1:.69)*beat2(t,.16,.5,1.15,2.12)+.34*reminder;
 const tilt=beat2(t,.18,.91,1.57,2.89);
 wake=.68*beat2(t,.13,.53,.88,1.38);glance=.45*reminder;
 const peek=beat2(cycle2(t,9.56),4.26,4.43,5.08,5.31);
 gx=.18-.72*peek-.5*beat2(t,0,.05,.11,.31)+.08*aHold;gy=.32+.48*peek-.49*signal-.11*qTilt;
 inhale+=12*signal-9*peek;shift+=12*tilt-5*reminder;
 roll+=(ask?.105:-.028)*tilt+.052*qTilt+.038*reminder-.034*peek;
 yaw+=.042*tilt-.034*peek+(ask?-.018*qTilt:0);pitch+=.04*signal-.037*peek+(!ask?.028*reminder:0);
 chinY=-16*tilt+6*peek-9*reminder-(ask?3.5*sin(t*2.1)*qTilt:0)-(!ask?6*reminder:0);chinX=5*tilt+(ask?5*qTilt:0);
 smile=ask?.12:.34;
 }
 const e=blink.read(t),m=saccade.read(t);
 if(m){let r=beat2(t-m.at,0,.12,.67,1.09);gx+=m.x*r;gy+=m.y*r}
 const lids=[0,1].map(i=>{
 let x=t-(e?.at??-40)+i*.009;
 const auto=max(wink(x,0,.082,.023,.143),e?.pair?wink(x,.272,.066,.018,.123):0);
 return max(auto,kind===3?wink(t,1.94,.11,.04,.18):0)
 });
 const nudge=kind===3&&!ask&&t>=11.5?beat2(t-((notices.read(t-11.9)?.at??0)+11.9),0,.44,.57,1.43):0;
 return {t,kind,mode,ask,lungs,inhale,shift,press,roll,yaw,pitch,nudge,
 chinX:chinX+shift*.85,chinY:chinY-inhale*.71,tap:0,glance,sink:0,wake,smile,peek:0,stretch:0,settle:0,
 gaze:[gx+.039*sin(t*4.1),gy+.03*sin(t*3.71)],lids,fingers,idea,loadFace:load,raised,signal,wave,speak,reading,hover,recoil,ready}
 }
 return {sample,model:['','think','work','raise'][kind],solve:standing,notices}
}
// Convert S01 shoulder deltas to local coordinates. Screen coordinates use 2 units / source pixel.
function standing(p,raw){
 const {kind:k}=p;
 const [x,y,l,r,el,er]=[null,[581,830,398,922,207,1010],[777,885,630,1015,557,1106],[662,851,403,990,229,1041]][k];
 p.chinY=.83*raw.chinY+.17*p.chinY+(k===2?3:9);
 p.leftY-=k===3?18*p.signal:0;
 p.bones={neck:[x+p.chinX,y+p.chinY],chest:[x+p.sway,y+156-p.sternum],
 shoulderL:[l+p.sway,r+p.leftY],shoulderR:[er+p.sway,r+p.rightY],
 elbowL:[el,1159],elbowR:[er,1159]};
 p.bones.wrist=k===3?[279+92*(1-p.raised)+p.sway*.42,988+91*(1-p.raised)-3*p.lungs]:
 k===1?[314,961]:[564+p.sway*.38,1030+.19*p.leftY];
 p.bones.wristR=k===2?[808+p.sway*.3,1081+.23*p.rightY]:[k===1?720:931,1130];
 return k===1?braceCheek(p):p
}
for(const id of Object.keys(modes)) register(id,seed=>continuous(id,seed));

;
// Each eye has independent canthi, cubic lid controls and iris calibration.
// The lash rotates into the closed line. Restore occluded side hair underneath first.
const windows=[
 null,[
 [[396,557,410,489,482,472,511,535],[400,609,490,629],[449,549,.44,.64,.98],
 'M365 485 L398 492 L432 449 L452 464 Q516 476 517 535 L511 572 Q464 628 396 596 L377 557Z',
 'M360 482 L399 492 Q384 553 369 596 L356 577Z','M399 483 Q390 523 370 594'],
 [[640,577,679,519,764,578,782,638],[573,666,733,715],[670,606,.46,.81,1],
 'M633 552 Q678 508 758 545 L804 547 L791 573 L814 614 L850 634 L750 677 Q681 696 616 645 L615 606 L649 580Z',
 'M748 527 L813 550 L863 641 L813 660 Q784 594 748 527Z','M747 530 Q780 589 814 640']],
 [
 [[485,697,524,688,570,689,594,721],[532,788,625,813],[561,739,-.48,.55,.83],
 'M425 684 L453 681 L461 651 L490 665 Q558 661 606 716 L606 773 Q561 807 511 756 L463 712Z',
 'M416 650 L459 651 Q478 712 522 773 L421 720Z','M459 650 Q474 711 520 769'],
 [[710,698,744,665,819,654,867,660],[717,801,876,754],[762,713,-.25,.8,.94],
 'M698 702 Q708 658 797 640 L832 624 L874 602 L864 629 L930 623 L898 667 L880 712 Q815 774 742 758 L708 733Z',
 'M881 600 Q892 663 868 723 L933 665 L939 600Z','M882 606 Q892 661 869 721']],
 [
 [[397,649,419,592,495,552,545,602],[426,747,580,721],[502,644,-.29,.94,1.05],
 'M335 640 L369 633 L380 608 L405 580 L384 555 L423 556 Q503 526 555 600 L559 670 Q509 729 429 701 L392 683 L365 662Z',
 'M328 627 L371 608 Q384 670 430 716 L332 676Z','M372 606 Q386 676 434 711'],
 [[689,564,714,510,797,506,837,556],[662,675,827,680],[745,587,-.28,.94,1.07],
 'M670 572 Q686 507 764 473 L796 463 L796 488 L841 512 L892 510 L857 564 L839 607 Q806 655 715 647 L681 612Z',
 'M766 475 Q828 514 848 528 L850 590 L901 528 L794 450Z','M769 480 Q818 504 849 526 L849 585']]
];
function activeEye(k,i,p,gx,gy,extra){
 const [top,bottom,[ix,iy,a,sx,sy],patch,side,border]=windows[k][i];
 const [x,y,,,,,u,v]=top;
 const q=max(extra,p.lids[i]),open=1-q;
 const tint=grad(x,y,u,v,...(i?['#ffe5d7','#ffdfcf','#ffd6c6']:['#ffd2bf','#ffdbcb','#ffe6d8']));
 save();clearSocket(k,i,ix,iy,q,tint);
 let shut=[x+5,y+12,x+(u-x)*.27,y+49,x+(u-x)*.73,v+47,u-4,v+11];
 const lid=top.map((n,j)=>mix(n,shut[j],q));
 const [l,h,m,n,c,d,r,s]=lid;
 const [b1,b2,b3,b4]=bottom.map((v,j)=>mix(v,shut[j+2],q));
 const upper='M'+[l,h]+' C'+[m,n,c,d,r,s];
 const cut=upper+' C'+[b3,b4,b1,b2,l,h]+'Z';
 if(open>.005){
 fill(cut,grad(ix,iy-49,ix,iy+31,'#c4a8af','#fff6ee','#fffaf5'));
 clip(cut);
 save(ix,iy,a,sx,sy);
 iris(i?1:-1,gx*(k===2?13:17),gy*(k===2?8:12),p.t,p);pop();
 stroke(upper,'#41203322',21);
 pop();
 }
 if(q<.17)C.globalAlpha=.34+.66*bend(q,0,.17);
 const sw=(k===2?14:20)*open+4,sg=i?1:-1;
 const lash=upper+' C'+[c,d-sw*(i?1.64:.71),m,n-sw*(i?.66:1.61),l,h]+'Z';
 fill(lash,grad(l,h,r,s,'#2e1018','#0b0610','#2b1015'));
 stroke(upper,'#170b16',7+3*open);save();C.globalAlpha=1;stroke(upper,'#160d19',5+.9*open);pop();
 save(i?r:l,i?s:h,Math.atan2(s-h,r-l),sg*(.67+.33*open),.62+.38*open);
 fill('M-27 -8 Q-8 '+(-sw*.7)+' '+(23+open*12)+' '+(-sw-7)+' Q8 2 -14 '+(open*15+4)+' Q-3 1 -27 -8Z','#100917');
 stroke('M-13 -3 l13 -14','#140917',4);
 pop();pop()
}
let featureCanvas,darkTheme=false,nightMode=false;
function activePaint(p,extra,gx,gy){
 const k=p.kind;throatShade(p);
 C=featureCanvas;// Clear the full surface. Repeated translucent paint on the last three rows
 // previously cut a horizontal line through the chin on long playback.
 C.clearRect(300,410,660,434);
 for(let i=0;i<2;i++)activeEye(k,i,p,gx,gy,extra);
 if(k===2&&darkTheme&&(p.mode==='type'||p.mode==='edit'||p.mode==='run'||p.mode==='read')){
   // Subtle cyan-blue ambient screen reflection along bangs & lower cheeks in dark mode only.
   const base=(p.mode==='read'?.76:1)*(nightMode?.82:1);
   const breath=p.physical===false?.74:.64+.36*(.5+.5*sin(p.t*1.85)+.14*unit(p.recoil));
   const a=base*breath;
   const c1=nightMode?'rgba(126,204,242,':'rgba(110,224,255,';
   const c2=nightMode?'rgba(146,196,246,':'rgba(104,218,255,';
   const c3=nightMode?'rgba(136,210,246,':'rgba(128,232,255,';
   const c4=nightMode?'rgba(144,202,244,':'rgba(120,226,255,';
   glow(555,792,92,40,c1+(.13*a).toFixed(4)+')','rgba(84,196,255,0)');
   glow(756,772,96,38,c2+(.10*a).toFixed(4)+')','rgba(84,196,255,0)');
   glow(575,616,118,46,c3+(.11*a).toFixed(4)+')','rgba(90,202,255,0)');
   glow(742,588,108,42,c4+(.09*a).toFixed(4)+')','rgba(90,202,255,0)');
 }
 if((k===1||k===2)&&p.pressure>.02&&p.lids[0]<.82&&p.lids[1]<.82){
   const pa=min(1,p.pressure)*(.82+.18*sin(p.t*2.4));
   save(k===1?828:860,k===1?498:560,.16,pa,pa);
   C.globalAlpha=.82*pa;
   const drop='M0 -21 C6 -8 14 4 13 14 C12 28 -12 28 -13 14 C-14 4 -6 -8 0 -21Z';
   fill(drop,grad(0,-20,0,25,'#eefbff','#8ad9ff','#5ca8ea'));
   stroke(drop,'#2b4372aa',3);
   oval(-3.5,7,2.8,5,'#ffffffcc',-.2);
   pop()
 }
 if(k===3){
 let v=p.speak;
 glow(653,748,101,76,'#ffdece','#ffdece00');
 const bg='M598 726 Q602 695 671 691 Q711 691 710 767 Q694 832 634 805 Q589 784 598 726Z';
 fill(bg,grad(640,688,651,811,'#ffdecc','#ffddcd','#ffddca'));stroke(bg,'#ffddcc',14);
 save(652,752,-.21,.73+.29*v,.12+.88*v);
 const mouth='M-45 -33 Q-33 -57 32 -51 C68 -42 51 58 -7 55 Q-61 54 -45 -33';
 fill(mouth,grad(0,-54,0,53,'#42131a','#a93c36','#fd9081'));
 clip(mouth);oval(-6,29,55,59,'#fb8a77');pop();
 stroke(mouth,grad(0,-50,0,57,'#1d0b16','#3b141e','#ac5042'),7);pop()
 }
 if(k===1){
 glow(405,750,59,56,'rgba(200,78,56,'+(.24*p.loadFace)+')','#dd755600');
 // One opaque skin patch and a continuous lip curve avoid a residual pout under the smile.
 const m=unit(p.smile/.63);
 oval(501,701,16,26,'#ffdfd0');
 const x0=506-27*m,y0=683+20*m,x1=502+19*m,y1=719-21*m;
 const lip='M'+[x0,y0]+' C'+[482+11*m,692+24*m,512-4*m,706+10*m,x1,y1];
 stroke(lip,grad(501,682,501,721,'#7e3b32','#521a1b','#af5543'),5.2);
 oval(x0,y0,2.8,3,'#6e3025');oval(x1,y1,2.5,3,'#6e3025')
 }
}

;
// Feather a small underpainting once per model, before drawing dynamic lids.
// Local coordinates stay on the same curved surface as the eyelids.
const socketPaths=[null,[
 ['M359 479 L399 489 Q425 464 433 442 L457 462 Q507 456 519 535 Q515 610 440 608 L383 595Z',
 'M330 430 H428 Q390 483 368 601 H325Z','M414 459 Q390 490 368 601'],
 ['M635 551 Q696 502 761 542 L805 539 L788 570 L813 604 L859 637 L795 679 Q691 695 618 651 Q594 622 637 568Z',
 'M738 508 Q771 582 805 615 Q813 657 779 684 H875 V492Z','M738 508 Q771 582 805 615 Q813 657 779 684']
],[
 ['M414 674 L450 679 L457 643 L493 662 Q564 664 610 716 L607 776 Q552 807 504 755 L453 723Z',
 'M402 618 H451 Q479 720 537 788 L404 777Z','M455 634 Q473 706 533 784'],
 ['M691 706 Q706 654 794 635 L835 621 L876 595 L868 621 L937 618 L904 674 L874 733 Q802 774 740 761 L702 735Z',
 'M874 565 Q905 669 861 731 L941 763 L952 578Z','M879 585 Q904 661 860 733']
],[
 ['M329 634 L367 624 L401 587 L377 548 L426 554 Q504 518 559 601 L565 664 Q519 730 423 705 L374 683Z',
 'M305 543 L373 578 Q387 682 432 709 L310 733Z','M373 578 Q387 682 432 709'],
 ['M665 574 Q681 493 755 479 L806 455 L800 487 L846 508 L904 500 L874 555 Q848 652 726 653 L679 624Z',
 'M741 458 Q840 508 846 533 Q856 585 823 637 L923 629 L919 410Z','M741 458 Q840 508 846 533 Q856 585 823 637']
]];
let socketMaps;
function sockets(k){
 const previous=C;
 socketMaps=socketPaths[k].map(([patch,side,border],i)=>{
 const [, , [x,y]]=windows[k][i],left=x-181,top=y-160;
 const plate=surf(364,310),mask=surf(364,310);
 C=plate.getContext('2d',{willReadFrequently:true});C.translate(-left,-top);C.lineCap='round';
 C.fillStyle=grad(x-95,y-50,x+92,y+20,...(i?['#ffe4d4','#ffdfcf','#ffd8c8']:['#ffd2c1','#ffddcc','#ffe1d1']));
 C.fillRect(left,top,364,310);
 glow(x,y+93,132,58,'#ef917759','#f4907800');
 glow(x,y-65,93,53,'#e5806066','#ec907000');
 fill(side,grad(x-98,y-66,x+102,y+45,...(i?['#e5deef','#eae6f5','#dad4e9']:['#e1dbef','#c8c2df','#ece8f8'])));
 if(k===1)stroke(border,'#18102d',6);
 if(k===1&&i===0){fill('M345 484 Q370 520 369 593 L379 527Z','#706195');stroke('M387 531 Q370 570 369 598','#090e31',8)}
 if(k===2&&i===0)fill('M464 673 Q490 737 525 773 Q496 720 464 673','#09113b');
 const dst=C;C=mask.getContext('2d',{willReadFrequently:true});C.translate(-left,-top);
 C.filter='blur(5px)';C.lineJoin='round';stroke(patch,'white',10);fill(patch,'white');
 C.filter='none';fill(patch,'white');
 C=dst;C.globalCompositeOperation='destination-in';C.drawImage(mask,left,top);
 return {plate,left,top}
 });
 C=previous
}
function clearSocket(k,i,x,y,q,tint){
 const {plate,left,top}=socketMaps[i];
 // Restore the entire original iris plus the thin ink rim in open frames.
 save();
 const radius=[null,[[37,56],[45,57]],[[31,46],[45,50]],[[53,59],[53,60]]][k][i];
 const [contour,,[, ,a]]=windows[k][i],e=new Path2D();
 const [l,h,m,n,c,d,r,s]=contour;
 clip('M'+[l-42,h+27]+' L'+[l,h]+' C'+[m,n,c,d,r,s]+' L'+[r+25,s+9]+' V850 H300Z');
 e.ellipse(x,y,radius[0]+3,radius[1]+3,a,0,tau);
 const tone=grad(x-52,y,x+58,y+59,'#ffdaca','#ffdece','#ffd3bf');
 fill(e,tone);stroke(e,tone,3);
 if(k===2&&!i)fill('M578 717 Q608 739 602 779 L584 779Z',tone);
 pop();
 if(q>0){save();C.globalAlpha=bend(q,0,.15);C.drawImage(plate,left,top);const line=[null,['M445 438 Q393 477 368 598','M723 485 Q769 580 805 615 Q813 673 749 724'],['M471 606 Q450 690 528 789','M877 573 Q908 718 823 779'],['M397 518 Q382 564 374 611 Q382 687 429 725 Q451 742 478 748','M744 461 Q845 508 849 534 Q862 652 793 704']][k][i];stroke(line,'#15102c',5.6);pop()}
}

;
// R1. Keep the clavicle end on the V seam and follow the jaw at the upper end.
// A separate ink silhouette avoids inheriting the old neck from the shirt.
const neckLines=[null,
 {cx:603,jaw:821,seat:985,lift:26,
  skin:'M530 729 Q541 825 532 862 Q528 880 504 889 Q542 933 580 987 Q631 934 700 893 Q674 880 673 854 L681 729Z',
  collar:'M507 891 Q550 938 580 988 Q631 937 699 894',
  clavicle:'M532 906 Q553 904 567 916 M603 914 Q618 901 650 902'},
 {cx:788,jaw:857,seat:963,lift:7,
  skin:'M711 783 Q742 854 729 883 Q747 923 788 964 Q815 923 867 871 Q833 863 842 767Z',
  collar:'M728 882 Q749 924 788 964 Q818 918 865 871',
  clavicle:'M760 902 Q775 905 780 919 M797 910 Q808 897 826 897'},
 {cx:668,jaw:847,seat:1004,lift:23,
  skin:'M584 754 Q603 842 592 868 Q585 886 563 890 Q612 944 666 1006 L776 892 Q751 887 744 866 Q735 837 747 747Z',
  collar:'M563 891 Q615 947 666 1006 Q716 956 776 893',
  clavicle:'M600 913 Q619 910 644 921 M674 924 Q691 912 724 913'}
];
function neckline(k){
 const {cx,jaw,seat,skin,collar,clavicle}=neckLines[k];
 // A narrow warm reflected light along the inner hood.
 stroke(skin,'#110e20',14);
 fill(skin,grad(cx-88,jaw+8,cx+87,seat-56,'#e99f87','#ffd7bf','#ffddc9','#ffcaaf','#eea285'));
 clip(skin);
 glow(cx+8,seat-54,94,58,'#fff6deb8','#ffedd900');
 stroke(clavicle,'#c85c483a',3.6);
 glow(cx-8,seat-25,55,47,'#ffd2b57e','#ffd2b500');
 pop();stroke(collar,'#110d22',12);
}
let jawCanvas;
function throatShade(p){
 const {cx,jaw,skin}=neckLines[p.kind],k=p.kind;
 C=jawCanvas;C.clearRect(419,638,538,396);
 clip(skin);
 // The cast shadow is curved and moves with the maxilla, independent of the zipper.
 const mid=jaw+(k===2?49:k===3?61:56)+.37*p.chinY;
 save(cx+12*p.yaw,mid,p.roll*.68+(k===1?.075:k===2?-.32:-.04));
 fill('M-140 -221 H140 V-57 Q17 51 -140 -37Z',grad(0,-91,0,19,'#a84942','#d57867','#efaa8c'));
 glow(0,8,138,28,'#f1ad8dba','#f9bda300');
 glow(0,-76,131,77,'#701a3448','#77213900');
 pop();pop()
}
function tailoredBody(k,x,y,u,p,name){
 const {cx,jaw,seat,lift}=neckLines[k],w=unit(1-abs(x-cx)/400);
 const neckPart=name==='throat'||name==='cast';
 const fixed=bend(1157-y,0,k===2?152:214);
 const shoulder=mix(p.leftY,p.rightY,bend(x,408,776));
 let dx=.88*p.sway+u*p.sternum*.21;
 let dy=.86*shoulder;
 if(k===2){
 const bridge=bend(y,905,1050)*(1-bend(x,827,961));
 dy=dy*(1-.66*bridge)-p.recoil*bridge*3+bend(974-y,0,112)*(p.chinY*.5-5)
 }
 const upper=bend(seat-y,18,seat-jaw+8);
 const join=bend(w,.04,.68)*bend(1129-y,0,118);
 dy-=join*(lift-.25*p.chinY);
 if(neckPart){
 const follow=upper*.86;
 dx=mix(dx,p.chinX+15*p.yaw,follow);
 dy=mix(dy,p.chinY-4,follow)
 }
 if(k===1&&name==='supportFill')dy-=bend(975-y,0,112)*5;
 const pull=k===1?p.fingers[1]*bend(723-x,0,137)*bend(y,1009,1136):0;
 return [x+dx*fixed,y+dy*fixed-7*pull*bend(1157-y,0,47),0,1+.002*p.sternum*fixed]
}
function rearLocks(){
 // Single uninterrupted silhouette behind the lifted hand with a pearl return and blue lining.
 const lock='M178 633 C143 731 193 760 229 778 Q203 742 218 700 Q221 801 309 843 Q282 810 284 770 C304 862 387 917 490 913 Q430 894 403 851 Q370 816 319 727 Q245 724 224 617 Q210 661 178 633Z';
 fill(lock,grad(172,678,308,711,'#e4ddf0','#b3aacf','#f1edf9','#d9d2e9','#a99fcb'));
 stroke('M171 647 C141 728 192 761 228 778 Q203 741 218 700 Q221 801 309 843 Q282 810 284 770 C304 862 387 917 490 913 Q432 896 401 849','#15122c',8);
 fill('M252 630 C251 761 296 828 360 866 Q301 809 308 757 Q289 730 252 630',grad(254,688,313,814,'#15133b','#001776','#0534be','#13164e'));
 stroke('M251 661 C255 745 284 829 359 866 Q313 825 307 759','#101234',6);
 const tip='M299 708 Q313 852 451 869 Q398 882 358 843 Q402 896 479 907 Q318 879 299 708';
 fill(tip,grad(305,747,419,895,'#d9d1e9','#c4bddd','#ece9f6','#f2f0f8'));
 stroke('M304 751 Q319 844 450 869 Q396 880 360 845','#151435',7);
 fill('M221 655 Q230 777 265 804 Q224 781 222 701','#faf6ffbb');
 const front='M294 677 C339 785 392 727 406 804 Q445 858 468 861 Q411 882 370 852 Q412 897 487 910 Q334 908 294 677';
 fill(front,grad(315,706,415,891,'#b5afcf','#d9d1ed','#d7d1eb','#eeeafb'));
 stroke('M301 709 Q351 838 465 863 Q412 882 370 852 Q415 902 487 910 Q349 910 309 757','#16142d',6.6);
 fill('M354 820 Q397 861 428 861 Q393 864 354 820','#f6f3fc');
}
function keyboard(){
 fill('M437 1109 H759 V1137 H437Z','#090f2d');
 for(let i=0;i<keyX.length;i++){
 const x=keyX[i],y=keyY[i],l=i?(keyX[i-1]+x)/2:x-14,r=i<6?(x+keyX[i+1])/2:x+20;
 const cap=new Path2D();cap.roundRect(l+1,y,r-l-2,1133-y,3);
 fill(cap,grad(0,y,0,1131,'#9cc9ff','#5277bc','#24377b','#12193c'));stroke(cap,'#080f31',2.7);
 stroke('M'+(l+5)+' '+(y+2)+' H'+(r-5),'#bddbffbb',1.8)
 }
}

;
// R3. Rotate the entire forearm around the contact point at the desk.
// The hand pivots at the wrist. Solve the small head correction from this chain,
// so an upward glance never pulls extra forearm out of a stationary sleeve.
function supportPose(p){
 const weight=p.loadFace-.55;
 const arm=.44*p.roll-.042*p.glance+.145*weight+.012*p.lungs+.00086*p.sway;
 const angle=1.03*p.roll+.019*p.glance-.065*weight+.007*p.fingers[0]+.010*p.lungs;
 const [ax,ay]=vec(107,-204,arm);
 // Effort rolls onto the pad of the elbow. Keep this depth component small.
 const inset=4+9*weight-2*p.glance;
 const wrist=[207+ax,1165+ay+inset];
 const [tx,ty]=vec(90,-220,angle);
 const tip=[wrist[0]+tx,wrist[1]+ty];
 return {tip,wrist,angle,inset,cuff:arm,weight,pressure:p.loadFace,breath:p.lungs}
}
function braceCheek(p){
 const arm=supportPose(p),[dx,dy]=contact(p);
 const a=anchor('',404,741),rz=207*sin(p.yaw)+(a.z-118)*cos(p.yaw);
 const z=(-217*sin(p.pitch)+rz*cos(p.pitch)-a.z+118)*.68;
 const inv=1-z/6100;
 p.chinX+=(arm.tip[0]-404-dx+2.4*p.fingers[0])*inv;
 p.chinY+=(arm.tip[1]-741-dy-1.9*p.fingers[0])*inv;
 p.armPose=arm;
 p.bones={...p.bones,wrist:arm.wrist,neck:[581+p.chinX,830+p.chinY],elbowL:[207,1165]};
 return p
}
function supportPoint(r,x,y){
 const [a,b]=vec(x-314,y-961,r.angle);
 return [r.wrist[0]+a,r.wrist[1]+b]
}
function sleevePoint(r,x,y){
 const [a,b]=vec(x-207,y-1165,r.cuff);
 return [207+a,1165+b+r.inset]
}
function elbowPoint(r,x,y){
 // Match the cuff exactly at the seam. Restrict only the tabletop contact to
 // zero height. The elbow rolls onto the fabric, including the lower contour.
 const [X,Y]=sleevePoint(r,x,y);
 const free=bend(1156-y,0,90);
 const flex=bend(y,1052,1111);
 const fold=flex*bend(1156-y,0,52);
 const side=Math.tanh((x-262)/94);
 const contact=bend(abs(x-207),10,116);
 const horizontal=(x-207)*r.cuff*.40+side*r.weight*8+4*r.breath;
 const lower=(1-free)*contact*horizontal*bend(433-x,0,99);
 return [mix(x,X,free)+lower+fold*(r.cuff*77+side*6*r.weight),
         y+(Y-y)*free+fold*(r.weight*10-r.cuff*30)]
}
const sleevePath='M92 1195 V987 L192 972 Q203 896 275 910 L358 914 Q405 918 403 987 Q393 1024 423 1068 Q440 1095 402 1158 L406 1195Z';
function underSleeve(){
 const back='M317 934 Q335 810 369 804 Q397 801 432 849 Q395 916 406 1058 L312 1010Z';
 fill(back,grad(320,925,418,996,'#0b1031','#1c2650','#0c1131'));
 stroke('M318 931 Q340 833 372 820','#0c0f27',9);
 const ribbon='M343 852 Q383 850 421 883 L409 909 L348 881Z';
 fill(ribbon,grad(345,875,463,901,'#174b91','#2b81c6','#3aabed'));
 stroke('M355 893 Q386 896 416 920','#101233',9);
 const lock='M347 786 Q395 743 431 777 L467 834 Q447 808 432 814 Q439 826 431 844 Q403 829 367 848Z';
 fill(lock,grad(342,782,436,847,'#040e50','#00259c','#001667'));
 stroke('M403 778 Q428 800 431 839','#0b1241',8)
}
function buildSupport(o){
 layer('elbowCloth',[82,868,396,338],()=>{
 // Use the original fabric continuously from the blue stripe down to the table.
 clip(sleevePath);without(o.support);extract(1,'M50 924 H275 L341 950 L397 926 L452 1200 H50Z');pop();pop();
 },6);
 layer('sleeveLift',[166,860,280,258],()=>{
 // Hidden rear cuff and the opening behind the rotating wrist.
 // Overlap the identical UVs on the rigid region only; never slide one over the other.
 clip(sleevePath);without(o.support);extract(1,'M195 925 H276 L328 957 L417 929 V1056 H195Z');pop();pop();
 oval(306,969,74,23,'#0a0c24',.22);
 stroke('M227 962 Q232 936 269 937','#10132b',8)
 },7);
 layer('cheekHand',[239,679,236,340],()=>{
 // Continue the wrist below the opening so a rotating outline cannot leave a slit.
 fill('M273 935 L268 985 Q303 1003 340 998 L351 935Z',grad(300,936,296,988,'#faddcf','#fbdccc','#f6c5b2'));
 clip('M244 651 H451 V949 Q319 966 244 941Z');extract(1,o.support);pop();
 stroke('M266 988 Q277 854 302 815','#0e0e20',10);
 stroke('M302 815 Q311 803 326 791','#111126',8);
 stroke('M369 911 Q364 948 348 958 Q340 970 339 992','#160c20',8)
 },6);
 layer('cuffFront',[188,903,239,167],()=>{
 const lip='M225 961 Q283 991 349 984 Q370 983 386 975 L384 1003 Q321 1048 224 984Z';
 fill(lip,grad(230,988,382,1014,'#202855','#252e5d','#151c42'));
 stroke('M232 956 Q289 987 343 984 Q364 984 382 975','#0a0c23',9)
 },7)
}

;
// Per-pose cut paths in twice the source quadrant coordinates.
// Do not bake shadow patches into the master PNG. Underlaps are painted locally.
const panelCuts=[null,{
 edge:'M0 831 H304 L365 749 L417 768 C509 823 605 851 739 805 Q758 785 761 772 Q731 831 660 849 Q688 876 746 859 L680 912 Q775 923 842 871 Q875 874 901 866 Q940 877 982 902 L1024 907 H1240',
 symbol:'M0 0 H351 V347 L310 413 L239 426 H0Z',
 support:'M268 967 L273 886 Q282 823 308 800 L389 723 Q407 708 420 727 Q434 743 416 767 L378 806 Q408 804 411 833 Q438 846 417 882 Q407 931 370 927 Q367 956 345 970 L343 988 Q297 982 268 967Z',
 tuft:[665,204]
},{
 edge:'M0 822 H326 Q354 877 435 871 Q490 927 563 914 L597 879 Q677 899 741 885 L825 850 L879 884 L980 820 L1100 702 L1140 694 L1240 688',
 symbol:'M0 660 H253 V834 H0Z M428 927 H497 V998 H428Z',
 palmL:'M435 1045 Q450 1025 474 1025 Q516 985 593 1032 Q628 1058 630 1095 L609 1109 Q582 1111 569 1087 L548 1117 L521 1119 L516 1093 Q490 1130 460 1107Z',
 palmR:'M622 1109 Q646 1026 708 1029 Q752 1024 816 1061 Q852 1090 837 1136 Q810 1147 770 1116 Q748 1099 730 1116 L708 1126 L643 1122Z',
 machine:'M0 833 H331 Q367 844 395 898 L440 1036 L465 1119 H750 Q781 1136 752 1175 H0Z',
 tuft:[543,229]
},{
 edge:'M0 951 L188 929 L254 901 L361 925 L438 915 L498 919 L534 861 L532 831 Q588 848 652 850 Q714 848 817 775 Q809 831 764 858 Q794 870 821 851 L794 888 L856 866 L971 797 L1009 793 H1240',
 symbol:'M963 100 H1201 V466 H1010 L969 298Z',
 hand:'M40 746 L127 718 Q151 699 181 730 L221 783 L206 726 C196 681 241 675 261 718 L302 817 C321 751 357 751 369 771 C383 795 351 814 350 872 Q345 918 319 942 L327 1014 Q286 1056 238 1023 L232 972 Q194 956 156 916 L34 906Z',
 sleeve:'M23 1177 L56 963 L179 931 Q254 867 341 905 Q383 909 390 983 Q421 1083 392 1168Z',
 tuft:[410,205]
}];
function panelArt(k){C.drawImage(art,k===2?0:630,k===1?0:630,620,620,0,0,1240,1240)}
function without(d){let p=path('M-5 -5H1245V1245H-5Z');p.addPath(path(d));C.save();C.clip(p,'evenodd')}
function extract(k,d){clip(d);panelArt(k);pop()}
function bridge(k){
 if(k===1){
 // The elbow tilts relative to the hoodie. Fill the full swept seam, through the desk edge.
 fill('M311 899 L370 863 Q409 888 449 933 L464 1176 H318Z',grad(346,973,443,989,'#121636','#0b0d27','#171e44'));
 fill('M310 974 Q335 858 370 827 L435 892 L389 1002Z','#151d41');
 fill('M327 841 Q324 783 345 742 L385 697 L866 721 Q1007 785 985 886 Q953 925 910 933 L716 955 L393 932Z','#131938');
 fill('M310 804 Q370 683 531 823 L448 857 Q392 773 310 804Z','#02105c');
 fill('M361 762 Q416 799 495 831 Q431 809 437 832 Q405 776 361 762Z','#0023ac');
 fill('M330 908 L345 806 L365 784 L438 865 L367 985 L314 965Z','#131a39');fill('M348 751 Q414 766 468 828 Q431 795 432 855 Q395 797 333 824Z','#00186e')
 }else if(k===2){
 fill('M501 1015 Q475 864 574 824 L606 718 L1107 656 Q1146 690 1145 748 L826 954 L729 957 Q558 983 501 1015Z','#131b3c');
 stroke('M499 1003 Q475 864 574 824','#0d1128',12);
 fill('M500 955 Q508 894 582 903 Q530 914 504 969','#24305b');
 fill('M408 1060 Q511 959 648 1042 L720 1015 Q866 1032 847 1150 L443 1155Z','#101431');
 }else{
 fill('M294 901 L381 690 L918 672 Q1009 766 1004 830 L812 926 L382 933Z','#0e1431');
 stroke('M157 1130 Q155 850 349 894',ink,17);
 fill('M157 1130 Q155 850 349 894 L444 978 L413 1163 L157 1163Z',grad(212,911,424,1023,'#101530','#222d57','#121a3c'));
 fill('M173 1038 Q204 939 307 951 Q231 966 173 1038','#0c1432');fill('M168 1073 Q201 989 259 1002 Q213 1014 168 1073','#303b67')
 }
}
function repair(k){
 if(k===1){
 // The old fingertip bisected the outer jaw.
 fill('M343 673 Q368 763 496 803 L520 740 L406 662Z',grad(382,701,447,797,'#ffd4c3','#ffe1d2','#ffdccd'));
 stroke('M346 677 Q361 752 479 799','#170e21',10)
 }else if(k===3){
 // Continue the rear silver and blue locks down behind the lifted palm.
 let d='M185 643 Q158 748 281 826 L266 780 Q293 854 354 864 L331 711 Q255 676 185 643';
 fill(d,grad(180,699,337,760,'#edeafa','#a49acb','#eae5f6','#aca6d1'));
 stroke('M187 643 Q160 746 281 826 L266 780 Q301 857 354 864','#14102a',9);
 fill('M249 696 Q269 819 396 903 Q338 891 304 788 L292 742Z','#042486');
 fill('M314 745 Q355 851 435 885 L373 781Z','#c9c3e0')
 }
}
// One C1-continuous ink path replaces the two original partial jaw strokes.
// Clip both ends inside the side locks. The center is cut back to this exact
// path so neither the old neck edge nor its shadow can cross the new stroke.
const chinContour='M437 761 C468 822 589 850 655 850 C721 850 835 768 846 699';
function waitingJaw(){
 save();
 clip('M434 761 L468 758 L509 787 L561 793 L607 812 L695 818 L751 783 L818 712 L846 698 L855 709 L825 799 L727 870 L528 870 L449 801Z');
 C.globalCompositeOperation='destination-out';
 stroke(chinContour,'#000',32);
 C.globalCompositeOperation='source-over';
 const face=chinContour+' L760 679 L446 710Z';
 clip(face);
 stroke(chinContour,grad(483,790,797,805,'#ffdccb','#ffddcc','#ffdece','#ffdecd','#ffcfbd'),39);
 pop();
 stroke(chinContour,grad(455,759,831,744,'#130d1c','#1d101a','#51222a','#2c111c','#160c19'),8.3);
 pop()
}
let compactPrompt=false;
function paintQuery(compact,o){
 if(!compact){extract(3,o.symbol);return}
 const tmp=surf(269,422),q=tmp.getContext('2d',{willReadFrequently:true});
 q.translate(-940,-80);q.save();q.clip(path(o.symbol));
 q.drawImage(art,630,630,620,620,0,0,1240,1240);q.restore();
 const sil=surf(269,422),sq=sil.getContext('2d',{willReadFrequently:true});
 const stamp=(col,r)=>{
  sq.globalCompositeOperation='source-over';sq.clearRect(0,0,269,422);
  sq.drawImage(tmp,0,0);sq.globalCompositeOperation='source-in';
  sq.fillStyle=col;sq.fillRect(0,0,269,422);
  for(let i=0;i<8;i++){const a=i*PI/4;C.drawImage(sil,940+cos(a)*r,80+sin(a)*r)}
 };
 stamp('#ffffffbb',7.5);stamp('#130d24',4.5);
 C.drawImage(tmp,940,80);
 tmp.width=sil.width=0
}
function paintReview(compact){
 const card=new Path2D();card.roundRect(987,193,166,199,32);
 if(compact)stroke(card,'#ffffffcc',27);
 fill(card,grad(0,170,0,399,compact?'#fffef0':'#fffbea',compact?'#ffc24d':'#ffcd68'));
 stroke(card,compact?'#0d0a1f':'#110e26',compact?21:15);
 const bar=new Path2D();bar.roundRect(1028,168,84,47,15);
 fill(bar,compact?'#ff7700':'#ff8308');stroke(bar,compact?'#120b1f':'#160e24',compact?16:12);
 stroke(compact?'M1020 256 H1119 M1020 293 H1090':'M1024 258 H1115 M1024 292 H1086',compact?'#221742':'#332658',compact?20:14);
 for(let x of compact?[1031,1071,1111]:[1033,1071,1109])oval(x,345,compact?13.5:10,compact?13.5:10,compact?'#c94900':'#dc5c08')
}
function syncPromptLayers(compact){
 const next=!!compact;
 if(compactPrompt===next)return;
 compactPrompt=next;
 const suit=typeof wardrobe!=='undefined'&&wardrobe.get('raise');
 if(!suit||!gl)return;
 const savedC=C,o=panelCuts[3];
 for(const p of suit.parts){
  if(p.name!=='query'&&p.name!=='review')continue;
  const im=surf(269,422);C=im.getContext('2d',{willReadFrequently:true});C.lineCap='round';C.lineJoin='round';
  C.translate(-940,-80);C.imageSmoothingQuality='high';
  if(p.name==='query')paintQuery(compactPrompt,o);else paintReview(compactPrompt);
  gl.bindTexture(gl.TEXTURE_2D,p.tex);
  gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,im);
  gl.generateMipmap(gl.TEXTURE_2D);
  im.width=0
 }
 C=savedC
}
function assemblePanel(k){
 const o=panelCuts[k];sockets(k);
 layer('supportFill',[105,581,1060,612],()=>bridge(k));
 layer('jacket',[20,624,1220,590],()=>{
 clip(o.edge+' V1240 H0Z');without(o.symbol);
 if(k===2)clip('M0 952 H514 L587 893 L740 890 L836 848 L885 887 L994 815 L1130 694 H1240 V1240 H0Z');
 if(k===1)clip('M0 928 H274 L341 798 L407 792 L551 832 L655 830 L736 812 L674 859 L734 871 L687 918 L836 886 L956 889 H1240 V1240 H0Z');
 const masks=[[],[o.support,sleevePath],[o.palmL,o.palmR,o.machine],[o.hand,o.sleeve]][k];
 for(const mask of masks)without(mask);
 panelArt(k);for(const mask of masks)pop();pop();pop();if(k!==3)pop()
 },16);
 if(k===1)layer('insideHood',[249,728,271,470],underSleeve,12);
 layer('throat',[419,638,538,396],()=>neckline(k),8);
 layer('cast',[419,638,538,396],()=>{jawCanvas=C},8).dynamic=true;
 if(k===2){
 layer('switches',[423,1065,367,93],keyboard,4);
 for(let side of ['L','R'])layer('keys'+side,side==='L'?[407,982,252,163]:[591,987,294,173],()=>extract(k,o['palm'+side]),5);
 layer('terminal',[0,822,802,380],()=>extract(k,o.machine));
 }
 layer('crown',[72,0,1170,958],()=>{
 clip(o.edge+' L1240 0 H0Z');without(o.symbol);
 repair(k);
 if(k!==2)without(o.hand||o.support);else without('M0 823 H331 Q368 836 411 899 L473 1120 H0Z');
 if(k===3)without('M0 542 H145 V711 H0Z');
 panelArt(k);
 if(k===3)pop();pop();pop();pop();
 if(k===1){
 save();C.globalCompositeOperation='destination-over';
 const backLock='M796 786 Q884 905 944 885 Q937 881 929 831 Q832 797 796 786Z';
 stroke(backLock,'#10152b',7);fill(backLock,grad(775,829,953,916,'#061155','#0430b6','#041759'));
 fill('M268 775 L299 752 L354 705 L387 740 L336 819 Q296 831 268 775','#051765');
 pop();
 stroke('M418 768 C509 823 605 851 739 805',grad(441,786,738,810,'#110f1e','#23121b','#995043','#87483e','#211322'),7);
 const inner='M279 712 Q296 747 338 752 Q316 745 316 683 L373 729 L369 811 Q308 818 279 712Z';fill(inner,grad(288,754,367,796,'#0a1a71','#0026a6','#00104e'));stroke('M280 722 Q294 751 338 754 Q315 732 316 684','#10102d',6);stroke('M349 690 Q356 718 385 739','#110f21',9)}
 if(k===3){
 rearLocks();
 waitingJaw();
 }
 },12);
 layer('expression',[300,410,660,434],()=>{featureCanvas=C},10).dynamic=true;
 if(k===1)buildSupport(o);
 if(k===3){
 layer('arm',[16,874,421,321],()=>{
 fill('M183 997 Q172 922 265 916 Q357 890 381 973 L362 1067 L193 1040Z','#101330');
 without(o.hand);clip(o.edge+' V1240 H0Z');extract(k,o.sleeve);pop();pop()
 },9);
 layer('openPalm',[20,638,391,446],()=>extract(k,o.hand),8)
 }
 if(k===1){
 layer('aura',[0,15,460,459],()=>glow(243,273,202,194,'#fff199d9','#ffab1600'));
 layer('lamp',[117,149,249,298],()=>extract(k,'M141 262 L202 180 L286 166 L346 198 V337 L305 411 L245 421 L144 353Z'));
 layer('rays',[33,64,222,199],()=>extract(k,'M39 65 H228 V171 L175 200 L144 255 H40Z'))
 }else if(k===2){
 layer('tools',[42,651,489,362],()=>extract(k,o.symbol))
 }else{
 layer('callout',[0,531,161,188],()=>extract(k,'M0 542 H145 V711 H0Z'));
 layer('query',[940,80,269,422],()=>paintQuery(compactPrompt,o));
 layer('review',[940,80,269,422],()=>paintReview(compactPrompt))
 }
}

;
const keyX=[467,489,534,605,641,664,695],keyY=[1103,1112,1112,1102,1114,1119,1120];
function planar(x,y,X,Y,angle,scale=1,sy=scale){
 const [u,v]=vec((x-X)*scale,(y-Y)*sy,angle);
 return [X+u,Y+v,0,1]
}
function contact(p){
 const a=anchor('',404,741),cx=404-611,cy=741-958;
 const rx=cx*cos(p.yaw)+(a.z-118)*sin(p.yaw);
 const rz=-cx*sin(p.yaw)+(a.z-118)*cos(p.yaw);
 const ry=cy*cos(p.pitch)-rz*sin(p.pitch);
 const [dx,dy]=vec(rx,ry,p.roll);
 const depth=(cy*sin(p.pitch)+rz*cos(p.pitch)-a.z+118)*.68;
 const scale=1/(1-depth/6100);
 return [(dx+p.chinX)*scale-cx,(dy+p.chinY+332)*scale-cy-332]
}
function switches(x,first,last,fingers){
 let i=first;while(i<last&&x>keyX[i+1])i++;
 const j=min(last,i+1);
 return i===j?fingers[i]:mix(fingers[i],fingers[j],bend(x,keyX[i],keyX[j]))
}
function bindPanel(part,p,hair){
 const k=p.kind,n=part.name,[wx,wy]=p.bones.wrist;
 const transform=(fn)=>localSkin(part,p,hair,fn);
 if(n==='crown'||n==='expression'){
 const [tx,ty]=panelCuts[k].tuft;
 return transform(({x,y,u,w},X,Y,Z,L)=>{
 if(n==='crown'){
 // Weight the hair around the temples without shearing the eye windows.
 const side=bend(abs(x-610),181,344),hem=bend(y,408,882);
 const far=bend(abs(x-610),325,489),lr=bend(x,523,703);
 const lock=mix(strand(hair,4,w),strand(hair,5,w),lr);
 const tips=mix(strand(hair,2,w),strand(hair,6,w),lr);
 const swing=side*hem*mix(lock,tips,far);
 const bang=bend(y,230,525)*(1-bend(y,508,646))*(1-side)*mix(strand(hair,0,w),strand(hair,1,w),lr);
 const root=bend(ty-y,13,133)*(1-bend(abs(x-tx),155,270));
 const curl=strand(hair,7,root)*root;
 X+=1.12*swing+.78*bang+1.19*curl;
 Y+=swing*u*.39+curl*((x-tx)*.0036-.115)+.16*bang;
 }
 // Curl at the top needs extra headroom with the chin lifted.
 return [X,Y+10*bend(490-y,0,425),Z,L]
 })
 }
 if(['insideHood','supportFill','jacket','throat','cast'].includes(n))return transform(({x,y,u})=>tailoredBody(k,x,y,u,p,n));
 if(n==='cheekHand')return transform(({x,y})=>[...supportPoint(p.armPose,x,y),0,1-.016*p.loadFace]);
 if(n==='elbowCloth')return transform(({x,y})=>[...elbowPoint(p.armPose,x,y),0,1+.001*p.sternum]);
 if(n==='sleeveLift'||n==='cuffFront')return transform(({x,y})=>[...sleevePoint(p.armPose,x,y),0,1+.001*p.sternum]);
 if(n==='terminal')return transform(({x,y})=>[x,y,0,1]);
 if(n==='switches')return transform(({x,y})=>[x,y+4.2*switches(x,0,6,p.fingers)*bend(1134-y,0,13),0,1]);
 if(n==='keysL'||n==='keysR'){
 const left=n==='keysL',i=left?0:4,j=left?3:6;
 const impact=max(...p.fingers.slice(i,j+1));
 const drift=(left?p.leftY:p.rightY)*.2-9*p.hover-2*p.reading+2*impact;
 return transform(({x,y})=>{
 const tip=bend(y,left?1022:1058,left?1100:1112)*(left?1:1-bend(x,712,792));
 const stroke=switches(x,i,j,p.fingers);
 const reach=10+4*p.hover+3*p.reading;
 const down=4.2*stroke-(1-stroke)*reach;
 const arc=bend(y,1018,1071)*(1-tip);
 return [x+(1-tip)*(p.sway*.32+(left?-1:1)*impact*2)+arc*(left?1:-1)*stroke*3,
 y+mix(drift,down,tip)-arc*3.5*(1-impact),0,1+.016*(1-stroke)]
 })
 }
 if(n==='arm')return transform(({x,y})=>{
 let w=unit((1165-y)/177);if(y<988)w=1;
 return [x+(wx-279)*w,y+(wy-988)*w,0,1-.042*(1-p.raised)*w]
 });
 if(n==='openPalm')return transform(({x,y})=>{
 const spread=bend(954-y,0,201);
 const extend=p.raised-1,ang=p.wave-.62*extend+.045*sin(p.t*2.19);
 const [X,Y]=planar(x,y,279,988,ang,1+.17*spread*extend,1+.16*spread*extend);
 return [X+wx-279,Y+wy-988+(x-250)*spread*p.wave*.13,0,1+.025*spread*extend]
 });
 if(n==='lamp'||n==='rays'||n==='aura')return transform(({x,y})=>{
 const [X,Y]=planar(x,y,242,263,.07*sin(p.t*2.43)-.13*p.idea,n==='rays'?.68+.43*p.idea:.83+.17*p.idea);
 return [X-8*p.idea,Y+8*sin(p.t*2.3)-30*p.idea,0,n==='aura'?.72+.34*p.idea:.94+.11*p.idea]
 });
 if(n==='tools')return transform(({x,y})=>{
 const [X,Y]=planar(x,y,x<300?185:461,x<300?774:961,0,.014+p.ready*(.23+.78*unit(p.recoil)));
 return [X,Y,0,1]
 });
 const mark=n==='callout';
 const boost=!mark&&compactPrompt?1.08:1;
 const vis=(mark?.001+p.signal:((n==='query')===p.ask?(.75+.23*p.signal)*bend(p.t,.21,.49):.001))*boost;
 return transform(({x,y})=>{
 const [X,Y]=planar(x,y,mark?97:1070,mark?666:307,mark?-.15*p.signal:.09*sin(p.t*2.27),.001+vis*(p.promptScale??1));
 return [X+(mark?33*(1-p.raised):11),Y+(mark?20*(1-p.raised):-25*p.signal+7*sin(p.t*2.3)),0,1]
 })
}
for(const [i,key] of ['think','work','raise'].entries()){
 registerModel(key,{assemble:()=>assemblePanel(i+1),paint:activePaint,deform:bindPanel})
}

;
// Local time only. These are poses, not outcome detection or cross-clip transitions.
const plateKeys=availablePlates;
let studyRig,studyFailed=false;
const plateRaw=['__KEKE_success__','__KEKE_failure__','__KEKE_ext__'];
const plateState={};
const plates=plateKeys.map((key,i)=>{
 const img=new Image(),uri=plateRaw[i]||(typeof sharedPlates==='object'&&sharedPlates[key])||'';
 const st={img,ready:false,promise:null,load(data){
   if(st.promise||!data)return st.promise;
   img.src='data:image/webp;base64,'+data;
   st.promise=img.decode().then(()=>{
     const k=studyIds.indexOf(key);
     if(k>=0&&(img.naturalWidth!==1280||img.naturalHeight!==[1190,980,640,980][k]))return false;
     if(restKeys.includes(key)&&(img.naturalWidth!==1280||img.naturalHeight!==1536))return false;
     st.ready=true;return true
   },()=>false);
   return st.promise;
 }};
 plateState[key]=st;
 if(uri)st.load(uri);
 return img;
});
Object.assign(modes,{success:4,failure:5});
const mounts={success:{cx:620,base:1216,scale:.919},failure:{cx:627,base:1234,scale:.916}};
function mountPoint(id,x,y){const m=mounts[id];return [611+(x-m.cx)*m.scale,1172+(y-m.base)*m.scale]}
function finishScore(id,heavy=null){
 const win=id==='success',duration=win?2.6:2.8;
 function sample(time){
 const t=min(duration,max(0,time)),c=(...q)=>curve(t,...q),b=(...q)=>beat2(t,...q);
 const lungs=sin(t*2.65-.55);
 let shift,inhale,roll,pitch,yaw,chinY,chinX,arm=0,wrist=0,gaze,lids,mouth,smile=0,wake,stage,sag=0,grip;
 if(win){
 // Read, dip, drive from the shoulder, flick the wrist after the arm reaches its apex.
 const pop=b(.17,.52,.56,.92),dip=b(0,.16,.18,.37),float=b(.82,1.23,1.36,1.8);
 const sustain=heavy===true?b(.95,1.35,2.22,2.56):0;
 const lightTail=heavy===false?bend(t,1.55,2.45):0;
 wake=.64*pop+.12*sustain;
 smile=unit(c(0,.08,.23,.31,.54,1,1.42,.97,2.47,.66)+.24*sustain-.16*lightTail);
 inhale=6*lungs+21*pop-10*dip+8*float+6*sustain-3*lightTail;
 shift=c(0,-12,.17,-19,.61,24,1,9,1.43,16,2.6,-4)+4*sustain;
 chinX=shift*.8;chinY=c(0,22,.16,39,.53,-14,.89,8,1.3,-3,1.81,11,2.6,18)-6*sustain+4*lightTail;
 roll=c(0,.133,.16,.155,.62,-.046,1,.027,1.52,-.026,2.6,.057)-.018*sustain;
 yaw=c(0,-.081,.24,-.071,.59,.04,1,.021,1.53,-.012,2.6,.018);
 pitch=c(0,-.052,.17,-.084,.56,.048,.91,.006,1.35,.03,2.6,-.014)+.018*sustain;
 arm=c(0,1.12,.15,1.18,.59,-.148,.85,.036,1.24,-.06,1.64,.035,2.6,.26)-.08*sustain+.11*lightTail;
 wrist=c(0,.19,.21,.26,.47,.18,.695,-.105,.91,.075,1.2,-.064,1.5,.044,2.6,.08)-.035*sustain;
 gaze=[mix(c(0,-.58,.07,-.57,.235,.1,.92,.04,1.17,-.18,1.53,.08,2.6,.03),.05,.45*sustain),
   mix(c(0,.61,.19,-.16,.9,-.09,1.61,.16,2.6,.06),-.04,.55*sustain)];
 lids=[0,1].map(i=>max(wink(t,.105+.008*i,.077,.015,.116),wink(t,i?1.72:.902,i?.086:.144,i?.03:.333,i?.14:.188),wink(t,1.72,.086,.03,.14)));
 mouth=unit(c(0,.02,.25,.16,.565,1,.91,.83,1.22,.98,1.72,.57,2.45,.055)+.28*sustain-.16*lightTail);
 grip=b(.07,.33,.46,.84);stage=t<.29?'蓄力':t<.9?'比耶':t<1.65?'眨眼':'收势';
 }else{
 const shock=b(.06,.29,.42,.9),hesitate=b(.61,.92,1.09,1.35);
 const empathy=heavy===true?b(1.18,1.62,2.35,2.75):0;
 const brisk=heavy===false?bend(t,1.95,2.75):0;
 sag=unit(c(0,0,1.04,0,1.84,1,2.14,.87,2.8,.94)+.14*empathy-.14*brisk);
 wake=shock;inhale=4*lungs+22*shock+6*hesitate-23*sag-7*empathy;
 shift=c(0,-9,.31,5,.55,1,.83,7,1.22,2,1.88,-11,2.8,-6)-4*empathy;
 chinX=shift*1.05;chinY=17-39*shock-10*hesitate+76*sag+3*lungs+8*empathy-6*brisk;
 roll=c(0,-.022,.29,.015,.53,-.012,.96,.029,1.22,.012,1.92,-.067,2.8,-.041)-.022*empathy;
 yaw=c(0,-.057,.27,.013,.78,.009,.96,.049,1.28,.022,1.93,-.046,2.8,-.027);
 pitch=-.042+.087*shock+.035*hesitate-.142*sag-.024*empathy;
 gaze=[c(0,-.52,.07,-.52,.17,.06,.6,.03,.75,.53,.97,.48,1.125,-.25,2.8,-.18),c(0,.51,.18,-.16,.65,-.09,.79,.12,1.12,.92,1.8,.98,2.8,.82)];
 lids=[0,1].map(i=>max(unit(c(0,.16,.2,0,.96,0,1.32,.36,1.72,1,2.09,1,2.62,.54)+.24*empathy-.12*brisk),wink(t,.484+i*.01,.061,.018,.097)));
 mouth=c(0,0,.085,.1,.28,1,.51,.84,.82,.52,1.12,.39,1.48,.016,2.8,0);
 grip=b(.1,.36,1,1.65)+.38*sag+.12*empathy;stage=t<.65?'错愕':t<1.16?'冒汗':t<2.1?'低头':'收势';
 }
 return {t,kind:modes[id],mode:id,stage,shift,inhale,roll,yaw,pitch,chinX,chinY,arm,wrist,gaze,lids,mouth,smile,wake,sag,grip,lungs,
 press:grip*3,tap:0,glance:0,sink:0,peek:0,stretch:0,settle:0}
 }
 function solve(p,r){
 p.chinY=mix(p.chinY,r.chinY,.88);
 p.leftY-=win?12*beat2(p.t,.16,.43,.64,1.08):5*p.wake;
 const center=win?673:630;
 p.bones={neck:[center+p.chinX,870+p.chinY],chest:[center+p.sway,994-p.sternum],
 shoulderL:[365+p.sway,912+p.leftY],shoulderR:[903+p.sway,912+p.rightY],
 elbowL:[277,1132],elbowR:[976,1160],wrist:win?shortArm(p,313,970):[395,1140],wristR:[847,1140]};
 return p
 }
 return {sample,solve,model:id,once:true,duration}
}
function shortArm(p,x,y){
 const [dx,dy]=vec(x-277,y-1132,p.arm);
 return [277+dx,1132+dy]
}
for(const id of Object.keys(mounts))register(id,(_seed,meta)=>finishScore(id,meta?.heavy??null));

;
// S03-R2. The hood rides the clavicles. The shirt slips beneath its inked hem.
// The arm resting on the desk remains load-bearing, with its own local grip.
function dressLayers(win,box,paint){
 const flat=surf(1254,1264);
 C=flat.getContext('2d',{willReadFrequently:true});C.lineCap=C.lineJoin='round';paint();
 const seam=win?'M231 1026 Q364 950 531 1009 Q631 1041 673 1056 Q847 987 921 985 Q985 981 1021 1064':
 'M294 1054 Q344 984 378 983 Q439 984 630 1052 Q814 988 875 983 Q905 982 968 1055';
 const hood=seam+' L1135 1030 V760 H150 V1030Z';
 const body=seam+' L1190 1148 V1260 H81 V1148Z';
 layer('shirt',box,()=>{
 // A second margin behind the hood makes all motion real overlap. Continue the
 // cords up to their attachment before clipping, with no moving stretch zone.
 const backing=win?'M244 1026 Q366 921 543 956 L820 940 Q1005 907 1028 1030 L1014 1089 L781 1120 L336 1109Z':
 'M298 1077 Q281 1026 309 994 Q349 943 530 954 H762 Q933 930 952 1011 Q965 1040 946 1088 L920 1110 H354Z';
 fill(backing,grad(618,971,618,1099,'#0e1231','#1f2854','#181e45'));
 stroke(backing,blueblack,9);
 clip(body);C.drawImage(flat,0,0);pop();
 // The original cord starts with an ink cap, which would slide out from below
 // the rolled edge. Continue the same contour through that occluded area.
 const cords=win?['M581 975 Q563 1042 551 1105','M785 975 Q771 1051 765 1105']:
 ['M541 975 Q525 1060 521 1105','M719 975 Q730 1050 734 1105'];
 for(const line of cords){
 save();C.lineCap='butt';
 stroke(line,grad(0,985,0,1050,'#0d0b1c','#0e0c17','#100b18','#0d0b1c00'),win?44:40);
 stroke(line,grad(0,980,0,1105,'#be4700','#ed6400','#ff7900','#ff7700','#ff7b0000'),win?33:29);pop()
 }
 },13);
 layer('nape',[435,680,411,414],()=>{neckContext=C},11).dynamic=true;
 layer('parka',box,()=>{
 clip(hood);C.drawImage(flat,0,0);
 // Hide old cord stubs above the new seam.
 if(win)fill('M530 1001 Q654 1038 674 1049 Q753 1011 814 1001 L814 1067 H530Z','#131738');
 else fill('M489 1001 Q593 1030 631 1047 Q687 1024 775 1001 V1065 H489Z','#121637');
 pop();
 stroke(seam,'#0e102a',8)
 },13);
}
function clothVertex(p,n,x,y){
 const win=p.kind===4,mid=win?670:630,hand=n==='restL'||n==='restR';
 const [sx,sy]=garmentFit(p,x,y),u=x+sx+(x-617)*(win?.046:.09),v=y+sy;
 const side=x>617?-1:1;
 const grip=side*p.grip*4;
 if(hand)return [u+grip,y];
 const tilt=(p.rightY-p.leftY)/735;
 const shift=p.sway,dy=(p.leftY+p.rightY)/2;
 if(n==='shirt'||n==='lining'){
 const press=unit((1130-y)/196),s=press*press*(2-press);
 const pull=grip*bend(y,1020,1100)*(1-bend(abs(x-617),359,419))*bend(abs(x-617),40,118);
 return [u+pull+s*shift*.16,v+s*(dy*.148+(u-mid)*tilt*.17)]
 }
 const [rx,ry]=vec(u-mid,v-951,tilt*.64);
 const X=mid+rx+shift*.57,Y=951+ry+dy*.56-(win?7:1);
 if(n==='nape'){
 const h=(1-bend(y,712,922))*.57;
 return [X+(p.chinX-.57*shift)*h,Y+(p.chinY-.56*dy)*h]
 }
 return [X,Y]
}

;
// Draw in the untouched 1254px plate coordinates. All masks, overpaint and pivots
// live here so rebuilding either pose never needs an external art editor.
const winJaw='M433 768 C461 838 555 858 644 869 C701 876 830 797 845 714';
const loseJaw='M420 756 C439 830 548 866 618 879 C655 886 802 839 831 766';
const winRim='M588 927 Q623 970 674 1026 Q720 969 765 925';
const loseRim='M543 927 Q578 973 630 1035 Q672 989 716 927';
const foreEdge='M146 1152 Q147 1100 223 1016 Q236 934 269 937 Q316 924 374 944 Q412 965 386 1067 Q379 1110 359 1146 Q313 1203 207 1197 Q146 1197 146 1152';
const jackets=[
 'M339 1218 L316 1050 Q352 911 403 891 L588 927 Q623 970 674 1026 Q720 969 765 925 L907 834 Q1088 827 1100 1033 L1177 1130 V1250 H197Z',
 'M115 1254 L112 895 L332 854 L543 927 Q578 973 630 1035 Q672 989 716 927 L902 854 L1158 868 V1254Z'];
const scalp=[
 'M42 0H1180V824L959 831 Q923 832 887 882 L893 864 Q834 938 767 924 L781 911 Q760 893 751 868 L718 849 L618 867 L492 847 L536 868 Q512 900 476 883 Q481 915 517 922 Q483 945 403 913 L384 891 L264 868 L221 858 Q183 858 168 832 H46Z',
 'M70 0 H1180 V839 L937 856 L908 848 L844 901 L856 875 Q807 919 731 915 L778 882 Q744 884 729 849 L685 864 L573 865 L502 848 Q498 872 467 868 Q474 898 504 905 Q441 925 371 861 L360 850 L287 866 H70Z'];
let shortContext,neckContext;
function assembleShort(id){
 const win=id==='success',i=+!win,src=plates[i],raw3=()=>C.drawImage(src,0,0);
 const take=d=>{clip(d);raw3();pop()};
 const outline=(d,col,w=9)=>{fill(d,col);stroke(d,blueblack,w)};
 const rests=win?[{name:'restR',box:[743,1095,236,150],edge:'M750 1236 V1169 Q783 1100 829 1105 Q950 1104 966 1209 L966 1236Z'}]:
 [{name:'restL',box:[284,1110,240,150],edge:'M308 1247 Q291 1153 397 1132 Q470 1122 496 1182 Q514 1191 510 1220 L493 1250Z'},
 {name:'restR',box:[725,1110,240,150],edge:'M944 1247 Q964 1153 856 1132 Q782 1122 758 1182 Q740 1191 742 1220 L764 1250Z'}];
 const rim=win?winRim:loseRim,jaw=win?winJaw:loseJaw;
 layer('lining',[115,700,960,543],()=>{
 outline(win?'M340 1207 Q219 864 427 798 Q690 673 925 824 L960 1208Z':'M313 1156 Q243 847 422 803 Q638 735 901 839 L963 1165Z',grad(578,857,617,1184,'#0b0d29','#242c56','#11142f'));
 if(win){
 outline('M149 1141 Q165 1083 225 1018 Q268 919 389 966 Q448 1011 407 1213 H216 Q133 1213 149 1141Z',grad(234,1020,351,1181,'#333d72','#222951','#141836'));
 fill('M219 1034 Q278 956 346 994 Q233 988 195 1115Z','#13193b')
 }
 },20);
 dressLayers(win,[88,797,1110,465],()=>{
 take(jackets[i]);
 // Keep the full drape, but carve out the grasp and shade the newly exposed underside.
 for(const {edge} of rests){
 save();C.globalCompositeOperation='destination-out';fill(edge,'#000');pop();
 clip(edge);fill('M250 1090 H1000 V'+(win?1216:1233)+' H250Z','#141833');pop()
 }
 // Conceal residual cutout hair painted into the shoulders of the original plate.
 if(!win){
 for(const sign of [-1,1]){
 save(627,0,0,sign,1);
 fill('M93 925 Q210 854 277 855 Q292 879 262 891 Q186 907 121 942Z',grad(122,922,288,885,'#16193c','#121433','#212851'));
 pop()
 }
 }
 stroke(rim,'#0a0a1d',10);
 if(win){
 // Continue the cyan band behind the V hand.
 const d='M231 1026 Q245 837 439 878 Q541 898 620 971 L639 1019 Q523 966 385 997 Q311 988 231 1026Z';
 clip('M202 796 H486 L497 957 L450 966 L378 1010 L212 1032Z');
 outline(d,'#222852');fill('M254 966 Q295 872 505 937 L505 968 Q294 899 254 966Z','#4bb8fb');pop();
 fill('M247 990 Q283 851 529 930 L628 1000 L643 1035 Q313 911 247 990Z','#232950');
 fill('M257 961 C304 871 545 929 642 1035 C525 963 299 903 257 961Z',grad(319,930,573,997,'#49b5fa','#4eb6fd','#48baf9'));
 fill('M272 1028 Q362 970 430 1022 Q449 1111 363 1214 L262 1206Z','#212953');
 fill('M260 1040 Q339 943 442 1016 Q368 978 306 1024Z','#141738');
 fill('M377 991 Q449 1001 448 1094 Q423 1016 377 991Z','#121738')
 }
 },13);
 for(const {name,box,edge} of rests)layer(name,box,()=>take(edge),9);
 layer('portrait',[60,-10,1114,986],()=>{
 clip(scalp[i]);raw3();
 // Exclude neck below the contour. Extend the original dark blue hair into its shadow.
 let underJaw=jaw+(win?' L793 876 L719 919 L621 906 L510 848 Z':' L732 876 L638 910 L555 887 L463 826Z');
 C.save();C.globalCompositeOperation='destination-out';fill(underJaw,'#000');C.restore();
 if(win){
 // Paint the back of the cobalt bob where the raised fingers were.
 outline('M195 720 C194 685 237 653 278 681 C296 699 330 732 380 781 L451 842 L412 912 Q249 891 192 810Z',grad(260,706,302,897,'#001a9b','#0031e4','#001060'));
 outline('M202 672 C183 795 208 872 293 874 Q256 856 267 780 L278 639 Q250 629 202 672Z',grad(218,720,260,866,'#eee8f8','#afa3c9','#e4dcf6'),7);
 fill('M206 663 Q258 591 275 589 Q266 770 284 808 Q215 772 206 663Z',grad(239,652,243,834,'#e0d6ed','#c0b2d5','#f1edf8'));
 outline('M280 623 Q282 729 346 772 Q310 724 328 636 L305 608Z','#e4dbf2',7);
 outline('M318 658 C306 813 367 948 512 928 Q458 915 439 809 Q379 705 318 658Z',grad(376,707,423,918,'#c0b2d4','#ede6f6','#ddd4ef'),8);
 fill('M266 811 Q280 866 344 868 Q311 853 279 792 Q293 844 318 850Z','#01177b');
 stroke('M277 804 Q289 849 332 866 Q292 863 275 845','#111331',5);
 fill('M334 738 C355 829 368 911 458 927 Q378 904 334 738Z','#b4a7ce');
 take('M262 493 H465 L476 764 Q399 791 353 713 L338 670 L316 663 Q297 679 291 671 L280 598 Q250 617 262 493Z');
 fill('M297 543 Q297 767 475 763 Q365 814 303 678Z',grad(300,630,410,730,'#e2d8ef','#e4dcf2'));stroke('M299 628 Q323 787 475 763','#17152b',6);take('M309 472 H480 V758 Q375 764 309 654Z')
 }
 pop();
 // A single cubic chain, including the often pale middle of the chin.
 clip(jaw+' L740 668 L529 668 Z');
 const band=win?864:872;
 stroke(jaw,grad(610,band-29,610,band+2,'#ffded100','#ffdfd5','#ffdfd5'),36);pop();
 stroke(jaw,'#130d1a',9);
 cleanSockets(win);
 },11);
 const face=layer('features',[300,450,646,408],()=>{shortContext=C},10);face.dynamic=true;
 if(win){
 layer('sleeve',[119,898,312,333],()=>{
 outline(foreEdge,grad(235,953,267,1168,'#2e3766','#1c244c','#242d58'));
 clip(foreEdge);raw3();pop();
 oval(320,968,69,36,'#0b0d24',.12);stroke(foreEdge,blueblack,8)
 },10);
 const digit=(name,box,d)=>layer(name,box,()=>{clip(d+'Z');raw3();pop();stroke(d,'#100d18',7)},7);
 digit('middleV',[179,662,165,190],'M278 818 L208 725 C194 695 219 679 244 702 Q269 723 315 800');
 digit('indexV',[280,658,104,194],'M316 799 L305 709 C300 674 330 675 343 698 Q356 719 356 802 L360 819');
 layer('peace',[172,644,263,390],()=>{
 const edge='M361 820 C404 828 400 894 365 943 Q356 958 354 995 Q310 1010 270 980 Q272 959 277 945 C234 913 222 880 249 846 Q254 821 274 815';
 clip(edge+' L294 797 L315 803 L339 792 L355 808Z');raw3();pop();
 stroke(edge,'#100d18',7.2);
 fill('M278 814 Q319 822 355 818 L349 794 L324 797 Q316 810 306 795 L287 796Z',grad(286,801,343,818,'#ffdbc8','#ffdecf'))
 },9);
 layer('cuff',[184,932,243,190],()=>{
 take('M236 991 L250 950 Q260 942 266 943 Q252 985 304 998 Q365 1010 381 972 L386 961 Q406 973 381 1076 Q298 1134 221 1034Z');
 stroke('M262 950 C250 999 365 1027 381 975','#0b0a1e',7)
 },10);
 for(let j=0;j<3;j++)layer('star'+j,[-82,-82,164,164],()=>{
 const d='M0 -69 Q8 -10 56 0 Q9 10 0 69 Q-9 11 -56 0 Q-9 -10 0 -69Z';
 stroke(d,'#fff3ba',17);stroke(d,'#a1491b',10);fill(d,grad(0,-61,0,57,'#fff799','#ffce38','#ff9416'));fill('M0 -43 Q2 -4 27 -1 Q2 1 0 32 Q-1 2 -27 -1 Q-2 -5 0 -43Z','#fffae4')
 },15)
 }else layer('drop',[-75,-102,150,197],()=>{
 const d='M-6 -82 C-13 -42 -63 -16 -53 30 C-45 86 36 89 51 34 Q68 -4 -6 -82Z';
 stroke(d,'#fff',16);stroke(d,'#122156',10);fill(d,grad(0,-69,0,66,'#d0ffff','#36c8ff','#2985f4'));oval(-24,3,10,20,'#f7ffff',.37);oval(-27,33,6,6,'white');
 stroke('M3 55 Q36 49 37 16','#98f8ff',6)
 },12)
}
// [upper endpoints & controls, lower controls, iris]
const shortSockets=[
 [[408,664,419,601,506,567,550,622],[422,754,589,726],[505,653,-.32]],
 [[681,591,709,521,805,519,836,582],[708,714,855,662],[740,606,-.23]],
 [[413,639,432,570,523,543,571,617],[414,743,593,724],[518,644,0]],
 [[691,617,725,547,822,554,846,636],[672,722,836,746],[746,644,0]]
];
function shortEye(p,i,blink,gx,gy){
 const win=p.kind===4,side=i?1:-1;
 const [top,lower,[ix,iy,r]]=shortSockets[(win?0:2)+i];
 const [x,y,,,,,u,v]=top,q=max(p.lids[i],blink),open=1-q;
 const scale=1.025-.044*p.wake+.02*p.smile;
 // The smiling eye closes on a rising arc. The worried one falls at both inner corners.
 let shut=win?[x-4,y+21,x+34,y-25,u-36,v-24,u+5,v+18]:[x,y+13,x+41,y+46,u-41,v+43,u,v+15];
 const [l,h,m,n,o,k,a,b]=top.map((e,j)=>mix(e,shut[j],q));
 const [c,d,e,f]=lower.map((z,j)=>mix(z,shut[j+2],q));
 const line='M'+[l,h]+' C'+[m,n,o,k,a,b],socket=line+' C'+[e,f,c,d,l,h]+'Z';
 if(open>.001){
 fill(socket,grad(ix,iy-63,ix,iy+49,'#c8b5c3','#fff6f2','#fffaf6'));
 clip(socket);save(ix,iy,r,scale*.989,scale*1.115);
 iris(side,gx*19,gy*13,p.t,p);pop();stroke(line,'#53324a22',24);pop();
 stroke('M'+[l,h]+' C'+[c,d,e,f,a,b],'#973e393c',2.6)
 }
 const w=9+25*open;
 const lash=line+' C'+[o,k-w*(i?1.34:.62),m,n-w*(i?.62:1.34),l,h]+'Z';
 fill(lash,grad(l,h,a,b,'#2d0d15','#06050e','#261019'));stroke(line,'#180b16',8+3*open);
 save(i?a:l,i?b:h,Math.atan2(b-h,a-l),side*(.55+.45*open),.63+.37*open);
 fill('M-22 -24 Q8 -9 60 -30 Q42 -4 -4 11 L-6 18 Q-14 -3 -22 -24Z','#120916');
 if(open>.01){save(0,0,0,1,open);fill('M-19 -25 Q3 -22 24 -18 Q6 -1 -10 27 Q-6 0 -19 -25Z','#1c0d16');pop()}
 fill('M-35 -18 Q-18 -19 12 -47 Q9 -20 -10 -8Z','#130b14');pop()
}
function paintShort(p,extra,gx,gy){
 paintThroat(p);
 C=shortContext;C.clearRect(300,450,646,408);
 for(let i=0;i<2;i++)shortEye(p,i,extra,gx,gy);
 const win=p.kind===4,v=p.mouth;
 save(win?650:630,win?768:793,win?-.195:0);
 const base=win?'M-60 -46 Q-38 -67 46 -53 C77 -45 58 65 -2 66 Q-60 62 -60 -46':'M-30 -5 C-24 -68 31 -49 30 5 C27 61 -37 50 -30 -5';
 glow(0,2,win?94:64,69,'#ffdfd5','#ffdfd400');save();C.shadowColor='#ffdfd4';C.shadowBlur=10;fill(base,'#ffdfd4');stroke(base,'#ffdfd4',12);pop();
 if(win){
 const d='M-54 -4 Q-47 '+(-48*v+18)+' 47 '+(-42*v-6)+' C72 '+(-34*v)+' 38 '+(18+55*v)+' -5 '+(14+47*v)+' Q-45 '+(17+36*v)+' -54 -4Z';
 fill(d,grad(0,-40,0,57,'#350e18','#ad3939','#fe8f7d'));clip(d);oval(3,42,61,58,'#fc897e');pop();
 stroke(d,grad(0,-26,0,54,'#180b15','#48131e','#bc5648'),6)
 }else{

 const spread=bend(v,0,.19),lip='M-29 4 C-24 '+(-9-46*v)+' 18 '+(-10-49*v)+' 28 4';
 const mouth=lip+' C18 '+mix(-10,1+50*v,spread)+' -24 '+mix(-9,1+50*v,spread)+' -29 4Z';
 fill(mouth,'#902f2d');clip(mouth);oval(-1,18,33,39,'#fa897f');pop();
 stroke(mouth,grad(0,-27,0,40,'#210c13','#621c24','#c4584e'),5);stroke(lip,'#481723',5.7)
 }
 pop()
}

// Restore the hidden temples once on the portrait. A common mesh for these lines
// and the bob keeps their tangents together while the lids close over the skin.
function cleanSockets(win){
 const sockets=win?[
 ['M350 605 Q421 555 487 566 Q555 585 561 649 Q571 704 519 713 Q453 737 397 688Z',
 'M408 501 C367 620 357 738 475 762 C380 793 294 688 296 575',
 'Q319 599 346 571 L352 603 Q387 571 408 501Z'],
 ['M664 587 Q696 502 769 511 L825 514 L855 562 L833 627 Q806 669 732 661 Q681 660 664 587Z',
 'M726 459 C889 578 874 689 789 718 C882 741 950 618 923 504',
 'Q903 533 877 487 L872 510 L847 487 Q818 505 803 467 Q790 484 726 459Z']
 ]:[
 ['M386 608 Q411 546 475 545 Q567 543 580 636 Q589 735 450 712 L386 667Z',
 'M452 498 C364 659 400 742 477 755 C358 787 297 652 316 551',
 'Q344 575 370 566 L391 556 L424 533 L451 498Z'],
 ['M679 634 Q698 532 791 539 L846 550 L875 607 L843 675 Q802 731 735 709 Q681 691 679 634Z',
 'M754 484 C909 629 870 726 777 765 C883 783 955 637 917 548',
 'Q887 571 851 524 L837 535 Q806 508 754 484Z']
 ];
 for(let [j,[hole,edge,outer]] of sockets.entries()){
 const y=win?(j?600:650):640;
 save();C.shadowBlur=16;C.shadowColor='#ffdfd2';fill(hole,grad(480,y-80,480,y+76,'#ffdfd1','#ffe1d6','#ffdcce'));pop();
 const cut=edge+outer;
 fill(cut,grad(0,y-133,0,y+106,'#ddd2eb88','#e0d5ee','#e2d9f0','#e9e2f5'));stroke(j?(win?'M855 498 Q901 589 879 655':'M860 507 Q902 575 891 637'):(win?'M343 492 Q338 568 365 634':'M399 491 Q389 553 409 601'),grad(0,y-157,0,y-3,'#8476a200','#8575a7','#a89bc000'),4);
 stroke(edge,grad(0,y-148,0,y+122,'#160c2000','#1e132c','#09091c','#131128'),5.8);
 const outerLine=j?(win?'M923 504 Q938 628 855 697':'M917 548 Q942 657 860 733'):(win?'M296 575 Q287 688 373 745':'M316 551 Q295 680 386 737');
 stroke(outerLine,grad(0,y-85,0,y+90,'#9082af00','#9b89b9','#7a6d9f00'),4)
 }
}

// The collar remains attached to the jacket even during the deep bow. The cast
// moves inside the neck texture, independent of the neck surface's compression.
function paintThroat(p){
 C=neckContext;C.clearRect(435,680,411,414);
 const win=p.kind===4,mid=win?670:630;
 const d=win?'M573 715 C580 812 577 862 580 889 Q581 913 564 921 L598 947 Q642 990 674 1029 Q720 972 765 925 Q756 910 755 891 L760 718Z':'M538 716 Q546 802 544 885 Q544 905 534 917 L543 927 Q578 973 630 1035 Q672 989 716 927 L725 917 Q715 907 715 882 L722 713Z';
 stroke(d,'#130e1a',12);fill(d,grad(mid-102,854,mid+75,1003,'#dc8b78','#ffd1ba','#ffdec8','#ffe0ca'));
 clip(d);
 glow(mid,975,98,77,'#fff5ddb8','#fff1de00');
 stroke(win?'M607 944 Q639 941 655 956 M686 955 Q709 939 741 944':'M563 945 Q591 941 614 955 M643 955 Q670 939 695 945','#c2544847',4);
 const up=p.chinY-(p.leftY+p.rightY)*.28;
 save(mid,916+.74*up+9*p.sag,p.roll*.66);
 fill('M-149 -240 H149 V-44 Q0 51 -149 -45Z',grad(0,-89,0,10,'#8f3731','#cc685c','#efa48a'));
 glow(0,3,149,26,'#f6ab8dab','#f9a58300');pop();pop()
}

;
// S03-R1  Calibrate the garment in local design units before the viewport mount.
// The cuff sits around the hand. New shoulder room goes into the outside folds.
function garmentFit(p,x,y){
 const win=p.kind===4,c=win?620:627,side=x<c?-1:1,r=abs(x-c),right=side===1;
 const fall=bend(y,win?1005:1035,win?1104:1126),outer=bend(r,89,win?398:352);
 const depth=win?(right?53:65):94;
 const hood=depth*outer;
 // Hold the centre zipper and orange drawcords, flare the deltoid and give the
 // outer fold a small delayed release just after the shoulders come down.
 const tuck=win?0:-1;
 const flare=(hood+tuck*outer)*(1-.08*bend(r,370,510));
 const cuff=(win?26:29)*bend(r,57,win?135:106);
 const elbow=(win?(right?24:31):40)*bend(r,win?347:319,win?494:438);
 const deltoid=(win?9:22)*outer*beat2(y,956,1045,1050,1120);
 // The cord hangs in front. Don't let the turn of the forearm bend it back.
 const cord=bend(r,16,80)*(1-bend(r,108,214));
 const hang=mix(win?10:12,win?26:35,bend(y,948,1152));
 const offset=mix(mix(flare,cuff+elbow,fall)+deltoid,hang,cord*bend(y,910,1028));
 const ease=(win?0:1)*bend(y,1048,1126);
 const trim=win?0:-.064*(r-225)*bend(r,54,108)*(1-bend(r,330,416))*ease;
 const loft=(1-fall)*(win?10:15)*bend(r,102,340);
 const lean=win?0:6*(1-fall)*(2*bend(x,c-224,c+224)-1)*(.9);
 return [side*(offset+trim),lean-loft]
}
// Keep the optical centre of the temple and iris fixed. Add volume only beyond
// the cheeks and shorten the central curl about its root.
function shortHairFit(win,x,y){
 const dx=x-621,edge=bend(abs(dx),198,457);
 const crown=bend(470-y,0,303),tuft=bend(217-y,0,135);
 const full=win?4:14;
 return [Math.sign(dx)*edge*full-(x-(win?465:520))*.13*tuft,
 -18*crown+18*tuft-10*bend(y,696,879)]
}

;
// The shared skin function supplies the 3D head projection and the 120 Hz springs.
// Separate screen-space constraints keep the terminal edge and contact points fixed.
function shortBind(part,p,hair){
 const n=part.name,win=p.kind===4,t=p.t;
 const project=(x,y,z=0,l=1)=>{
 const [u,v]=mountPoint(p.mode,x,y);
 return [u,v,z,l]
 };
 localSkin(part,p,hair,({x,y,u,w},X,Y,Z,L)=>{
 if(n==='portrait'||n==='features'){
 const edge=bend(abs(x-625),218,403),s=bend(y,400,863),right=bend(x,500,740);
 const sides=mix(strand(hair,4,w),strand(hair,5,w),right);
 const tips=mix(strand(hair,2,w),strand(hair,6,w),right);
 const fringe=mix(strand(hair,0,w),strand(hair,1,w),right)*bend(y,260,484)*(1-bend(y,490,568));
 const flow=mix(fringe,mix(sides,tips,bend(abs(x-627),315,470))*s,edge);
 const root=bend(231-y,12,181)*(1-bend(abs(x-509),176,303)),curl=root*strand(hair,7,root);
 const [hx,hy]=shortHairFit(win,x,y);
 return project(X+hx+.89*flow+1.1*curl+(X-617)*(win?.045:.064),Y+hy-30*bend(550-y,0,397)+20*root+.32*flow*u+curl*((x-500)*.0027-.12)+p.sag*20*root,Z,L)
 }
 if(['restL','restR','nape','lining','shirt','parka'].includes(n)){
 const [ax,ay]=clothVertex(p,n,x,y);
 return project(ax,ay,0,n.startsWith('rest')?1:1+.00075*p.sternum)
 }
 if(n==='peace'||n==='middleV'||n==='indexV'){
 if(n!=='peace'){
 const left=n==='middleV',cx=left?295:337,cy=807;
 const angle=(left?.218:-.154)*curve(t,0,1,.32,1,.61,-.085,.86,.01,2.6,.14);
 [x,y]=planar(x,y,cx,cy,angle)
 }
 const [a,b]=vec(x-313,y-970,p.arm+p.wrist),[wx,wy]=p.bones.wrist;
 return project(a+wx-69,b+wy)
 }
 if(n==='cuff'||n==='sleeve'){
 const [a,b]=shortArm(p,x,y);
 return project(a-69,b,0,1+.001*p.sternum)
 }
 if(n==='drop'){
 const q=.002+curve(t,0,0,.6,0,.827,1.16,.991,.9,1.27,1.03,1.78,.95,2.11,0);
 const [a,b]=vec(q*x,q*y*(1+.24*beat2(t,1.35,1.8,1.84,2.1)),-.21+.1*sin(9*t));
 return project(1078+a+p.chinX+38*bend(t,1,1.85),374+b+124*bend(t,.6,1.6)+185*bend(t,1.47,2.12)+p.chinY)
 }
 const j=Number(n.at(-1)),[sx,sy,at,size]=[[105,508,.43,.86],[1109,345,.63,.92],[193,339,.935,.64]][j];
 const age=t-at,amp=.002+size*curve(age,0,0,.21,1.17,.38,.87,.61,1,.88,0);
 const [a,b]=vec(x*amp,y*amp,age*1.46-.42);
 return project(sx+a+(j===1?32:-23)*bend(age,0,.8),sy+b-109*bend(age,0,.96))
 })
}
for(const id of Object.keys(mounts))registerModel(id,{assemble:()=>assembleShort(id),paint:paintShort,deform:shortBind});

;
// S05 Extension Plate (keke-ext.png · 1254x620, 2x1 cells of 620x620 + 14px gap).
// Active models: search (Left 0,0), cheer_max (Right 634,0).
// Uses the exact S03/S05 multi-layer throat architecture from paint-short.js (extLining -> extNeck -> extSprite -> extFace)
// so both poses share success.png's sturdy chibi neck width, dynamic chin cast shadow, and ZERO pixel-patch seams.
Object.assign(modes,{search:8,cheer_max:9});

const extQuads={
 search:[0,0],
 cheer_max:[634,0]
};

const extTufts={
 search:[458,200],
 cheer_max:[460,200]
};

// Pixel-exact throat cutout windows, jaw lines, V-collar rims, and wide paintThroat necks (1240x1240 space).
const extThroat={
 search:{
   mid:662,
   jaw:'M470 778 C512 826 576 847 638 847 C704 847 766 806 802 742',
   vRim:'M576 894 Q618 938 662 986 Q706 938 748 894',
   // Clean throat opening strictly below chin & hair tips, down to V-collar rim
   hole:'M574 894 L578 854 Q598 844 638 847 Q684 847 716 838 L730 854 L748 870 L750 894 Q706 938 662 986 Q618 938 574 894 Z',
   // Full 168px-wide sturdy chibi neck matching success's paintThroat (66-68px @ 512px)
   neck:'M578 756 C582 822 582 868 572 894 L662 998 L752 894 C742 868 742 822 746 756 Z',
   collarLine:'M600 916 Q632 912 652 928 M674 928 Q696 912 726 916',
   castY:896
 },
 cheer_max:{
   mid:676,
   jaw:'M480 786 C520 826 588 844 654 844 C720 844 786 802 818 742',
   vRim:'M592 898 Q634 942 676 986 Q718 942 760 896',
   hole:'M590 898 L594 844 Q620 844 654 844 Q704 844 742 826 L750 848 L762 864 L762 896 Q718 942 676 986 Q634 942 590 898 Z',
   // Full 168px-wide sturdy chibi neck matching success's paintThroat (66-68px @ 512px)
   neck:'M592 756 C596 822 596 868 586 896 L676 998 L766 896 C756 868 756 822 760 756 Z',
   collarLine:'M614 918 Q646 914 666 930 M688 930 Q710 914 740 918',
   castY:898
 }
};

// Eye sockets in 1240x1240 coordinates:
// [upper bezier (x0,y0,cx1,cy1,cx2,cy2,x1,y1), lower ctrl (lx1,ly1,lx2,ly2), iris (ix,iy,rot,sx,sy), lashCoverPath]
const extSockets={
 search:[
   [[394,630,424,576,506,574,538,624],[416,704,524,698],[488,646,-.10,1.00,1.02],
    'M378 628 Q420 558 520 562 Q546 592 540 664 Q514 706 434 704 Q386 688 378 628Z'],
   [[670,594,698,538,782,532,814,574],[684,668,796,654],[728,600,-.10,1.00,1.02],
    'M662 584 Q696 516 792 516 Q836 540 830 608 Q806 664 712 668 Q666 646 662 584Z']
 ],
 cheer_max:[
   [[408,630,438,572,524,570,556,620],[428,706,542,696],[510,644,-.12,1.00,1.02],
    'M364 628 Q420 544 538 552 Q568 588 562 666 Q534 708 450 706 Q380 690 364 628Z'],
   [[682,592,708,534,792,528,828,572],[698,670,810,654],[744,598,-.12,1.00,1.02],
    'M674 582 Q706 502 812 502 Q882 526 854 608 Q820 666 724 670 Q678 646 674 582Z']
 ]
};

// Strict interior circular lens clips for search (radius 94 vs rim radius 101): never touches glasses rims.
const searchLens=[[474,646,94],[742,594,94]];

let extFaceCtx,extNeckCtx,extMaskCache;

function extImg(){return plates[2]}
function drawExtQuad(id){
 const [sx,sy]=extQuads[id];
 C.drawImage(extImg(),sx,sy,620,620,0,0,1240,1240);
}

// Pre-bake soft-feathered eye-socket masks (same architecture as src/eye-plates.js).
function buildExtSocketMasks(id){
 const list=extSockets[id];if(!list)return null;
 const prev=C;
 const masks=list.map(([top,,[ix,iy],cover],i)=>{
   const [x,y,,,,,u,v]=top;
   const left=ix-150,topY=iy-130,mw=300,mh=260;
   const plate=surf(mw,mh),mask=surf(mw,mh);
   C=plate.getContext('2d',{willReadFrequently:true});C.translate(-left,-topY);C.lineCap='round';C.lineJoin='round';
   C.fillStyle=grad(ix,iy-64,ix,iy+64,'#fee3db','#fee0d7','#fcc6b8');
   C.fillRect(left,topY,mw,mh);
   if(id!=='search'){
     if(i===0){
       const hx=x-2;
       fill('M'+(hx-80)+' '+(y-100)+' H'+hx+' Q'+(hx-8)+' '+y+' '+(hx+14)+' '+(y+75)+' H'+(hx-80)+'Z',
         grad(hx-60,y-50,hx+10,y+40,'#ece7f7','#dfd9ee','#f2eefb'));
       stroke('M'+hx+' '+(y-62)+' Q'+(hx-6)+' '+y+' '+(hx+12)+' '+(y+68),'#16122c',5.0);
     }else{
       const hx=u+10;
       fill('M'+hx+' '+(v-95)+' H'+(hx+85)+' V'+(v+85)+' H'+(hx-6)+' Q'+(hx+10)+' '+(v+10)+' '+hx+' '+(v-95)+'Z',
         grad(hx-10,v-50,hx+65,v+40,'#e9e4f5','#f2eefb','#ded7ed'));
       stroke('M'+hx+' '+(v-56)+' Q'+(hx+10)+' '+(v+12)+' '+(hx-8)+' '+(v+76),'#16122c',5.0);
     }
   }
   const dst=C;C=mask.getContext('2d',{willReadFrequently:true});C.translate(-left,-topY);
   C.filter='blur(5px)';C.lineJoin='round';
   stroke(cover,'white',8);fill(cover,'white');
   C.filter='none';fill(cover,'white');
   C=dst;C.globalCompositeOperation='destination-in';C.drawImage(mask,left,topY);
   mask.width=0;
   return {plate,left,topY};
 });
 C=prev;
 return masks;
}

function assembleExt(id){
 const th=extThroat[id];

 // 1. Dark-navy hood lining backing strictly behind the throat opening (zero transparent gap behind wide neck!)
 layer('extLining',[510,790,320,210],()=>{
   fill('M530 816 H810 V980 H530 Z',grad(th.mid,816,th.mid,980,'#0d112e','#181f47','#111535'));
 },20);

 // 2. Dynamic success-grade wide vector neck (paintExtThroat), rendered BEHIND extSprite's chin & V-collar!
 const neck=layer('extNeck',[520,730,300,290],()=>{extNeckCtx=C},14);
 neck.dynamic=true;

 // 3. Main continuous high-res artwork mesh with ONLY the clean throat window cut out so extNeck shows cleanly
 //    BEHIND the original chin, side hair tips, and cyan V-collar rim (real 3D layer occlusion, zero pixel seams!)
 layer('extSprite',[20,0,1200,1200],()=>{
   drawExtQuad(id);
   save();C.globalCompositeOperation='destination-out';fill(th.hole,'#000');pop();
   // Clean anti-aliased chin contour & V-collar rim strokes right along the occlusion borders (same as paint-short.js!)
   stroke(th.jaw,'#130d1a',8.5);
   stroke(th.vRim,'#0e102a',9.0);
 },13);

 // 4. Dynamic facial layer (lens-clipped eyes for search, feathered socket eyes for cheer_max)
 extMaskCache=buildExtSocketMasks(id);
 const face=layer('extFace',[330,490,550,350],()=>{extFaceCtx=C},12);
 face.dynamic=true;

 // 5. Golden celebration stars for cheer_max
 if(id==='cheer_max'){
   for(let j=0;j<3;j++)layer('extStar'+j,[-82,-82,164,164],()=>{
     const d='M0 -69 Q8 -10 56 0 Q9 10 0 69 Q-9 11 -56 0 Q-9 -10 0 -69Z';
     stroke(d,'#fff3ba',17);stroke(d,'#a1491b',10);
     fill(d,grad(0,-61,0,57,'#fff799','#ffce38','#ff9416'));
     fill('M0 -43 Q2 -4 27 -1 Q2 1 0 32 Q-1 2 -27 -1 Q-2 -5 0 -43Z','#fffae4')
   },15);
 }
}

// Identical craft to src/paint-short.js paintThroat(p): wide anti-aliased vector neck + dynamic chin cast shadow!
function paintExtThroat(p){
 const th=extThroat[p.mode];if(!th||!extNeckCtx)return;
 const prev=C;
 C=extNeckCtx;C.clearRect(520,730,300,290);
 const mid=th.mid,d=th.neck;
 stroke(d,'#130e1a',11);
 fill(d,grad(mid-95,840,mid+80,985,'#dc8b78','#ffd1ba','#ffdec8','#ffe0ca'));
 clip(d);
 glow(mid,955,96,72,'#fff5ddb8','#fff1de00');
 stroke(th.collarLine,'#c2544844',3.8);
 // Dynamic curved chin cast shadow following head chinY & roll!
 const up=p.chinY-(p.leftY+p.rightY)*.25;
 save(mid,th.castY+.65*up,p.roll*.65);
 fill('M-140 -220 H140 V-38 Q0 38 -140 -38 Z',grad(0,-78,0,14,'#8f3731','#cc685c','#efa48a'));
 glow(0,6,140,22,'#f6ab8da6','#f9a58300');
 pop();
 pop();
 C=prev;
}

function drawExtEye(id,i,p,extra,gx,gy){
 const side=i?1:-1;
 const [top,lower,[ix,iy,rot,sx,sy]]=extSockets[id][i];
 const [x,y,,,,,u,v]=top;
 const q=max(p.lids[i],extra),open=1-q;
 const cheerClose=id==='cheer_max';
 const scale=1-.035*p.wake+.02*p.smile;
 const shut=cheerClose
   ?[x+4,y+30,x+40,y+4,u-40,v+2,u-4,v+26]
   :[x+2,y+24,x+40,y+44,u-40,v+40,u-2,v+18];

 const [l,h,m,n,o,k,a,b]=top.map((e,j)=>mix(e,shut[j],q));
 const [c,d,e,f]=lower.map((z,j)=>mix(z,shut[j+2],q));
 const line='M'+[l,h]+' C'+[m,n,o,k,a,b];
 const socket=line+' C'+[e,f,c,d,l,h]+'Z';

 save();
 if(id==='search'){
   const [lx,ly,lr]=searchLens[i];
   const lens=new Path2D();lens.arc(lx,ly,lr,0,tau);
   C.clip(lens);
 }

 if(q>.005&&extMaskCache){
   const m0=extMaskCache[i];
   save();
   C.globalAlpha=bend(q,0,.18);
   C.drawImage(m0.plate,m0.left,m0.topY);
   pop();
 }

 // Note: clip() in engine.js already calls C.save(), paired with a single pop().
 if(open>.08){
   clip(socket);
   fill(socket,grad(ix,iy-48,ix,iy+44,'#cbb8c6','#fff6f1','#fffbf8'));
   save(ix,iy,rot,sx*scale,sy*scale);
   iris(side,gx*(id==='search'?16:13),gy*(id==='search'?10:8),p.t,p);
   pop();
   stroke(line,'#4b2b4228',20);
   pop();
 }

 if(cheerClose&&open<.15){
   const midW=14-2*open;
   fill(line+' C'+[o,k-midW,m,n-midW,l,h]+'Z','#170b18');
   stroke(line,'#140a16',6.0);
 }else{
   const w=11+14*open;
   const lash=line+' C'+[o,k-w*(i?1.25:.72),m,n-w*(i?.72:1.25),l,h]+'Z';
   fill(lash,grad(l,h,a,b,'#2a0e18','#080610','#261019'));
   stroke(line,'#140a16',6.5);
 }
 pop();
}

function paintExt(p,extra,gx,gy){
 const id=p.mode;
 paintExtThroat(p);
 C=extFaceCtx;C.clearRect(330,490,550,350);
 for(let i=0;i<2;i++)drawExtEye(id,i,p,extra,gx,gy);
 if(id==='search'&&p.glint>0){
   for(const [x,y,r] of searchLens){
     save(x,y);
     C.globalAlpha=p.glint*.57;
     C.lineCap='round';
     stroke('M-69 -24 Q-57 -62 -14 -73','#ecffff',10);
     oval(-72,-4,4.6,5.3,'#fff');
     pop()
   }
 }
 if(id==='search'&&darkTheme){
   const a=(nightMode?.78:1)*(.68+.32*sin(p.t*2.1));
   glow(452,704,70,30,'rgba(110,224,255,'+(.10*a).toFixed(4)+')','rgba(84,196,255,0)');
   glow(756,668,66,28,'rgba(110,224,255,'+(.08*a).toFixed(4)+')','rgba(84,196,255,0)');
 }
}

function deformExtHead(id,x,y,a,p,hair){
 const [tx,ty]=extTufts[id];
 const cy=cos(p.yaw),sy=sin(p.yaw),cp=cos(p.pitch),sp=sin(p.pitch),cr=cos(p.roll),sr=sin(p.roll);
 const {u,l,w}=a;
 const side=bend(abs(x-612),195,355),hem=bend(y,400,875);
 const far=bend(abs(x-612),330,490),lr=bend(x,520,705);
 const lock=mix(strand(hair,4,w),strand(hair,5,w),lr);
 const tips=mix(strand(hair,2,w),strand(hair,6,w),lr);
 const swing=side*hem*mix(lock,tips,far);
 const bang=bend(y,235,530)*(1-bend(y,515,650))*(1-side)*mix(strand(hair,0,w),strand(hair,1,w),lr);
 const root=bend(ty-y,10,165)*(1-bend(abs(x-tx),155,270));
 const curl=strand(hair,7,root)*root;
 const hairW=id==='search'
   ?(1-bend(y,465,505)*(1-bend(y,740,780))*bend(x,345,380)*(1-bend(x,835,870)))*(1-(1-bend(x,325,390))*bend(y,460,590))
   :1;
 const dx=(1.02*swing+.68*bang+1.08*curl)*hairW;
 const dy=(swing*u*.32+curl*((x-tx)*.003-.095)+.14*bang)*hairW;

 const qx=x+dx-611,qy=y+dy-958,depth=a.z-118;
 const rx=qx*cy+depth*sy,rz=-qx*sy+depth*cy;
 const ry=qy*cp-rz*sp;
 const Z=(qy*sp+rz*cp-depth)*.68;
 const X=611+p.chinX+rx*cr-ry*sr;
 const Y=958+p.chinY+rx*sr+ry*cr+5*bend(480-y,0,410);
 const L=1-.14*p.yaw*u-.14*p.pitch*l+.0025*p.lungs;
 return [X,Y,Z,L];
}

function bindExt(part,p,hair){
 const id=p.mode,n=part.name,t=p.t;
 localSkin(part,p,hair,(a)=>{
   const {x,y,u}=a;

   if(n==='extFace')return deformExtHead(id,x,y,a,p,hair);

   const deskLift=1-bend(y,1010,1172);
   const swayGain=id==='cheer_max'?.88:.45;
   const liftGain=id==='cheer_max'?.78:.38;
   let bx=x+p.sway*swayGain*deskLift+u*p.sternum*.22*deskLift;
   let by=y+(-p.inhale*liftGain+p.leftY*.16)*deskLift;
   let bz=0,bl=1+.0014*p.sternum*deskLift;

   if(n==='extLining'||n==='extNeck'){
     // Match drape.js clothVertex('nape'): bottom tracks collar, top tracks chin smoothly!
     const h=n==='extNeck'?(1-bend(y,756,920))*.55:0;
     return [bx+(p.chinX-p.sway*swayGain)*h,by+(p.chinY+p.inhale*liftGain)*h,0,bl];
   }

   if(n==='extSprite'){
     let hw=id==='cheer_max'?bend(970-y,0,175):bend(920-y,0,150);
     if(id==='search'){
       const magXMask=1-bend(x,340,370),magTop=bend(y,460,610);
       hw*=(1-magXMask*magTop);
     }else if(id==='cheer_max'){
       const inFistL=(1-bend(x,345,485))*bend(y,690,850);
       const inFistR=bend(x,785,925)*bend(y,690,850);
       hw*=(1-max(inFistL,inFistR)*.85);
     }
     const [hx,hy,hz,hl]=deformExtHead(id,x,y,a,p,hair);

     if(id==='search'){
       const inMag=(1-bend(x,340,370))*bend(y,460,610)*(1-bend(y,1065,1172));
       if(inMag>.001){
         const rx0=mix(bx,x+p.sway*.30,inMag);
         const ry0=mix(by,y-p.inhale*.26,inMag);
         const ang=(p.magAngle||0)*inMag;
         const [mx,my]=planar(rx0,ry0,316,1045,ang,1,1);
         bx=mx+(p.magX||0)*inMag;
         by=my+(p.magY||0)*inMag;
         bl+=.016*inMag*bend(850-y,0,220);
       }
     }else if(id==='cheer_max'){
       const pump=p.armPump||0,sw=p.armSwing||0;
       const inL=(1-bend(x,345,495))*bend(y,690,850)*(1-bend(y,1055,1172));
       const inR=bend(x,775,925)*bend(y,690,850)*(1-bend(y,1055,1172));
       if(inL>.001){
         const [ax,ay]=planar(bx,by,275,1135,-sw*inL,1+.008*pump*inL,1+.016*pump*inL);
         bx=ax-4*pump*inL;by=ay-18*pump*inL;bl+=.016*pump*inL;
       }else if(inR>.001){
         const [ax,ay]=planar(bx,by,990,1135,sw*inR,1+.008*pump*inR,1+.016*pump*inR);
         bx=ax+4*pump*inR;by=ay-18*pump*inR;bl+=.016*pump*inR;
       }
     }
     return [mix(bx,hx,hw),mix(by,hy,hw),mix(bz,hz,hw),mix(bl,hl,hw)];
   }

   // Golden celebration stars for cheer_max
   const j=Number(n.at(-1));
   const [sx,sy,at,size]=[[146,530,.36,.88],[1088,430,.54,.94],[216,320,.82,.68]][j];
   const age=t-at,amp=.002+size*curve(age,0,0,.20,1.18,.38,.86,.62,1.02,.92,0);
   const [a0,b0]=vec(x*amp,y*amp,age*1.48-.38);
   return [sx+a0+(j===1?34:-24)*bend(age,0,.85),sy+b0-112*bend(age,0,.98),0,1];
 });
}

function extScore(id,seed){
 const kind=modes[id];
 const blink=randomTrack(seed^521,2.8,5.8,r=>({pair:r()<.20}));
 const saccade=randomTrack(seed^173,1.2,3.4,r=>({x:(r()-.5)*.26,y:(r()-.5)*.16}));
 const once=id==='cheer_max',duration=once?2.8:T;

 function sample(time){
   const t=once?min(duration,max(0,time)):time;
   const b=(...q)=>beat2(t,...q),c=(...q)=>curve(t,...q);
   const lungs=sin(t*tau/4.4);
   let inhale=7*lungs,shift=0,roll=0,yaw=0,pitch=0,chinX=0,chinY=0;
   let wake=0,smile=0,gx=0,gy=0,lids=[0,0],magAngle=0,magX=0,magY=0,armPump=0,armSwing=0;

   if(id==='search'){
     const u=cycle2(t,6.4);
     const scanL=beat2(u,.35,1.15,2.55,3.35);
     const scanR=beat2(u,3.45,4.25,5.35,6.15);
     const inspect=beat2(u,1.25,1.75,2.35,2.85)+.85*beat2(u,4.35,4.85,5.25,5.75);
     magAngle=-.026*scanL+.024*scanR+.008*sin(t*3.2)*inspect;
     magX=-3*scanL+3*scanR;
     magY=6*scanL-5*scanR-3*inspect+1.5*sin(t*2.4);
     gx=-.56*scanL+.50*scanR+.06*sin(t*2.6);
     gy=.12+.14*inspect-.08*scanR;
     const e=blink.read(t),m=saccade.read(t);
     if(m){const r=beat2(t-m.at,0,.12,.58,.96);gx+=m.x*.6*r;gy+=m.y*.5*r}
     inhale=6.5*lungs+7*inspect;
     shift=-6*scanL+5*scanR;
     yaw=-.038*scanL+.035*scanR;
     roll=-.028*scanL+.025*scanR;
     pitch=-.015-.024*inspect;
     chinX=shift*.62;chinY=10+6*inspect-inhale*.44;
     wake=.20*inspect;
     lids=[0,1].map(i=>{
       const x=t-(e?.at??-40)+i*.009;
       return max(wink(x,0,.076,.02,.13),e?.pair?wink(x,.26,.06,.016,.115):0);
     });
   }else{
     const dip=b(0,.16,.18,.34);
     const pump1=b(.16,.46,.78,1.18);
     const pump2=b(1.04,1.34,1.62,2.04);
     const sustain=b(1.80,2.10,2.45,2.78);
     armPump=unit(-.22*dip+1.0*pump1+.82*pump2+.32*sustain);
     armSwing=.058*pump1+.042*pump2+.02*sin(t*6.2)*(pump1+pump2)*.5;
     wake=.62*pump1+.38*pump2;
     smile=unit(c(0,.35,.22,.65,.46,1,1.85,1,2.8,.80));
     inhale=5*lungs-8*dip+16*pump1+12*pump2+5*sustain;
     shift=c(0,-3,.18,-5,.54,7,1.15,3,1.50,6,2.25,1,2.8,0);
     chinX=shift*.78;
     chinY=14+7*dip-8*pump1-6*pump2-2*sustain;
     roll=c(0,.018,.18,.028,.54,-.030,1.18,-.010,1.52,-.024,2.25,.008,2.8,0);
     yaw=c(0,-.014,.54,.022,1.35,.010,2.15,.014,2.8,0);
     pitch=c(0,-.022,.18,-.040,.54,.042,1.18,.018,1.52,.036,2.8,.006);
     gx=c(0,0,.52,.06,1.35,-.06,2.0,.03,2.8,0);
     gy=c(0,.10,.52,-.12,1.45,-.08,2.8,-.02);
     lids=[0,1].map(i=>max(wink(t,.11+.008*i,.07,.015,.11),wink(t,1.72,.08,.035,.14)));
   }

   return {t,kind,mode:id,lungs,inhale,shift,press:0,roll,yaw,pitch,
     chinX,chinY,tap:0,glance:0,sink:0,wake,smile,peek:0,stretch:0,settle:0,
     gaze:[gx,gy],lids,mouth:0,magAngle,magX,magY,armPump,armSwing};
 }

 function solve(p,r){
   p.chinY=mix(p.chinY,r.chinY,.85);
   p.bones={
     neck:[612+p.chinX,872+p.chinY],
     chest:[612+p.sway,990-p.sternum],
     shoulderL:[360+p.sway,920+p.leftY],
     shoulderR:[864+p.sway,920+p.rightY],
     elbowL:[268,1140],elbowR:[968,1140],
     wrist:[480,1040],wristR:[760,1040]
   };
   return p;
 }

 return {sample,solve,model:id,once,duration};
}

for(const id of Object.keys(extQuads)){
 registerModel(id,{assemble:()=>assembleExt(id),paint:paintExt,deform:bindExt});
 register(id,seed=>extScore(id,seed));
}

;let modelKey;
registerModel('rest',{assemble:build,paint:paintFace,deform:skin});
function drawFrame({model,pose,hair},{x=null,y=0,blink=0,physical=physics}={}){
 const rig=models.get(model);if(!rig)throw Error('Missing model '+model);
 if(modelKey!==model){
 for(const p of parts){gl.deleteBuffer(p.buf);gl.deleteVertexArray(p.va);gl.deleteTexture(p.tex);gl.deleteBuffer(p.indexBuffer)}
 parts.length=0;rig.assemble();modelKey=model
 }
 const p={...pose},a=p.gaze.slice(),d=physical?hair:hair.map(()=>[0,0,0]);
 p.physical=physical;
 if(x!=null){if(p.state){x*=1-p.sink;y*=1-p.sink;}a[0]=mix(a[0],x,.84);a[1]=mix(a[1],y,.8);p.yaw+=x*.055;p.pitch-=y*.037}
 if(p.kind===1&&x!=null)braceCheek(p)
 rig.paint(p,blink,...a);
 gl.viewport(0,0,view.width,view.height);gl.clear(gl.COLOR_BUFFER_BIT);
 for(let part of parts)rig.deform(part,p,d);
 return p
}

let physics=true;
// Offline only. Local delivery time (seconds) is separate from producer order.
// A new selection needs a strictly newer generation, even on A -> B -> A.
(function(root){
'use strict'
const work=['type','edit','run','read','wait','work','search','notes','check'], asking=['approval','question'];
const end={success:2.6,failure:2.8,cheer_max:2.8};
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(x);
const nat=x=>Number.isSafeInteger(x)&&x>=0;
function createDesk(change=()=>{}){
 let epoch=-1,session,turn,seq=-1,now=0,closed=true,request=null,mode='daily',pending=null,reason='idle';
 function set(next,at,why,force=false,meta=null){
   pending=null;reason=why;
   if(force||next!==mode){mode=next;if(meta)change(next,at,why,meta);else change(next,at,why)}
 }
 function plan(next,delay,why){
   if(mode===next)return set(next,now,why);
   if(pending?.next!==next)pending={next,at:now+delay,why};
   reason=why
 }
 function tick(at){
   if(!Number.isFinite(at)||at<now)throw RangeError('Monotonic delivery clock required');
   now=at;
   if(pending&&pending.at<=now)set(pending.next,pending.at,pending.why,false,pending.meta);
   return {epoch,session,turn,seq,closed,request,mode,reason,pending:pending&&{...pending}}
 }
 function send(e,t){
   tick(t);if(!e||!nat(e.epoch))return false;
   if(e.kind==='select'){
     if(e.epoch<=epoch||!id(e.session)||!id(e.turn))return false;
     const same=session===e.session;
     ({epoch,session,turn}=e);seq=-1;closed=false;request=null;
     set('daily',t,same?'turn':'session',epoch>0&&mode==='daily');return true
   }
   if(closed||e.epoch!==epoch||e.session!==session||e.turn!==turn||!nat(e.seq)||e.seq<=seq)return false;
   seq=e.seq;
   const k=e.kind;
   if(k==='stop'){request=null;closed=true;set('daily',t,'stop');return true}
   if(asking.includes(k)){
     if(request!==k){request=k;set(k,t,k)}
     return true
   }
   // A wait is sticky. Progress, errors or speculative outcomes cannot clear it.
   if(request&&k!=='resume')return false;
   if(k==='resume'){
     if(!request)return false;
     request=null;set(work.includes(e.activity)?e.activity:'read',t,'resume');return true
   }
   if((k==='success'||k==='failure'||k==='cheer_max')&&e.terminal===true){
     const target=k==='success'&&e.comeback===true?'cheer_max':k;
     closed=true;
     const meta=typeof e.heavy==='boolean'?{heavy:e.heavy,finish:e.finish}:null;
     // Commit the outcome immediately. A new epoch can still cancel its visual tail.
     if(e.settle&&k==='success'&&(mode==='think'||work.includes(mode))){
       pending={next:target,at:t+.36,why:target,meta};
     }else set(target,t,target,false,meta);
     return true
   }
   if(work.includes(k))plan(k,.115,'work');
   else if(k==='think')plan('think',work.includes(mode)?1.45:.21,'think');
   else if(k==='toolError'||k==='retry')plan(work.includes(mode)?'wait':'think',.18,'retry');
   else plan('think',.25,'generic');
   return true
 }
 return {tick,send}
}
// Cues are deliberately symbolic. No user text, event archive or external bridge.
const scenarios={
 shine:{length:16,items:[[0,'select','A','1'],[.75,'think'],[2.58,'type'],[4.39,'question'],[5.92,'resume','type'],[7.27,'success',true],[10.8,'select','B','1'],[10.89,'type'],[12.05,'failure',true]]},
 rush:{length:7,items:[[0,'select','A','1'],[.2,'type'],[.39,'approval'],[.423,'question'],[1.65,'resume','type'],[1.86,'approval'],[1.91,'resume','read'],[2.73,'success',true],[3.79,'select','B','2'],[3.86,'question'],[4.53,'stop'],[4.59,'select','A','3'],[4.63,'type'],[5.78,'stop']]},
 story:{length:32,items:[
 [0,'select','A','1'],[1,'think'],[4,'type'],[6,'think'],[6.24,'type'],[6.48,'read'],[7.27,'wait'],[7.95,'think'],
 [10.85,'type'],[12.68,'approval'],[14.96,'resume','type'],[16.88,'success',true],
 [21.26,'select','B','1'],[21.43,'type'],[23.14,'question'],[24.99,'resume','read'],[26.04,'failure',true]]},
 jitter:{length:12,items:[[0,'select','A','2'],[.1,'think'],[.18,'type'],[1.6,'think'],[1.92,'type'],[2.13,'think'],[2.54,'read'],[3,'toolError'],[3.46,'retry'],[4,'type'],[4.44,'approval'],[4.61,'think'],[5,'success',true],[6.2,'resume','type'],[6.76,'stop'],[6.9,'failure',true],[8.6,'select','B','3'],[8.75,'unknown'],[10.35,'stop']]},
 breaks:{length:17,items:[[0,'select','A','3'],[.04,'type'],[1.5,'success',true],[2.99,'select','B','1'],[3.14,'read'],[4.44,'failure',true],[6.38,'select','A','4'],[6.55,'question'],[7.41,'resume','type'],[7.6,'stop'],[8.7,'select','A','5'],[9,'think'],[10.75,'stop'],[12.3,'select','C','6'],[12.45,'approval'],[14,'question'],[15.65,'stop']]},
 reminders:{length:54,items:[[0,'select','R','1'],[.25,'approval'],[38,'question'],[53,'stop']]}
};
function eventOf(s,[,kind,a,b]){
 const {epoch,session,turn,seq}=s;
 if(kind==='select')return {epoch:epoch+1,session:a,turn:b,kind};
 return {epoch,session,turn,seq:seq+1,kind,terminal:a===true,activity:a}
}
function playList(name,change){
 const d=createDesk(change),scene=scenarios[name];
 let index=0;
 return (t)=>{
   while(index<scene.items.length&&scene.items[index][0]<=t){
     const row=scene.items[index++];d.send(eventOf(d.tick(row[0]),row),row[0])
   }
   return d.tick(t)
 }
}
const api={createDesk,playList,eventOf,scenarios,end};
root.Offline=Object.freeze(api)
})(scope5);
const Offline=scope5.Offline;


;
// Save the original rig's canvas bindings alongside each assembled puppet. All
// six poses still use skin(), with collection before the final buffer upload.
let collecting=false,assembling=false;
const wardrobe=new Map();
function rigState(){return {facePart,texCtx,featureCanvas,jawCanvas,socketMaps,shortContext,neckContext,extFaceCtx,extNeckCtx,extMaskCache}}
function restoreRig(r){({facePart,texCtx,featureCanvas,jawCanvas,socketMaps,shortContext,neckContext,extFaceCtx,extNeckCtx,extMaskCache}=r)}
function costume(key){
 const saved=rigState(),live=parts.splice(0);
 const rig=models.get(key);

 assembling=true;restoreRig({});
 try{
   rig.assemble();
   const suit={rig,key,parts:parts.splice(0),state:rigState()};
   wardrobe.set(key,suit);return suit
 }finally{
   assembling=false;parts.length=0;parts.push(...live);restoreRig(saved)
 }
}
const bell=(t,a,b,c,d)=>bend(t,a,b)-bend(t,c,d);
function softMotion(p,g,key,what,t){
 const env=(a,b,c,d)=>bell(t,a,b,c,d)
 const glance=(x,y,f)=>{g[0]=mix(g[0],x,f);g[1]=mix(g[1],y,f)}
 const close=f=>{p.lids=p.lids.map(v=>mix(v,1,f))}
 const smile=f=>{p.smile=mix(p.smile,.62,f)}
 if(key==='search'){
   const study=env(.35,1.1,1.93,3.14)
   p.glint=env(1.2,1.72,1.8,2.35)
   glance(-.48,.15,study)
   p.roll+=.015*study
   close(wink(t,2.12,.105,.053,.17))
   return
 }
 const base=env(.04,.48,3.24,3.94)
 if(what==='look'){
   const away=env(1.74,2.16,2.49,2.95)
   glance(.08-.58*away,.01+.24*away,base)
   smile(.63*env(.75,1.48,2.9,3.7))
   p.roll+=.024*env(.55,1.45,2.3,3.15)
   close(wink(t,1.62,.1,.05,.2))
 }else if(what==='circle'){
   const u=t*2.6
   glance(.52*sin(u),-.34*cos(u),env(.02,.4,2.13,2.64))
   p.roll+=.012*sin(u-.5)*base
   close(wink(t,2.47,.12,.12,.23))
   smile(env(2.36,2.93,3.25,3.95))
 }else if(what==='tuft'){
   const a=max(0,t-.48)
   p.comb=1.7*sin(a*8)*exp(-1.3*a)*bend(a,0,.28)
   glance(-.2,-.44,env(.35,.81,1.4,1.99))
   close(wink(t,1.74,.12,.08,.17))
   smile(env(1.72,2.3,2.9,3.7))
 }else if(what==='shy'){
   const shy=env(.18,.8,1.2,2.17)
   p.roll-=.021*shy
   glance(.46,.31,shy)
   close(wink(t,.52,.27,.33,.46))
   smile(env(.24,.82,2.6,3.62))
   glance(-.33,-.05,env(1.58,2.14,2.55,3.08))
 }else if(what==='doze'){
   const sleepy=env(.17,1.14,2.22,3.54)
   close(sleepy)
   p.pitch-=.013*sleepy
   p.chinY+=5*sleepy
   p.roll-=.016*sleepy
   smile(.38*base)
   glance(.08,.25,base)
 }
}

function expressions(p,g,key,o){
 const {age,motion,elapsed,hello,done,light,variant}=o;
 const nod=(amp)=>{p.chinY+=amp*24;p.pitch-=amp*.061};
 const blink=(v)=>{p.lids=p.lids.map(x=>max(x,v))};
 if(key==='rest'){
   if(motion)softMotion(p,g,key,motion,elapsed);
   const ok=bell(light,0,.31,.78,1.34);
   p.smile=max(p.smile,ok);
   nod(bell(light,.08,.31,.35,.66));
   blink(wink(light,.24,.08,.1,.19))
 }else if(key==='search'){
   softMotion(p,g,key,'glint',age%21);
   p.magY+=64*bell(done,0,.29,.36,.5)
 }else if(key==='work'||key==='think'){
   const phrase=age%6.7,beat=bell(phrase,.6,1.13,1.91,2.48);
   const side=variant===1?1:-1;
   if(variant){
     p.roll+=side*beat*.034;
     p.chinY-=beat*(variant===1?14:7);
     g[0]=mix(g[0],side*.68,.55*beat);
     g[1]=mix(g[1],key==='think'?-.65:-.32,beat*.7)
   }
 }
 if(key==='work'||key==='rest'||key==='think'||key==='search'){
   const yes=bell(hello,.01,.18,.22,.48);
   const verify=bell(done,0,.11,.19,.36);
   nod(yes+verify*.75);
   p.stow=bell(done,.17,.34,.36,.5)*24;
   g[1]=mix(g[1],-.34,verify);
   if(key==='rest')p.smile=max(p.smile,yes*.6);
   if(p.kind===1)braceCheek(p)
 }
}
function prepare(frame,blink,gaze,settings){
 const {model,pose,hair}=frame,suit=wardrobe.get(model)||costume(model);
 const saved=rigState(),p={...pose,physical:settings.physical??physics};
 const g=gaze.slice(),x=settings.x,y=settings.y||0,w=settings.w??1;
 if(x!=null&&w>1e-4){
   g[0]=mix(g[0],settings.eyeX??x,.84*w);g[1]=mix(g[1],settings.eyeY??y,.8*w);p.yaw+=x*.055*w;p.pitch-=y*.037*w;
   if(p.kind===1)braceCheek(p)
 }
 const cb=settings.compactBreath||0;
 if(cb>1e-4){
   p.inhale=(p.inhale||0)+11*cb;
   p.sternum=(p.sternum||0)+7*cb;
   p.pitch=(p.pitch||0)+.022*cb;
   p.chinY=(p.chinY||0)-5*cb;
   if(p.kind===1)braceCheek(p)
 }
 if(settings.swarmScan&&!(x!=null&&w>.15)){
   const sw=settings.swarmScan;
   g[0]=max(-.85,min(.85,g[0]+sw));
   p.yaw=(p.yaw||0)+sw*.048;
   if(p.kind===1)braceCheek(p)
 }
 if(settings.pressureScale>1){
   p.inhale=(p.inhale||0)*settings.pressureScale;
   p.sternum=(p.sternum||0)*settings.pressureScale;
 }
 if(settings.pressureLean){
   p.pitch=(p.pitch||0)-.018*settings.pressureLean;
   p.chinY=(p.chinY||0)+4.5*settings.pressureLean;
   if(p.kind===1)braceCheek(p)
 }
 if(settings.pressureDrop)p.pressure=settings.pressureDrop;
 if(settings.cheer>1e-4){
   p.smile=min(1,(p.smile||0)+.22*settings.cheer);
   p.inhale=(p.inhale||0)+3.5*sin(p.t*3.2)*settings.cheer;
   p.roll=(p.roll||0)+.018*sin(p.t*2.4)*settings.cheer;
 }
 if(settings.focus>1e-4){
   p.pitch=(p.pitch||0)-.016*settings.focus;
   p.lids=p.lids.map(v=>min(1,v+.055*settings.focus));
   if(p.kind===1)braceCheek(p)
 }
 if(settings.catchupBounce>1e-4){
   const b=settings.catchupBounce;
   p.smile=min(1,(p.smile||0)+.82*b);
   p.inhale=(p.inhale||0)+18*b;
   p.chinY=(p.chinY||0)-16*b;
   p.pitch=(p.pitch||0)+.04*b;
   p.roll=(p.roll||0)+.05*sin(b*PI)*b;
 }
 if(settings.catchupSigh>1e-4){
   const s=settings.catchupSigh;
   p.inhale=(p.inhale||0)-10*s;
   p.chinY=(p.chinY||0)+12*s;
   p.pitch=(p.pitch||0)-.038*s;
   p.roll=(p.roll||0)-.045*s;
   p.lids=p.lids.map(v=>min(1,v+.26*s));
 }
 let d=p.physical?hair:hair.map(()=>[0,0,0]);
 if(settings.handoff&&(suit.key==='work'||suit.key==='search')){
   p.stow=40*settings.handoff;
   if(suit.key==='search')p.magY+=75*settings.handoff
 }
 if(settings.play){
   expressions(p,g,suit.key,settings.play);
   const lag=settings.play.drift;
   if(lag)d=d.map((row,i)=>row.map((v,k)=>v+lag*(i===7?1.5:i<2?.36:.82)*(k+1)/3))
 }
 collecting=true;restoreRig(suit.state);
 try{
   const extraBlink=max(blink,settings.blink||0,settings.compactBlink||0);
   let skipFace=false;
   if(settings.live&&suit.key==='rest'){
     const fk=[round(p.lids[0]*250),round(p.lids[1]*250),round(extraBlink*250),round(g[0]*160),round(g[1]*160),
       round((p.smile||0)*200),round((p.wake||0)*200),round((p.sink||0)*200),round((p.weight||0)*50),
       round((p.glance||0)*200),round((p.yaw||0)*250),round((p.pressure||0)*100),round((p.nuzzle||0)*100),
       p.lids[0]>.98&&p.lids[1]>.98?0:round(p.t*12)].join(',');
     if(suit.faceKey===fk)skipFace=true;
     else suit.faceKey=fk;
   }else suit.faceKey=null;
   if(!skipFace)suit.rig.paint(p,extraBlink,...g);
   for(const part of suit.parts){
     if(!part.fixed)suit.rig.deform(part,p,d);
     if((part===facePart&&!skipFace)||part.dynamic){
       gl.bindTexture(gl.TEXTURE_2D,part.tex);
       gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,part.im);
       gl.generateMipmap(gl.TEXTURE_2D)
     }
   }
 }finally{collecting=false;restoreRig(saved)}
 return {...suit,p,k:p.kind||0}
}
function uploadPart(part){
 if(part.hidden)return;
 gl.bindVertexArray(part.va);gl.bindBuffer(gl.ARRAY_BUFFER,part.buf);
 if(!part.fixed){
   part.fixed=part.name==='terminal'
   gl.bufferData(gl.ARRAY_BUFFER,part.v,part.fixed?gl.STATIC_DRAW:gl.DYNAMIC_DRAW)
 }
 gl.bindTexture(gl.TEXTURE_2D,part.tex);gl.drawElements(gl.TRIANGLES,part.len,gl.UNSIGNED_SHORT,0)
}
function stageStart(){
 gl.activeTexture(gl.TEXTURE0);gl.useProgram(program);
 if(uTintLoc){gl.uniform3fv(uTintLoc,tintU);gl.uniform3fv(uRimLoc,rimU);gl.uniform2fv(uRimDirLoc,rimDirU)}
 gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,view.width,view.height);gl.clear(gl.COLOR_BUFFER_BIT)
}
// Daily art reuses the main shader, lighting and composer baseline. Each
// 1280x1536 lossless plate has 1152 artwork rows and 384 opaque lookup
// rows. A 30 Hz sample is 1024 RGB texels: mask/lids/variant, projected
// material points (12 bits/axis, half a model unit), then a format tag.
// Only the active plate needs GPU storage. No texture upload on breathing.
let restRig
function makeRestRig(){
 const shapes=[
  [[0,0,627,627,24,24],[640,0,290,245,20,17]],
  [[640,260,365,151,8,4],[640,0,627,250,24,10],[0,0,627,502,26,23]],
  [[640,188,627,154,9,3],[0,0,627,627,25,25],[640,0,586,176,18,6],[640,360,105,65,10,6],[760,360,105,65,10,6]]
 ]
 const vao=gl.createVertexArray(),buf=gl.createBuffer(),index=gl.createBuffer(),tex=gl.createTexture()
 const v=new Float32Array(1024*6),tri=new Uint16Array(1024*6)
 const tmp=surf(1280,384),ctx=tmp.getContext('2d',{willReadFrequently:true})
 let active,track,lastLid,lastLip
 gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buf)
 for(let i=0;i<3;i++){
   gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,[3,2,1][i],gl.FLOAT,false,24,[0,12,20][i])
 }
 gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index)
 gl.bindTexture(gl.TEXTURE_2D,tex)
 for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE)
 for(const p of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,p,gl.LINEAR)
 function patch(im,x,y,w,h,u,z){
   ctx.clearRect(0,0,w,h);ctx.drawImage(im,x,y,w,h,0,0,w,h)
   gl.texSubImage2D(gl.TEXTURE_2D,0,u,z,w,h,gl.RGBA,gl.UNSIGNED_BYTE,tmp)
 }
 function paint(im,k,t,age,waking){
   gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bindTexture(gl.TEXTURE_2D,tex)
   if(active!==im){
     ctx.drawImage(im,0,-1152)
     track=ctx.getImageData(0,0,1280,384).data
     gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im)
     lastLid=lastLip=-1;active=im
   }
   const sample=sec=>min(restSeconds[k]*30-1,floor((sec%restSeconds[k])*30+1e-6))*4096
   const start=sample(t),wake=waking>0&&waking<.42?sample(9.14+waking):0
   const atlasFrame=wake||start
   const mask=track[start],lid=track[atlasFrame+1],extra=track[start+2],lip=extra>>2
   const valid=k===0?mask===3:k===1?mask===7:[2,7,10,18,26,27].includes(mask)
   if(!valid||lid>11||track[start+4092]!==75||track[start+4093]!==68||track[start+4094]!==k+1||
      (k===0?lip>24:k===2?extra!==0&&extra!==27:extra!==0))throw Error('BAD_POSE')
   if(lid!==lastLid){
     if(k===2)patch(im,lid%3*380,635+floor(lid/3)*129,370,124,127,390)
     else if(k===1)patch(im,lid%4*308,632+floor(lid/4)*141,300,135,130,321)
     else patch(im,lid%4*309,632+floor(lid/4)*118,301,112,155,279)
     lastLid=lid;lastLip=-1
   }
   if(!k&&lip!==lastLip){
     patch(im,lip<8?640+lip*69:(lip-8)*69,lip<8?509:1000,64,91,277,365)
     lastLip=lip
   }
   const tap=age>=0&&age<1.2?sin(age*16)*exp(-3*age)*bend(age,0,.06):0
   let cursor=start+4,n=0,length=0
   for(const [i,[x,y,w,h,m,r]] of shapes[k].entries()){
     const visible=mask&(1<<i),arm=!k&&i===1,cell=extra%4
     for(let j=0;j<=r;j++)for(let a=0;a<=m;a++,cursor+=4){
       if(!visible)continue
       const packed=track[cursor+2]
       let X=(track[cursor]+(packed>>4)*256)*.5-1024
       let Y=(track[cursor+1]+(packed%16)*256)*.5-1152
       if(wake){
         const at=wake+cursor-start,joint=track[at+2],a=bend(waking,0,.42)
         X=mix(X,(track[at]+(joint>>4)*256)*.5-1024,a)
         Y=mix(Y,(track[at+1]+(joint%16)*256)*.5-1152,a)
       }
       if(i===1&&k===2){X+=tap*41*(1-bend(j/r,.06,.34));Y+=tap*8}
       if(i===2&&k===1){X+=tap*8*(1-j/r);Y+=tap*12*(1-j/r)}
       v.set([611+X*655/520,1176.2+Y*655/520,0,
         (x+(arm?cell%2*300:0)+w*a/m)/1280,(y+(arm?floor(cell/2)*252:0)+h*j/r)/1536,1],6*n)
       if(j<r&&a<m){
         tri.set([n,n+1,n+m+2,n,n+m+2,n+m+1],length);length+=6
       }
       n++
     }
   }
   gl.bufferData(gl.ARRAY_BUFFER,v,gl.DYNAMIC_DRAW)
   gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,tri,gl.DYNAMIC_DRAW)
   // Only the grip may pass in front of the rim. The face and sleeves
   // stay behind it, even if a hand and the face are visible together.
   const draw=(offset,end,depth)=>{
     const y=round(view.height*(.08-depth/1040))
     gl.scissor(0,y,view.width,view.height-y)
     gl.drawElements(gl.TRIANGLES,end-offset,gl.UNSIGNED_SHORT,offset*2)
   }
   gl.enable(gl.SCISSOR_TEST)
   const palms=k===2?((mask&8?1:0)+(mask&16?1:0))*360:0
   draw(0,length-palms,k===0?8:0)
   if(palms)draw(length-palms,length,extra)
 }
 return {paint,dispose(){
   gl.deleteTexture(tex);gl.deleteBuffer(buf);gl.deleteBuffer(index);gl.deleteVertexArray(vao);tmp.width=0
 }}
}
function flatShow(frame,settings){
 stageStart();
 if(frame.rest!=null){
   const k=frame.rest,st=plateState[restKeys[k]]
   if(st?.ready){
     try{
       restRig??=makeRestRig()
       restRig.paint(st.img,k,frame.time,frame.touch,frame.waking)
       return frame.pose
     }catch{
       st.ready=false;restRig?.dispose();restRig=null
     }finally{gl.disable(gl.SCISSOR_TEST);gl.bindVertexArray(null);gl.useProgram(program)}
     stageStart()
   }
   frame=frame.fallback()
 }
 if(frame.study!=null){
   const st=plateState[studyIds[frame.study]];
   if(!studyFailed&&st?.ready){
     try{
       studyRig??=createStudyRig(gl,surf);
       studyRig.paint(frame.study,st.img,frame.time,tintU,settings.compactBlink);
       return frame.pose
     }catch{
       // Optional art must never take down the base companion.
       studyFailed=true;studyRig?.dispose();studyRig=null;stageStart()
     }finally{gl.bindVertexArray(null);gl.useProgram(program)}
   }
   frame=frame.fallback()
 }
 const s=prepare(frame,0,frame.pose.gaze,settings);
 // Keep the prop inside the composer edge during handoff.
 const clip=s.p.stow;
 if(clip){
   const bottom=Math.round(view.height*.083);
   gl.enable(gl.SCISSOR_TEST);gl.scissor(0,bottom,view.width,view.height-bottom)
 }
 try{for(const part of s.parts)uploadPart(part)}
 finally{if(clip)gl.disable(gl.SCISSOR_TEST)}
 return s.p
}

;
// S04-R1. Render exactly one moving rig or the cover. Preserve the phase
// of keyboards and held prompts, including a fresh redirect mid-blend.
const gateIn=5,gateOut=7,swapAt=6,openAt=14,endAt=21;
const stampNames={glow:'灵感点亮',orbit:'回旋星轨',comet:'蓝色流光',resume:'双箭头回扫',paper:'琥珀便笺',ask:'提问气泡',win:'金星绽放',drop:'水滴落下',rest:'羽毛轻落'};
function styleFor(source,target){
 if(target==='think')return modes[source]===2?'orbit':'glow';
 if(restNames.includes(target))return 'rest';
 if(target==='search'||studyClips.includes(target))return 'comet';
 if(modes[target]===2)return modes[source]===3?'resume':'comet';
 return {approval:'paper',question:'ask',success:'win',cheer_max:'win',failure:'drop',daily:'rest',demo:'rest'}[target]||'glow'
}
function starGate(age){return age<gateIn?bend(age,.3,gateIn):1-bend(age,gateOut,openAt)}
function sameBody(a,b){return modes[a]===modes[b]&&(modes[b]===2||modes[b]===3)}
function inPose(A,B,t){
 if(t<=0)return A;
 if(t>=1)return B;
 const a=A.pose,b=B.pose,h=S(t),p={...b};
 for(const name of Object.keys(b)){
   if(typeof a[name]==='number'&&typeof b[name]==='number')p[name]=mix(a[name],b[name],h);
   if(['gaze','lids','fingers'].includes(name))p[name]=a[name].map((x,j)=>mix(x,b[name][j],h))
 }
 p.bones={...b.bones};
 for(const key in b.bones)if(Array.isArray(a.bones[key]))p.bones[key]=a.bones[key].map((x,j)=>mix(x,b.bones[key][j],h));
 if(p.kind===3){
   p.ask=h<.5?a.ask:b.ask;
   p.promptScale=h<.5?(a.promptScale??1)*(1-bend(t,0,.49)):bend(t,.51,1)
 }
 return {model:B.model,pose:p,hair:interpolate(A.hair,B.hair,h)}
}
function createShow(seed=743,stream=false){
 let takeNumber=0;
 const make=(id,meta)=>{
   const rest=restNames.indexOf(id)
   if(rest>=0){
     let fallback
     return {id,clip:{once:rest!==1,duration:restSeconds[rest]},frame(local){
       let t=local,waking=0
       if(rest===1&&stream){
         // Play the dream once. Only the last half breath moves back
         // and forth until input; ease into the wake track from that pose.
         const end=9.12
         if(local>=end)t=7.32+abs((local-end)%3.6-1.8)
         waking=max(0,local-(this.rise??Infinity))
         if(waking>=.42)t=min(11.96,9.14+waking)
       }
       return {rest,time:t,waking,touch:local-(this.touch??-10),pose:{kind:14+rest,t},
         fallback:()=> (fallback??=createPlayer('daily',seed,true)).frame(local)}
     }}
   }
   const study=studyClips.indexOf(id);
   if(study<0)return createPlayer(id,stream?seed+97*takeNumber++:seed,true,meta);
   let fallback;
   return {id,clip:{},frame(time){
     return {study,time,pose:{kind:10+study,t:time},
       fallback:()=> (fallback??=createPlayer(studyFallback[study],seed,true)).frame(time)}
   }}
 };
 const idle={at:0,b:make('daily'),origin:0},list=[];
 const active=t=>lastBefore(list,t)||idle;
 function inspect(t){
   const n=active(t),age=(t-n.at)*60;
   const masked=n.effect&&age<endAt;
   const closed=!!masked&&age>=gateIn-1e-7&&age<=gateOut+1e-7;
   const before=masked&&age<swapAt,actor=before?n.source.b:n.b;
   const local=max(0,t-(before?n.source.origin:n.origin));
   return {actor,id:actor.id,local,age,closed,at:n.at,
     ...(masked?{effect:n.effect,a:n.source.b,b:n.b}:{}),joining:!!n.prior&&t<n.at+n.blend}
 }
 function take(n,t){
   const b=n.b.frame(max(0,t-n.origin));
   if(!n.prior||t>=n.at+n.blend)return b;
   return inPose(take(n.prior,t),b,(t-n.at)/n.blend)
 }
 function cue(id,at,reason='manual',meta=null){
   if((!clips.has(id)&&!studyClips.includes(id)&&!restNames.includes(id))||!Number.isFinite(at)||at<0)throw Error('Invalid offline cue');
   while(list.length&&list.at(-1).at>at)list.pop();
   const old=list.at(-1)||idle;
   if(old.effect&&at<=old.at+gateOut/60){
     // Keep the already visible particles. The last accepted event owns the reveal.
     if(id!==old.b.id)old.b=make(id,meta);
     schedule(old);return
   }
   if(old.b.id===id&&reason!=='replay'){schedule(old);return}
   const b=make(id,meta);
   if(sameBody(old.b.id,id)){
     list.push({at,b,origin:old.origin,prior:old,blend:modes[id]===3?.225:.18,
       trail:old.effect?old:old.trail});
     return
   }
   const trail=old.effect?old:old.trail;
   if(trail)at=max(at,trail.at+openAt/60);
   const node={at,b,source:old,effect:styleFor(old.b.id,id),origin:at+gateOut/60};
   if(trail&&at<trail.at+endAt/60)node.afterglow=trail;
   list.push(node);schedule(node)
 }
 function schedule(n){
   if(n.b.clip.once)cue('daily',n.origin+n.b.clip.duration+.055,'settle')
 }
 let shown=-Infinity;
 function draw(t,o={}){
   let n=active(t),fx=n.effect?n:n.trail,age=fx?(t-fx.at)*60:Infinity;
   let closed=age>=gateIn-1e-7&&age<=gateOut+1e-7;
   // Preserve a fully covered refresh under sparse sampling, except on explicit seek.
   if(o.live&&Number.isFinite(shown)&&fx&&shown<fx.at+gateIn/60&&age>gateOut){
     closed=true;age=swapAt
   }
   mark(t);
   let p;
   if(closed){stageStart();p={kind:-1}}
   else{
     // Dip the outgoing prop and raise its successor behind the existing wipe.
     const handoff=o.live&&age>=0&&age<openAt?starGate(age):0;
     p=flatShow(take(fx&&age<gateIn?fx.source:n,t),handoff?{...o,handoff}:o)
   }
   // A new cue may arrive after the face is visible but while the last
   // sparks are still flying. Let them finish behind the new foreground.
   if(fx?.afterglow&&!closed&&age<gateIn){
     const oldAge=(t-fx.afterglow.at)*60;
     if(oldAge<endAt)drawStars(oldAge,fx.afterglow.effect,false)
   }
   if(age>=0&&age<endAt){
     drawStars(age,fx.effect,closed);
     return {...p,veil:closed,age,theme:fx.effect}
   }
   return p
 }
 function mark(t){
   shown=t;
   if(!stream)return;
   const n=active(t),i=list.indexOf(n);
   if(i>=0&&(t-n.at)*60>=endAt){
     list.splice(0,i);n.prior=n.trail=n.afterglow=n.source=null;
   }
 }
 function reset(at=0){
   takeNumber=0;list.length=0;idle.at=at;idle.origin=at;idle.b=make('daily');shown=-Infinity
 }
 return {cue,inspect,draw,mark,reset,events:()=>list.map(n=>({at:n.at,to:n.b.id,effect:n.effect||null}))}
}
function perform(name){
 let show,feed,state,t0;
 function init(){show=createShow();feed=Offline.playList(name,show.cue);t0=-1}
 init();
 return {draw(t,o){if(t<t0)init();const seek=t0<0||abs(t-t0)>.45;t0=t;state=feed(t);return show.draw(t,seek?{...o,live:false}:o)},get state(){return state},get show(){return show}}
}


;
let starGL;
function setupStar(){
 const prog=gl.createProgram();
 for(const [type,src] of [[gl.VERTEX_SHADER,`#version 300 es
 out vec2 st;
 void main(){st=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(2.*st-1.,0.,1.);}`],
 [gl.FRAGMENT_SHADER,`#version 300 es
 precision highp float;
 in vec2 st;out vec4 outC;
 uniform sampler2D art;
 uniform float gate;uniform int mode;
 void main(){
 vec2 p=vec2(st.x,1.-st.y);
 if(mode==0){outC=texture(art,p);return;}
 vec2 v=p-vec2(.5,.52);
 float theta=atan(v.y,v.x);
 float d=length(v);
 if(mode==1)d*=.99-.16*cos(5.*theta+1.57+gate);
 if(mode==3)d*=1.-.057*cos(11.*theta+gate*2.);
 float hidden;
 if(mode==2||mode==4){
   float x=(mode==2?1.:-1.)*(v.x-.20*v.y);
   float dLine=max(abs(x+.21*gate),.78*abs(v.y));
   float edge=.69*pow(max(0.,1.-gate),.80)-.03;
   hidden=smoothstep(edge-.025,edge+.025,dLine);
 }else{
   float edge=.94*pow(max(0.,1.-gate),.78)-.018;
   hidden=smoothstep(edge-.024,edge+.024,d);
 }
 outC=vec4(0.,0.,0.,hidden);
 }`]]){
   const sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);
   if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
   gl.attachShader(prog,sh)
 }
 gl.linkProgram(prog);if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog));
 const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
 for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
 const paper=surf(1080);
 starGL={prog,tex,paper,q:paper.getContext('2d',{willReadFrequently:true}),vao:gl.createVertexArray(),gate:gl.getUniformLocation(prog,'gate'),mode:gl.getUniformLocation(prog,'mode')}
}
function drawStars(age,k,covered){
 if(age<=0||age>=endAt)return;
 if(!starGL)setupStar();
 const {prog,tex,paper,q,vao,gate,mode}=starGL;
 const side=view.width<=360?540:1080;
 if(paper.width!==side){paper.width=paper.height=side;q.scale(side/1080,side/1080)}
 starArt(q,age,k,compactPrompt);
 gl.useProgram(prog);gl.bindVertexArray(vao);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex);
 if(starGL.side!==side){
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,paper);starGL.side=side
 }else gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,paper);
 gl.generateMipmap(gl.TEXTURE_2D);
 gl.uniform1f(gate,starGate(age));
 if(!covered&&age<openAt){
   gl.uniform1i(mode,k==='comet'?(age<gateIn?2:4):k==='resume'?(age<gateIn?4:2):k==='win'?1:3);
   gl.blendFunc(gl.ZERO,gl.ONE_MINUS_SRC_ALPHA);
   gl.drawArrays(gl.TRIANGLES,0,3)
 }
 gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.uniform1i(mode,0);
 gl.drawArrays(gl.TRIANGLES,0,3);gl.useProgram(program)
}
let accentGL;
function bakeAccentAtlas(compact){
 const atlas=surf(512,256),q=atlas.getContext('2d',{willReadFrequently:true});
 q.lineCap=q.lineJoin='round';
 const sw=compact?1.26:1;
 const cell=(col,row,fn)=>{
   q.save();q.translate(col*128+64,row*128+64);q.scale(.56,.56);fn();q.restore()
 };
 const drawStar=(c0,c1)=>{
   const p=new Path2D('M0 -100 C12 -34 25 -12 80 0 C25 12 12 34 0 100 C-12 34 -25 12 -80 0 C-25 -12 -12 -34 0 -100Z');
   q.strokeStyle='#ffffffdd';q.lineWidth=14*sw;q.stroke(p);
   q.strokeStyle='#2d305e';q.lineWidth=7*sw;q.stroke(p);
   const g=q.createLinearGradient(0,-80,0,80);g.addColorStop(0,c0);g.addColorStop(1,c1);
   q.fillStyle=g;q.fill(p)
 };
 cell(0,0,()=>drawStar('#f0ffff','#56d2ff'));
 cell(1,0,()=>drawStar('#fff9cb','#ff9e36'));
 cell(2,0,()=>drawStar('#fff4cf','#ff8c66'));
 cell(3,0,()=>{
   const d=new Path2D('M0 -102 C20 -58 68 -4 63 36 C57 104 -57 104 -63 36 C-68 -4 -20 -58 0 -102Z');
   q.strokeStyle='#ffffffcc';q.lineWidth=16*sw;q.stroke(d);
   q.strokeStyle='#2b3f74';q.lineWidth=9*sw;q.stroke(d);
   const g=q.createLinearGradient(0,-95,0,95);g.addColorStop(0,'#e8fbff');g.addColorStop(1,'#6884e6');
   q.fillStyle=g;q.fill(d)
 });
 // Cell 4: soft lavender Z for sleeping Zzz drift.
 cell(0,1,()=>{
   const z=new Path2D('M-60 -62 H60 L-56 62 H62');
   q.strokeStyle='#ffffffe0';q.lineWidth=42*sw;q.stroke(z);
   q.strokeStyle='#2d305e';q.lineWidth=30*sw;q.stroke(z);
   const g=q.createLinearGradient(0,-66,0,66);g.addColorStop(0,'#faf6ff');g.addColorStop(1,'#a7a9ff');
   q.strokeStyle=g;q.lineWidth=19*sw;q.stroke(z)
 });
 // Cell 5: crisp cyan-ice inward crescent arc for compaction release.
 cell(1,1,()=>{
   const arc=new Path2D('M-76 -18 Q0 -62 76 -18 Q0 -34 -76 -18Z');
   q.strokeStyle='#ffffffdd';q.lineWidth=12*sw;q.stroke(arc);
   q.strokeStyle='#244b8e';q.lineWidth=6*sw;q.stroke(arc);
   const g=q.createLinearGradient(-76,-40,76,-15);g.addColorStop(0,'#7ce2ff');g.addColorStop(.5,'#f4ffff');g.addColorStop(1,'#56b8ff');
   q.fillStyle=g;q.fill(arc)
 });
 // Cell 6: tiny warm rose-peach heart glint for consecutive nuzzle.
 cell(2,1,()=>{
   const h=new Path2D('M0 78 C-56 36 -86 -8 -74 -46 C-62 -82 -20 -82 0 -46 C20 -82 62 -82 74 -46 C86 -8 56 36 0 78Z');
   q.strokeStyle='#ffffffde';q.lineWidth=14*sw;q.stroke(h);
   q.strokeStyle='#4e274d';q.lineWidth=7*sw;q.stroke(h);
   const g=q.createLinearGradient(0,-74,0,76);g.addColorStop(0,'#fff0f5');g.addColorStop(1,'#ff87a6');
   q.fillStyle=g;q.fill(h)
 });
 return atlas
}
function setupAccent(){
 const prog=gl.createProgram();
 for(const [type,src] of [[gl.VERTEX_SHADER,`#version 300 es
 layout(location=0) in vec2 pos;
 layout(location=1) in vec2 uv;
 layout(location=2) in float alpha;
 out vec2 v;out float a;
 void main(){gl_Position=vec4(pos,0.,1.);v=uv;a=alpha;}`],
 [gl.FRAGMENT_SHADER,`#version 300 es
 precision highp float;
 in vec2 v;in float a;uniform sampler2D atlas;out vec4 outC;
 void main(){outC=texture(atlas,v)*a;}`]]){
   const sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);
   if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
   gl.attachShader(prog,sh)
 }
 gl.linkProgram(prog);if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog));
 const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
 for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
 const vao=gl.createVertexArray();gl.bindVertexArray(vao);
 const buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);
 const verts=new Float32Array(24*6*5);
 gl.bufferData(gl.ARRAY_BUFFER,verts.byteLength,gl.DYNAMIC_DRAW);
 gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,20,0);
 gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,2,gl.FLOAT,false,20,8);
 gl.enableVertexAttribArray(2);gl.vertexAttribPointer(2,1,gl.FLOAT,false,20,16);
 accentGL={prog,tex,vao,buf,verts,compact:null};
 uploadAccentAtlas(compactPrompt)
}
function uploadAccentAtlas(compact){
 const atlas=bakeAccentAtlas(compact);
 gl.bindTexture(gl.TEXTURE_2D,accentGL.tex);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,atlas);
 gl.generateMipmap(gl.TEXTURE_2D);
 atlas.width=0;
 accentGL.compact=compact
}
function drawAccent(ac){
 if(!ac)return;
 if(!accentGL)setupAccent();
 else if(accentGL.compact!==compactPrompt)uploadAccentAtlas(compactPrompt);
 const {prog,tex,vao,buf,verts}=accentGL;
 let count=0;
 const push=(cellId,x,y,r,ang=0,alpha=1)=>{
   if(r<2||alpha<=.02||count>=24)return;
   const col=cellId&3,row=cellId>>2;
   const u0=(col*128+2)/512,u1=((col+1)*128-2)/512;
   const v0=(row*128+2)/256,v1=((row+1)*128-2)/256;
   const hr=r*(62/56),ca=cos(ang),sa=sin(ang);
   const corners=[[-hr,-hr,u0,v0],[hr,-hr,u1,v0],[hr,hr,u1,v1],[-hr,hr,u0,v1]];
   const tx=i=>(x+corners[i][0]*ca-corners[i][1]*sa)/540;
   const ty=i=>-(16+y+corners[i][0]*sa+corners[i][1]*ca)/540;
   const idx=[0,1,2,0,2,3];
   let o=count*30;
   for(let j=0;j<6;j++){
     const c=idx[j];
     verts[o++]=tx(c);verts[o++]=ty(c);verts[o++]=corners[c][2];verts[o++]=corners[c][3];verts[o++]=alpha
   }
   count++
 };
 const t=ac.t||0;
 if(ac.finale){
   for(let j=0;j<7;j++){
     const u=ac.finale-.07*j,a=(j-3)*.44;
     const r=340+100*bend(u,0,.66);
     push(1,r*sin(a),87-r*cos(a),53*bell(u,0,.22,.57,1.1),u*2)
   }
 }
 if(ac.swarm>0){
   for(let j=0;j<ac.swarm;j++){
     const a=t*(j?1.45:1.1)+j*2.5;
     const pulse=.68+.32*sin(t*3.1+j*1.7);
     const rx=j?54:38,ry=j?22:18;
     push(j?1:0,-290+cos(a)*rx,-275+sin(a)*ry,(j?42:54)*pulse,a*.35,.88*pulse)
   }
 }
 if(ac.nudge>.02){
   const n=ac.nudge;
   push(1,-215,-145,68*n,n*.4,.95*n);
   push(1,-145,-215,38*n,-n*.5,.85*n)
 }
 if(ac.catchup){
   const {kind,p}=ac.catchup;
   const env=beat2(p,0,.2,.72,1);
   if(kind==='success'){
     push(1,210,-250-35*p,74*env,.2+p*.5,env);
     push(0,285,-170-25*p,46*env,-.3-p*.4,env*.9);
     push(2,140,-300-20*p,36*env,.5*p,env*.85)
   }else{
     push(3,235,-215+52*p,62*env,0,env*.92)
   }
 }
 if(ac.sleep>.02){
   for(let j=0;j<2;j++){
     const ph=((t*.24)+j*.5)%1;
     const env=beat2(ph,0,.2,.72,1)*ac.sleep;
     const x=188+ph*96+sin(ph*tau+j)*14;
     const y=-185-ph*165;
     const r=(32+24*ph)*(j?.86:1);
     push(4,x,y,r,-.12+.14*sin(ph*PI+j),.84*env)
   }
 }
 if(ac.compact!=null){
   const cp=ac.compact,env=beat2(cp,0,.18,.68,1);
   const rad=mix(305,158,S(cp));
   for(let j=0;j<3;j++){
     const a=-PI/2+j*(tau/3)+cp*.45;
     push(5,cos(a)*rad,sin(a)*rad-28,92*(.78+.22*(1-cp)),a+PI/2,.88*env)
   }
 }
 if(ac.nuzzle>.15){
   const nz=min(1,(ac.nuzzle-.15)/.85);
   push(6,225,-165-28*nz,42*nz,.15*sin(t*5),.88*nz);
   push(1,165,-235-18*nz,28*nz,-.3*nz,.78*nz)
 }
 if(!count)return;
 gl.useProgram(prog);gl.bindVertexArray(vao);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex);
 gl.bindBuffer(gl.ARRAY_BUFFER,buf);
 gl.bufferSubData(gl.ARRAY_BUFFER,0,verts.subarray(0,count*30));
 gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
 gl.drawArrays(gl.TRIANGLES,0,count*6);
 gl.useProgram(program)
}


;
// S04-R1 · hand-drawn shapes on a transparent 1080² effects plate.
// A few asymmetrical accents trail the gesture. No full-frame flash or logo.
function starArt(q,t,k,compact=false){
 q.clearRect(0,0,1080,1080);if(t<=0||t>=endAt)return;
 q.save();q.translate(540,556);q.lineCap=q.lineJoin='round';
 const sw=compact?1.32:1,dr=compact?1.24:1;
 const gold=['#fffbc9','#ffcf51','#ff8325'],ice=['#f4ffff','#62e4ff','#4283fa'],violet=['#fff8ff','#bfb1ff','#7b6de9'],peach=['#fff4cf','#ffae73','#fc7166'];
 const ink='#23244d',white='#fffefa';
 const enter=bend(t,1.15,5.25),out=bend(t,6.75,11.85),z=enter*(1-out);
 const sail=bend(t,7,12.25);
 const drift=1-(1-bend(t,2,17))**1.5,twist=(t-6)*.055;
 const trans=(x,y,angle,scale,fn)=>{
  if(scale<=.002)return;
  q.save();q.translate(x,y);q.rotate(angle);q.scale(scale,scale);fn();q.restore()
 };
 const grad=(r,pal)=>{const g=q.createLinearGradient(-.35*r,-r,.32*r,r);pal.forEach((col,j)=>g.addColorStop(j/(pal.length-1),col));return g};
 function line(path,color,w){q.strokeStyle=color;q.lineWidth=w*sw;q.stroke(typeof path==='string'?new Path2D(path):path)}
 function fill(path,color,border=0,edge=ink){
  if(typeof path==='string')path=new Path2D(path);
  if(border){line(path,compact?'#fffffff0':'#ffffffdd',border+(compact?6.5:5));line(path,edge,border)}
  q.fillStyle=color;q.fill(path)
 }
 function dot(x,y,r,c){if(r<=0)return;const p=new Path2D();p.arc(x,y,r,0,tau);fill(p,c)}
 function halo(x,y,r,c){
  if(r<1)return;
  const g=q.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,c+'bb');g.addColorStop(.52,c+'5c');g.addColorStop(1,c+'00');dot(x,y,r,g)
 }
 function glint(x,y,r,pal,a=0){
  if(r<2)return;
  trans(x,y,a,r/100,()=>{
   const p='M0 -100 C10 -36 23 -12 79 0 C23 12 10 36 0 100 C-10 36 -23 12 -79 0 C-23 -12 -10 -36 0 -100Z';
   fill(p,grad(78,pal),r>45?10:6,'#494776');
   fill('M0 -59 Q4 -5 37 0 Q4 5 0 59 Q-4 5 -37 0 Q-4 -5 0 -59Z',white)
  })
 }
 function five(x,y,r,a,pal){
  trans(x,y,a,r/100,()=>{
   const p='M-10 -86 Q0 -106 10 -86 L32 -45 L81 -37 Q104 -34 87 -16 L53 17 L61 67 Q65 87 45 77 L0 54 L-45 77 Q-65 87 -61 67 L-53 17 L-87 -16 Q-104 -34 -81 -37 L-32 -45Z';
   fill(p,grad(87,pal),10);line('M-69 -23 L-24 -31 L-4 -69','#ffffeb',8);
   fill('M-49 59 L0 33 L47 59 L43 68 L0 48 L-42 70Z','#ff932533')
  })
 }
 function comet(x,y,len,w,angle,pal){
  trans(x,y,angle,1,()=>{
   const g=q.createLinearGradient(-len,0,0,0);g.addColorStop(0,pal[2]+'00');g.addColorStop(.46,pal[2]);g.addColorStop(.84,pal[1]);g.addColorStop(1,white);
   const path=new Path2D();path.moveTo(-len,0);path.lineTo(-w,-w*.53);path.quadraticCurveTo(w,0,-w,w*.53);path.closePath();fill(path,g);
   line('M-'+len*.48+' 0 L0 0','#ffffffc0',max(1,w*.14))
  })
 }
 const ray=(x,y,a,r,len,w,col)=>{
   if(w<=0)return;
   line('M'+[x+r*cos(a),y+r*sin(a)]+' L'+[x+(r+len)*cos(a),y+(r+len)*sin(a)],col,w)
 };
 const orbit=(x,y,a,b,r,start,end,color,w)=>{
   if(w<=0)return;const p=new Path2D();p.ellipse(x,y,a,b,r,start,end);line(p,color,w)
 };
 // Stagger the sizes and avoid forming a rigid ring around the face.
 const dust=(n,pal,offset,shape=0)=>{
   for(let j=0;j<n;j++){
     const a=j*2.399+offset+.045*t;
     const f=beat2(t,.6+j%4*.81,4.8+j%3,7.5+(j%4),min(20,13.3+j%7));
     const d=(93+40*sin(j*7.23))*enter+(274+83*sin(j*1.55))*drift;
     const x=d*cos(a),y=d*sin(a)*.92-28*drift,p=pal[j%pal.length],r=(27+18*(j%3))*f*dr;
     if(shape===1&&j%3===0)five(x,y,r,twist+j,p);
     else if(j%3!==1)glint(x,y,r,p,.14*sin(j+t*.14));
     else {dot(x,y,r*.4,p[2]);dot(x-r*.1,y-r*.1,r*.18,white)}
   }
 };
 if(k==='glow'){
   // Inspiration: rising tungsten glow and a tiny filament, no text.
   halo(0,0,300*z,'#ffd775');dust(7,[gold,ice],.62);
   trans(-283*sail,38-55*drift-254*sail,-.16+twist*.4,z,()=>{
     for(let i=0;i<7;i++)ray(0,-32,PI+.52*i,158,44+14*(i%2),16,'#fba73e');
     fill('M-54 91 C-59 42 -123 34 -123 -48 C-123 -209 123 -209 123 -48 C123 34 59 42 54 91Z',grad(153,gold),14);
     line('M-90 -61 Q-84 -111 -40 -126',white,18);
     line('M-24 82 Q-25 35 -49 2 C-76 -39 -20 -37 0 -6 C20 -37 76 -39 49 2 Q25 35 24 82','#9e5626',10);
     fill('M-55 81 H55 L47 137 Q0 181 -47 137Z',grad(135,ice),13);
     line('M-46 110 L48 100',ink,9);line('M-37 134 L44 126',ink,8)
   })
 }else if(k==='orbit'){
   // Back to thinking: two anticlockwise satellites track a tilted ellipse.
   const a=2.52-t*.31,r=-.34;
   halo(0,0,237*z,'#a698ff');
   for(let j=0;j<2;j++){
     const v=a+PI*j,d=242+101*out,h=90+30*out;
     orbit(0,0,d,h,r,v,v+2.12,j?'#f4bd55':'#9085ef',12*z);
     orbit(0,0,d+19,h+12,r,v+.1,v+1.5,'#86d9ff',4*z);
     const [x,y]=vec(d*cos(v),h*sin(v),r);glint(x,y,(j?53:85)*z,j?gold:ice,.15)
   }
   glint(0,0,157*z,violet,twist-.15);dust(6,[violet,gold],1.2)
 }else if(k==='comet'||k==='resume'){
   // Keyboard entry and return use opposite directions.
   const back=k==='resume';q.save();if(back)q.scale(-1,1);q.rotate(-.205);
   const x= -395*(1-enter)+390*out+28*(t-6),u=beat2(t,.5,5.3,7.3,14.5);
   for(let i=-2;i<=2;i++){
     const tip=x+105-abs(i)*83+i*18;
     comet(tip,i*61,(463-abs(i)*62)*u,([12,26,55,24,11][i+2])*u,0,i===-1&&back?gold:i%2?violet:ice);
     if(i%2===0)glint(tip,i*61,(i?32:52)*u,ice,.23)
   }
   if(back){
     for(const dx of [-14,96])trans(x+dx,0,0,z,()=>{
       const p='M-54 -79 L19 0 L-54 79';line(p,'#f8ffff',44);line(p,'#234898',33);line(p,'#56c8ff',21)
     })
   }else{
     glint(x+76,0,178*z,ice,.19);glint(x+202,-86,45*z,gold,-.1)
   }
   q.restore();dust(5,back?[ice,gold]:[ice,violet],.63)
 }else if(k==='paper'){
   // A waiting slip has no check mark and cannot imply approval.
   halo(0,0,249*z,'#ffbc64');dust(5,[gold,ice],.36);
   trans(268*sail,57-91*drift-225*sail,-.22+twist,z,()=>{
    const slip=new Path2D();slip.roundRect(-112,-130,224,273,33);
    trans(-36,6,-.17,1,()=>fill(slip,grad(144,peach),11));
    fill(slip,grad(174,['#fffdfa','#fff6cf','#ffd485']),13);
    const tab=new Path2D();tab.roundRect(-54,-148,108,46,18);
    fill(tab,grad(140,gold),10);
    line('M-66 -43 H57 M-66 -6 H18',compact?'#5e3418':'#895533',compact?16:13);
    for(let j=0;j<3;j++)dot(-44+44*j,66-14*sin(t*.73-j*1.6),compact?15.5:13,compact?'#cf5d0e':'#e67b29');
    glint(114,-112,59,gold,.1)
   })
 }else if(k==='ask'){
   halo(0,0,249*z,'#83ceff');dust(6,[ice,violet],-.7);
   trans(275*sail,37-54*drift-249*sail,.13-.15*sin(t*.5),z,()=>{
     fill('M-68 97 C-216 40 -151 -155 0 -151 C190 -146 197 82 53 107 Q4 118 -9 111 L-85 163 Q-72 130 -68 97Z',grad(150,['#ffffff','#dbf9ff','#7cceff']),14);
     const p='M-47 -63 C-40 -124 62 -122 46 -56 C37 -22 -3 -27 -3 7';
     line(p,ink,34);line(p,'#ff9b39',21);dot(-3,53,20,ink);dot(-3,53,12,'#ffad43');
     for(let i=0;i<3;i++)ray(53,-69,-1+i*.55,130,45,13,'#ffaf36')
   })
 }else if(k==='win'){
   halo(0,0,308*z,'#ffdb74');
   for(let i=0;i<10;i++){
     const a=i*tau/10+.035*t,f=beat2(t,1,6,7.4,14+i%3),d=80+261*drift;
     ray(0,0,a,d,(51+i%3*30)*f,11*f,i%2?'#ffa841':'#ffc655')
   }
   for(let j=0;j<3;j++){
     const a=j*2.094-.37+twist*.6,d=147*enter+177*out;
     five(d*cos(a),d*sin(a),[86,67,78][j]*z,a+twist,[ice,peach,gold][j])
   }
   five(0,-205*sail,181*z,twist-.15,gold);glint(51*z,-88*z-205*sail,52*z,ice,.3);dust(10,[gold,gold,ice,peach],.44,1)
 }else if(k==='drop'){
   halo(0,0,229*z,'#a6beff');
   const d='M0 -165 C32 -99 112 -8 103 54 C93 173 -93 173 -103 54 C-112 -8 -32 -99 0 -165Z';
   for(let i=0;i<5;i++)if(i!==2)comet((i-2)*136,287*drift-121+(i%2)*80,145*z,15*z,1.8,violet);
   for(const j of [-1,1,0]){
     const f=j===0?z:beat2(t,j<0?1.4:2.2,6+j*.55,7,12.9);
     trans(j*(154+90*out)+75*sail,-58+116*drift+63*j+194*sail,-j*.45+.12,f*(j===0?1:.48),()=>{
       fill(d,grad(156,['#e3fbff','#60c5ff','#6464de']),14,'#293c76');
       line('M-67 42 Q-71 8 -31 -46','#faffff',19);dot(-52,79,10,white);
       line('M23 107 Q61 99 74 60','#9fe8ff',12)
     })
   }
   glint(-203,68,57*z,ice,-.2);glint(161,-131,41*z,violet,.21)
 }else{
   // Settle back onto the sleeves. A feather banks and follows two wisps.
   halo(0,0,250*z,'#bac3ff');
   for(let i=0;i<2;i++)orbit(0,40+i*28,288+30*i,84,.085,PI*.08,PI*.92,'#a3b6ef',z*(12-6*i));
   trans(55-123*drift-125*sail,-96+210*drift+176*sail,.18+.23*sin(.55*t),z,()=>{
     fill('M-126 86 C-146 -72 20 -188 178 -158 Q142 -132 134 -72 L85 -44 L125 -49 Q120 -13 85 23 L28 38 L56 49 Q-11 103 -126 86Z',grad(155,['#fdfdff','#ddeaff','#9487ec']),10,'#554c91');
     line('M-192 159 Q-67 -9 114 -121','#605ba8',12);
     line('M-74 30 L-65 -37 M-35 -4 L25 -19 M15 -48 L36 -105','#93abe8',8)
   });
   dust(5,[violet,ice],1.45)
 }
 q.restore()
}


let disposed=false
// Start drawing the resting rig without waiting on the outcome plates.
const first=Promise.all([art.decode(),under.decode()]).then(()=>{
 if(disposed)return false
 initGL()
 flatShow(createPlayer('daily',743,true).frame(0),{})
 return true
})
const ready=Promise.all([first,...plateKeys.map(k=>plateState[k].promise||Promise.resolve(true))]).then(()=>!disposed)
const extModels=new Set(['search','cheer_max'])
function hasPlate(key){
 if(restKeys.includes(key))return !!plateState[key]?.ready
 if(studyIds.includes(key))return !studyFailed&&!!plateState[key]?.ready;
 const p=extModels.has(key)?'ext':key;return !plateState[p]||plateState[p].ready}
function hydratePlate(key,data){
 const st=plateState[key]
 if(!st||disposed)return Promise.resolve(false)
 return st.load(data)||Promise.resolve(st.ready)
}
function dispose(){
 if(disposed)return
 disposed=true
 for(const group of [parts,...Array.from(wardrobe.values(),s=>s.parts)]){
   for(const p of group){
     gl.deleteBuffer(p.buf);gl.deleteBuffer(p.indexBuffer);gl.deleteTexture(p.tex);gl.deleteVertexArray(p.va)
     if(p.im)p.im.width=0
   }
   group.length=0
 }
 restRig?.dispose();restRig=null;
 studyRig?.dispose();studyRig=null;
 wardrobe.clear();hairCache.length=0
 if(starGL){gl.deleteTexture(starGL.tex);gl.deleteVertexArray(starGL.vao);gl.deleteProgram(starGL.prog);starGL.paper.width=0}
 if(accentGL){gl.deleteTexture(accentGL.tex);gl.deleteBuffer(accentGL.buf);gl.deleteVertexArray(accentGL.vao);gl.deleteProgram(accentGL.prog);accentGL=null}
 if(program)gl.deleteProgram(program)
 uTintLoc=uRimLoc=uRimDirLoc=null
 if(gl)gl.getExtension('WEBGL_lose_context')?.loseContext()
 for(const a of [art,under,...plates])a.removeAttribute('src')
}
function mesh(){
 return Array.from(wardrobe.values(),s=>({name:s.key,parts:s.parts.map(p=>({
  name:p.name,vertices:p.rest.length,active:p.live.reduce((a,b)=>a+b,0),
  triangles:p.nx*p.ny*2,drawn:p.len/3,canvas:p.im?p.im.width*p.im.height:0
 }))}))
}
function cover(key){stageStart();drawStars(6,key,true)}
function warm(key){
 if(disposed||!gl||!models.has(key)||wardrobe.has(key)||!hasPlate(key))return false
 costume(key)
 return true
}
function setCompact(v){syncPromptLayers(!!v)}
function setDark(v){darkTheme=!!v}
function setNight(v){nightMode=!!v}
function setLight(tint,rim,dir){
 if(tint){tintU[0]=tint[0];tintU[1]=tint[1];tintU[2]=tint[2]}
 if(rim){rimU[0]=rim[0];rimU[1]=rim[1];rimU[2]=rim[2]}
 if(dir){rimDirU[0]=dir[0];rimDirU[1]=dir[1]}
}
return Object.freeze({view,ready,first,hasPlate,hydratePlate,register,registerModel,createPlayer,createShow,perform,models,body,layer,skin,paintFace,drawFrame,resize,Offline,mesh,dispose,cover,warm,setCompact,setDark,setNight,setLight,drawAccent,flatShow,styleFor,sameBody})

}
// Work poses. One shared program/VAO and one reusable texture per live composer.
// The optional atlases contain the approved open eyes, lid phases and separate
// forearms. Do not regenerate pupils or infer progress from the check marks.
function createStudyRig(gl,surf){
const {sin,cos,PI,pow,exp,min,max}=Math, TAU=PI*2, D=10;
const clamp=x=>min(1,max(0,x)),smooth=x=>(x=clamp(x),x*x*(3-2*x)),rise=(t,a,b)=>smooth((t-a)/(b-a));
const mix=(a,b,x)=>a+(b-a)*x,beat=(t,a,b,c,d)=>rise(t,a,b)-rise(t,c,d);
function trace(t,points) {
 for(let i=2;i<points.length;i+=2) if(t<=points[i])return mix(points[i-1],points[i+1],rise(t,points[i-2],points[i]));
 return points.at(-1)
}
function pose(time){
 let t=(time%D+D)%D,q=TAU*t/D,second=t>5.2,
 u=second?(t-7.67)/1.21:t-2.45,
 lift=beat(u,-.34,.18,.23,.78), release=beat(u,.10,.40,.45,.91),
 turn=rise(u,.06,1.06), settling=beat(u,.71,1.0,1.01,1.35);
 // Follow a line with the head. No independent iris offset.
 let gaze=trace(t,[0,-.50,.22,-.5,1.45,.41,1.78,-.43,2.64,.54,2.82,.56,3.45,-.56,3.76,-.54,4.98,.42,5.30,-.48,5.58,-.47,6.95,.4,7.21,.05,7.94,.57,8.13,.54,8.83,-.55,9.52,.07,9.88,-.5,10,-.5]);
 let blink=0;for(let at of [1.49,3.48,5.02,7.01,9.56])blink=max(blink,beat(t,at,at+.073,at+.108,at+.231));
 let focus=beat(u,.12,.46,.61,1.03), dip=beat(u,.69,1.08,1.11,1.68),breathe=sin(2*q-.65)+.19*sin(4*q+.1);
 let roll=.037*sin(2*q+.1)+.020*sin(q-1.2)+.048*focus-.020*dip;
 let pitch=.022*cos(3*q)-.053*focus+.037*dip+.012*blink;
 let yaw=.017*sin(3*q-1.2)+.010*sin(5*q-.2)+.037*beat(u,-.40,.13,.21,.58)-.027*focus+.027*gaze;
 let hair=sin(4*q-1)*.043+.084*beat(u,.21,.54,.63,.93)-.087*beat(u,.75,1.04,1.07,1.42)+.024*sin(7*q);
 return {t,u,q,gaze,blink,lift,release,turn,settling,focus,dip,breathe,pitch,yaw,roll,hair};
}
function ramp(c,x1,y1,x2,y2,...colors){let g=c.createLinearGradient(x1,y1,x2,y2);colors.forEach((s,i)=>g.addColorStop(i/(colors.length-1),s));return g}
// Poses from the four hand drawings. Wrist is carried by the projected forearm,
// fingers are attached to a separate palm pivot. The book never follows the hand.
function arm(p){
 const u=p.u;
 const reach=beat(u,-.77,-.095,.69,1.51);
 const pinch=beat(u,-.14,.008,.205,.386);
 const pull=beat(u,-.036,.274,.308,.664);
 const free=beat(u,.238,.449,.56,.874);
 const atCorner=beat(u,-.24,-.08,.63,.83);

 const drift=sin(PI*reach);
 const x=883+reach*14+drift*17-55*pull+15*free-8*atCorner;
 const y=1151-170*reach-57*pull-34*free+5*sin(PI*reach);
 const roll=(-.75*rise(reach,0,.68)+.71*rise(reach,.65,1)-.075*pull+.10*free);
 const kind=reach<.36?0:reach<.846?1:2;
 const anchors=[[883,1151,0],[878,1023,-.71],[889,961,-.04]];
 const [bx,by,natural]=anchors[kind];
 const a=roll-natural,cs=cos(a),sn=sin(a);
 const pt=(X,Y)=>[x+(X-bx)*cs-(Y-by)*sn,y+(X-bx)*sn+(Y-by)*cs];
 const tip=pt(822,960);
 return {u,x,y,bx,by,a,reach,kind,pinch,free,tip,pull,pt}
}

// Ruled page surface. Arc length along each section is conserved by integrating the tangent.
// The outer edge trails the gutter and has a different phase at the far corner.
function leaf(c,p,tip){
 const {turn:f,u}=p;if(u<-.31||u>1.34)return;
 const contact=rise(u,-.06,.015)*(1-rise(u,.224,.405));
 const intensity=sin(f*PI),alpha=beat(u,-.06,.036,.96,1.12);
 const near=[],far=[],N=52;
 for(let k=0;k<2;k++){
  const line=k?far:near;
  let x=595,y=1055+11*k,z=0;
  line.push([x,y]);
  for(let i=1;i<=N;i++){
   const s=(i-.5)/N;
   const base=.95*exp(-4*s)+.116;
   const theta=base+(PI-2*base)*f+intensity*((s-.38)*1.18+.26-.59*k)+.14*intensity*sin(TAU*s+f*4);
   const ds=(250-14*k-10*intensity)/N;
   x+=cos(theta)*ds;y-=sin(theta)*ds;z+=sin(theta)*ds*(k?.16:.075)*intensity;
   line.push([x,y+z+2.8*sin(PI*s)*p.settling])
  }
  const dx=tip[0]-line[N][0],dy=tip[1]-line[N][1];
  for(let i=0;i<=N;i++){
   const s=i/N;
   line[i][0]+=dx*contact*pow(s,2.6);
   line[i][1]+=dy*contact*pow(s,k?5:2.8)+k*14*contact*sin(PI*s);
   let seat=rise(u,.78,1.035);
   let settleY=1065-86*(1-pow(1-s,3))+k*12-7*beat(u,.96,1.05,1.06,1.18)*s*s;
   line[i][1]=mix(line[i][1],settleY,seat)+k*26*beat(u,.68,.82,.94,1.045)*s;
  }
 }
 // The trailing corner bends toward the paper block on landing.
 const tail=rise(u,.64,.81);
 for(let i=0;i<=N;i++){
   let s=i/N,thickness=12+23*beat(u,.57,.74,.88,1.01);
   far[i][0]=mix(far[i][0],near[i][0]+s*26,tail);
   far[i][1]=mix(far[i][1],near[i][1]+thickness*(.44+.56*s),tail);
 }
 c.save();c.lineJoin='round';c.lineCap='round';c.globalAlpha=alpha;
 c.clip(new Path2D('M250 950 L340 966 C409 971 553 972 596 1065 Q616 984 852 976 L920 968 V710 H220Z'));
 let q=new Path2D();
 near.forEach(([x,y],i)=>i?q.lineTo(x,y):q.moveTo(x,y));
 for(let i=N;i>=0;i--)q.lineTo(...far[i]);q.closePath();
 let col=ramp(c,590,1060,mix(790,415,f),1063-max(93,220*intensity),'#c2a288','#eddbc6','#fff7e6','#fff2dc');
 c.shadowColor='rgba(42,20,42,.23)';c.shadowBlur=9;c.shadowOffsetY=7;
 c.fillStyle=col;c.fill(q);c.shadowColor='transparent';c.strokeStyle='#100e1b';c.lineWidth=5.4;c.stroke(q);
 c.clip(q);c.globalAlpha*=.68;
 c.fillStyle=ramp(c,595,1030,583,921,'#fff2de00','#fff9eec0');c.fillRect(225,680,740,410);
 c.restore()
}
const lines=[[.55,2.27,432,1149,114,3.2],[2.74,4.67,420,1170,143,3.7],[5.77,7.68,393,1192,169,4.2]];
const checks=[[1.26,2.10,902,876],[3.60,4.38,880,970],[5.92,6.82,852,1068]];
function atMark(mode,i,s){
 if(mode===1){
   let [,,x,y,w,b]=lines[i],f=s*PI*b;
   return [x+w*s+1.9*sin(f*2),y+3.6*sin(f*2)+1.4*sin(f*4+.4)-2.8*sin(s*PI)]
 }
 let [,,x,y]=checks[i],a=min(1,s/.34),b=max(0,(s-.34)/.66);
 return [x+14*a+41*b,y+16*a-45*b];
}
function strokeTime(t,start,end,kind){
 const v=clamp((t-start)/(end-start));
 if(kind===3)return v<.34?.34*smooth(v/.34):.34+.66*smooth((v-.34)/.66);
 return v+.016*sin(8*PI*v)+.012*sin(4*PI*v)
}
function pen(c,t,kind){
 let list=kind===1?lines:checks,home=kind===1?[437,1097]:[786,971];
 let pos=home,on=false,turn=0;
 c.save();c.lineCap='round';c.lineJoin='round';
 for(let i=0;i<3;i++){
   let [a,b]=list[i],k=strokeTime(t,a,b,kind),P=atMark(kind,i,k);
   if(k>0){
    c.globalAlpha=1-rise(t,8.9,9.58);
    c.beginPath();for(let j=0;j<100*k;j++)c.lineTo(...atMark(kind,i,j/100));c.lineTo(...P);
    if(kind===3){c.strokeStyle='#fffbec';c.lineWidth=22;c.stroke();c.lineWidth=14;c.strokeStyle='#46ae18'}
    else{c.strokeStyle='#346dcc';c.lineWidth=5}
    c.stroke()
   }
   if(t>=a&&t<=b){pos=P;on=true;turn=.03*sin(k*PI*7);continue}
   let from=i===0?0:list[i-1][1];
   if(t>=from&&t<a&&!on){
     const last=i?atMark(kind,i-1,1):home;
     let v=(t-from)/(a-from),h=smooth(v),jump=sin(PI*v);
     pos=[mix(last[0],P[0],h)-(kind===3?85:0)*jump,mix(last[1],P[1],h)-jump*(kind===3?23:i===2?69:29)];turn=-.105*jump;
   }
 }
 c.restore();
 if(t>list[2][1]){
   const v=rise(t,list[2][1],8.87),last=atMark(kind,2,1),j=sin(PI*v);
   pos=[mix(last[0],home[0],v)-j*(kind===1?4:66),mix(last[1],home[1],v)-j*(kind===1?26:36)];
   turn=-j*.09
 }
 // Solve the prop transform about the contact point. Its projection cannot slide on the sheet.
 const a=kind===1?-.0012*(pos[0]-490)+turn:.0017*(pos[1]-888)+turn*.55;
 return {pos,a,anchor:kind===1?[490,1184]:[910,889]}
}
function extraFrame(c,kind,time){
 const t=((time%10)+10)%10,q=t*PI/5;
 const sip=beat(t,1.06,2.02,3.35,4.4)+beat(t,5.76,6.89,7.85,8.78);
 const lean=beat(t,2.04,2.46,2.93,3.33)+beat(t,6.82,7.22,7.52,7.96);
 const swallow=beat(t,2.53,2.69,2.72,2.98)+beat(t,7.33,7.52,7.57,7.84);
 let blink=0;
 for(let at of kind===1?[.19,2.41,5.02,7.89,9.31]:[.64,2.54,4.92,7.22,9.26])blink=max(blink,beat(t,at,at+.076,at+.111,at+.231));
 if(kind===2)blink=0;
 const nod=kind===3?beat(t,2.12,2.3,2.34,2.58)+beat(t,4.4,4.56,4.61,4.92)+beat(t,6.97,7.25,7.33,7.72):0;
 const relax=kind===1?beat(t,4.67,5.09,5.38,5.77)+beat(t,7.68,8.48,9.48,10):kind===2?lean:beat(t,7.1,7.9,9.2,10);
 const p={q,t,blink,breathe:sin(2*q-.5)+.17*sin(4*q+.1),yaw:.026*sin(2*q+.2),pitch:.012*cos(4*q)+.043*nod-.038*relax,
  roll:.027*sin(2*q)+.014*sin(q)+.024*relax,hair:.052*sin(4*q-.8)-.05*nod,dip:1.35*nod+.76*swallow,focus:1.35*relax};

 if(kind===2){
  p.roll*=1-.86*sip;p.yaw*=1-sip;
  p.dip+=.28*sin(3*q);

  p.move=[lean*.19,0,102*(1-sip)-11*lean+3.3*swallow-4*p.breathe-.6,swallow];p.pivot=[627,848];
 }else{
  const r=pen(c,t,kind);p.move=[r.a,r.pos[0]-r.anchor[0],r.pos[1]-r.anchor[1],r.on?0:1];p.pivot=r.anchor;
  if(kind===1){p.yaw+=.00029*(r.pos[0]-472);p.dip+=.43*beat(t,.44,.58,4.68,4.89)+.4*beat(t,5.65,5.85,7.69,7.89);}
  else {p.pitch+=.00013*(r.pos[1]-976);}
 }
 return p
}

 const side=448,src=surf(side),c=src.getContext('2d');
 c.scale(side/1254,side/1254);
 const prog=gl.createProgram();
 function shader(type,str){
  const s=gl.createShader(type);gl.shaderSource(s,'#version 300 es\n'+str);gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){gl.deleteShader(s);gl.deleteProgram(prog);throw Error('STUDY_SHADER')}gl.attachShader(prog,s);gl.deleteShader(s)
 }
 shader(gl.VERTEX_SHADER,`
 precision highp float;
 layout(location=0) in vec2 xy;
 uniform vec4 spin,anim,life,base;uniform int task;uniform bool armLayer;out vec2 world;
 out vec2 uv;out float light;
 void main(){
 float x=xy.x,y=xy.y;
 uv=xy/1254.;
 float pitch=spin.x,yaw=spin.y,roll=spin.z,hair=spin.w;
 float breathe=anim.x,nod=anim.y,focus=anim.z,q=anim.w;
 float neck=1.-smoothstep(867.,973.,y);
 float cheeks=1.-smoothstep(780.,904.,y);
 float weight=mix(neck,cheeks,smoothstep(175.,401.,abs(x-627.)));
 if(task==3)weight*=1.-smoothstep(805.,864.,x)*smoothstep(692.,787.,y);
 if(task==1)weight=mix(weight,1.-smoothstep(923.,1013.,y),1.-smoothstep(185.,285.,abs(x-621.)));
 float tuft=(1.-smoothstep(65.,225.,y))*(1.-smoothstep(335.,505.,x))*(1.-smoothstep(91.,245.,y)) + (1.-smoothstep(40.,131.,y))*smoothstep(316.,473.,x);
 float flick=sin(3.*q-.6)*.026+hair;
 vec2 a=xy-vec2(615.,849.);
 float depth=232.*sqrt(max(0.,1.-pow(min(1.,length((xy-vec2(609.,574.))/vec2(510.,496.))),2.)));
 float fringe=smoothstep(285.,492.,abs(x-612.))*smoothstep(273.,720.,y);
 a+=vec2((211.-y)*flick,(x-395.)*flick)*min(tuft,1.);
 a+=fringe*vec2(12.*sin(q*4.-y*.006)+74.*hair,6.*sin(q*4.+x*.01));
 float X=a.x*cos(yaw)+depth*sin(yaw);
 float Z=depth*cos(yaw)-a.x*sin(yaw);
 float Y=a.y*cos(pitch)+Z*sin(pitch);
 Z=Z*cos(pitch)-a.y*sin(pitch);
 vec2 b=mat2(cos(roll),sin(roll),-sin(roll),cos(roll))*vec2(X,Y);
 b*=5400./(5400.-(Z-depth));
 vec2 pt=xy+weight*(b-(xy-vec2(615.,849.))+vec2(4.6*sin(2.*q),7.*nod-8.*focus));
 float lungs=(1.-smoothstep(867.,986.,y));
 pt.y-=6.5*breathe*lungs;
 pt.x+=smoothstep(300.,470.,abs(x-635.))*sign(x-635.)*breathe*3.*(1.-weight)*(1.-smoothstep(935.,1155.,y));
 if(task==3&&x>820.&&y>730.)pt=mix(pt,xy,smoothstep(820.,860.,x)*smoothstep(730.,764.,y));
 if(armLayer&&task>0){
   vec2 rel=xy-base.xy;
   if(task==2){
     // Grip in front of the mouth. Pitch about the mug rim and project its cylindrical face.
     float edge=abs(x-627.),elbow=smoothstep(207.,472.,edge);
     float depthM=sqrt(max(0.,1.-pow(min(1.,edge/119.),2.)))*77.;
     float tilt=life.x;
     float newZ=sin(tilt)*rel.y+depthM*(cos(tilt)-1.);
     vec2 place=vec2(rel.x,rel.y*cos(tilt)-depthM*sin(tilt))*3100./(3100.-newZ);
     pt=mix(base.xy+place+life.yz,xy,elbow);
     // Project sleeves to their supported low pose. Monotone weight prevents foldover.
     float wrist=1.-smoothstep(207.,466.,edge);
     float lower=clamp((y-1068.)/163.,0.,1.)*smoothstep(91.,138.,edge);
     pt.y=min(1234.,mix(pt.y,y,lower));
     pt.x+=sign(x-627.)*life.y*.13*lower*wrist;
   }else{
     vec2 pin=base.xy+life.yz;
     mat2 r=mat2(cos(life.x),sin(life.x),-sin(life.x),cos(life.x));
     vec2 dest=pin+r*rel;
     vec2 pivot=task==1?vec2(126.,1145.):vec2(373.,1188.);
     vec2 hand=task==1?vec2(341.,1092.):vec2(677.,958.);
     vec2 srcRay=hand-pivot,newRay=pin+r*(hand-base.xy)-pivot;
     vec2 dir=normalize(srcRay),v=normalize(newRay),b=xy-pivot;
     float d=dot(dir,b);
     vec2 sleeve=pivot+v*d*length(newRay)/length(srcRay)+vec2(-v.y,v.x)*dot(b,vec2(-dir.y,dir.x));
     float w=task==1?1.-smoothstep(172.,291.,x):1.-smoothstep(457.,611.,x);
     if(task==1)w*=smoothstep(896.,1009.,y);
     pt=mix(dest,sleeve,w);
     float support=task==1?1.-smoothstep(103.,279.,x):1.-smoothstep(375.,590.,x);
     pt=mix(pt,xy,support*smoothstep(1030.,1209.,y));if(task==3)pt.y=mix(pt.y,y,smoothstep(1117.,1225.,y));
   }
   weight=0.;
 }else if(armLayer){
   vec2 rel=xy-base.xy;
   if(base.z>.5){
     // Forearm aimed from the tracked wrist to an anchored elbow, shortened by projection.
     vec2 target=vec2(1094.,1179.),wrist=life.yz;
     vec2 axis=normalize(vec2(205.,218.));
     vec2 direction=normalize(target-wrist);
     float d=dot(rel,axis),r=dot(rel,vec2(-axis.y,axis.x));
     float compression=length(target-wrist)/length(vec2(205.,218.));
     vec2 finalPos=wrist+direction*d*compression+vec2(-direction.y,direction.x)*r;
     float e=smoothstep(126.,337.,d);
     pt=mix(finalPos,xy,e);

     pt.y=min(pt.y,1242.-.05*max(0.,abs(pt.x-1014.)-111.));
   }else{
     pt=base.xy+life.yz+mat2(cos(life.x),sin(life.x),-sin(life.x),cos(life.x))*rel;
   }
   weight=0.;
 }
 world=pt;
 light=1.+weight*(.04*yaw+.015*pitch);
 float halfSide=task==1?697.:task==2?689.:693.;
 float baseY=task==1?1253.:task==2?1239.:task==3?1242.:1249.;
 gl_Position=vec4((pt.x-627.)/halfSide,(baseY-halfSide*.84-pt.y)/halfSide,0.,1.);
 }`);
 shader(gl.FRAGMENT_SHADER,`precision highp float;
 in vec2 uv;in float light;uniform vec3 tint;uniform sampler2D tex;out vec4 color;in vec2 world;uniform bool armLayer;uniform vec4 base;
 void main(){color=texture(tex,uv);color.rgb=min(color.rgb*light*tint,vec3(color.a));
 if(armLayer && base.z>.5 && world.y>973.){
   float edge=world.y<1015.?858.+1.14*(world.y-973.):905.-(world.y-1015.)*.15;
   color*=mix(1.,smoothstep(edge-2.,edge+1.5,world.x),smoothstep(974.,980.,world.y));
 }}`);
 gl.linkProgram(prog);if(!gl.getProgramParameter(prog,gl.LINK_STATUS)){gl.deleteProgram(prog);throw Error('STUDY_LINK')}
 gl.useProgram(prog);const vao=gl.createVertexArray();gl.bindVertexArray(vao);let b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);
 const N=80,vs=[],idx=[];for(let y=0;y<=N;y++)for(let x=0;x<=N;x++){
   vs.push(1254*x/N,1254*y/N);let i=y*(N+1)+x;
   if(x<N&&y<N)idx.push(i,i+1,i+N+1,i+1,i+N+2,i+N+1)
 }
 gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vs),gl.STATIC_DRAW);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
 const indices=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indices);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(idx),gl.STATIC_DRAW);
 const bodyTex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,bodyTex);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
 for(let f of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,f,gl.LINEAR);
 for(let f of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,f,gl.CLAMP_TO_EDGE);
 let s=gl.getUniformLocation(prog,'spin'),a=gl.getUniformLocation(prog,'anim');
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,side,side,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
 const task=gl.getUniformLocation(prog,'task'),tint=gl.getUniformLocation(prog,'tint');
 const pass=gl.getUniformLocation(prog,'armLayer'),life=gl.getUniformLocation(prog,'life');
 const base=gl.getUniformLocation(prog,'base');

 function clear(){c.clearRect(0,0,1254,1254)}
 function draw(layer,x,y,armAngle=0,dx=0,dy=0,reach=0){
   gl.uniform1i(pass,layer?1:0);
   gl.uniform4f(base,x,y,layer===2?1:0,0);
   gl.uniform4f(life,armAngle,dx,dy,reach);
   gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,src);
   gl.drawElements(gl.TRIANGLES,idx.length,gl.UNSIGNED_SHORT,0)
 }
 function paint(kind,img,time,lighting,compactBlink){
   gl.useProgram(prog);gl.bindVertexArray(vao);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,bodyTex);
   gl.uniform1i(task,kind);gl.uniform3fv(tint,lighting);
   clear();c.drawImage(img,0,0,627,627,0,0,1254,1254);
   const p=kind?extraFrame(c,kind,time):pose(time);
   const lid=Math.round(8*max(p.blink,compactBlink||0))-1;
   if(lid>=0&&kind!==2){
     c.clearRect(278,532,640,332);
     c.drawImage(img,lid%4*320,640+Math.floor(lid/4)*170,320,166,278,532,640,332)
   }
   const r=kind?null:arm(p);
   if(r)leaf(c,p,r.tip);
   gl.uniform4f(s,p.pitch,p.yaw,p.roll,p.hair);gl.uniform4f(a,p.breathe,p.dip,p.focus,p.q);
   draw(0,0,0);
   clear();c.drawImage(img,640,0,627,627,0,0,1254,1254);
   if(!r)draw(1,...p.pivot,...p.move);
   else{
     draw(2,889,961,0,r.x,r.y,r.reach);
     clear();
     const grip=r.kind===2?2+Math.round(r.pinch*7):r.kind;
     c.drawImage(img,grip*128,980,124,205,760,844,248,410);
     draw(1,r.bx,r.by,r.a,r.x-r.bx,r.y-r.by,r.reach)
   }
 }
 function dispose(){
   gl.deleteBuffer(b);gl.deleteBuffer(indices);gl.deleteVertexArray(vao);
   gl.deleteTexture(bodyTex);gl.deleteProgram(prog);src.width=0
 }
 return {paint,dispose}
}
// Additional art stays outside the five legacy inline slots. The isolated
// factory accepts only names supplied by the installed adapter.
const availablePlates=Object.freeze(['success','failure','ext',...(root.extraPlates||[])])
const restNames=['yawn','sleep','peek'],restSeconds=[8,12,16]
const restKeys=restNames.map(name=>'extra-'+name)
const studyIds=['extra-read','extra-notes','extra-sip','extra-list']
const studyClips=['book','journal','sip','checklist']
const studyFallback=['read','edit','wait','run']
// The host reports intent, never a command or result. Short edits stay on
// the keyboard. User questions and approvals never enter the waiting clip.
const studyModes=new Map([['read',[0,.52]],['notes',[1,0]],['edit',[1,2.1]],['wait',[2,1.6]],['check',[3,0]]])
const attached=new WeakMap(),sharedPlates={},liveControllers=new Set()
function hydrate(key,data){
 if(!availablePlates.includes(key)||typeof data!=='string'||!data)return false
 sharedPlates[key]=data
 for(const c of liveControllers)c.hydrate?.(key,data)
 return true
}
function mount(anchor,options={}){
 if(!anchor||attached.has(anchor))throw Error('Expected an unmounted composer')
 const doc=anchor.ownerDocument,win=doc.defaultView
 const view=doc.createElement('canvas')
 if(options.id)view.id=options.id
 view.setAttribute('aria-hidden','true')
 const sizeCaps={small:88,standard:104,large:128}
 let sizeTier=Object.hasOwn(sizeCaps,options.size)?options.size:'standard'
 const width=()=>{
   const cap=sizeCaps[sizeTier]||104
   const ratio=sizeTier==='large'?.28:.24
   return Math.max(80,Math.min(cap,Math.round(anchor.clientWidth*ratio)))
 }
 const dpr=()=>Math.max(1,Number(win.devicePixelRatio)||1)
 const scale=()=>{const z=Number(anchor.currentCSSZoom)||1;return Math.min(3,Math.max(1,dpr()*z))}
 let side=width()
 // Exact 2x physical supersampling (capped at 3x CSS side): 208@1x..312@2x (standard), 256@1x..384@1.5x+ (large).
 const backing=()=>Math.max(80,Math.min(side*3,Math.round(side*scale()*2)))
 const offsetY=(s=side)=>{const d=dpr();return Math.round(s*.08*d)/d+'px'}
 Object.assign(view.style,{position:'absolute',pointerEvents:'none',userSelect:'none',zIndex:'1',
   right:'12px',bottom:'100%',transform:'translateY('+offsetY(side)+')',background:'transparent',display:'block'})
 view.width=view.height=backing()
 view.style.width=view.style.height=side+'px'
 anchor.append(view)
 const api=create(view),show=api.createShow(743,true)
 // All reaction clocks use visible playback time. No timers survive rebind.
 const fresh=()=>({motion:null,near:false,dozed:false,combed:false,
   hello:null,done:null,light:null,finale:null,drift:0,velocity:0,actor:null,variant:0})
 let play=fresh()
 const since=at=>at==null?-1:time-at
 function disengage(){play.motion=null;play.near=false}
 function gesture(name,delay=0){play.motion={name,at:time+delay}}
 function reactions(v,r,elapsed,opts,accent){
   const b=play,dt=Math.min(.08,elapsed)
   if(v.actor!==b.actor){
     b.actor=v.actor;b.drift=b.velocity=0;b.dozed=b.combed=false
     b.variant=(b.variant+1)%3
   }
   const daily=v.id==='daily',free=daily&&r&&r.sink<.08&&!v.actor.clip.patting?.(v.local)
   if(b.motion&&since(b.motion.at)>=4)b.motion=null
   if(daily&&r){
     if(r.idleAge<r.nod)b.dozed=false
     if(r.idleAge<40)b.combed=false
     if(!free&&b.motion?.name==='look')b.motion=null
     if(free&&!b.motion&&!catchupFx&&(b.light==null||since(b.light)>1.35)){
       if(!yawned&&!b.dozed&&r.idleAge>=r.nod&&r.idleAge<r.nod+6){
         b.dozed=true;gesture('doze')
       }else if(!b.combed&&r.idleAge>45+b.variant*13&&r.idleAge<75){
         b.combed=true;gesture('tuft')
       }
     }
   }
   if(direction&&fw>0){opts.eyeX=direction.x;opts.eyeY=direction.y}
   // Bounded, damped response to manual gaze changes, superimposed on the clip's hair solver.
   const target=tx*fw
   b.velocity+=Math.max(-1,Math.min(1,target-(b.prev??target)))*250
   b.prev=target
   for(let t=dt;t>0;t-=1/120){
     const h=Math.min(t,1/120)
     b.velocity-=(185*b.drift+16*b.velocity)*h
     b.drift+=b.velocity*h
   }
   const finale=since(b.finale)
   if(v.id==='cheer_max'&&finale>0&&finale<1.6)accent={...accent,finale,t:time}
   const motion=free&&b.motion&&time>=b.motion.at?b.motion:null
   opts.play={age:v.local,motion:motion?.name,elapsed:motion?since(motion.at):0,hello:since(b.hello),
     done:since(b.done),light:since(b.light),variant:b.variant,drift:15*Math.tanh(b.drift/15)}
   return accent
 }
 // Keep ambient cues off the task ledger. An image may be late or absent.
 // Recheck the live actor and all task gates on every visible frame.
 let blocked=false,wanted=null,resting=false,yawned=false,peekAt=-Infinity,cool=0
 function clearRest(){
   wanted=null;peekAt=-Infinity
   if(resting){show.cue('daily',time);resting=false}
 }
 function restTick(state,low){
   const v=show.inspect(time)
   wanted=null
   if(low||blocked||state.request||state.pending||(!state.closed&&state.mode!=='daily')||study||catchupFx)return
   if(v.effect||v.joining)return
   if(restNames.includes(v.id)){
     if(!api.hasPlate('extra-'+v.id))clearRest()
     return
   }
   if(v.id!=='daily')return
   resting=false
   const r=v.actor.clip.rest(v.local)
   const hiding=time<peekAt+6
   const k=hiding?2:r.idleAge>=r.nap?1:!yawned&&r.idleAge>=r.nod?0:-1
   if(k<0||!availablePlates.includes(restKeys[k]))return
   const key=restKeys[k]
   if(!api.hasPlate(key)){wanted=key;return}
   if((hiding&&time<peekAt)||v.actor.clip.patting(v.local))return
   if(k===0)yawned=true
   if(k===2){peekAt=-Infinity;cool=time+90}
   disengage()
   resting=true
   show.cue(restNames[k],time,'rest')
 }
 function rouse(pat){
   const v=show.inspect(time)
   if(v.id!=='sleep'||v.local<2.3){clearRest();return}
   if(v.actor.rise!=null)return
   const delay=pat ? .55 : 0
   if(pat)v.actor.touch=v.local
   v.actor.rise=v.local+delay
   show.cue('daily',time+delay+2.86,'wake')
   dirty=true;request()
 }
 let study=null
 const cueSafe=(next,at,why,meta)=>{
   wanted=null;peekAt=-Infinity;resting=false
   const choice=studyModes.get(next)
   study=null
   if(choice){
     const [kind,delay]=choice,key=studyIds[kind]
     const fallback=next==='check'||next==='notes'?studyFallback[kind]:next
     if(availablePlates.includes(key)){
       study={key,kind,mode:next,at:at+delay,shown:false}
       if(!delay&&api.hasPlate(key)){
         study.shown=true
         return show.cue(studyClips[kind],at,why)
       }
     }
     return show.cue(fallback,at,why)
   }
   if(next==='success'&&meta?.finish===1&&!reduced()){
     show.cue('daily',at,why)
     play.light=at+.24
     return
   }
   if(next==='cheer_max'&&meta?.finish===4&&!reduced())play.finale=at+.43
   if((next==='success'||next==='failure')&&!api.hasPlate?.(next)){
     show.cue('daily',at,why)
     if(!reduced())catchupFx={kind:next,at:Math.max(time,at)+(prev==='daily'?0:.24)}
     return
   }
   if((next==='search'||next==='cheer_max')&&!api.hasPlate?.(next)){
     show.cue(next==='search'?'read':api.hasPlate?.('success')?'success':'daily',at,why,meta)
     return
   }
   show.cue(next,at,why,meta)
 }
 let desk=api.Offline.createDesk(cueSafe)
 api.setCompact?.(side<=88)
 const media=win.matchMedia('(prefers-reduced-motion: reduce)')
 let preference=options.reduced??null,dark=!!options.dark,night=!!options.night,visible=true,closed=false,dead=false,loaded=false,paused=false,lost=false
 api.setDark?.(dark);api.setNight?.(night)
 let time=0,last=null,handle=0,timer=0,frames=0,prev='daily',shield=false,dirty=true,drawnAt=-1,pose='daily'
 let direction=null,tx=0,ty=0,fw=0,compactAt=-Infinity
 let pressureTier='normal',swarmTier=0,moodKind='neutral',moodUntil=0,catchupFx=null
 let lt=[1,1,1],lr=[0,0,0],ld=[0,1]
 const activeBeat=id=>studyClips.includes(id)||id==='think'||id==='type'||id==='edit'||id==='run'||id==='read'||id==='wait'||id==='search'
 const warmOrder=['think','work','raise','success','failure','search','cheer_max']
 const warmed=new Set()
 let warmTimer=0
 const reduced=()=>preference??media.matches
 const running=()=>loaded&&!closed&&!paused&&visible&&!doc.hidden&&!dead&&!lost&&anchor.isConnected
 function cancelWarm(){
   win.clearTimeout(warmTimer);warmTimer=0
 }
 function nextWarm(){
   return warmOrder.find(k=>!warmed.has(k)&&api.hasPlate?.(k)!==false)||null
 }
 function scheduleWarm(delay=135){
   if(warmTimer||dead||closed||lost||paused||doc.hidden||!loaded||!nextWarm())return
   warmTimer=win.setTimeout(()=>{
     warmTimer=0
     if(dead||closed||lost||paused||doc.hidden||!loaded||!anchor.isConnected)return
     const v=show.inspect(time)
     if(v.effect||v.joining){scheduleWarm(180);return}
     const key=nextWarm()
     if(!key)return
     warmed.add(key)
     try{api.warm?.(key)}catch{}
     if(nextWarm())scheduleWarm(135)
   },delay)
 }
 function cancel(){
   win.cancelAnimationFrame(handle);win.clearTimeout(timer);handle=timer=0
 }
 function request(){
   cancel()
   if(running())handle=win.requestAnimationFrame(frame)
 }
 function restart(){
   last=null;dirty=true;request()
 }
 function advance(now){
   if(last!==null)time+=Math.max(0,(now-last)/1000)
   last=now
 }
 function frame(){
   handle=0
   if(!running()){last=null;return}
   const target=backing()
   if(view.width!==target){api.resize(target);view.style.transform='translateY('+offsetY()+')';dirty=true}
   const now=win.performance.now(),elapsed=last===null?0:Math.max(0,(now-last)/1000)
   advance(now)
   const state=desk.tick(time),low=reduced()
   // Revalidate on the delivery clock. A late decode may fill the cache,
   // but cannot cue a previous turn or win against a pending change.
   if(study&&!study.shown&&!state.closed&&!state.request&&!state.pending&&
      state.mode===study.mode&&time>=study.at&&api.hasPlate(study.key)){
     study.shown=true;show.cue(studyClips[study.kind],time,'study');dirty=true
   }
   restTick(state,low)
   const v=show.inspect(time)
   const blend=1-Math.exp(-elapsed*9)
   const restInfo=v.id==='daily'?v.actor.clip.rest?.(v.local):null
   const asleep=v.id==='sleep'||(restInfo?.sink??0)>.3
   const wantFollow=!!direction&&!asleep&&!v.effect&&!v.joining
   if(direction){tx+=(direction.x-tx)*blend;ty+=(direction.y-ty)*blend}
   fw+=((wantFollow?1:0)-fw)*(1-Math.exp(-elapsed*7.5))
   if(fw<1e-3&&!wantFollow)fw=0
   // Smooth WebGL2 ambient lighting & circadian color grading across all poses.
   const working=studyClips.includes(v.id)||v.id==='type'||v.id==='edit'||v.id==='run'||v.id==='read'||v.id==='search'
   let tt=[1,1,1],tr=[0,0,0],td=[0,1]
   if(dark&&working){
     const wp=low?.78:.72+.28*(.5+.5*Math.sin(time*1.9))
     if(night){tt=[.975,.982,1.012];tr=[.022*wp,.056*wp,.088*wp];td=[-.55,.84]}
     else{tt=[.96,.988,1.028];tr=[.018*wp,.068*wp,.105*wp];td=[-.55,.84]}
   }else if(night){
     const dim=asleep?.72:1
     if(dark){tt=[1.028,.984,.922];tr=[.062*dim,.038*dim,.012*dim];td=[.46,-.89]}
     else{tt=[1.016,.992,.958];tr=[.036*dim,.022*dim,.007*dim];td=[.46,-.89]}
   }else if(dark){
     tt=[.988,.992,1.008];tr=[.014,.022,.034];td=[0,.95]
   }
   const lb=low||frames===0?1:1-Math.exp(-elapsed*5.5)
   for(let j=0;j<3;j++){lt[j]+=(tt[j]-lt[j])*lb;lr[j]+=(tr[j]-lr[j])*lb}
   ld[0]+=(td[0]-ld[0])*lb;ld[1]+=(td[1]-ld[1])*lb
   api.setLight?.(lt,lr,ld)
   const opts={live:true,x:fw>0?tx:null,y:ty,w:fw}
   let accent=null
   if(!low&&!v.effect){
     const ct=time-compactAt
     if(activeBeat(v.id)&&ct>=0&&ct<1.15){
       const cPulse=(x,a,b,c,d)=>{const u0=Math.max(0,Math.min(1,(x-a)/(b-a))),u1=Math.max(0,Math.min(1,(x-c)/(d-c)));return u0*u0*(3-2*u0)-u1*u1*(3-2*u1)}
       opts.compactBlink=Math.max(cPulse(ct,.03,.11,.14,.25),cPulse(ct,.31,.38,.41,.52)*.82)
       opts.compactBreath=cPulse(ct,.02,.34,.48,1.12)
       if(ct<.95)accent={...(accent||{}),compact:ct/.95,t:time}
     }
     if(v.id==='daily'||v.id==='think'||v.id==='read'){
       if(pressureTier==='warn')opts.pressureScale=1.07
       else if(pressureTier==='critical'){
         opts.pressureScale=1.18
         const cyc=time%9.5
         opts.pressureLean=cyc<2.2?Math.sin((cyc/2.2)*Math.PI):0
         if(!(ct>=.2&&ct<5))opts.pressureDrop=1
       }
     }
     if(swarmTier>0&&(v.id==='read'||v.id==='think'||v.id==='wait')){
       opts.swarmScan=Math.sin(time*(swarmTier>1?1.55:1.15))*(swarmTier>1?.46:.32)
       accent={...(accent||{}),swarm:swarmTier,t:time}
     }
     if(moodKind==='cheer'&&v.id==='daily'&&time<moodUntil){
       opts.cheer=Math.min(1,(moodUntil-time)/2)
     }else if(moodKind==='focus'&&(v.id==='think'||v.id==='type'||v.id==='edit'||v.id==='run')){
       opts.focus=1
     }
     if(catchupFx){
       const cp=(time-catchupFx.at)/1.25
       if(v.id==='daily'&&cp>=0&&cp<1){
         const env=Math.sin(cp*Math.PI)
         if(catchupFx.kind==='success')opts.catchupBounce=env
         else opts.catchupSigh=env
         accent={...(accent||{}),catchup:{kind:catchupFx.kind,p:cp},t:time}
       }else if(cp>=1||(!v.effect&&v.id!=='daily'))catchupFx=null
     }else if(v.id==='daily'&&!v.joining&&restInfo&&restInfo.sleep>.72&&!v.actor.clip.patting?.(v.local)){
       accent={...(accent||{}),sleep:Math.min(1,(restInfo.sleep-.72)/.28),t:time}
     }
   }
   if(!low&&!v.effect)accent=reactions(v,restInfo,elapsed,opts,accent)
   const start=v.effect&&v.age<5
   const cross=v.id!==prev&&!api.sameBody(prev,v.id)
   let shown=false
   if(low){
     show.mark(time)
     // Use a single still at the centre of the R1 cover. Do not reveal
     // an incompletely raised hand, a partial wipe or a late old target.
     if(!shield&&(v.closed||cross)){
       api.cover(v.effect||api.styleFor(prev,v.id));shield=true;shown=true
     }else if(!v.closed&&!start&&(dirty||shield||prev!==v.id)){
       const key=v.id
       const sample=({book:.7,journal:1.83,sip:.2,checklist:.49,daily:.4,think:1.52,type:.78,edit:.86,run:2.16,read:2.4,wait:2,work:.78,approval:.82,question:.82,success:.91,failure:1.14,search:1.6,cheer_max:.54})[key]??.8
       api.flatShow(v.actor.frame(sample),{physical:false})
       prev=key;shield=false;dirty=false;shown=true
     }
   }else{
     // If multiple transitions were skipped and the latest is only just
     // starting, its source may never have been shown. Hide that source.
     if(start&&(cross||shield)){
       if(!shield||dirty){api.cover(v.effect);shown=true}
       shield=true
     }else{
       const p=show.draw(time,opts)
       if(!p.veil&&p.nudge>.02)accent={...(accent||{}),nudge:p.nudge,t:time}
       if(!p.veil&&p.nuzzle>.15)accent={...(accent||{}),nuzzle:p.nuzzle,t:time}
       if(!p.veil&&accent)api.drawAccent?.(accent)
       shown=true;shield=!!p.veil
       if(!shield)prev=v.id
     }
     dirty=false
   }
   if(shown){frames++;drawnAt=time;pose=shield?'cover':prev}
   options.onFrame?.({time,state,pose,frames,reduced:low})
   if(!running())return
   if(low&&!shield&&!v.effect&&!v.joining){
     let next=state.pending?.at??Infinity
     if(options.heartbeat?.())next=Math.min(next,time+.04)
     for(const e of show.events())if(e.at>time)next=Math.min(next,e.at)
     if(Number.isFinite(next))timer=win.setTimeout(request,Math.max(1,(next-time)*1000))
   }else if(!low&&!v.effect&&!shield&&restNames.includes(v.id)){
     timer=win.setTimeout(request,v.id==='sleep'&&v.local>2.4&&v.actor.rise==null?37:18)
   }else if(!low&&!v.effect&&!shield&&studyClips.includes(v.id)){
     // Retain immediate requests on incoming events. Limit repeated canvas
     // uploads during sustained work, including high-refresh displays.
     timer=win.setTimeout(request,16)
   }else if(!low&&!v.effect&&!shield&&!v.joining&&v.id==='daily'){
     // Adaptive idle pacing: crisp when following/waking, relaxed when calm, lighter when sleeping.
     const r=v.actor.clip.rest?.(v.local)
     const waking=r&&r.age<2.1
     const sleeping=r&&r.sleep>.8
     const patting=!!v.actor.clip.patting?.(v.local)
     const catching=!!catchupFx||!!play.motion||since(play.light)>=0&&since(play.light)<1.35
     const gap=patting||catching?16:fw>.01||waking?24:sleeping?50:38
     timer=win.setTimeout(request,gap)
   }else request()
 }
 function send(event){
   if(dead||closed||lost)return false
   if(running())advance(win.performance.now())
   const active=running()&&!reduced()
   const accepted=desk.send(active&&event?.kind==='success'?{...event,settle:true}:event,time)
   if(accepted){
     dirty=true
     disengage()
     wanted=null;peekAt=-Infinity
     if(event.kind==='select'||event.kind==='stop'){
       clearRest();yawned=false
     }
     if(event.kind==='select'){
       study=null
       play.done=play.light=play.finale=null
       play.hello=active&&event.live?time:null
     }else if(event.kind==='success'&&active){
       play.hello=null;play.done=time
     }else if(event.kind==='approval'||event.kind==='question'||event.kind==='stop'||event.kind==='failure'){
       play.hello=play.done=null
     }
   }
   request();return accepted
 }
 function layout(){
   const next=width()
   const shift='translateY('+offsetY(next)+')'
   if(side===next&&view.style.transform===shift)return
   side=next;view.style.width=view.style.height=side+'px';view.style.transform=shift
   api.setCompact?.(side<=88)
   restart()
 }
 const resize=new win.ResizeObserver(layout),intersection=new win.IntersectionObserver(entries=>{
   visible=entries.at(-1).isIntersecting;restart()
 })
 const system=()=>{clearRest();play=fresh();direction=null;fw=tx=ty=0;restart()}
 const visibility=()=>{if(doc.hidden){disengage();direction=null}restart()}
 function failure(){lost=true;cancel();view.hidden=true;view.style.display='none';options.onUnavailable?.()}
 view.addEventListener('webglcontextlost',failure)
 resize.observe(anchor);intersection.observe(view)
 media.addEventListener('change',system);doc.addEventListener('visibilitychange',visibility)
 api.first.then(active=>{
   if(dead||!active||loaded)return
   loaded=true
   if(options.auto!==false)restart();else paused=true
   if(!paused&&!closed&&!doc.hidden)scheduleWarm(120)
 },err=>{if(!dead)failure()})
 const ready=api.ready.then(active=>{
   if(dead||!active)return false
   if(!loaded){
     loaded=true
     if(options.auto!==false)restart();else paused=true
   }
   if(!paused&&!closed&&!doc.hidden)scheduleWarm(120)
   return true
 },err=>{if(!dead)failure();return false})
 const controller={
   ready,send,api,
   blockRest(value){
     if(blocked===value)return
     blocked=value
     if(value)clearRest()
     request()
   },
   neededPlate(){
     if(wanted&&running()&&!reduced()&&!sharedPlates[wanted])return wanted
     return study&&!study.shown&&running()&&!reduced()&&!api.hasPlate(study.key)&&
       (study.mode!=='edit'||time>=study.at-.5)?study.key:null
   },
   hydrate(key,data){
     if(dead||lost)return false
     api.hydratePlate?.(key,data)?.then(ok=>{
       if(ok&&!dead&&!closed&&!lost&&!paused&&!doc.hidden&&loaded){
         if(study?.key===key||wanted===key)request()
         scheduleWarm(90)
       }
     })
     return true
   },
   reset(){
     if(dead||lost)return
     if(running())advance(win.performance.now())
     wanted=null;blocked=resting=yawned=false;peekAt=-Infinity;cool=0
     show.reset(time)
     study=null
     desk=api.Offline.createDesk(cueSafe)
     prev='daily';shield=false;pose='daily'
     direction=null;tx=0;ty=0;fw=0;compactAt=-Infinity;play=fresh()
     pressureTier='normal';swarmTier=0;moodKind='neutral';moodUntil=0;catchupFx=null
     dirty=true
     request()
   },
   follow(x,y,distance=null){
     if(!(Number.isFinite(x)&&Number.isFinite(y))||reduced()||!running()){
       direction=null;play.near=false
       if(play.motion?.name==='look')play.motion=null
       return
     }
     const near=distance!=null&&distance<=.42
     if(near&&!play.near&&!blocked){
       const v=show.inspect(time)
       if((v.id==='sleep'||v.id==='peek'&&v.local>5.85&&v.local<12.3)&&
          v.local-(v.actor.touch??-10)>1.6)v.actor.touch=v.local
     }
     if(near&&!play.near&&!play.motion){
       const v=show.inspect(time)
       if(v.id==='daily'&&!v.effect&&!v.joining&&!v.actor.clip.patting(v.local)&&
         v.actor.clip.rest(v.local).sink<.08)gesture('look')
     }
     play.near=near
     direction={x:Math.max(-1,Math.min(1,x)),y:Math.max(-1,Math.min(1,y))}
   },
   dizzy(){
     if(!running()||reduced())return false
     const v=show.inspect(time)
     if(v.id!=='daily'||v.effect||v.joining||v.actor.clip.rest(v.local).sink>.08||
       v.actor.clip.patting(v.local)||play.motion?.name==='shy')return false
     disengage();gesture('circle');request()
     return true
   },
   circadian(nextNight,idleSec=0){
     const n=!!nextNight
     if(night!==n){night=n;api.setNight?.(night);dirty=true}
     const v=show.inspect(time)
     if(v.id==='daily')v.actor.sleep?.(night,idleSec)
   },
   pressure(tier='normal'){
     const next=tier==='warn'||tier==='critical'?tier:'normal'
     if(pressureTier===next)return
     pressureTier=next;dirty=true;request()
   },
   agents(tier=0){
     const next=tier===1||tier===2?tier:0
     if(swarmTier===next)return
     swarmTier=next;dirty=true;request()
   },
   mood(kind='neutral',sec=0){
     const next=kind==='cheer'||kind==='focus'?kind:'neutral'
     if(running())advance(win.performance.now())
     moodKind=next
     moodUntil=next==='cheer'?time+Math.max(1,Number(sec)||14):0
     dirty=true;request()
   },
   catchup(kind){
     if(dead||closed||lost||paused||doc.hidden||reduced())return false
     if(kind!=='success'&&kind!=='failure')return false
     if(running())advance(win.performance.now())
     const v=show.inspect(time)
     if(v.id!=='daily'||v.effect||v.joining)return false
     wanted=null;peekAt=-Infinity
     catchupFx={kind,at:time}
     dirty=true;request()
     return true
   },
   wake(){
     if(dead||closed||lost||reduced())return false
     if(running())advance(win.performance.now())
     const v=show.inspect(time)
     if(resting||restNames.includes(v.id)){
       rouse(false);disengage();yawned=false;request();return true
     }
     if(v.id!=='daily'||v.effect||v.joining)return false
     const r=v.actor.clip.rest?.(v.local)
     disengage()
     yawned=false;wanted=null;peekAt=-Infinity
     if(!r||!(r.sink>.05||r.age>30))return false
     v.actor.input(v.local)
     dirty=true
     request()
     return true
   },
   pet(opts){
     if(dead||closed||lost||paused||doc.hidden||reduced())return false
     if(running())advance(win.performance.now())
     const v=show.inspect(time)
     if(blocked)return false
     if(v.id==='sleep'){rouse(true);yawned=false;return true}
     if(v.id!=='daily'||v.effect||v.joining)return false
     wanted=null;yawned=false
     if(!v.actor.pet?.(v.local,opts))return false
     disengage()
     if(v.actor.clip.rest(v.local).sink<.08){
       v.actor.input(v.local)
       if(opts?.hide){
         gesture('shy',1.7)
         if(time>=cool)peekAt=time+5.35
       }
       else if(!opts?.consecutive)gesture('tuft',1.7)
     }
     dirty=true
     request()
     return true
   },
   compact(){
     if(dead||closed||lost||paused||doc.hidden||reduced())return false
     if(running())advance(win.performance.now())
     const v=show.inspect(time)
     if(v.effect||!activeBeat(v.id)||time-compactAt<2)return false
     compactAt=time
     dirty=true
     request()
     return true
   },
   reduce(value=null){preference=value===null?null:!!value;system()},
   theme(value=false){const next=!!value;if(dark===next)return;dark=next;api.setDark?.(dark);dirty=true;request()},
   size(tier='standard'){const next=Object.hasOwn(sizeCaps,tier)?tier:'standard';if(sizeTier===next)return;sizeTier=next;layout()},
   pause(value=true){paused=value;if(paused){cancelWarm();play=fresh();direction=null}else if(loaded)scheduleWarm(160);restart()},
   close(value=true){
     closed=value;if(closed)cancelWarm();else if(loaded)scheduleWarm(160);view.style.display=value||lost?'none':'block';restart()
   },
   status(){return {time,frames,pose,drawnAt,side,size:sizeTier,compact:side<=88,dark,night,plates:{success:api.hasPlate?.('success')!==false,failure:api.hasPlate?.('failure')!==false,ext:api.hasPlate?.('ext')!==false},visible,closed,dead,paused,lost,running:running(),reduced:reduced(),state:desk.tick(time)}},
   destroy(){
     if(dead)return
     dead=true;liveControllers.delete(controller);cancel();cancelWarm();resize.disconnect();intersection.disconnect()
     media.removeEventListener('change',system);doc.removeEventListener('visibilitychange',visibility)
     view.removeEventListener('webglcontextlost',failure);view.remove();api.dispose();attached.delete(anchor)
   }
 }
 attached.set(anchor,controller);liveControllers.add(controller)
 for(const k of availablePlates)if(sharedPlates[k]&&!api.hasPlate?.(k))controller.hydrate(k,sharedPlates[k])
 return controller
}

root.Keke5=Object.freeze({create,mount,hydrate,availablePlates});
})(globalThis);
return globalThis.Keke5;
}
