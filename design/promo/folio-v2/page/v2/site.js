// Draws the site: contour terraces at dusk, and an office whose walls are the app's screens. Every wall is a lamp: its light falls on the floors, the ground and the terraces, and the ground mirrors it.
import { G, HERO, PHONE, PAGES } from './scene.js';
const VS = `#version 300 es
in vec2 a; void main(){ gl_Position=vec4(a,0.,1.); }`;
const FS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray;
uniform sampler2D uSite,uPlan,uRoof,uHero,uPhone; uniform sampler2DArray uPages;
uniform vec3 uCam,uR,uU,uF,uMin,uMax,uRing; uniform float uShift,uPool,uSharp,uLine,uWake,uTan,uAsp,uFogD,uDusk,uPlanK,uMark; uniform vec2 uRes,uJit;
uniform int uNQ,uNB,uNL; uniform vec4 uQo[18],uQu[18],uQv[18],uBa[16],uBb[16],uLo[14]; uniform vec3 uLu[14],uLv[14];
out vec4 o;
const float T=34.,SLOPE=20.5,GY=${G.toFixed(1)}; const int TOP=10;
vec3 lin(vec3 c){ return pow(c,vec3(2.2)); }
float H(vec2 p){ return texture(uSite,p/16384.+.5).r; }
vec3 brand(float s){ s=clamp(s,0.,1.)*2.; vec3 a=lin(vec3(.46,.61,1.)),b=lin(vec3(.80,.70,.98)),c=lin(vec3(1.,.66,.42)); return s<1.?mix(a,b,s):mix(b,c,s-1.); }
float west(vec3 rd){ float az=atan(rd.x,-rd.z)-.12; return exp(-az*az/1.15); }
vec3 sky(vec3 rd){ float v=abs(rd.y), g=west(rd); vec3 night=mix(lin(vec3(.085,.140,.225)),lin(vec3(.030,.056,.100)),smoothstep(0.,.42,v));
  vec3 z=lin(vec3(.050,.092,.165)), m=lin(vec3(.115,.190,.315)), l=mix(lin(vec3(.285,.365,.505)),lin(vec3(.430,.440,.545)),g), h=mix(lin(vec3(.400,.450,.560)),lin(vec3(.985,.720,.545)),g);
  vec3 d=mix(h,l,smoothstep(0.,mix(.045,.085,g),v)); d=mix(d,m,smoothstep(.05,.235,v)); d=mix(d,z,smoothstep(.17,.46,v)); return mix(night,d,uDusk); }
vec3 haze(vec3 rd){ return mix(lin(vec3(.070,.115,.190)),mix(lin(vec3(.135,.195,.300)),lin(vec3(.335,.315,.375)),west(rd)*.85),uDusk); }
float edgeF(vec3 a,vec3 b,vec3 N){ vec3 x=cross(a,b); return acos(clamp(dot(a,b),-.99999,.99999))/max(length(x),1e-6)*dot(x,N); }
vec3 lamp(vec3 P,vec3 N){ float E=0.; for(int i=0;i<uNL;i++){ vec3 O=uLo[i].xyz-P,U=uLu[i],V=uLv[i]; if(dot(O,cross(U,V))>=-.5) continue; vec3 a=normalize(O),b=normalize(O+U),c=normalize(O+U+V),d=normalize(O+V);
    E+=max(-(edgeF(a,b,N)+edgeF(b,c,N)+edgeF(c,d,N)+edgeF(d,a,N))*.15915494,0.)*uLo[i].w; } return E*vec3(1.,.975,.90); }
// What the office shows along a ray: nearest wall (id 0..) or box (id 100..).
int hit(vec3 ro,vec3 rd,inout float t,out vec2 uv,out vec3 n){ vec3 iv=1./rd,a=(uMin-ro)*iv,b=(uMax-ro)*iv,lo=min(a,b),hi=max(a,b); float t0=max(max(lo.x,lo.y),lo.z),t1=min(min(hi.x,hi.y),hi.z); if(t0>t1||t1<0.||t0>t) return -1; int id=-1;
  for(int i=0;i<uNB;i++){ a=(uBa[i].xyz-ro)*iv; b=(uBb[i].xyz-ro)*iv; lo=min(a,b); hi=max(a,b); t0=max(max(lo.x,lo.y),lo.z); t1=min(min(hi.x,hi.y),hi.z); if(t0>t1||t0<.02||t0>=t) continue; t=t0; id=100+i; n=t0==lo.y?vec3(0.,-sign(rd.y),0.):t0==lo.x?vec3(-sign(rd.x),0.,0.):vec3(0.,0.,-sign(rd.z)); }
  for(int i=0;i<uNQ;i++){ vec3 U=uQu[i].xyz,V=uQv[i].xyz,N=cross(U,V); float d=dot(rd,N); if(abs(d)<1e-4) continue; float q=dot(uQo[i].xyz-ro,N)/d; if(q<.02||q>=t) continue; vec3 p=ro+rd*q-uQo[i].xyz; float lu=length(U),lv=length(V); vec2 w=vec2(dot(p,U)/lu,dot(p,V)/lv); if(w.x<0.||w.y<0.||w.x>lu||w.y>lv) continue; float r=uQv[i].w; vec2 k=abs(w-.5*vec2(lu,lv))-.5*vec2(lu,lv)+r; if(k.x>0.&&k.y>0.&&dot(k,k)>r*r) continue; t=q; id=i; uv=vec2(w.x/lu,1.-w.y/lv); n=d<0.?normalize(N):-normalize(N); }
  return id; }
vec3 page(int k,vec2 s,vec2 gx,vec2 gy){ if(k==${HERO}) return textureGrad(uHero,s,gx,gy).rgb; if(k==${PHONE}) return textureGrad(uPhone,s,gx,gy).rgb; return textureGrad(uPages,vec3(s,float(k)),gx,gy).rgb; }
vec3 led(vec3 p,vec3 a,vec3 b){ float h=(p.y-a.y)/max(b.y-a.y,.01), th=5.5/max(b.y-a.y,5.6); return brand(clamp(.5+p.x/1640.+(p.z<a.z+1.||p.x>b.x-1.?.0:0.),0.,1.))*smoothstep(.5-th*.62,.5-th*.38,h)*(1.-smoothstep(.5+th*.38,.5+th*.62,h)); }
// The colour of that point. dx, dy: how the ray turns from one pixel to the next (nothing for a mirrored ray, which is blurred instead). w: 1 on a lit screen.
vec3 surf(vec3 ro,vec3 rd,float t,int id,vec2 uv,vec3 n,vec3 dx,vec3 dy,float soft,out float w){ vec3 p=ro+rd*t; w=0.;
  if(id<100){ vec3 U=uQu[id].xyz,V=uQv[id].xyz,N=cross(U,V); float lit=uQu[id].w; if(dot(rd,N)>0.) return vec3(.006,.010,.018)+vec3(.05,.06,.08)*lamp(p+n,n);
    float d=dot(rd,N); vec3 px=t*(dx-rd*dot(dx,N)/d),py=t*(dy-rd*dot(dy,N)/d); vec2 L=vec2(dot(U,U),dot(V,V)),gx=vec2(dot(px,U),-dot(px,V))/L*uSharp+vec2(soft,0.),gy=vec2(dot(py,U),-dot(py,V))/L*uSharp+vec2(0.,soft*1.6);
    vec3 c=page(int(uQo[id].w+.5),uv,gx,gy)*.95; float f=pow(1.-abs(dot(rd,n)),5.); vec3 glass=vec3(.008,.013,.024)+sky(reflect(rd,n))*(.05+.5*f); w=min(lit,1.); vec2 e=abs(uv-.5)*2.; c*=1.-.085*pow(max(e.x,e.y),3.)-.05*uv.y; c+=sky(reflect(rd,n))*(.010+.22*f)*(1.-soft*300.); return mix(glass,c*max(lit,1.),w); }
  int b=id-100; vec4 A=uBa[b],B=uBb[b]; int m=int(A.w+.5); vec3 amb=mix(vec3(.010,.017,.034),vec3(.034,.048,.086),uDusk); if(m==4) return vec3(.010,.015,.027)+vec3(.10,.11,.13)*lamp(p+n,n)+amb*.10;
  if(m==3) amb*=.5; vec3 alb=m==3?vec3(.055,.068,.095):vec3(.46,.45,.42), c=alb*(lamp(p+n*.5,n)*1.25+amb*(n.y>.5?1.:n.y<-.5?.18:.55));
  if(abs(n.y)<.5) c+=led(p,A.xyz,B.xyz)*(m==3?1.25:1.6)*B.w;
  if(m==2&&n.y>.5){ c=alb*.10*(amb*3.+.02); vec2 k=vec2((p.x+822.)/1644.,(p.z+1112.)/1140.); vec2 gx=vec2(dot(dx,vec3(1.,0.,0.)),dot(dx,vec3(0.,0.,1.)))*t/1644.,gy=vec2(dot(dy,vec3(1.,0.,0.)),dot(dy,vec3(0.,0.,1.)))*t/1140.; c+=textureGrad(uRoof,k,gx,gy).rgb*uMark; c+=(textureLod(uRoof,k,4.).rgb*.16+textureLod(uRoof,k,5.5).rgb*.13+textureLod(uRoof,k,7.).rgb*.10)*uMark; }
  return c; }
void main(){
  vec2 q=((gl_FragCoord.xy+uJit)/uRes*2.-1.)*vec2(uAsp,1.)*uTan; q.y-=uShift*uTan; vec3 r0=uF+uR*q.x+uU*q.y, ro=uCam; float rl=length(r0); vec3 rd=r0/rl, dx=uR*(2.*uAsp*uTan/uRes.x)/rl, dy=uU*(2.*uTan/uRes.y)/rl;
  float t=1e9,w; vec2 uv; vec3 n; int id=hit(ro,rd,t,uv,n);
  if(id>=0){ vec3 c=surf(ro,rd,t,id,uv,n,dx,dy,0.,w); int m=id>=100?int(uBa[id-100].w+.5):0;
    if(m==3&&n.y>.5){ vec3 p=ro+rd*t; vec2 k=(p.xz+vec2(1400.,1600.))/vec2(2800.,2200.); c+=textureLod(uPlan,k,1.).rgb*uPlanK*.55; float t2=1e9,w2; vec2 v2; vec3 n2; vec3 r=vec3(rd.x,-rd.y,rd.z); int j=hit(p+vec3(0.,.05,0.),r,t2,v2,n2); vec3 m2=j>=0?surf(p,r,t2,j,v2,n2,vec3(0.),vec3(0.),.0018,w2):sky(r); float f=.05+.80*pow(1.-abs(rd.y),7.); c=mix(c,m2,f*.8); }
    o=vec4(max(c,0.),w); return; }
  vec3 sk=sky(rd); if(rd.y>-.0012){ o=vec4(sk,0.); return; }
  // The land: a walk down through its layers.
  int lvl=0; bool wall=false; float tt=-ro.y/rd.y; vec2 hp=ro.xz+rd.xz*tt; float wy=0.,hs2=length(rd.xz);
  for(int i=TOP;i>=1;i--){ float fi=float(i),ta=(fi*T-ro.y)/rd.y,tb=((fi-1.)*T-ro.y)/rd.y; if(tb<=0.) continue; bool inside=ta<0.; if(inside) ta=0.; vec2 p=ro.xz+rd.xz*ta; float hh=H(p); if(hh>=fi&&!inside){ lvl=i; tt=ta; hp=p; break; }
    float s=ta; bool got=false; for(int k=0;k<14;k++){ float st=max((fi-hh)*SLOPE,1.6+s*.0012)/hs2,ns=s+st; if(ns>=tb) break; hh=H(ro.xz+rd.xz*ns); if(hh>=fi){ float lo=s,hi=ns; for(int b=0;b<4;b++){ float m=.5*(lo+hi); if(H(ro.xz+rd.xz*m)>=fi) hi=m; else lo=m; } tt=hi; hp=ro.xz+rd.xz*hi; lvl=i; wall=true; got=true; wy=(ro.y+rd.y*hi)/T-(fi-1.); break; } s=ns; } if(got) break; }
  float fl=float(lvl),h=H(hp),e=2.; vec2 g=vec2(H(hp+vec2(e,0.))-H(hp-vec2(e,0.)),H(hp+vec2(0.,e))-H(hp-vec2(0.,e)))/(2.*e); float gl=max(length(g),.0009),px=tt*uTan*2./uRes.y,k=clamp((fl-1.)/9.,0.,1.);
  vec3 base=lvl==0?lin(vec3(.045,.082,.138)):mix(lin(vec3(.060,.108,.180)),lin(vec3(.160,.235,.345)),k), P=vec3(hp.x,ro.y+rd.y*tt,hp.y); vec3 N=vec3(0.,1.,0.); vec3 dusk=mix(vec3(0.),vec3(.0085,.0135,.0245),uDusk); float rim=0.; vec3 col;
  float dIn=(h-fl)/gl,dUp=(fl+1.-h)/gl;
  if(!wall){ vec2 L=normalize(vec2(-.35,-1.)); float dS=(fl+1.-H(hp+L*15.))/gl,sh=lvl<TOP?1.-smoothstep(-9.,9.,dS):0.,ao=lvl<TOP?exp(-max(dUp,0.)/12.):0.; col=(base+dusk*(.6+.8*k))*(1.-.62*sh)*(1.-.42*ao); vec2 gn=g/gl,fw=normalize(rd.xz+1e-6); float foot=px*length(vec2(gn.x*fw.y-gn.y*fw.x,dot(gn,fw)/max(abs(rd.y),.02))),wd=max(1.5,foot*1.15); rim=lvl>0?(1.-smoothstep(wd*.45,wd*1.35,dIn))*mix(1.,clamp(2.6/wd,0.,1.),.72):0.; rim*=1.-smoothstep(3200.,8200.,tt)*.8; }
  else { vec2 m=-normalize(g+1e-6); N=vec3(m.x,0.,m.y); float lit=clamp(dot(m,normalize(vec2(-.35,-1.)))*.5+.5,0.,1.); col=base*mix(.34,.95,lit)*mix(.62,1.,wy)+dusk*lit*.8; rim=smoothstep(.86,1.,wy)*.7; }
  float far=distance(hp,vec2(0.,-540.)); if(far<4200.) col+=(base*2.2+vec3(.120,.122,.128))*lamp(P+N*1.5,N)*uPool;
  { float in1=1.-smoothstep(uWake-420.,uWake+60.,far); col+=lin(vec3(.80,.86,.95))*rim*mix(.26,uLine,in1); }
  { float a=(far-uRing.x)/uRing.y,r=exp(-a*a)*uRing.z; col+=brand(.5+hp.x/3800.)*r*(rim*4.6+(wall?.62:.045)); }
  if(lvl==3&&!wall){ float m=(1.-smoothstep(1250.,1850.,abs(hp.x)))*(1.-smoothstep(900.,1700.,hp.y))*smoothstep(-1900.,-1350.,hp.y); vec2 kk=(hp+vec2(1400.,1600.))/vec2(2800.,2200.);
    if(m>.001){ vec2 gx=(dx.xz-rd.xz*dx.y/rd.y)*tt/vec2(2800.,2200.),gy=(dy.xz-rd.xz*dy.y/rd.y)*tt/vec2(2800.,2200.); if(kk.x>0.&&kk.y>0.&&kk.x<1.&&kk.y<1.){ vec3 l=textureGrad(uPlan,kk,gx*.8,gy*.8).rgb, gw=textureLod(uPlan,kk,3.).rgb*.20+textureLod(uPlan,kk,4.5).rgb*.22+textureLod(uPlan,kk,6.).rgb*.26; col+=(l*1.25+gw)*uPlanK; }
      float t2=1e9,w2; vec2 v2; vec3 n2,r=vec3(rd.x,-rd.y,rd.z); int j=hit(P+vec3(0.,.05,0.),r,t2,v2,n2); vec3 m2=j>=0?surf(P,r,t2,j,v2,n2,vec3(0.),vec3(0.),.0022,w2):sky(normalize(r+vec3(0.,.03,0.))); float f=.035+.86*pow(1.-abs(rd.y),7.); col=mix(col,m2,f*m*(j>=0?.62:.34)); } }
  float f=1.-exp(-pow(tt/uFogD,1.7)); col=mix(col,haze(rd),clamp(f,0.,1.)); col=mix(col,sk,smoothstep(-.020,-.0012,rd.y)); o=vec4(max(col,0.),0.); }`;
const DOWN = `#version 300 es
precision highp float; uniform sampler2D uTex; uniform vec2 uPx; uniform float uFirst; out vec4 o;
void main(){ vec2 u=gl_FragCoord.xy*uPx; vec2 p=uPx*.5; vec3 c=vec3(0.); for(int i=0;i<4;i++){ vec2 d=vec2(i%2==0?-1.:1.,i<2?-1.:1.)*p; vec3 a=texture(uTex,u+d).rgb; if(uFirst>0.){ a*=uFirst; float m=max(a.r,max(a.g,a.b)); a*=smoothstep(.30,1.0,m); } c+=a; } o=vec4(c*.25,1.); }`;
const UP = `#version 300 es
precision highp float; uniform sampler2D uTex; uniform vec2 uPx,uSrc; uniform float uK; out vec4 o;
void main(){ vec2 u=gl_FragCoord.xy*uPx; vec3 c=vec3(0.); for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) c+=texture(uTex,u+vec2(x,y)*uSrc).rgb*float((2-abs(x))*(2-abs(y))); o=vec4(c/16.*uK,1.); }`;
const FIN = `#version 300 es
precision highp float; uniform sampler2D uAcc,uGlow; uniform float uN,uSeed,uBloom; uniform vec2 uRes; out vec4 o;
float r(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031+uSeed); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){ vec4 a=texelFetch(uAcc,ivec2(gl_FragCoord.xy),0)/uN; vec3 c=a.rgb+texture(uGlow,gl_FragCoord.xy/uRes).rgb*uBloom*(1.-.88*clamp(a.a,0.,1.)); c=c/(1.+max(vec3(0.),c-.86)*.62); c=pow(max(c,0.),vec3(1./2.2)); vec2 p=gl_FragCoord.xy; vec3 n=vec3(r(p)+r(p+71.3),r(p+17.7)+r(p+113.1),r(p+37.9)+r(p+151.7))-1.; o=vec4(c+n/255.*1.2,1.); }`;
export async function site(canvas, plan, roof) {
  const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true, alpha: false }); for (const e of ['OES_texture_float_linear', 'EXT_color_buffer_float']) if (!gl.getExtension(e)) throw new Error('no ' + e); const an = gl.getExtension('EXT_texture_filter_anisotropic');
  const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; }, prog = f => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f)); gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const x = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, ''); u[x] = gl.getUniformLocation(p, x); } return { p, u }; };
  const main = prog(FS), down = prog(DOWN), up = prog(UP), fin = prog(FIN); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const par = (T, o) => { for (const [k, v] of Object.entries(o)) gl.texParameteri(T, gl['TEXTURE_' + k], v); };
  const land = new Float32Array(await (await fetch('site.f32')).arrayBuffer()); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 4096, 4096, 0, gl.RED, gl.FLOAT, land); par(gl.TEXTURE_2D, { MIN_FILTER: gl.LINEAR, MAG_FILTER: gl.LINEAR, WRAP_S: gl.REPEAT, WRAP_T: gl.REPEAT });
  const pic = async u => createImageBitmap(await (await fetch(u)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const tex2 = (unit, src, first) => { gl.activeTexture(gl.TEXTURE0 + unit); if (first) { gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); par(gl.TEXTURE_2D, { MIN_FILTER: gl.LINEAR_MIPMAP_LINEAR, MAG_FILTER: gl.LINEAR, WRAP_S: gl.CLAMP_TO_EDGE, WRAP_T: gl.CLAMP_TO_EDGE }); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8); } gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.generateMipmap(gl.TEXTURE_2D); };
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, gl.createTexture()); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 11, gl.SRGB8_ALPHA8, 1600, 1000, PAGES.length); for (let i = 0; i < PAGES.length; i++) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, 1600, 1000, 1, gl.RGBA, gl.UNSIGNED_BYTE, await pic(`tex/${PAGES[i]}.png`)); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); par(gl.TEXTURE_2D_ARRAY, { MIN_FILTER: gl.LINEAR_MIPMAP_LINEAR, MAG_FILTER: gl.LINEAR, WRAP_S: gl.CLAMP_TO_EDGE, WRAP_T: gl.CLAMP_TO_EDGE }); if (an) gl.texParameterf(gl.TEXTURE_2D_ARRAY, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  tex2(2, await pic('tex/home.png'), 1); tex2(3, await pic('tex/phone.png'), 1); tex2(4, plan.draw(0), 1); tex2(5, roof.draw(0), 1); let hero = '', pl = -1, rf = -1;
  const target = (w, h, unit) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h); par(gl.TEXTURE_2D, { MIN_FILTER: gl.LINEAR, MAG_FILTER: gl.LINEAR, WRAP_S: gl.CLAMP_TO_EDGE, WRAP_T: gl.CLAMP_TO_EDGE }); const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { f, unit, w, h }; };
  let B; const size = () => { if (B && B[0].w === canvas.width) return B; B = [target(canvas.width, canvas.height, 6)]; for (let i = 1; i <= 7; i++) B.push(target(Math.max(1, canvas.width >> i), Math.max(1, canvas.height >> i), 6 + i)); return B; };
  const halton = (k, b) => { let f = 1, r = 0; while (k > 0) { f /= b; r += f * (k % b); k = Math.floor(k / b); } return r; }, tri = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
  return { gl, async textures(s) { const h = s.hero ?? 'tex/home.png'; if (h !== hero) { tex2(2, await pic(h)); hero = h; } if (s.plan !== pl) { tex2(4, plan.draw(s.plan)); pl = s.plan; } if (s.mark !== rf) { tex2(5, roof.draw(s.mark)); rf = s.mark; } },
    draw(states, seed = 0) { const [A, ...C] = size(), n = states.length; gl.viewport(0, 0, A.w, A.h); gl.bindFramebuffer(gl.FRAMEBUFFER, A.f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.useProgram(main.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); const u = main.u; for (const [k, v] of [['uSite', 0], ['uPages', 1], ['uHero', 2], ['uPhone', 3], ['uPlan', 4], ['uRoof', 5]]) gl.uniform1i(u[k], v);
      states.forEach((s, i) => { const c = s.cam; gl.uniform3fv(u.uCam, c.pos); gl.uniform3fv(u.uR, c.R); gl.uniform3fv(u.uU, c.U); gl.uniform3fv(u.uF, c.F); gl.uniform1f(u.uTan, c.tan); gl.uniform1f(u.uShift, c.shift); gl.uniform1f(u.uAsp, A.w / A.h); gl.uniform2f(u.uRes, A.w, A.h); gl.uniform2f(u.uJit, n > 1 ? halton(i + 1, 2) - .5 : 0, n > 1 ? halton(i + 1, 3) - .5 : 0); gl.uniform1f(u.uFogD, s.fog); gl.uniform1f(u.uDusk, s.dusk); gl.uniform1f(u.uPool, s.pool); gl.uniform1f(u.uLine, s.line); gl.uniform1f(u.uWake, s.wake); gl.uniform1f(u.uSharp, s.sharp); gl.uniform1f(u.uPlanK, s.planK); gl.uniform1f(u.uMark, 1); gl.uniform3fv(u.uRing, s.ring);
        const flat = (L, f, k = 4) => { const a = new Float32Array(Math.max(1, L.length) * k); L.forEach((x, j) => a.set(f(x), j * k)); return a; }; const { quads: q, boxes: b, lights: l } = s; gl.uniform1i(u.uNQ, q.length); gl.uniform1i(u.uNB, b.length); gl.uniform1i(u.uNL, l.length); if (q.length > 18 || b.length > 16 || l.length > 14) throw new Error(`too many: ${q.length} ${b.length} ${l.length}`);
        gl.uniform4fv(u.uQo, flat(q, x => [...x.o, x.tex])); gl.uniform4fv(u.uQu, flat(q, x => [...x.u, x.lit])); gl.uniform4fv(u.uQv, flat(q, x => [...x.v, x.r])); gl.uniform4fv(u.uBa, flat(b, x => [...x.a, x.m])); gl.uniform4fv(u.uBb, flat(b, x => [...x.b, x.k])); gl.uniform4fv(u.uLo, flat(l, x => [...x.o, x.k])); gl.uniform3fv(u.uLu, flat(l, x => x.u, 3)); gl.uniform3fv(u.uLv, flat(l, x => x.v, 3));
        const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9], add = p => p.forEach((v, j) => { lo[j] = Math.min(lo[j], v - 1); hi[j] = Math.max(hi[j], v + 1); }); q.forEach(x => { for (const a of [0, 1]) for (const d of [0, 1]) add(x.o.map((v, j) => v + a * x.u[j] + d * x.v[j])); }); b.forEach(x => { add(x.a); add(x.b); }); gl.uniform3fv(u.uMin, lo); gl.uniform3fv(u.uMax, hi); tri(); }); gl.disable(gl.BLEND);
      gl.useProgram(down.p); for (let i = 0; i < C.length; i++) { const from = i ? C[i - 1] : A, to = C[i]; gl.viewport(0, 0, to.w, to.h); gl.bindFramebuffer(gl.FRAMEBUFFER, to.f); gl.uniform1i(down.u.uTex, from.unit); gl.uniform2f(down.u.uPx, 1 / to.w, 1 / to.h); gl.uniform1f(down.u.uFirst, i ? 0 : 1 / n); tri(); }
      gl.useProgram(up.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); for (let i = C.length - 1; i > 0; i--) { const from = C[i], to = C[i - 1]; gl.viewport(0, 0, to.w, to.h); gl.bindFramebuffer(gl.FRAMEBUFFER, to.f); gl.uniform1i(up.u.uTex, from.unit); gl.uniform2f(up.u.uPx, 1 / to.w, 1 / to.h); gl.uniform2f(up.u.uSrc, 1 / from.w, 1 / from.h); gl.uniform1f(up.u.uK, .92); tri(); } gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, A.w, A.h); gl.useProgram(fin.p); gl.uniform1i(fin.u.uAcc, A.unit); gl.uniform1i(fin.u.uGlow, C[0].unit); gl.uniform1f(fin.u.uN, n); gl.uniform1f(fin.u.uSeed, (seed * .6180339) % 1); gl.uniform1f(fin.u.uBloom, .085); gl.uniform2f(fin.u.uRes, A.w, A.h); tri(); gl.finish(); } };
}
