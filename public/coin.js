/** The coin on the home page: one black disc, an engraved surface and green studio lighting, drawn in a shader. */
const box = document.querySelector('.coin');
const SIZE = 1024;

/** Draw the relief in grey (white is high), then turn its slopes into a normal map. */
function relief() {
  const c = document.createElement('canvas'); c.width = c.height = SIZE;
  const g = c.getContext('2d', { willReadFrequently: true }), m = SIZE / 2, ring = (r, w, v) => { g.beginPath(); g.arc(m, m, r * m, 0, 7); g.lineWidth = w * m; g.strokeStyle = `rgb(${v},${v},${v})`; g.stroke(); };
  g.fillStyle = '#5a5a5a'; g.fillRect(0, 0, SIZE, SIZE);
  ring(0.955, 0.075, 235); ring(0.9, 0.012, 40);
  g.fillStyle = '#d8d8d8';
  for (let i = 0; i < 96; i++) { const a = i / 96 * Math.PI * 2; g.beginPath(); g.arc(m + Math.cos(a) * 0.862 * m, m + Math.sin(a) * 0.862 * m, 0.013 * m, 0, 7); g.fill(); }
  ring(0.82, 0.008, 200);
  // The same engraved pattern as the certificates and banknotes elsewhere on the site.
  const wave = (r, amp, n, count, v) => { g.lineWidth = 2.1; g.strokeStyle = `rgb(${v},${v},${v})`; for (let k = 0; k < count; k++) { g.beginPath(); for (let i = 0; i <= 720; i++) { const t = i / 720 * Math.PI * 2, q = (r + amp * Math.sin(n * t + k / count * Math.PI * 2)) * m; g[i ? 'lineTo' : 'moveTo'](m + q * Math.cos(t), m + q * Math.sin(t)); } g.stroke(); } };
  wave(0.68, 0.11, 24, 8, 190); wave(0.525, 0.035, 36, 5, 175);
  g.beginPath(); g.arc(m, m, 0.47 * m, 0, 7); g.fillStyle = '#4a4a4a'; g.fill(); ring(0.47, 0.016, 235);
  g.save(); g.translate(m, m); g.scale(7.8, 7.8); g.translate(-24, -20); g.lineWidth = 3.6; g.lineCap = 'butt'; g.lineJoin = 'miter'; g.strokeStyle = '#fff';
  g.shadowColor = '#fff'; g.shadowBlur = 3;
  for (const p of ['M2 4 15 36 24 14 33 36 46 4', 'M10 4 18.4 24.6', 'M38 4 29.6 24.6']) g.stroke(new Path2D(p));
  g.restore();
  g.filter = 'blur(1.4px)'; g.drawImage(c, 0, 0);
  const h = g.getImageData(0, 0, SIZE, SIZE).data, out = new Uint8Array(SIZE * SIZE * 4), at = (x, y) => h[((y & (SIZE - 1)) * SIZE + (x & (SIZE - 1))) * 4];
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const dx = (at(x - 1, y) - at(x + 1, y)) / 62, dy = (at(x, y + 1) - at(x, y - 1)) / 62, l = Math.hypot(dx, dy, 1), i = (y * SIZE + x) * 4;
    out[i] = (dx / l * 0.5 + 0.5) * 255; out[i + 1] = (dy / l * 0.5 + 0.5) * 255; out[i + 2] = at(x, y); out[i + 3] = 255;
  }
  return out;
}
const VERT = 'attribute vec2 p;varying vec2 v;void main(){v=p;gl_Position=vec4(p,0.,1.);}';
const FRAG = `precision highp float;varying vec2 v;uniform sampler2D n;uniform vec2 tilt;uniform float t,px;
const float H=.075;
mat3 rot(vec2 a){float c=cos(a.x),s=sin(a.x),d=cos(a.y),e=sin(a.y);return mat3(c,0.,-s,0.,1.,0.,s,0.,c)*mat3(1.,0.,0.,0.,d,e,0.,-e,d);}
float soft(vec3 d,vec3 l,float w){return smoothstep(w,w+(1.-w)*.55,dot(d,normalize(l)));}
// A black studio: one white softbox, two green ones, and a strip of light that travels across.
vec3 room(vec3 d,float r){
  vec3 c=mix(vec3(.004,.012,.007),vec3(.05,.085,.062),smoothstep(-.5,.9,d.y));
  c+=vec3(.86,1.,.91)*1.5*soft(d,vec3(-.75,.85,.6),.9-r);
  c+=vec3(.05,1.,.36)*2.3*soft(d,vec3(.98,.12,.42),.86-r);
  c+=vec3(.03,.85,.3)*1.05*soft(d,vec3(-.55,-.85,.35),.86-r);
  float band=dot(d,normalize(vec3(.6,.42,0.)))-sin(t*.45)*.7;
  c+=vec3(.45,1.,.62)*1.25*exp(-band*band*60.);
  return c;}
vec3 metal(vec3 N,vec3 V,float r,float ao){
  vec3 R=reflect(V,N);vec3 e=(room(R,r)*2.+room(normalize(R+vec3(.09,.05,0.)),r+.05)+room(normalize(R-vec3(.06,.09,0.)),r+.05))/4.;
  float f=pow(1.-max(dot(-V,N),0.),4.);
  return e*mix(vec3(.62,.72,.66),vec3(1.),f)*ao+vec3(.02,.5,.18)*f*.8+vec3(.004,.011,.007);}
void main(){
  mat3 M=rot(tilt),W=mat3(M[0][0],M[1][0],M[2][0],M[0][1],M[1][1],M[2][1],M[0][2],M[1][2],M[2][2]);
  vec3 o=W*vec3(0.,0.,5.2),d=W*normalize(vec3(v*1.12,-5.2));
  float best=1e5,edge=0.;vec3 N,P;float ao=1.,ro=.03,shine=1.;
  float s=d.z<0.?1.:-1.;float k=(s*H-o.z)/d.z;vec3 q=o+d*k;float rad=length(q.xy);
  if(rad<1.){best=k;P=q;vec2 uv=vec2(q.x*s,q.y)*.5+.5;vec4 m=texture2D(n,vec2(uv.x,1.-uv.y));vec2 g=(m.xy*2.-1.);N=normalize(vec3(g.x*s*.95,g.y*.95,s*sqrt(max(.05,1.-dot(g,g)))));N=normalize(mix(N,vec3(normalize(q.xy),0.),smoothstep(.985,1.,rad)*.75));ao=mix(.5,1.,smoothstep(.15,.75,m.z));ro=.04;shine=1.+1.5*smoothstep(.86,.95,m.z);}
  float A=dot(d.xy,d.xy),B=dot(o.xy,d.xy),C=dot(o.xy,o.xy)-1.,D=B*B-A*C;
  if(D>0.){float k2=(-B-sqrt(D))/A;vec3 q2=o+d*k2;if(abs(q2.z)<H&&k2<best){best=k2;P=q2;float a=atan(q2.y,q2.x);vec3 u=vec3(-q2.y,q2.x,0.);N=normalize(vec3(q2.xy,0.)+u*sin(a*150.)*.42);ao=.72+.28*cos(a*150.);ro=.07;shine=1.;}}
  if(best>1e4){gl_FragColor=vec4(0.);return;}
  vec3 c=metal(normalize(M*N),normalize(M*d),ro,ao)*shine+vec3(.05,.1,.07)*(shine-1.);
  c=c*(2.51*c+.03)/(c*(2.43*c+.59)+.14);
  float near=1.;if(rad>1.-px*2.&&rad<1.&&D<=0.)near=.6;
  gl_FragColor=vec4(pow(clamp(c,0.,1.),vec3(.88)),1.)*near;}`;

function start() {
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: box.dataset.still === '1' });
  if (!gl) return;
  const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const prog = gl.createProgram(); gl.attachShader(prog, make(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, make(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, 'p'); gl.vertexAttribPointer(gl.getAttribLocation(prog, 'p'), 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SIZE, SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, relief()); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic'); if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  const at = (k) => gl.getUniformLocation(prog, k), uTilt = at('tilt'), uT = at('t'), uPx = at('px');
  const want = [0, 0], now = [0, 0], calm = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0, seen = true, last = 0;
  const size = () => { const w = Math.round(box.clientWidth * Math.min(devicePixelRatio * 1.25, 2)); if (w && canvas.width !== w) { canvas.width = canvas.height = w; gl.viewport(0, 0, w, w); } };
  const draw = (ms) => {
    const t = ms / 1000; for (const i of [0, 1]) now[i] += (want[i] - now[i]) * 0.06;
    gl.uniform2f(uTilt, -0.42 + Math.sin(t * 0.5) * 0.34 + now[0], 0.16 + Math.sin(t * 0.37) * 0.08 + now[1]); gl.uniform1f(uT, t); gl.uniform1f(uPx, 2 / canvas.width); gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const loop = (ms) => { frame = 0; if (!box.isConnected) return; if (ms - last > 15) { last = ms; draw(ms); } go(); };
  const go = () => { if (!frame && seen && !document.hidden && !calm.matches && !box.dataset.still) frame = requestAnimationFrame(loop); };
  last = Number(box.dataset.at || 900); size(); draw(last); canvas.setAttribute('aria-hidden', 'true'); box.append(canvas); box.classList.add('lit');
  new ResizeObserver(() => { size(); draw(last); }).observe(box);
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; go(); }).observe(box);
  document.addEventListener('visibilitychange', go); calm.addEventListener('change', go);
  box.closest('.hero').addEventListener('pointermove', (e) => { const r = box.getBoundingClientRect(); want[0] = (e.clientX - r.x - r.width / 2) / innerWidth * 0.7; want[1] = (e.clientY - r.y - r.height / 2) / innerHeight * -0.35; });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); canvas.remove(); box.classList.remove('lit'); });
  go();
}
if (box) { try { start(); } catch (e) { console.warn('The coin is shown as a picture.', e.message); } }
