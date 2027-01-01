// Draws one mouth with WebGL. No library. new Mouth3D(canvas, DATA)
const dec=(s,T)=>{const b=atob(s),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return T===Uint8Array?u:new T(u.buffer)};
let SHAPES=null;
function shapes(D){if(SHAPES)return SHAPES;const q=dec(D.q,Uint16Array),comp=dec(D.comp,Uint8Array),low=null,n=D.n,P={},r=dec(D.poses.rest,Int16Array),R=new Float32Array(n*3);
  for(let i=0;i<n*3;i++)R[i]=r[i]/100;for(const k in D.poses){if(k==='rest'){P[k]=R;continue}const d=dec(D.poses[k],Int16Array),a=new Float32Array(n*3);for(let i=0;i<n*3;i++)a[i]=R[i]+d[i]/100;P[k]=a}
  const t=new Uint16Array(q.length/4*6);for(let i=0,j=0;i<q.length;i+=4){t[j++]=q[i];t[j++]=q[i+1];t[j++]=q[i+2];t[j++]=q[i];t[j++]=q[i+2];t[j++]=q[i+3]}
  const S=SHAPES={n,t,comp,P,R,D};S.row=rows(S,D.li);S.molar=D.li;for(let i=0;i<n;i++)if(S.row[i]===1&&comp[i]===4&&R[i*3+2]<R[S.molar*3+2])S.molar=i;S.H=heights(S,R);
  // tip: how much a tongue point follows the tip; jf: how much it rides on the jaw (floor of the mouth 1, back of the tongue 0)
  S.tip=new Float32Array(n);S.jf=dec(D.jf,Uint8Array);const sm=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)};for(let i=0;i<n;i++)if(comp[i]===5&&R[i*3+1]>-9){const z=R[i*3+2];S.tip[i]=sm((z+24)/20)*(R[i*3+1]<-7.4&&z>-14?0:1)}
  // a little more flesh between the lower lip and the chin (the owner's sketch), in the head itself, so every view has it
  for(const k in P)for(let i=0;i<n;i++)if(comp[i]<2&&R[i*3+2]>-12&&R[i*3+1]<-1){const x=R[i*3]/15,y=(R[i*3+1]+13)/5.5;P[k][i*3+2]+=1.9*sm((-1-R[i*3+1])/6)*Math.exp(-(x*x+y*y)/2)}
  const k=(m,f)=>f(...[-3.5,-3,3,3.5].map(x=>f(...[2.5,3,3.5,4,4.5].map(z=>{const y=m[cell(x,z)];return Math.abs(y)>900?(f===Math.min?1e3:-1e3):y}))));S.up4=S.comp.map?Uint8Array.from({length:S.n},(_,i)=>S.comp[i]===4&&Math.abs(S.P.r[i*3+1]-S.P.rest[i*3+1])<.3?1:0):0;S.edge={up:k(S.H.up,Math.min),lo:k(S.H.lo,Math.max)};return S}
const VS=`precision highp float;attribute vec3 p,nn,c;attribute vec2 k;uniform mat3 rot;uniform highp float side;uniform float asp,zoom,cutv;uniform highp float whole;uniform vec3 mid;varying vec3 N,C,W,M;varying vec2 K;varying float F;
void main(){vec3 q=rot*(p-mid);M=p;W=p;N=rot*nn;C=c;K=k;F=mix(length((p.xy-vec2(0.,-1.))/vec2(44.,36.)),length(vec2(p.x/50.,max(abs(p.y-2.)-26.,0.)/30.)),side);F=mix(F,max(max(abs(p.y-2.)-26.,0.)/30.,.66+.34*(abs(p.x)-50.)/16.),whole); // whole face in profile: the cheek stays

float w=1.-q.z/420.;gl_Position=vec4(q.x*zoom/asp,q.y*zoom,cutv>2.5&&cutv<3.5?.9995*w:2.802*w-2.445,w);if(cutv>4.5)gl_Position=vec4((p.z+25.)/75.,(p.y-5.)/75.,.9999,1.);}`;
const FS=`precision highp float;varying vec3 N,C,W,M;varying vec2 K;varying float F;uniform vec3 bg;uniform float cutv,open,side,bite,shade;uniform highp float whole;uniform sampler2D pic;uniform vec3 room;
void main(){if(cutv>1.5&&cutv<3.5){vec4 t=texture2D(pic,vec2((M.z+100.)/150.,(M.y+70.)/150.));if(t.a<.42||(cutv<2.5&&t.a<.75))discard;gl_FragColor=vec4(mix(bg,t.rgb/t.a,1.),1.);return;}if(cutv>4.5){gl_FragColor=vec4(bg,1.-open);return;}if(cutv>.5&&cutv<1.5&&(M.x>.4||(K.y>.5&&M.x>(K.x>.7?.0:-.6))))discard;if((cutv<.5||cutv>3.5)&&K.y>.01&&M.x>-12.&&M.z<mix(-90.,-33.,min(1.,side*1.7)))discard;if(whole>0.&&K.y>.01&&M.z<mix(-60.,-20.,whole))discard;float plain=cutv>.5&&cutv<1.5&&K.y>.9&&K.y<1.1&&K.x<.525?1.:0.;vec3 n=N/max(length(N),1e-6);if(n.z<0.&&K.y<.5)n=-n;
float d=max(dot(n,normalize(vec3(-.35,.55,.85))),0.),f=max(dot(n,normalize(vec3(.6,.1,.7))),0.),up=.5+.5*n.y;
vec3 h=normalize(vec3(-.35,.55,1.85));float sp=pow(max(dot(n,h),0.),mix(18.,70.,K.x));
vec3 col=C*(.36+.54*d+.24*f+.10*up)+vec3(1.,.97,.93)*sp*mix(.05,.42,K.x);
col=mix(col,col*vec3(1.06,.93,.90),(1.-d)*.5);
float inside=min(K.y,1.);float dark=mix(1.,(cutv>.5&&cutv<1.5?.86:smoothstep(-26.,7.,W.z)),step(.01,inside));col*=mix(1.,.10+.90*dark,inside);
if(K.y>.5&&K.x>.62&&K.x<.7)col*=mix(mix(.16,1.,smoothstep(-5.,5.,M.z)),1.,1.-shade); // the tongue lies in shade behind the teeth, its tip between them is bright
if(bite>0.&&K.y<.5)col*=1.-bite*.6*smoothstep(-1.9,.5,M.y)*(1.-smoothstep(1.6,2.4,M.y))*(1.-smoothstep(13.,21.,abs(M.x)))*smoothstep(9.5,7.,M.z); // f: soft shadow of the teeth on the lower lip
float a=1.-smoothstep(.66,1.,F);a*=mix(1.,smoothstep(-47.,-30.,M.z),side);a=mix(a,1.,step(.5,inside));vec3 lit=pow(max(col,0.),vec3(.92));if(cutv>.5&&cutv<1.5&&K.x>.7&&K.y>.5)lit=mix(lit,vec3(.99,.97,.92),.45*smoothstep(.7,.95,K.x));if(cutv>.5&&cutv<1.5&&K.y>1.5)lit=room;if(a<.004)lit=bg;gl_FragColor=vec4(mix(mix(bg,lit,a),room,plain),cutv>3.5?1.-open:1.);}`;
const ROOM=[.53,.30,.29];
const STOPS=[[[.96,.80,.72],[.87,.57,.54]],[[.93,.75,.65],[.84,.53,.49]],[[.78,.57,.44],[.71,.43,.38]],[[.60,.41,.31],[.64,.34,.31]],[[.44,.29,.22],[.57,.28,.26]],[[.30,.20,.16],[.52,.24,.23]]];
// The Reader's place colors along the roof of the mouth: color, where it starts on the lower and on the upper edge (mm, z)
const PLACES=[[2,9,9],[3,-1.9,.6],[4,-3.7,-2],[6,-7.8,-12],[7,-39,-38],[8,-57.6,-58]],place=i=>Mouth3D.natural?(i?'#d68f88':Mouth3D.lip):getComputedStyle(document.documentElement).getPropertyValue('--c'+i).trim();
// The roof in the middle: the 3D head's own gum and hard palate, then this project's soft palate
const ROOF=[[3.8,5.5],[0,5.8],[-5.4,7.4],[-10.7,11.8],[-15.1,15.5],[-20.8,19.3],[-28.2,20.8],[-37,20.9],[-48,18.6],[-60,17.6],[-73.5,13.2],[-77.5,16]],ROOFTOP=[[4.5,8.5],[3.4,17],[-1,24.3],[-20,27.5],[-39,27.5],[-53,27.5],[-65,26.4],[-73,24.2],[-77,20.4],[-77.5,16]];
const EDGE=(a=>{const o=[];for(let i=0;i<a.length-1;i++)for(let k=0;k<8;k++){const t=k/8,g=j=>a[Math.max(0,Math.min(a.length-1,j))],[A,B,C,D]=[g(i-1),g(i),g(i+1),g(i+2)];o.push([0,1].map(m=>.5*(2*B[m]+(C[m]-A[m])*t+(2*A[m]-5*B[m]+4*C[m]-D[m])*t*t+(3*B[m]-A[m]-3*C[m]+D[m])*t*t*t)))}o.push(a.at(-1));return o})([[-81.5,-130],[-81.5,-40],[-81.5,-4],[-81.3,12],[-79.5,26],[-73,39],[-58,48.5],[-38,52.8],[-18,53.6],[2,52],[20,48.5],[40,45],[64,42.5]]);
// the same two lines with the soft palate lowered (m, n, ng and quiet breathing), drawn by us
const ROOFLOW=[...ROOF.slice(0,8),[-47,17.5],[-56,11.5],[-64,1],[-67,-1]],TOPLOW=[...ROOFTOP.slice(0,5),[-51,24.5],[-60,17],[-66,8],[-68,2],[-67,-1]];
// skin color from 0 (lightest) to 1 (darkest)
const tones=v=>{const x=Math.max(0,Math.min(1,v))*(STOPS.length-1),i=Math.min(STOPS.length-2,Math.floor(x)),t=x-i;return STOPS[i].map((c,a)=>c.map((m,b)=>m+(STOPS[i+1][a][b]-m)*t))};
// Height maps of the teeth and gums at rest, half a millimetre per cell: the lower row from above, the upper row from below.
// The tongue may never go under the first or over the second. The lower one travels with the jaw.
const GX=-34,GZ=-62,GW=137,GH=161;
function heights(S,p,want){const up=new Float32Array(GW*GH).fill(1e3),lo=new Float32Array(GW*GH).fill(-1e3),t=S.t;for(let i=0;i<t.length;i+=3){const v=[t[i],t[i+1],t[i+2]];if(v.some(a=>S.row[a]===0))continue;const u=S.row[v[0]]===2,[a,b,c]=v.map(j=>[(p[j*3]-GX)*2,p[j*3+1],(p[j*3+2]-GZ)*2]),d=(b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0]);if(Math.abs(d)<1e-6)continue;
  for(let x=Math.max(0,Math.ceil(Math.min(a[0],b[0],c[0])));x<=Math.min(GW-1,Math.max(a[0],b[0],c[0]));x++)for(let z=Math.max(0,Math.ceil(Math.min(a[2],b[2],c[2])));z<=Math.min(GH-1,Math.max(a[2],b[2],c[2]));z++){const m=((x-a[0])*(c[2]-a[2])-(z-a[2])*(c[0]-a[0]))/d,n=((b[0]-a[0])*(z-a[2])-(b[2]-a[2])*(x-a[0]))/d;if(m<-.01||n<-.01||m+n>1.01)continue;const y=a[1]+m*(b[1]-a[1])+n*(c[1]-a[1]),k=z*GW+x;if(u)up[k]=Math.min(up[k],y);else lo[k]=Math.max(lo[k],y)}}
  // in front of the lower teeth, below their edges, belongs to the lips: the tongue only gets there over the top
  for(let x=0;x<GW;x++){if(Math.abs(GX+x/2)>14)continue;let z=GH-1;while(z>=0&&lo[z*GW+x]<-900)z--;if(z<0)continue;let top=-1e3;for(let j=0;j<10;j++)top=Math.max(top,lo[(z-j)*GW+x]);for(let j=z;j<GH;j++)lo[j*GW+x]=top}return{up,lo}}
const cell=(x,z)=>{const a=Math.round((x-GX)*2),b=Math.round((z-GZ)*2);return a<0||b<0||a>=GW||b>=GH?-1:b*GW+a};
// which row a tooth or gum point belongs to: 1 lower, 2 upper, 0 neither
function rows(S,li){const n=S.n,t=S.t,near=Array.from({length:n},()=>[]),row=new Uint8Array(n),hard=i=>S.comp[i]===3||S.comp[i]===4;for(let i=0;i<t.length;i+=3)for(const[a,b]of[[0,1],[1,2],[2,0]]){const u=t[i+a],w=t[i+b];if(hard(u)&&hard(w)){near[u].push(w);near[w].push(u)}}for(let i=0;i<n;i++)if(hard(i))row[i]=2;const st=[li];row[li]=1;while(st.length)for(const b of near[st.pop()])if(row[b]!==1){row[b]=1;st.push(b)}return row}
class Mouth3D{
  // how far the jaw has moved, as a straight line from the front teeth to the back teeth
  jaw(){const S=this.S,p=this.pos,f=S.D.li,b=S.molar,m=(i,c)=>p[i*3+c]-S.R[i*3+c],zf=S.R[f*3+2],zb=S.R[b*3+2];return z=>{const u=Math.max(0,Math.min(1,(zf-z)/(zf-zb)));return[1,2].map(c=>m(f,c)*(1-u)+m(b,c)*u)}}
  static front=15; // degrees: how far the portrait end of the slider is already turned (the owner, 1 Jan 2027)
  // The change from lips to slice in real degrees of head turn (0 facing us, 90 profile): starts, near half gone, slider rests again. the owner, 1 Jan 2027: 5 degrees earlier than before (53.25, 56.25, 57.75).
  static change=[48.25,51.25,52.75];
  static at(i){return(this.change[i]-this.front)/(90-this.front)}
  // cut: null follows the turn; 0 (whole face) to 1 (near half off) overrides it at any angle (the owner, 1 Jan 2027, for trying out)
  cut=null;
  constructor(cv,D,o={}){this.cv=cv;this.S=shapes(D);const S=this.S;const g=this.g=cv.getContext('webgl',{antialias:true,preserveDrawingBuffer:true});if(!g)throw Error('no webgl');
    const sh=(t,s)=>{const x=g.createShader(t);g.shaderSource(x,s);g.compileShader(x);if(!g.getShaderParameter(x,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(x));return x};
    const pr=this.pr=g.createProgram();g.attachShader(pr,sh(g.VERTEX_SHADER,VS));g.attachShader(pr,sh(g.FRAGMENT_SHADER,FS));g.linkProgram(pr);g.useProgram(pr);
    this.pos=new Float32Array(S.P.rest);this.nor=new Float32Array(S.n*3);this.b={};for(const k of ['p','nn','c','k'])this.b[k]=g.createBuffer();
    const e=g.createBuffer();g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,e);g.bufferData(g.ELEMENT_ARRAY_BUFFER,S.t,g.STATIC_DRAW);
    const k=new Float32Array(S.n*2);for(let i=0;i<S.n;i++){const c=S.comp[i];k[i*2]=[.05,.55,.5,.6,1,.65][c];k[i*2+1]=c===3&&S.R[i*3+1]>2.5?2:c>=2?1:0}this.put('k',k,2,g.STATIC_DRAW);
    this.u=n=>g.getUniformLocation(pr,n);this.bg=o.bg||[1,1,1];this.tone(o.tone??.4);g.enable(g.DEPTH_TEST);this.turn=0;this.flat=document.createElement('canvas');this.flat.width=this.flat.height=1024;this.tex=g.createTexture();g.bindTexture(g.TEXTURE_2D,this.tex);for(const[a,b]of[[g.TEXTURE_MIN_FILTER,g.LINEAR],[g.TEXTURE_MAG_FILTER,g.LINEAR],[g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE],[g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE]])g.texParameteri(g.TEXTURE_2D,a,b);this.quad=g.createBuffer();g.bindBuffer(g.ARRAY_BUFFER,this.quad);g.bufferData(g.ARRAY_BUFFER,new Float32Array([.4,-70,-100,.4,-70,50,.4,80,-100,.4,80,50]),g.STATIC_DRAW)}
  put(n,a,s,m){const g=this.g,l=g.getAttribLocation(this.pr,n);g.bindBuffer(g.ARRAY_BUFFER,this.b[n]);g.bufferData(g.ARRAY_BUFFER,a,m);g.enableVertexAttribArray(l);g.vertexAttribPointer(l,s,g.FLOAT,false,0,0)}
  // Take teeth out: each tooth of the upper jaw whose middle lies within `far` mm of the center shrinks into a smooth patch of gum
  gap(far){const S=this.S,t=S.t,near=Array.from({length:S.n},()=>new Set());for(let i=0;i<t.length;i+=3)for(const[a,b]of[[0,1],[1,2],[2,0]]){near[t[i+a]].add(t[i+b]);near[t[i+b]].add(t[i+a])}
    const seen=new Set();this.out=[];this.bare=new Set();for(let i=0;i<S.n;i++){if(S.comp[i]!==4||seen.has(i))continue;const T=[i];seen.add(i);for(const a of T)for(const b of near[a])if(S.comp[b]===4&&!seen.has(b)){seen.add(b);T.push(b)}
      const m=c=>T.reduce((s,a)=>s+S.R[a*3+c],0)/T.length;if(m(1)<0||Math.abs(m(0))>far)continue;const ring=T.filter(a=>[...near[a]].some(b=>S.comp[b]===3)),R=new Set(ring);this.out.push({ring,inner:T.filter(a=>!R.has(a))});T.forEach(a=>this.bare.add(a))}
    const k=new Float32Array(S.n*2);for(let i=0;i<S.n;i++){const c=this.bare.has(i)?3:S.comp[i];k[i*2]=[.05,.55,.5,.6,1,.65][c];k[i*2+1]=c===3&&S.R[i*3+1]>2.5&&!this.bare.has(i)?2:c>=2?1:0}this.put('k',k,2,this.g.STATIC_DRAW);this.tone(this.toneNo);return this.out.length}
  tone(t){this.toneNo=t;const[s,l]=tones(t),S=this.S,c=new Float32Array(S.n*3),K=[s,l,[.62,.25,.25],[.80,.42,.42],[.96,.93,.86],[.90,.50,.52]];for(let i=0;i<S.n;i++)c.set(K[this.bare?.has(i)?3:S.comp[i]],i*3);this.put('c',c,3,this.g.STATIC_DRAW)}
  // Where the evened tongue would reach into the roof or the upper teeth, a wide stretch of it ducks, so the arc stays an arc.
  duck(){const S=this.S,p=this.pos,T=S.D.top,q=T.map(t=>[p[t*3+2],p[t*3+1]]),s=[0];for(let i=1;i<q.length;i++)s.push(s[i-1]+Math.hypot(q[i][0]-q[i-1][0],q[i][1]-q[i-1][1]));
    const need=q.map(([z,y])=>{if(z<-45||z>5)return 0;let d=0;for(const x of[0,1]){const k=cell(x,z);if(k>=0){const e=y+S.H.up[k]*-1+.1;if(e>0&&e<12)d=Math.max(d,e)}}return d});if(Math.max(...need)<.12)return false;
    const d=q.map((_,i)=>{let m=0;for(let j=0;j<q.length;j++)m=Math.max(m,need[j]*Math.exp(-((s[i]-s[j])**2)/2/49));return m});
    for(const[i,k,f]of S.ride)p[i*3+1]-=d[k]*f;return true}
  // Between two sounds the back of the tongue can get a shoulder where one hump leaves and the next one comes. One smooth arc instead: waves shorter than 36 mm go, tip and root stay.
  calm(){const S=this.S,p=this.pos,T=S.D.top,N=81;if(!S.even){
      const A=[...Array(N)].map((_,i)=>{const r=new Float64Array(2*N);r[i]=i<2||i>N-3?60:1;r[N+i]=r[i];return r}),l=(36/6.2832)**6,c=[-1,3,-3,1];
      for(let i=0;i+3<N;i++)for(let a=0;a<4;a++)for(let b=0;b<4;b++)A[i+a][i+b]+=l*c[a]*c[b];
      for(let i=0;i<N;i++){const d=A[i][i];for(let k=i;k<2*N;k++)A[i][k]/=d;for(let j=0;j<N;j++)if(j!==i){const f=A[j][i];if(f)for(let k=i;k<2*N;k++)A[j][k]-=f*A[i][k]}}
      S.even=A.map(r=>r.slice(N));S.ride=[];for(let i=0;i<S.n;i++)if(S.comp[i]===5){const q=T.map(t=>Math.hypot(S.R[i*3+1]-S.R[t*3+1],S.R[i*3+2]-S.R[t*3+2])),m=Math.min(...q),k=q.indexOf(m),x=Math.max(0,Math.min(1,(m-3)/14));S.ride.push([i,k,1-x*x*(3-2*x)])}}
    const q=T.map(t=>[p[t*3+2],p[t*3+1]]),s=[0];for(let i=1;i<q.length;i++)s.push(s[i-1]+Math.hypot(q[i][0]-q[i-1][0],q[i][1]-q[i-1][1]));const L=s.at(-1),at=(S_,Q,x)=>{let i=1;while(i<S_.length-1&&S_[i]<x)i++;const f=(x-S_[i-1])/(S_[i]-S_[i-1]||1);return[0,1].map(m=>Q[i-1][m]*(1-f)+Q[i][m]*f)};
    const u=[...Array(N)].map((_,i)=>L*i/(N-1)),g=u.map(x=>at(s,q,x)),e=S.even.map(r=>[0,1].map(m=>{let a=0;for(let j=0;j<N;j++)a+=r[j]*g[j][m];return a}));
    const d=q.map((a,i)=>{const b=at(u,e,s[i]),x=Math.max(0,Math.min(1,(s[i]-1)/8)),w=x*x*(3-2*x);return[(b[0]-a[0])*w,(b[1]-a[1])*w]});
    for(const[i,k,f]of S.ride){p[i*3+2]+=d[k][0]*f;p[i*3+1]+=d[k][1]*f}}
  // The lower lip never goes through the upper teeth (the owner, 1 Jan 2027). Nor does it drop clear of them: where its path would cross their edges it is
  // pressed down just to the edge, softly and with the lip around it, so it slides along the edges until jaw and lip part from the teeth by themselves.
  slide(){const S=this.S,p=this.pos,G=.5,X=x=>Math.round(x/G)+34,Z=z=>Math.round(z/G)+10,NX=69,NZ=33;
    if(!S.under){const u=new Float32Array(NX*NZ).fill(99),R=S.R,t=S.t;for(let i=0;i<t.length;i+=3){const q=[0,1,2].map(k=>t[i+k]*3);if(!q.every(a=>S.comp[a/3]===4&&Math.abs(R[a])<16)||!q.some(a=>S.comp[a/3]===4&&S.up4[a/3]))continue;
        const n=12;for(let a=0;a<=n;a++)for(let b=0;b<=n-a;b++){const v=[0,1,2].map(k=>(R[q[0]+k]*(n-a-b)+R[q[1]+k]*a+R[q[2]+k]*b)/n),j=Z(v[2]);if(j<0||j>=NZ)continue;for(let d=-1;d<2;d++){const i=X(v[0])+d;if(i>=0&&i<NX)u[i*NZ+j]=Math.min(u[i*NZ+j],v[1])}}}
      for(let i=0;i<NX;i++)for(const[a,b,c]of[[1,NZ,1],[NZ-2,-1,-1]])for(let j=a;j!==b;j+=c)u[i*NZ+j]=Math.min(u[i*NZ+j],u[i*NZ+j-c]+G);
      S.under=u;S.low=[];for(let i=0;i<S.n;i++)if(S.comp[i]<3&&S.P.r[i*3+1]<.5)S.low.push(i);const L=new Set(S.low);S.lipT=[];for(let i=0;i<t.length;i+=3){const q=[t[i],t[i+1],t[i+2]];if(q.every(a=>L.has(a)&&S.comp[a]>0&&Math.abs(R[a*3])<17&&S.P.r[a*3+1]>-9))S.lipT.push(q)}}
    const P=[[1,0,0],[0,1,0],[0,0,1],[.5,.5,0],[0,.5,.5],[.5,0,.5],[1/3,1/3,1/3],[.6,.2,.2],[.2,.6,.2],[.2,.2,.6]];let most=0;
    for(let go=0;go<4;go++){const hit=[];for(const q of S.lipT)for(const f of P){const v=[0,1,2].map(c=>p[q[0]*3+c]*f[0]+p[q[1]*3+c]*f[1]+p[q[2]*3+c]*f[2]),a=v[0]/G+34,b=v[2]/G+10,i=Math.floor(a),j=Math.floor(b);if(i<0||i>NX-2||j<0||j>NZ-2)continue;const e=a-i,h=b-j,U=S.under,o=i*NZ+j,d=v[1]-(U[o]*(1-e)+U[o+NZ]*e)*(1-h)-(U[o+1]*(1-e)+U[o+NZ+1]*e)*h;if(d>.02)hit.push([v[0],v[1],v[2],d])}
      if(!hit.length)break;for(const i of S.low){const a=i*3;let m=0;for(const h of hit){const q=(p[a]-h[0])**2+(p[a+1]-h[1])**2*.5+(p[a+2]-h[2])**2;if(q<80)m=Math.max(m,h[3]*Math.exp(-q/24))}p[a+1]-=m;most=Math.max(most,m)}}
    return most}
  mix(w,tw=w){let hover=0,part=0;const th=tw.th||0;if(th>0&&th<1){const x=Math.max(0,(th-.4)/.6),b=x*x*(3-2*x),o={};for(const k in tw)o[k]=k==='th'?b:tw[k]*(1-b)/(1-th);tw=o;hover=Math.min(1,th/.4);hover=hover*hover*(3-2*hover)*(1-b);if(b>=1)hover=0;part=b}this.w=w;this.tw=tw;const S=this.S,p=this.pos;const op=this.open=this.cut??Mouth3D.gone(this.turn);const put=(w,want)=>{const ks=Object.keys(w).filter(k=>w[k]>0);for(let i=0;i<S.n;i++){if((S.comp[i]===5)!==want)continue;let x=0,y=0,z=0;for(const k of ks){const a=S.P[k],m=w[k];x+=a[i*3]*m;y+=a[i*3+1]*m;z+=a[i*3+2]*m}p[i*3]=x;p[i*3+1]=y;p[i*3+2]=z}};put(w,false);put(tw,true);for(const{ring,inner}of this.out||[]){const m=[0,1,2].map(c=>ring.reduce((s,a)=>s+p[a*3+c],0)/ring.length);for(const a of inner)p.set(m,a*3)}
    this.pressed=this.slide();
    // the floor of the mouth goes with the jaw as it is now
    {const f=S.D.li*3,o=S.D.tongue0;let dy=p[f+1],dz=p[f+2];for(const k in tw){dy-=S.P[k][f+1]*tw[k];dz-=S.P[k][f+2]*tw[k]}for(let i=0;i<S.jf.length;i++){const w=S.jf[i]/255;p[(o+i)*3+1]+=dy*w;p[(o+i)*3+2]+=dz*w}}
    // on the way to th and back, the tip waits in the open mouth, halfway between the rows of teeth
    if(hover>0){const[dy]=this.jaw()(3),y=(S.edge.up+S.edge.lo+dy)/2,a=S.D.top[0]*3,was=c=>(p[a+c]-part*S.P.th[a+c])/(1-part),my=(y-was(1))*hover,mz=(-1.5-was(2))*hover;for(let i=0;i<S.n;i++)if(S.tip[i]>0){p[i*3+1]+=my*S.tip[i];p[i*3+2]+=mz*S.tip[i]}}
    this.calm();for(let i=0;i<2;i++)if(this.duck())this.calm();this.duck();
    const t=S.t,n=this.nor.fill(0);for(let i=0;i<t.length;i+=3){const a=t[i]*3,b=t[i+1]*3,c=t[i+2]*3,ux=p[b]-p[a],uy=p[b+1]-p[a+1],uz=p[b+2]-p[a+2],vx=p[c]-p[a],vy=p[c+1]-p[a+1],vz=p[c+2]-p[a+2],x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx;for(const j of[a,b,c]){n[j]+=x;n[j+1]+=y;n[j+2]+=z}}
    this.put('p',p,3,this.g.DYNAMIC_DRAW);this.put('nn',n,3,this.g.DYNAMIC_DRAW);if(op>0)this.paint();this.draw()}
  draw(){const g=this.g,cv=this.cv,d=Math.min(devicePixelRatio||1,2),W=Math.round(cv.clientWidth*d),H=Math.round(cv.clientHeight*d);if(cv.width!==W||cv.height!==H){cv.width=W;cv.height=H}
    g.viewport(0,0,W,H);g.clearColor(...this.bg,1);g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);const a=-(Mouth3D.front+(90-Mouth3D.front)*this.turn)*Math.PI/180,b=0,ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b);
    g.uniformMatrix3fv(this.u('rot'),false,[ca,sb*sa,-cb*sa,0,cb,sb,sa,-sb*ca,cb*ca]);const asp=W/H;g.uniform1f(this.u('asp'),asp);const t=this.turn,sd=Math.min(1,t/.75),e=sd*sd*(3-2*sd),op=this.open=this.cut??Mouth3D.gone(t),L=(x,y)=>x+(y-x)*e;g.uniform1f(this.u('side'),e);{const d=Mouth3D.front+(90-Mouth3D.front)*t,z=Math.max(0,Math.min(1,(d-52)/16));g.uniform1f(this.u('whole'),this.cut===null?0:z*z*(3-2*z)*(1-op))}{const z=Math.max(0,Math.min(1,(Mouth3D.at(0)-.01-t)/.2));g.uniform1f(this.u('shade'),z*z*(3-2*z)*(1-Math.min(1,op*4))); // only for the face seen from the front; gone at half the turn, before the cut slice comes (the owner, 1 Jan 2027)
    const q=Math.max(0,((this.w.f||0)-.4)/.6);g.uniform1f(this.u('bite'),q*q*(3-2*q))}g.uniform1f(this.u('open'),op);g.uniform3fv(this.u('room'),ROOM);g.uniform3fv(this.u('mid'),[0,L(this.level?.()??-1,-3),L(0,-27)]);g.uniform1f(this.u('zoom'),this.zoomNow=this.scale?.()||(this.wide?asp/this.wide:L(1/36*Math.min(1,asp*36/44)*1.02,Math.min(asp/62,1/65))));g.uniform3fv(this.u('bg'),this.bg);const all=()=>g.drawElements(g.TRIANGLES,this.S.t.length,g.UNSIGNED_SHORT,0),part=v=>g.uniform1f(this.u('cutv'),v);if(!op){part(0);all();this.mark(1);return}
    part(1);all();this.plane(part);if(op<1){part(4);g.clear(g.DEPTH_BUFFER_BIT);g.colorMask(false,false,false,false);all();g.colorMask(true,true,true,true);g.depthFunc(g.LEQUAL);g.enable(g.BLEND);g.blendFuncSeparate(g.SRC_ALPHA,g.ONE_MINUS_SRC_ALPHA,g.ONE,g.ONE);all();this.plane(part,5);part(4);g.disable(g.BLEND);g.depthFunc(g.LESS)}this.mark(1-op)}
  // Voice in the front view and the whole face (the owner, 1 Jan 2027): the small bar with three arcs on both sides, at the bottom edge, the same at every angle.
  // No air marks there: with the mouth open the air comes out of it, with the mouth closed out of the nose. Once the inside shows, the marks at the neck take over.
  mark(o){const s=this.signs;if(!s||o<.02||Mouth3D.showVoice===false)return;const g=this.g,W=this.cv.width,H=this.cv.height,d=W/(this.cv.clientWidth||W),in1=v=>Math.max(0,Math.min(1,v||0)),v=in1(s.voice),night=this.bg[0]+this.bg[1]+this.bg[2]<1.2,A=172,B=56,Q=3;
    if(!this.mk){const sh=(t,x)=>{const a=g.createShader(t);g.shaderSource(a,x);g.compileShader(a);return a},p=g.createProgram();g.attachShader(p,sh(g.VERTEX_SHADER,'attribute vec2 q;uniform vec4 at;varying vec2 u;void main(){u=q;gl_Position=vec4(at.xy+q*at.zw,0.,1.);}'));g.attachShader(p,sh(g.FRAGMENT_SHADER,'precision mediump float;varying vec2 u;uniform sampler2D pic;uniform float o;void main(){gl_FragColor=texture2D(pic,u)*o;}'));g.linkProgram(p);
      const c=document.createElement('canvas');c.width=A*Q;c.height=B*Q;const t=g.createTexture();g.bindTexture(g.TEXTURE_2D,t);for(const[a,b]of[[g.TEXTURE_MIN_FILTER,g.LINEAR],[g.TEXTURE_MAG_FILTER,g.LINEAR],[g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE],[g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE]])g.texParameteri(g.TEXTURE_2D,a,b);const q=g.createBuffer();g.bindBuffer(g.ARRAY_BUFFER,q);g.bufferData(g.ARRAY_BUFFER,new Float32Array([0,0,1,0,0,1,1,1]),g.STATIC_DRAW);this.mk={p,c,t,q}}
    const{p,c:cv,t,q}=this.mk,c=cv.getContext('2d'),col=night?'#4fe0d0':'#007f77',x=A/2,y=33,pill=(a,b,w,h,r)=>{const P=new Path2D();P.roundRect(x+a,y+b,w,h,r);return P};c.setTransform(Q,0,0,Q,0,0);c.clearRect(0,0,A,B);c.lineCap=c.lineJoin='round';
    if(v<.99){c.globalAlpha=1-v;c.fillStyle=night?'#a58373':'#c9a090';for(const a of[-27+v*10,10-v*10])c.fill(pill(a,-5,17,11,5.5))}
    if(v>.01){for(const e of[0,Math.PI])for(let i=0;i<3;i++){c.globalAlpha=v*[1,.75,.5][i]*(s.still?1:.84+.16*Math.cos(s.clock*5-i*1.5));c.strokeStyle=col;c.lineWidth=5;c.beginPath();c.arc(x,y,44+i*15,e?e-.27:-.36,e?e+.36:.27);c.stroke()}
      c.globalAlpha=v;c.fillStyle=col;c.fill(pill(-27.5,-10,55,20.5,10));c.save();c.clip(pill(-21,-10,42,20.5,6));const P=new Path2D(),w=s.still?0:(s.clock*16)%17;for(let i=-1;i<4;i++){const a=x+i*17-17-w;P.moveTo(a,y);P.quadraticCurveTo(a+4.3,y-8,a+8.5,y);P.quadraticCurveTo(a+12.8,y+8,a+17,y)}c.strokeStyle=night?'#0c3a37':'#fff';c.lineWidth=3.2;c.stroke(P);c.restore()}c.globalAlpha=1;
    const k=Math.max(.7,Math.min(1.15,Math.min(W,H)/d/374))*d,w=2*A*k/W,h=2*B*k/H;g.useProgram(p);g.bindTexture(g.TEXTURE_2D,t);g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL,true);g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,cv);
    g.uniform4f(g.getUniformLocation(p,'at'),-w/2,-1,w,h);g.uniform1f(g.getUniformLocation(p,'o'),o);const l=g.getAttribLocation(p,'q');g.bindBuffer(g.ARRAY_BUFFER,q);g.enableVertexAttribArray(l);g.vertexAttribPointer(l,2,g.FLOAT,false,0,0);g.disable(g.DEPTH_TEST);g.enable(g.BLEND);g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);g.drawArrays(g.TRIANGLE_STRIP,0,4);
    g.disable(g.BLEND);g.enable(g.DEPTH_TEST);g.useProgram(this.pr);g.bindTexture(g.TEXTURE_2D,this.tex);for(const[b,n]of[['p',3],['nn',3],['c',3],['k',2]]){const a=g.getAttribLocation(this.pr,b);g.bindBuffer(g.ARRAY_BUFFER,this.b[b]);g.enableVertexAttribArray(a);g.vertexAttribPointer(a,n,g.FLOAT,false,0,0)}}
  plane(part,only){const g=this.g,at=n=>g.getAttribLocation(this.pr,n);part(only||2);for(const k of['nn','c','k'])g.disableVertexAttribArray(at(k));g.bindBuffer(g.ARRAY_BUFFER,this.quad);g.vertexAttribPointer(at('p'),3,g.FLOAT,false,0,0);/* everything kept lies behind the slice, so it goes on top: edge pixels of the far half showed as dotted lines on the tongue */if(!only)g.depthFunc(g.ALWAYS);g.drawArrays(g.TRIANGLE_STRIP,0,4);if(!only){g.depthFunc(g.LESS);part(3);g.drawArrays(g.TRIANGLE_STRIP,0,4)}
    for(const[k,n]of[['p',3],['nn',3],['c',3],['k',2]]){g.bindBuffer(g.ARRAY_BUFFER,this.b[k]);g.enableVertexAttribArray(at(k));g.vertexAttribPointer(at(k),n,g.FLOAT,false,0,0)}}
  // How far the near half has faded at a place of the turn: see change above.
  // Its last faint trace drew a ">" on the tongue (the corner of the open mouth), so it is gone at 55%, and no view comes to rest inside the bracket.
  static gone(t){const x=Math.max(0,Math.min(1,(t-this.at(0))/(this.at(1)-this.at(0))));return x*x*(3-2*x)}
  // After letting go inside the bracket the head glides on to the side it was going to. set(t) turns the head; from: where the turn began.
  static settle(t,from,set){cancelAnimationFrame(this.gl);const A=this.at(0),B=this.at(2);if(t<=A+.001||t>=B)return;const to=from<=A+.01?B:A;let last=0;const go=n=>{const d=last?Math.min(.05,(n-last)/1000)*.25:0;last=n;t=to>t?Math.min(to,t+d):Math.max(to,t-d);set(t);if(t!==to)this.gl=requestAnimationFrame(go)};this.gl=requestAnimationFrame(go)}
  // The cut face: plain skin color, with our own side view's palate colors, tongue and air passages. Millimetres, z to the front.
  paint(){const S=this.S,D=S.D,p=this.pos,c=this.flat.getContext('2d'),k=1024/150,X=z=>(z+100)*k,Y=y=>1024-(y+70)*k;c.setTransform(1,0,0,1,0,0);c.globalCompositeOperation='source-over';c.clearRect(0,0,1024,1024);
    const css=a=>'rgb('+a.map(v=>Math.round(255*v))+')',[sk,lip]=tones(this.toneNo),lipNow=Mouth3D.lip=css(lip),pt=i=>[p[i*3+2],p[i*3+1]],line=D.line.map(pt),LI=D.lineId;
    const path=(a,round)=>{const P=new Path2D();if(!round){a.forEach((q,i)=>P[i?'lineTo':'moveTo'](X(q[0]),Y(q[1])));P.closePath();return P}const n=a.length,g=i=>a[(i+n)%n];P.moveTo(X(a[0][0]),Y(a[0][1]));for(let i=0;i<n;i++){const u=g(i-1),v=g(i),w=g(i+1),x=g(i+2);P.bezierCurveTo(X(v[0]+(w[0]-u[0])/6),Y(v[1]+(w[1]-u[1])/6),X(w[0]-(x[0]-v[0])/6),Y(w[1]-(x[1]-v[1])/6),X(w[0]),Y(w[1]))}return P};
    const fill=(P,f)=>{c.fillStyle=f;c.fill(P)},ink=(P,w,a=.35)=>{c.strokeStyle='rgba(60,30,22,'+a+')';c.lineWidth=w;c.stroke(P)};c.lineJoin=c.lineCap='round';
    const up=line.slice(0,41),dn=line.slice(LI),chin=dn.at(-1),neck=[[-2.6,-3.6],[-4.6,-8.5],[-6,-15],[-7,-26]].map(q=>[chin[0]+q[0],chin[1]+q[1]]),flat=css(sk.map(v=>Math.min(1,v*1.06)));
    // head
    fill(path([...up,line[41],[2,8],[2,-6],line[LI-1],...dn,...neck,[-100,-72],[-100,82],[10,82]]),flat);
    // mouth and throat: opened, so the inside of the far cheek and the far teeth show; plain color further back
    const jaw=p[D.li*3+1]- -.2,jz=p[D.li*3+2]-3.2,up0=line[41],dn0=line[LI-1];
    const smp=a=>{const o=[],n=a.length,g=i=>a[Math.max(0,Math.min(n-1,i))];for(let i=0;i<n-1;i++)for(let j=0;j<8;j++){const t=j/8,A=g(i-1),B=g(i),E=g(i+1),F=g(i+2);o.push([0,1].map(m=>.5*(2*B[m]+(E[m]-A[m])*t+(2*A[m]-5*B[m]+4*E[m]-F[m])*t*t+(3*B[m]-A[m]-3*E[m]+F[m])*t*t*t)))}o.push(a[n-1]);return o};
    const U=smp(ROOF),O=smp(ROOFTOP),vl=Math.max(0,Math.min(1,this.signs?.velum??0)),low=(a,b)=>smp(a.map((q,i)=>[0,1].map(m=>q[m]+(b[i][m]-q[m])*vl))),Uv=low(ROOF,ROOFLOW),Ov=low(ROOFTOP,TOPLOW),gum=D.gumLow.slice(3).map(pt);
    const mouth=path([line[40],up0,[6.2,9],[4.9,10.2],[4.6,6.9],...U,[-77,-14],[-75,-40],[-72,-75],[-55,-75],[-56,-40],[-46,-28],[-24,-22+jaw*.6],...[...gum].reverse(),[gum[0][0]+1.6,gum[0][1]+1],dn0,line[LI]]);
    c.save();c.globalCompositeOperation='destination-out';c.fill(mouth);c.restore();
    c.save();c.globalAlpha=.5;fill(mouth,css(ROOM));c.restore();
    // nose passage: as dark as the throat (the owner)
    fill(path([[20,27.5],[13,27.5],[4,27.5],[-10,27],[-30,27],[-47,26.5],[-60,24],[-70,16],[-77,10],[-77,24],[-70,36],[-52,46],[-25,50],[0,48],[14,42],[22,33]],1),css(ROOM));
    // palate in the Reader's place colors; the soft palate hangs down when air goes through the nose
    if(vl>.01)fill(path([...O.slice(28),[-77.5,0],...Ov.slice(28).reverse()]),css(ROOM));
    const back=(a,z)=>{let i=0;while(i<a.length-1&&a[i+1][0]>-73&&a[i][0]>z)i++;return i};PLACES.forEach(([n,u,o],i)=>{const e=PLACES[i+1],P=path([...Uv.slice(back(U,u),e?back(U,e[1])+1:undefined),...Ov.slice(back(O,o),e?back(O,e[2])+1:undefined).reverse()]);const col=place(i?n:PLACES[1][0]);fill(P,col);c.strokeStyle=col;c.lineWidth=1;c.stroke(P);
      // yellow: an eighth of a circle from the contact point to the middle of the rounded upper front edge, and everything in front of it
      if(i===1){const a=Uv[back(U,u)],top=Ov.slice(0,back(O,e[2])+1),E=top.filter(w=>w[1]>11.5),len=(v,w)=>Math.hypot(v[0]-w[0],v[1]-w[1]);let half=E.slice(1).reduce((s,w,j)=>s+len(w,E[j]),0)/2,m=0;while(half>0&&m<E.length-1){half-=len(E[m+1],E[m]);m++}
        const w=E[m],q=new Path2D(),h0=Math.atan2(w[1]-a[1],w[0]-a[0])+Math.PI/8,r=len(w,a)/2/Math.sin(Math.PI/8);c.save();c.clip(path([...Uv.slice(0,back(U,e[1])+1),...top.slice().reverse()]));q.moveTo(X(a[0]),Y(a[1]));for(let j=1;j<=12;j++){const h=h0-Math.PI/48*j;q.lineTo(X(a[0]+r*(Math.sin(h0)-Math.sin(h))),Y(a[1]+r*(Math.cos(h)-Math.cos(h0))))}for(const v of[[9,w[1]],[9,a[1]-3],[a[0],a[1]-3]])q.lineTo(X(v[0]),Y(v[1]));q.closePath();fill(q,place(PLACES[0][0]));c.restore()}});
    // tongue: the 3D head's own middle line, so both views show one and the same movement; the floor of the mouth goes with the jaw
    const [jy,jz2]=this.jaw()(-5),T=D.top.map(pt),e=T.at(-1),z0=i=>S.R[i*3+2],fd=D.und.findIndex(i=>z0(i)<-30),un=D.und.slice(1,fd).filter(i=>z0(i)>-15).reverse(),fl=[[-8+jz2,-12.3+jy]];
    // the blade is only free underneath when the tongue comes forward; else the floor's skin runs straight up to it
    const near=un.filter(i=>z0(i)>-5.5),far=un.filter(i=>z0(i)<=-5.5),fw=Math.max(0,Math.min(1,(T[0][0]+2.5)/7)),free=fw*fw*(3-2*fw);
    // with the tip drawn back the whole skin below it is one even line from floor to tip: no nub, no notch
    // Tip in front of the lower teeth (the owner, 31 Dec, 21:54): the skin runs up behind the lower teeth in one slope to a point over their edge, from there along the blade. Same way in every frame.
    const ub=[...far,...near].map(pt),kz=Math.min(-.9,T[0][0]-1.6);let a0=ub.length-1;while(a0>0&&ub[a0-1][0]>kz)a0--;const g1=ub[a0],g0=ub[Math.max(0,a0-1)],kf=a0>0&&g1[0]>g0[0]?Math.max(0,Math.min(1,(kz-g0[0])/(g1[0]-g0[0]))):0,K=[kz,g0[1]*(1-kf)+g1[1]*kf];
    const bl=[K,...ub.slice(a0)],bs=[0];for(let i=1;i<bl.length;i++)bs.push(bs[i-1]+Math.hypot(bl[i][0]-bl[i-1][0],bl[i][1]-bl[i-1][1]));
    const on=x=>{let i=1;while(i<bs.length-1&&bs[i]<x)i++;const f=(x-bs[i-1])/(bs[i]-bs[i-1]||1);return[0,1].map(m=>bl[i-1][m]*(1-f)+bl[i][m]*f)};
    const skin=[...Array(11)].map((_,j)=>{const s=(j+1)/12,a=j<4?[0,1].map(m=>fl[0][m]+(K[m]-fl[0][m])*(j+1)/5):on(bs.at(-1)*(j-4)/6);return[0,1].map(m=>(fl[0][m]*(1-s)+T[0][m]*s)*(1-free)+a[m]*free)});
    // never into the lower teeth or gum: a point inside goes the shorter way out, up or back
    for(const q of skin){const into=(z,y)=>{const[dy,dz]=this.jaw()(z),k=cell(1,z-dz);return k<0?-1:S.H.lo[k]-(y-dy)},d=into(q[0],q[1]);if(d>0&&d<15){let b=0;while(b<d&&into(q[0]-b,q[1])>0)b+=.1;if(b<d)q[0]-=b;else q[1]+=d}}
    const face=this.face=[...fl,...smp([...skin,...T.slice(0,-3)])];
    const tg=path([...face,e,[e[0]+2,-27],[-56,Math.min(-40.2,-38+jy*.5)]/* the root always sits on the throat's front wall, no gap */,[-44,-38+jy*.8],[-20,-34+jy],[-13+jz2,-32+jy],[-9+jz2,-22+jy],[-8.2+jz2,-15+jy]]);fill(tg,'#e27385');ink(tg,2);
    // Lip color (the owner): from the outer edge of the lip, as in the front view, a level line back to the inner side of the lip.
    const cut=(a,b)=>[0,1].map(m=>a[m]*.45+b[m]*.55),A=cut(line[36],line[35]),B=cut(line[LI+4],line[LI+5]),fg=[gum[0][0]+1.6,gum[0][1]+1];
    // follow the inner side of the lip until it reaches the level of the outer edge
    const reach=(q,y)=>{const o=[q[0]];for(let i=1;i<q.length;i++){const a=q[i-1],b=q[i];if((a[1]-y)*(b[1]-y)<=0&&a[1]!==b[1]){o.push([a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1]),y]);break}o.push(b)}return o};
    const lipUp=(outer,inner)=>{const q=[...outer,...inner],e=q.at(-1),s=outer[0],P=new Path2D();while(q.length>outer.length+2&&Math.hypot(q.at(-2)[0]-e[0],q.at(-2)[1]-e[1])<3)q.splice(-2,1);q.slice(0,-1).forEach((a,i)=>P[i?'lineTo':'moveTo'](X(a[0]),Y(a[1])));P.arcTo(X(e[0]),Y(e[1]),X(s[0]),Y(s[1]),2.2*k);P.closePath();fill(P,place(0))};
    lipUp([A,...line.slice(36,41)],reach([up0,[6.2,9],[5,10.2],[5,40]],A[1]));// the lower lip: a quarter round from the level line up to where the front teeth meet the gum
    {const g0=gum[0],w=Math.min(6.5,(B[0]-g0[0])*.75),h=g0[1]-B[1],P=new Path2D();[B,...line.slice(LI-1,LI+5).reverse(),fg,g0].forEach((a,i)=>P[i?'lineTo':'moveTo'](X(a[0]),Y(a[1])));P.bezierCurveTo(X(g0[0]),Y(g0[1]-h*.55),X(g0[0]+w*.45),Y(B[1]),X(g0[0]+w),Y(B[1]));P.closePath();fill(P,place(window.fvLip!==false&&!Mouth3D.natural&&(this.w.f||0)>.5?1:0))}
    // The outline is always a little darker than the skin. It belongs to the skin only: it runs thin towards the lips and stops where they begin (the owner, 1 Jan 2027)
    c.strokeStyle=css(sk.map(v=>v*.78));for(const q of[[A,...line.slice(0,36).reverse()],[B,...dn.slice(5),...neck]]){let d=0;for(let i=1;i<q.length;i++){const a=q[i-1],b=q[i],l=Math.hypot(b[0]-a[0],b[1]-a[1]),n=d<7?Math.max(1,Math.ceil(l/.3)):1;for(let j=0;j<n;j++){const e=Math.min(1,(d+l*(j+.5)/n)/7),P=new Path2D();P.moveTo(X(a[0]+(b[0]-a[0])*j/n),Y(a[1]+(b[1]-a[1])*j/n));P.lineTo(X(a[0]+(b[0]-a[0])*(j+1)/n),Y(a[1]+(b[1]-a[1])*(j+1)/n));c.lineWidth=.4+4.6*e*e*(3-2*e);c.stroke(P)}d+=l}}
    // the picture fades out towards the back, top and bottom
    c.globalCompositeOperation='source-atop';this.soft(c,X,Y);c.globalCompositeOperation='source-over';if(this.signs)this.air(c,X,Y,k,{smp,U:Uv,T,lips:[up0,dn0]});
    const g=this.g;g.bindTexture(g.TEXTURE_2D,this.tex);g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL,true);g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,this.flat)}
  // Air and voice, as in the Reader's drawing: dashed lines for the air; for voice three arcs outside the neck and the small bar with a wave.
  // signs: what mouth.js works out from the same timings as the movement (0 to 1 each), so there is no second clock. Drawn by us.
  air(c,X,Y,k,{smp,U,T,lips}){const s=this.signs,in1=v=>Math.max(0,Math.min(1,v||0)),night=this.bg[0]+this.bg[1]+this.bg[2]<1.2,G=8.7,inner=[211,239,255],outer=night?[143,205,245]:[47,131,187],vc=night?[79,224,208]:[0,127,119],bg=this.bg.map(v=>v*255);
    const rgb=(a,o=1)=>`rgba(${a.map(Math.round)},${o})`,faded=(a,o)=>rgb(a.map((v,i)=>bg[i]+(v-bg[i])*o)),line=(P,col,w)=>{c.strokeStyle=col;c.lineWidth=w*k;c.stroke(P)};c.lineCap=c.lineJoin='round';
    const at=(q,z)=>{let m=null;for(let i=1;i<q.length;i++){const[a,b]=q[i-1],[d,e]=q[i];if((a-z)*(d-z)<=0&&a!==d){const y=b+(e-b)*(z-a)/(d-a);if(m===null||y>m)m=y}}return m},top=T.slice(0,-3);
    const voice=in1(s.voice),noAir=Mouth3D.showAir===false,noVoice=Mouth3D.showVoice===false;if(voice>.02&&!noVoice){c.globalCompositeOperation='destination-over';for(let i=0;i<3;i++){const P=new Path2D();P.arc(X(-50),Y(-61),(12+i*7)*k,-.45,.75);line(P,faded(vc,voice*[1,.75,.5][i]*(s.still?1:.84+.16*Math.cos(s.clock*5-i*1.5))),[3,2.6,2.2][i])}c.globalCompositeOperation='source-over'}
    if(in1(s.throat)>.01&&!noAir){const gap=z=>{const r=at(U,z)??6,t=at(top,z)??r-20;return Math.min(r-1,(r+Math.min(r,Math.max(t,r-20)))/2)},ly=(lips[0][1]+Math.max(lips[1][1],at(top,lips[1][0]-3)??-99))/2,stem=[[-67,-90],[-67,-46],[-68.5,-22],[-70,-4]],split=24;
      const mouth=smp([...stem,[-66,Math.max(5,Math.min(9,gap(-60)))],[-52,gap(-52)],[-36,gap(-36)],[-20,gap(-20)],[-6,gap(-6)],[4,(ly+gap(1))/2],[14,ly],[32,ly-1.2]]),nose=smp([...stem,[-72.5,10],[-72,24],[-62,36],[-38,39.5],[-10,39.5],[8,37.5],[17,33],[20,25],[21.5,11]]);
      const dash=(q,a,b,o,col,out)=>{if(o<.02||b<=a)return;let before=0;const P=new Path2D();for(let i=1;i<=b;i++){if(i<=a)before+=Math.hypot(q[i][0]-q[i-1][0],q[i][1]-q[i-1][1]);else{if(i===a+1)P.moveTo(X(q[a][0]),Y(q[a][1]));P.lineTo(X(q[i][0]),Y(q[i][1]))}}c.setLineDash([3.5*k,4.8*k]);c.lineDashOffset=(before-(s.flow||0)*G)*k;line(P,out?faded(col,o):rgb(col,o),2.3);c.setLineDash([])};
      const arrow=(q,o)=>{if(o<.02)return;const e=q.at(-1),f=q.at(-4),n=Math.hypot(e[0]-f[0],e[1]-f[1]),u=[(e[0]-f[0])/n*3.6,(e[1]-f[1])/n*3.6],P=new Path2D();P.moveTo(X(e[0]-u[0]-u[1]),Y(e[1]-u[1]+u[0]));P.lineTo(X(e[0]),Y(e[1]));P.lineTo(X(e[0]-u[0]+u[1]),Y(e[1]-u[1]-u[0]));line(P,faded(outer,o),2.2)};
      const past=(q,z,i)=>{while(i<q.length-1&&q[i][0]<z)i++;return i},m=in1(s.mouth),open=m*in1(s.open),n=in1(s.nose),stop=past(mouth,12+((s.closeX??5.7)-7)*G,split+8),lip=Math.max(stop,past(mouth,lips[0][0]+2,split+8)),tip=nose.findIndex((q,i)=>i>split&&q[0]>15&&q[1]<28);
      dash(mouth,0,split,in1(s.throat),inner);dash(mouth,split,stop,m,inner);dash(mouth,stop,lip,open,inner);dash(mouth,lip,mouth.length-1,open,outer,1);arrow(mouth,open);dash(nose,split,tip,n,inner);dash(nose,tip,nose.length-1,n,outer,1);arrow(nose,n)}
    if(noVoice)return;
    // voice box: two pads apart when only breath passes, closed with the small wave when the voice is on
    const u=.38*k,x=X(-66),y=Y(-57),pill=(a,b,w,h,r)=>{const P=new Path2D();P.roundRect(x+a*u,y+b*u,w*u,h*u,r*u);return P},put=(P,col)=>{c.fillStyle=col;c.fill(P)};
    if(voice<.99)for(const a of[-24+voice*9,9-voice*9])put(pill(a,-5,15,10,5),rgb([225,170,155],1-voice));
    if(voice>.01){put(pill(-24,-9,48,18,9),rgb(vc,voice));c.save();c.clip(pill(-18,-9,36,18,6));const P=new Path2D(),sh=s.still?0:(s.clock*14)%15;for(let i=-1;i<4;i++){const a=x+(i*15-15-sh)*u;P.moveTo(a,y);P.quadraticCurveTo(a+3.75*u,y-7*u,a+7.5*u,y);P.quadraticCurveTo(a+11.25*u,y+7*u,a+15*u,y)}line(P,rgb(night?[12,58,55]:[255,255,255],voice),1.2);c.restore()}}
  // For the pages with one word: the same signs worked out from the place in the clip. ms: that place; air and voice: where each begins and ends, in ms.
  static signs(ms,air,voice){const g=(a,w)=>{const s=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)};return a?s((ms-a[0])/w+.5)*(1-s((ms-a[1])/w+.5)):0},still=matchMedia('(prefers-reduced-motion:reduce)').matches,o=g(air,60);
    return{throat:o,mouth:o,open:1,nose:0,velum:1-g([air[0]-90,air[1]+90],140),voice:g(voice,60),flow:still?0:ms*.0055,clock:ms/1000,still}}
  // The soft end of the picture (the owner, 29 Dec 2026): one curve just outside the top of the nose passage, tighter at the back, then straight down.
  // Outside it the picture turns into the page over the same distance everywhere, at a right angle to the curve. Made once for each page color.
  soft(c,X,Y){const key=this.bg.join();if(this.softKey!==key){this.softKey=key;const N=256,o=this.softPic=document.createElement('canvas');o.width=o.height=N;const q=o.getContext('2d'),d=q.createImageData(N,N),bg=this.bg.map(v=>v*255),L=EDGE;
      for(let j=0;j<N;j++)for(let i=0;i<N;i++){const z=(i+.5)/N*150-100,y=80-(j+.5)/N*150;let m=1e9,s=0;for(let n=1;n<L.length;n++){const[a,b]=L[n-1],u=L[n][0]-a,v=L[n][1]-b,t=Math.max(0,Math.min(1,((z-a)*u+(y-b)*v)/(u*u+v*v))),e=z-a-t*u,f=y-b-t*v,r=e*e+f*f;if(r<m){m=r;s=u*f-v*e}}
        const t=s>0?Math.min(1,Math.sqrt(m)/9.5):0;d.data.set([...bg,255*t*t*(3-2*t)],(j*N+i)*4)}q.putImageData(d,0,0)}
    c.drawImage(this.softPic,0,0,1024,1024)}
}
window.Mouth3D=Mouth3D;
