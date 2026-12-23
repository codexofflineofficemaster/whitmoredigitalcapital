/** The Whitmore seal as a polished object that turns slowly and reflects a dark studio. Falls back to a picture. */
// Reflections, darkness, glow and swing for each strength. The body class comes from the shine setting in admin.
const LEVELS = { s1: [0.85, 0.2, 0.3, 0.9], s2: [1.12, 0.7, 0.65, 1], s3: [1.5, 1, 1, 1.1] };
const SIZE = 2048, U = SIZE / 1040; // 1 unit of rosette.svg; the seal has a radius of 520 units
/** Engraved lines: red and green hold their slope, blue how much of the pixel is line, alpha is unused. */
function engraving() {
  const c = document.createElement('canvas'); c.width = c.height = SIZE;
  const g = c.getContext('2d', { willReadFrequently: true }), m = SIZE / 2; g.fillStyle = '#000'; g.fillRect(0, 0, SIZE, SIZE); g.strokeStyle = '#fff';
  const ring = (r, amp, waves, count, w) => { g.lineWidth = w * U; for (let k = 0; k < count; k++) { g.beginPath(); for (let i = 0; i <= 900; i++) { const t = i / 900 * Math.PI * 2, q = (r + amp * Math.sin(waves * t + k / count * Math.PI * 2)) * U; g[i ? 'lineTo' : 'moveTo'](m + q * Math.cos(t), m + q * Math.sin(t)); } g.stroke(); } };
  ring(430, 46, 36, 9, 1.5); ring(318, 58, 18, 8, 1.6); ring(205, 44, 12, 8, 1.7); ring(121, 24, 9, 6, 1.7);
  g.save(); g.translate(m, m); g.scale(2.35 * U, 2.35 * U); g.translate(-24, -20); g.lineWidth = 3.6;
  for (const p of ['M2 4 15 36 24 14 33 36 46 4', 'M10 4 18.4 24.6', 'M38 4 29.6 24.6']) g.stroke(new Path2D(p)); g.restore();
  const flat = g.getImageData(0, 0, SIZE, SIZE).data; g.filter = 'blur(1.7px)'; g.drawImage(c, 0, 0);
  const h = g.getImageData(0, 0, SIZE, SIZE).data, out = new Uint8Array(SIZE * SIZE * 4), at = (i) => h[i * 4];
  for (let y = 1; y < SIZE - 1; y++) for (let x = 1; x < SIZE - 1; x++) {
    const i = y * SIZE + x, dx = (at(i - 1) - at(i + 1)) / 105, dy = (at(i + SIZE) - at(i - SIZE)) / 105, l = Math.hypot(dx, dy, 1), o = i * 4;
    out[o] = (dx / l * 0.5 + 0.5) * 255; out[o + 1] = (dy / l * 0.5 + 0.5) * 255; out[o + 2] = flat[o]; out[o + 3] = 255;
  }
  return out;
}
const VERT = 'attribute vec2 p;varying vec2 v;void main(){v=p;gl_Position=vec4(p,0.,1.);}';
const FRAG = `precision highp float;varying vec2 v;uniform sampler2D n;uniform vec2 tilt;uniform float t,px,gain,dark,star;
const float Z=6.5,H=.05;
mat3 rot(vec2 a){float c=cos(a.x),s=sin(a.x),d=cos(a.y),e=sin(a.y);return mat3(c,0.,-s,0.,1.,0.,s,0.,c)*mat3(1.,0.,0.,0.,d,e,0.,-e,d);}
float win(float x,float a,float b,float s){return smoothstep(a-s,a+s,x)*(1.-smoothstep(b-s,b+s,x));}
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
// The studio: long lamps with hard edges, so a reflection crosses a polished face as a clean diagonal flash.
vec3 room(vec3 d,float s){
  float a=dot(d.xy,vec2(.80,.60)),b=dot(d.xy,vec2(-.60,.80)),q=d.z;
  vec3 c=vec3(.012,.05,.05)*(.6+d.y);
  c+=vec3(.90,1.,.97)*5.8*win(a,.14,.36,s)*mix(.12,1.,smoothstep(.14,.36,a))*win(b,-1.,.62,s+.05);
  c+=vec3(.62,1.,.90)*4.2*win(a,.385,.415,s);
  c+=vec3(.35,1.,.84)*3.6*win(a,-.56,-.34,s)*mix(1.,.10,smoothstep(-.56,-.34,a))*win(b,-.5,1.,s+.05);
  c+=vec3(1.,.66,.50)*2.0*win(a,-.66,-.62,s);
  c+=vec3(.80,1.,.95)*6.0*win(a,.60,.92,s+.02)*mix(1.,.2,smoothstep(.6,.92,a));
  return c;}
// Turned metal reflects a lamp as a pair of bright wedges that swing round as it tilts.
float wedge(vec3 L,vec3 V,vec3 T,vec3 N,float k){vec3 h=normalize(L+V);float x=dot(h,T);return pow(max(0.,1.-x*x),k)*max(0.,dot(N,L));}
vec4 shade(vec2 v,out float rr){
  mat3 M=rot(tilt),W=mat3(M[0][0],M[1][0],M[2][0],M[0][1],M[1][1],M[2][1],M[0][2],M[1][2],M[2][2]);
  vec3 o=W*vec3(0.,0.,Z),d=W*normalize(vec3(v*1.16,-Z));
  vec3 col=vec3(0.);float al=0.;
  float k=(H-o.z)/d.z;vec3 q=o+d*k;float r=length(q.xy),aa=px*1.3;rr=r;vec2 e=q.xy/max(r,1e-4);
  float A=dot(d.xy,d.xy),B=dot(o.xy,d.xy),C=dot(o.xy,o.xy)-1.,D=B*B-A*C;
  float side=0.;vec3 N=vec3(0.,0.,1.),V=-d;
  float ds=length(cross(vec3(0.)-o,d));
  if(r<1.){
    vec4 m=texture2D(n,vec2(q.x*.5+.5,.5-q.y*.5));vec2 g=m.xy*2.-1.;float ln=m.z,u=r*520.,an=atan(q.y,q.x);
    vec3 T=vec3(-e.y,e.x,0.);
    float bezel=step(494.,u),outer=step(381.,u)*(1.-bezel),coral=step(255.,u)*(1.-step(381.,u)),pale=step(156.,u)*(1.-step(255.,u)),inner=step(90.,u)*(1.-step(156.,u)),hub=1.-step(90.,u);
    // Polished edges between the rings.
    float w=2.6,lip=0.;
    lip+=win(u,492.-w,492.+w,.5)-win(u,381.-w,381.,.5)+win(u,381.,381.+w,.5)-win(u,255.-w,255.,.5)+win(u,255.,255.+w,.5)-win(u,156.-w,156.,.5)+win(u,156.,156.+w,.5)-win(u,90.,90.+w,.5)+win(u,90.-w,90.,.5);
    // A fluted rim, like the bezel of a watch.
    float tri=sin(an*150.);tri*=1.35-.35*tri*tri;
    vec3 nn=vec3(g*1.0,1.);nn.xy+=e*lip*.85;nn+=bezel*T*tri*.36;nn.xy+=bezel*e*(.10+.5*smoothstep(505.,519.,u));
    nn.xy+=e*(outer*.030-coral*.035+inner*.05);
    N=normalize(nn);vec3 Nw=normalize(M*N),Vw=normalize(M*V),Tw=normalize(M*T),R=reflect(-Vw,Nw);
    float fr=pow(1.-max(dot(Nw,Vw),0.),5.),metal=clamp(bezel+pale+hub+abs(lip),0.,1.);
    vec3 env=room(R,.012+.05*ln);
    vec3 lac=mix(vec3(.030,.20,.205),vec3(.004,.030,.032),dark)*(outer*.8+coral*1.+inner*.65);
    col=lac*(.55+.65*q.y*.5+.35);
    col+=env*(.085+.6*fr)*(1.-metal)*gain;
    col+=env*metal*(bezel*mix(vec3(.55,.86,.82),vec3(1.),.35)*.62+(pale+hub)*vec3(.10,.17,.165)+abs(lip)*vec3(.8,1.,.96)*.7)*gain;
    // Turned rings.
    vec3 L1=normalize(vec3(-.75+.35*sin(t*.31),.95,.75)),L2=normalize(vec3(.95,.25+.4*sin(t*.23),.7)),L3=normalize(vec3(-.3,-1.,.6));
    float gr=.86+.28*(hash(vec2(floor(u*2.2),3.))-.5);
    vec3 tm=mix(vec3(.05,.30,.29),vec3(.010,.075,.076),dark);
    tm+=gr*gain*(vec3(.86,1.,.97)*2.3*wedge(L1,Vw,Tw,Nw,130.)+vec3(.42,1.,.88)*1.25*wedge(L2,Vw,Tw,Nw,190.)+vec3(.50,.95,.88)*.45*wedge(L3,Vw,Tw,Nw,60.)+vec3(.30,.75,.70)*.32*wedge(L1,Vw,Tw,Nw,9.));
    col+=tm*(pale+hub)*(1.-min(1.,abs(lip)));
    col+=bezel*mix(vec3(.03,.13,.13),vec3(.004,.02,.021),dark);
    // The engraved lines are metal too: mint, copper and silver.
    vec3 tint=outer*vec3(.42,.95,.82)+coral*vec3(1.25,.50,.30)+pale*vec3(1.)+inner*vec3(.50,1.,.88)+hub*vec3(1.);
    float glow=.10+.22*smoothstep(-.9,1.,dot(q.xy,vec2(-.6,.8)));
    vec3 lc=tint*(glow+.50*env*gain*.55+.55*(1.-dark)*.35);
    lc+=hub*(vec3(.55,.62,.61)+env*.35);
    col=mix(col,lc,ln*(outer*.8+coral*.85+pale*.55+inner*.8+hub));
    // Clear glass over the engraved rings: lamps cross it as clean diagonal flashes.
    vec3 Nc=normalize(M*normalize(vec3(e*(outer*.055-coral*.045+inner*.09),1.))),Rc=reflect(-Vw,Nc);
    float glass=(outer+coral+inner)*(1.-min(1.,abs(lip)));
    col+=room(Rc,.006)*glass*(.034+.05*pow(1.-max(dot(Nc,Vw),0.),3.))*gain*gain*1.25;
    // Fine metal flakes in the copper ring.
    vec2 cell=floor(q.xy*230.);float f=hash(cell),tw=fract(f*7.+dot(tilt,vec2(9.,7.)));
    col+=coral*step(.986,f)*pow(max(0.,1.-abs(tw-.5)*5.),2.)*vec3(1.,.86,.76)*1.5*gain*smoothstep(.55,.0,length(fract(q.xy*230.)-.5));
    al=1.-smoothstep(1.-aa,1.,r);
  }
  if(al<1.&&D>0.){float k2=(-B-sqrt(D))/A;vec3 q2=o+d*k2;if(abs(q2.z)<H){float a=atan(q2.y,q2.x);vec3 n2=normalize(vec3(q2.xy,0.)+vec3(-q2.y,q2.x,0.)*sin(a*150.)*.16);vec3 R=reflect(normalize(M*d),normalize(M*n2));vec3 c2=room(R,.05)*vec3(.55,.85,.8)*.7*gain+vec3(.01,.04,.04);col=mix(c2,col,al);al=1.;}}
  col=col*(2.51*col+.03)/(col*(2.43*col+.59)+.14);col=pow(clamp(col,0.,1.),vec3(.92));
  // Light spilling off the rim where it catches the lamp, and one sharp glint.
  vec2 hot=normalize(vec2(-.62-tilt.x*1.5,.80+tilt.y*1.2));vec3 hp=M*vec3(hot*.985,H);vec2 p2=v*1.16-hp.xy*(Z/(Z-hp.z));
  float R0=length(v*1.16),halo=exp(-abs(R0-.985)*mix(26.,9.,star))*pow(max(0.,dot(v*1.16/max(R0,1e-3),hot)),5.);
  vec2 ev=smoothstep(vec2(1.),vec2(.86),abs(v));vec3 add=ev.x*ev.y*vec3(.45,1.,.90)*halo*.42*star;float dd=length(p2);
  float beat=.55+.45*sin(t*.9);add+=ev.x*ev.y*vec3(.92,1.,.98)*star*beat*(exp(-dd*42.)*1.2+exp(-abs(p2.x)*150.)*exp(-abs(p2.y)*11.)*.8+exp(-abs(p2.y)*150.)*exp(-abs(p2.x)*11.)*.8+exp(-dd*9.)*.22);
  return vec4(col*al+add*(1.-al*.25),al);}
void main(){
  float r,x;vec4 c=shade(v,r);
  // The fluted rim is finer than a pixel, so it is sampled four times.
  if(r>.92&&r<1.04){vec2 h=vec2(px*.22,0.);c=(c+shade(v+h.xy,x)+shade(v+h.yx,x)+shade(v+h.xx,x))*.25;}
  gl_FragColor=c;}`;

function start(box) {
  if (!box.clientWidth) return;
  const level = LEVELS[Object.keys(LEVELS).find((k) => document.body.classList.contains(k)) || 's2'];
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: box.dataset.still === '1' });
  if (!gl) return;
  const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const prog = gl.createProgram(); gl.attachShader(prog, make(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, make(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); const pos = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(pos); gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SIZE, SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, relief ??= engraving());
  for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.generateMipmap(gl.TEXTURE_2D);
  const at = (k) => gl.getUniformLocation(prog, k), uTilt = at('tilt'), uT = at('t'), uPx = at('px');
  ['gain', 'dark', 'star'].forEach((k, i) => gl.uniform1f(at(k), level[i]));
  const swing = level[3], want = [0, 0], now = [0, 0], calm = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0, seen = true, last = Number(box.dataset.at || 2600);
  const size = () => { const w = Math.min(1500, Math.round(box.clientWidth * Math.min(devicePixelRatio * 1.2, 2))); if (w && canvas.width !== w) { canvas.width = canvas.height = w; gl.viewport(0, 0, w, w); } };
  const draw = (ms) => {
    const t = ms / 1000; for (const i of [0, 1]) now[i] += (want[i] - now[i]) * 0.07;
    gl.uniform2f(uTilt, -0.16 + Math.sin(t * 0.55) * 0.30 * swing + now[0], 0.10 + Math.sin(t * 0.41 + 1) * 0.17 * swing + now[1]); gl.uniform1f(uT, t); gl.uniform1f(uPx, 2.32 / canvas.width); gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const loop = (ms) => { frame = 0; if (!box.isConnected) return; if (ms - last > 15) { last = ms; draw(ms); } go(); };
  const go = () => { if (!frame && seen && !document.hidden && !calm.matches && box.dataset.still !== '1') frame = requestAnimationFrame(loop); };
  size(); draw(last); canvas.setAttribute('aria-hidden', 'true'); box.append(canvas); box.classList.add('lit');
  new ResizeObserver(() => { size(); draw(last); }).observe(box);
  new IntersectionObserver(([e]) => { if (!box.isConnected) return gl.getExtension('WEBGL_lose_context')?.loseContext(); seen = e.isIntersecting; go(); }).observe(box);
  document.addEventListener('visibilitychange', go); calm.addEventListener('change', go);
  box.closest('.hero, .lead').addEventListener('pointermove', (e) => { const r = box.getBoundingClientRect(); want[0] = (e.clientX - r.x - r.width / 2) / innerWidth * 0.8; want[1] = (e.clientY - r.y - r.height / 2) / innerHeight * -0.45; });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); canvas.remove(); box.classList.remove('lit'); });
  go();
}
let relief;
for (const box of document.querySelectorAll('.seal')) { try { start(box); } catch (e) { console.warn('The seal is shown as a picture.', e.message); } }
