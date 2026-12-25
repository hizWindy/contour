// The site model: a landscape of stacked contour layers, drawn on the graphics canvas.
// Its middle is the app's own opening screen (10 layers), so seen from above it IS that screen.
const VS = `#version 300 es
in vec2 a; void main(){ gl_Position=vec4(a,0.,1.); }`;
const FS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uNear,uFar; uniform vec3 uCam,uR,uU,uF; uniform float uTan,uAsp,uFogD,uMood,uLines,uT,uGlow; uniform vec2 uRes;
uniform vec4 uSig[8]; uniform vec3 uWarm; uniform vec2 uJit; uniform float uDay,uTop; uniform vec4 uHA[3],uHB[3],uHC[3];
out vec4 o;
const float T=34.; const float SLOPE=20.5; const int TOP=10;
float H(vec2 p){ vec2 a=p/2048.+.5; if(a.x>.02&&a.y>.02&&a.x<.98&&a.y<.98) return texture(uNear,a).r; return texture(uFar,p/16384.+.5).r; }
vec3 lin(vec3 c){ return pow(c,vec3(2.2)); }
void main(){
  for(int i=0;i<3;i++){ vec4 d=uHA[i]*gl_FragCoord.x+uHB[i]*gl_FragCoord.y+uHC[i]; if(all(greaterThan(d,vec4(0.)))){ o=vec4(mix(lin(vec3(.09,.15,.24)),lin(vec3(.93,.935,.905)),uDay),1.); return; } }
  vec2 q=((gl_FragCoord.xy+uJit)/uRes*2.-1.)*vec2(uAsp,1.)*uTan; vec3 rd=normalize(uF+uR*q.x+uU*q.y), ro=uCam;
  vec3 fog=lin(mix(vec3(.036,.066,.113),vec3(.137,.227,.337),uMood));
  vec3 horizon=lin(mix(vec3(.10,.165,.26),vec3(.137,.227,.337),uMood));
  float up=clamp(rd.y*3.2+.12,0.,1.); vec3 sky=mix(horizon,fog*.55,pow(up,.6));
  float thr=mix(12.5,-1.6,uDay), dawn=smoothstep(0.,1.,uDay);                       // the day: peaks turn first, valleys last
  vec3 daySky=mix(lin(vec3(.957,.961,.937)),lin(vec3(.800,.862,.955)),pow(up,.8)); sky=mix(sky,daySky,dawn);
  float turn=4.*dawn*(1.-dawn), v=abs(rd.y)*(rd.y<0.?1.3:3.2)/mix(.22,1.05,dawn); vec3 warmSky=mix(mix(lin(vec3(1.,.735,.545)),lin(vec3(.835,.600,.715)),smoothstep(0.,.24,v)),mix(lin(vec3(.255,.285,.610)),lin(vec3(.480,.540,.860)),dawn),smoothstep(.10,.70,v)); sky=mix(sky,warmSky,turn*.90);   // the turn itself: peach at the horizon, violet above
  if(rd.y>-.0015){ o=vec4(sky,1.); return; }
  int lvl=0; bool wall=false; float tt=-ro.y/rd.y; vec2 hp=ro.xz+rd.xz*tt; vec2 wn=vec2(0.); float wy=0.;
  float hs2=length(rd.xz);
  for(int i=TOP;i>=1;i--){
    float fi=float(i), t=(fi*T-ro.y)/rd.y, t2=((fi-1.)*T-ro.y)/rd.y; if(t2<=0.) continue;   // this layer is above the camera
    bool inside=t<0.; if(inside) t=0.; vec2 p=ro.xz+rd.xz*t; float hh=H(p);
    if(hh>=fi&&!inside){ lvl=i; tt=t; hp=p; break; }
    // Walk through the layer's thickness. A step is never longer than the slope of the land allows.
    float s=t; bool got=false;
    for(int k=0;k<14;k++){ float st=max((fi-hh)*SLOPE,1.6+s*.0012)/hs2, ns=s+st; if(ns>=t2) break; hh=H(ro.xz+rd.xz*ns);
      if(hh>=fi){ float lo=s,hi=ns; for(int b=0;b<4;b++){ float m=.5*(lo+hi); if(H(ro.xz+rd.xz*m)>=fi) hi=m; else lo=m; }
        tt=hi; hp=ro.xz+rd.xz*hi; lvl=i; wall=true; got=true; wy=(ro.y+rd.y*hi)/T-(fi-1.); break; } s=ns; }
    if(got) break;
  }
  float fl=float(lvl), h=H(hp), e=2.;
  vec2 g=vec2(H(hp+vec2(e,0.))-H(hp-vec2(e,0.)),H(hp+vec2(0.,e))-H(hp-vec2(0.,e)))/(2.*e); float gl=max(length(g),.0009);
  float px=tt*uTan*2./uRes.y;                                  // one pixel, in units, here
  float k=clamp((fl-1.)/9.,0.,1.);
  vec3 low=lin(vec3(.157,.247,.357)),high=lin(vec3(.290,.380,.490)),sea=lin(vec3(.137,.227,.337));
  vec3 base=lvl==0?sea:mix(low,high,k);
  vec3 dark=lvl==0?lin(vec3(.040,.075,.128)):mix(lin(vec3(.055,.100,.168)),lin(vec3(.150,.225,.330)),k);
  base=mix(dark,base,uMood);
  float dv=(fl+.55*clamp(h-fl,0.,1.)-thr)/1.5, day=smoothstep(0.,1.,dv), edge=exp(-pow((dv-.42)/.52,2.))*smoothstep(0.,.08,uDay)*(1.-smoothstep(.94,1.,uDay));
  vec3 paper=lvl==0?lin(vec3(.862,.874,.822)):mix(lin(vec3(.888,.898,.850)),lin(vec3(.984,.982,.962)),pow(k,.8)); base=mix(base,paper,day);
  float dIn=(h-fl)/gl, dUp=(fl+1.-h)/gl; vec3 col=base; float rim=0.;
  if(!wall){
    vec2 L=normalize(vec2(-.35,-1.));                           // the light comes from behind and to the left
    float hs=H(hp+L*mix(mix(15.,4.,uMood),19.,day)); float dS=(fl+1.-hs)/gl; float soft=mix(mix(9.,5.5,uMood),13.,day);
    float sh=lvl<TOP?1.-smoothstep(-soft,soft,dS):0.; col*=mix(vec3(1.-mix(.62,.40,uMood)*sh),1.-sh*vec3(.275,.255,.225),day);
    float ao=lvl<TOP?exp(-max(dUp,0.)/mix(12.,7.,uMood)):0.; col*=mix(vec3(1.-mix(.42,.18,uMood)*ao),1.-ao*vec3(.150,.140,.125),day);
    float wdt=max(mix(1.5,1.1,uMood),px*mix(1.25,.9,uMood));
    rim=lvl>0?(1.-smoothstep(wdt*.45,wdt*1.35,dIn)):0.;
    rim*=mix(1.,.0,smoothstep(1800.,4200.,tt)*(1.-uMood*(1.-day)));
  } else {
    vec2 n=-normalize(g+1e-6); float lit=clamp(dot(n,normalize(vec2(-.35,-1.)))*.5+.5,0.,1.);
    col=base*mix(vec3(mix(.34,.95,lit)*mix(.62,1.,wy)),mix(vec3(.735,.745,.765),vec3(.965,.955,.93),lit)*mix(.86,1.,wy),day); rim=smoothstep(.86,1.,wy)*.7; }
  vec3 cream=lin(vec3(.898,.910,.859));
  float shimmer=.75+.25*sin(hp.x*.004+hp.y*.003+uT*.7);
  col+=cream*rim*mix(.30*shimmer,.055,uMood)*uLines*(1.-day); col=mix(col,min(col*1.18,vec3(1.)),rim*day*.8); col=mix(col,vec3(1.,.50,.20)*mix(.55,1.,day),edge*mix(.62,.50,day)); col+=vec3(1.,.55,.25)*rim*edge*1.2;
  for(int j=0;j<8;j++){ if(uSig[j].w<=0.) continue; vec2 s=uSig[j].xy; float a=uSig[j].z, amp=uSig[j].w; float d=distance(hp,s);
    float r=460.*(1.-exp(-a*1.5)), w=20.+a*44.; float ring=exp(-pow((d-r)/w,2.))*exp(-a*.95);
    float pop=1.+1.1*exp(-a*3.2), pulse=1.+.10*sin(a*5.2);
    float core=exp(-d*d/900.), halo=exp(-d/58.)*.78+exp(-d/210.)*.20;
    float m=amp*uGlow*pulse*pop; col*=1.-clamp(.62*(halo*m+ring*.5),0.,.8);           // the light takes over the blue under it
    col+=uWarm*m*halo*(.62+1.9*rim)+uWarm*amp*uGlow*ring*(.16+3.2*rim)+vec3(1.,.74,.46)*core*m*.9; }
  float f=1.-exp(-pow(tt/uFogD,1.7)); col=mix(col,sky,clamp(f,0.,1.)*mix(1.-uMood*(1.-day),1.,smoothstep(.85,2.1,tt/uFogD)));   // far away the haze always wins, so the horizon stays soft
  o=vec4(max(col,0.),1.);
}`;
const FIN = `#version 300 es
precision highp float; uniform sampler2D uAcc; uniform float uN,uSeed,uV; out vec4 o;
float r(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031+uSeed); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){ vec3 c=texelFetch(uAcc,ivec2(gl_FragCoord.xy),0).rgb/uN; c=c/(1.+max(vec3(0.),c-.86)*.62);   // bright spots roll off softly
  c=pow(max(c,0.),vec3(1./2.2)); vec2 p=gl_FragCoord.xy; vec3 n=vec3(r(p)+r(p+71.3),r(p+17.7)+r(p+113.1),r(p+37.9)+r(p+151.7))-1.; o=vec4(c+n/255.*1.15,1.); }`;
export async function terrain(canvas, base = 'assets/') {
  const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true, alpha: false });
  const linear = gl.getExtension('OES_texture_float_linear');
  if (!linear) throw new Error('no float filtering');
  const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
  const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); gl.useProgram(p);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(p, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  const near = new Float32Array(await (await fetch(base + 'near2.f32')).arrayBuffer()), far = new Float32Array(await (await fetch(base + 'far2.f32')).arrayBuffer());
  const tex = (unit, data, wrap) => { const n = Math.round(Math.sqrt(data.length)); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, n, n, 0, gl.RED, gl.FLOAT, data);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap]]) gl.texParameteri(gl.TEXTURE_2D, k, v); };
  tex(0, near, gl.CLAMP_TO_EDGE); tex(1, far, gl.REPEAT);
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('no float target');
  const fin = gl.createProgram(); gl.attachShader(fin, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(fin, sh(gl.FRAGMENT_SHADER, FIN)); gl.bindAttribLocation(fin, a, 'a'); gl.linkProgram(fin);
  if (!gl.getProgramParameter(fin, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(fin));
  let acc; const target = () => { if (acc && acc.w === canvas.width && acc.h === canvas.height) return acc; const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, canvas.width, canvas.height);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return acc = { f, t, w: canvas.width, h: canvas.height }; };
  const u = n => gl.getUniformLocation(p, n); gl.uniform1i(u('uNear'), 0); gl.uniform1i(u('uFar'), 1);
  const U = Object.fromEntries(['uCam', 'uR', 'uU', 'uF', 'uTan', 'uAsp', 'uFogD', 'uMood', 'uLines', 'uT', 'uGlow', 'uRes', 'uSig', 'uWarm', 'uJit', 'uDay', 'uHA', 'uHB', 'uHC'].map(n => [n, u(n)]));
  const heightAt = (x, z) => { const n = 2048, i = Math.floor((x / 2048 + .5) * n), j = Math.floor((z / 2048 + .5) * n); if (i > 20 && j > 20 && i < n - 20 && j < n - 20) return near[j * n + i]; const m = 2048, c = 8192 / m; const ii = ((Math.floor((x + 4096) / c) % m) + m) % m, jj = ((Math.floor((z + 4096) / c) % m) + m) % m; return far[jj * m + ii]; };
  const norm = v => { const l = Math.hypot(...v); return v.map(x => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  const view = c => { if (c.F) return { F: c.F, R: c.R, Up: c.U }; const { pos, look, up = [0, 1, 0] } = c; const F = norm(sub(look, pos)), R = norm(cross(F, up)), Up = cross(R, F); return { F, R, Up }; };
  return {
    heightAt, T: 34,
    // One frame: `cams` are the same frame a few moments apart, each a hair to the side. Their average has clean edges and real motion blur.
    draw(cams, seed = 0) { cams = [cams].flat(); const A = target(); gl.viewport(0, 0, canvas.width, canvas.height); gl.bindFramebuffer(gl.FRAMEBUFFER, A.f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); const n = cams.length;
      cams.forEach((c, i) => { const { F, R, Up } = view(c);
        gl.uniform3fv(U.uCam, c.pos); gl.uniform3fv(U.uF, F); gl.uniform3fv(U.uR, R); gl.uniform3fv(U.uU, Up);
        gl.uniform1f(U.uTan, Math.tan(c.fov * Math.PI / 360)); gl.uniform1f(U.uAsp, canvas.width / canvas.height); gl.uniform2f(U.uRes, canvas.width, canvas.height);
        gl.uniform1f(U.uFogD, c.fog ?? 2600); gl.uniform1f(U.uMood, c.mood ?? 0); gl.uniform1f(U.uLines, c.lines ?? 1); gl.uniform1f(U.uT, c.t ?? 0); gl.uniform1f(U.uGlow, c.glow ?? 1); gl.uniform1f(U.uDay, c.day ?? 0);
        gl.uniform3fv(U.uWarm, c.warm ?? [1.0, .46, .16]);
        const s = new Float32Array(32); (c.signals ?? []).forEach((v, j) => s.set(v, j * 4)); gl.uniform4fv(U.uSig, s);
        for (const [j, k] of [[0, 'uHA'], [1, 'uHB'], [2, 'uHC']]) { const a = new Float32Array(12).fill(j === 2 ? -1 : 0); (c.hide ?? []).forEach((q, m) => q.forEach((e, l) => { a[m * 4 + l] = e[j]; })); gl.uniform4fv(U[k], a); }
        const halton = (k, b) => { let f = 1, r = 0; while (k > 0) { f /= b; r += f * (k % b); k = Math.floor(k / b); } return r; };
        gl.uniform2f(U.uJit, n > 1 ? halton(i + 1, 2) - .5 : 0, n > 1 ? halton(i + 1, 3) - .5 : 0); gl.drawArrays(gl.TRIANGLES, 0, 3); });
      gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(fin); gl.uniform1i(gl.getUniformLocation(fin, 'uAcc'), 2); gl.uniform1f(gl.getUniformLocation(fin, 'uN'), n); gl.uniform1f(gl.getUniformLocation(fin, 'uSeed'), (seed * .6180339) % 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3); gl.finish(); },
    // Where a point of the landscape is on a 1920 by 1080 frame.
    project(c, p, W = 1920, Hh = 1080) { const { F, R, Up } = view(c), d = sub(p, c.pos), z = dot(d, F), t = Math.tan(c.fov * Math.PI / 360); return { x: W / 2 + dot(d, R) / (z * t) * Hh / 2, y: Hh / 2 - dot(d, Up) / (z * t) * Hh / 2, z }; },
  };
}
