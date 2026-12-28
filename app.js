import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const $ = id => document.getElementById(id);
const stage = $('stage'), cv = $('gl'), tools = $('tools'), nextB = $('next'), helpB = $('help');
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const PRODUCT = 'https://quietlab.com/products/quietlab-pro%C2%AE-anti-snoring-mouthpiece';
let THIN_Y = 1;
const HW = 29.95, D = 38.8, NO = 2.05, HINGE = 8.4;   // plan sizes of the model, mm
const CLICK = 1.25;                                   // how far one click moves a tray on screen, mm
const OPEN = 122;                                     // fold angle while building and setting
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t;

/* ------------------------------------------------ state */
const cur = { fold: OPEN, loOff: 0, loSl: 0, upOff: 0, upSl: 0, sq: 0, in: 1, jaw: 0, jawZ: 0, teeth: 0, card: 0, thin: 0, fov: 26, az: 48, el: 14, R: 40, cx: 0, cy: 6, cz: 12 };
const to = { ...cur }, speed = {};
const click = { lo: 0, up: 0 }, on = { lo: true, up: true };
let step = 0, sub = 0, done = false, ready = false, free = false, orbit = { az: 0, el: 0 }, idle = 0, busy = false;
const set = o => Object.assign(to, o);
const rel = () => click.lo - click.up;

/* ------------------------------------------------ sound */
let ac, master, loops = {}, soundOn = true, snore = null;
const snoring = t => snore ? snore.e[Math.min(snore.e.length - 1, Math.max(0, ac.currentTime - snore.t0) % snore.dur * 40 | 0)] : t % 3.4 < 1.6 ? .8 : 0;   // how loud the snore is right now, 0 to 1
function audio() {
  if (ac) { ac.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  ac = new AC(); master = ac.createGain(); master.gain.value = soundOn ? 1 : 0; master.connect(ac.destination);
  for (const n of ['snore', 'breath']) fetch(n + '.mp3').then(r => r.arrayBuffer()).then(b => ac.decodeAudioData(b)).then(buf => {
    const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = buf; s.loop = true; g.gain.value = 0; s.connect(g).connect(master); s.start(); loops[n] = g; if (n === 'snore') { const d = buf.getChannelData(0), w = buf.sampleRate / 40 | 0, e = []; for (let i = 0; i + w <= d.length; i += w) { let a = 0; for (let k = i; k < i + w; k++) a += d[k] * d[k]; e.push(Math.sqrt(a / w)); } const m = Math.max(...e); snore = { e: e.map(v => v / m), t0: ac.currentTime, dur: buf.duration }; }
  }).catch(() => {});
}
function tone(f, t, vol, type = 'triangle', at = 0) {
  if (!ac) return; const o = ac.createOscillator(), g = ac.createGain(), n = ac.currentTime + at;
  o.type = type; o.frequency.setValueAtTime(f, n); o.frequency.exponentialRampToValueAtTime(f * .5, n + t);
  g.gain.setValueAtTime(vol, n); g.gain.exponentialRampToValueAtTime(.0001, n + t); o.connect(g).connect(master); o.start(n); o.stop(n + t + .02);
}
function noise(t, vol, freq) {
  if (!ac) return; const b = ac.createBuffer(1, ac.sampleRate * t, ac.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = b; f.type = 'bandpass'; f.frequency.value = freq; g.gain.value = vol;
  s.connect(f).connect(g).connect(master); s.start();
}
const buzz = ms => { try { navigator.vibrate?.(ms); } catch {} };
const snap = () => { noise(.05, .9, 2600); tone(320, .09, .28); tone(1250, .04, .12, 'square', .012); buzz(18); };
const pop = () => { noise(.07, .5, 1200); tone(210, .1, .18); buzz(8); };
const tick = () => { noise(.025, .35, 3400); buzz(5); };
const win = () => { tone(523, .5, .1, 'sine'); tone(784, .7, .1, 'sine', .09); };
$('sound').onclick = () => {
  soundOn = !soundOn; audio(); if (master) master.gain.value = soundOn ? 1 : 0;
  $('sound').setAttribute('aria-pressed', soundOn); $('sound').querySelector('span').textContent = soundOn ? 'Sound on' : 'Sound off';
};

/* ------------------------------------------------ three.js */
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' }); }
catch { nextB.outerHTML = `<a class="btn" href="${PRODUCT}" target="_blank" rel="noopener">See QuietLab Pro</a>`; $('text').textContent = 'This device cannot show the 3D model. The photos below show the same moves with the real mouthpiece.'; throw new Error('no webgl'); }
const small = matchMedia('(max-width:860px)');
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, 1, 5, 2600);
const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(46, 130, 52); scene.add(key);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.VSMShadowMap; key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 16; key.shadow.blurSamples = 25; key.shadow.bias = -.0006;
Object.assign(key.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, near: 10, far: 330 });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: 0x1f4d92, opacity: .11, depthWrite: false })); floor.receiveShadow = true; floor.renderOrder = -1; scene.add(floor);
{ // photo studio: white room, one big softbox above, two strips, dark cards that draw the edges of the clear plastic
  const s = new THREE.Scene(); s.background = new THREE.Color(0xdcdee2);
  const box = (w, h, x, y, z, c, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: 2 })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  box(8, 5, 1, 9, 2, 0xffffff, 7); box(1.3, 9, -9, 3, 3, 0xffffff, 8); box(1.3, 9, 9, 3, -1, 0xffffff, 8); box(5, 1, 0, 4, 10, 0xffffff, 5);
  for (const [x, z] of [[-6.5, 6.5], [6.5, 6.5], [6.5, -6.5], [-6.5, -6.5]]) box(2, 9, x, 1, z, 0x39404c, .5);
  const p = new THREE.PMREMGenerator(renderer); scene.environment = p.fromScene(s, .008).texture; p.dispose();
}
const bg = document.createElement('canvas'), bgT = new THREE.CanvasTexture(bg); bgT.colorSpace = THREE.SRGBColorSpace; scene.background = bgT;

const sq = { value: 0 };
/* Both plastics are thin and see-through, as in the product photos. Every wall is blended over what is behind it.
   clear: almost nothing face-on, grey-blue where the wall turns away. blue: light travels 1.6 mm face-on (pale) but far along the edge (deep azure). */
const plastic = (m, kind) => {
  m.transparent = true; m.customProgramCacheKey = () => 'p' + kind;
  m.onBeforeCompile = s => {
    s.uniforms.uSq = sq;
    s.vertexShader = 'uniform float uSq; varying vec3 vN0;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n vN0=objectNormal; transformed.x*=1.-uSq*(1.-clamp(abs(transformed.z)/${D},0.,1.));`);
    s.fragmentShader = 'varying vec3 vN0;\n' + s.fragmentShader.replace('#include <opaque_fragment>', `
      float nv = abs(dot(normalize(normal), normalize(vViewPosition))), fr = 1. - nv; vec3 n0 = normalize(vN0);
      vec3 sp = totalSpecular; ` + (kind === 'clear' ? `
      vec3 V = normalize(vViewPosition), rd = refract(-V, normalize(normal) * (dot(normal, V) < 0. ? -1. : 1.), .667);
      float b1 = smoothstep(.10, .0, abs(rd.x - .22)) + smoothstep(.07, .0, abs(rd.x + .30)) + smoothstep(.09, .0, abs(rd.y - .26)) + smoothstep(.06, .0, abs(rd.y + .20));   // the dark cards of the studio, bent by the plastic
      float a = .07 + .22 * pow(fr, 1.5) + .62 * pow(fr, 4.) + .2 * min(b1, 1.); a = min(a, .85); vec3 body = mix(vec3(.62, .72, .85), vec3(.16, .25, .42), pow(fr, 1.6)); sp = sp * 1.25 + vec3(.5) * smoothstep(.55, 1.4, max(sp.r, max(sp.g, sp.b)));` : `
      float side = ${kind === 'blue' ? '1. - abs(n0.y)' : 'abs(n0.x)'}; side = smoothstep(.25, .95, side);
      float path = mix(1.6 / max(nv, .16), 13., side), dens = 1. - exp(-path * .125); float a = clamp(.16 + .86 * dens, 0., .96);
      vec3 body = mix(vec3(.22, .55, .97), vec3(.0, .20, .84), dens); body *= .86 + .22 * clamp(dot(totalDiffuse, vec3(.333)) * 2.2, 0., 1.); sp *= .5;`) + `
      float l = clamp(max(sp.r, max(sp.g, sp.b)), 0., 1.), A = a + l - a * l; outgoingLight = (body * a * (1. - l) + sp) / max(A, .001); diffuseColor.a = A;
      #include <opaque_fragment>`);
  }; return m;
};
const M = {
  shell: plastic(new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: .06, ior: 1.5, side: 2, depthWrite: false }), 'clear'),
  peg: plastic(new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: .1, ior: 1.5, side: 2, depthWrite: false }), 'clear'),
  plate: plastic(new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: .16, ior: 1.5 }), 'blue'),
  bridge: plastic(new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: .16, ior: 1.5 }), 'bridge'),
  tooth: new THREE.MeshPhysicalMaterial({ color: 0xf4efe2, roughness: .28, clearcoat: .6, clearcoatRoughness: .2, envMapIntensity: .55 }),
  gum: new THREE.MeshPhysicalMaterial({ color: 0xc9626b, roughness: .42, clearcoat: .5, clearcoatRoughness: .35, envMapIntensity: .45 })
};
const rig = new THREE.Group(), mouth = new THREE.Group(), jaw = new THREE.Group(); scene.add(rig, mouth);
const P = {};                                         // parts of the model

function prepPegs(mesh) {                             // shorten the pegs a little so five clicks fit the window
  const p = mesh.geometry.attributes.position, cl = [];
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); let c = cl.find(c => Math.sign(c.x) === Math.sign(x) && Math.abs(c.z - z) < 4.6); if (!c) cl.push(c = { x, z, a: [] }); c.a.push(i); }
  for (const c of cl) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const i of c.a) { x0 = Math.min(x0, p.getX(i)); x1 = Math.max(x1, p.getX(i)); z0 = Math.min(z0, p.getZ(i)); z1 = Math.max(z1, p.getZ(i)); }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; for (const i of c.a) p.setZ(i, cz + (p.getZ(i) - cz) * .6);
  }
  p.needsUpdate = true;
}
/* teeth, drawn on the middle line of the tray */
function archLine() {
  const o = []; for (let i = 0; i <= 240; i++) { const a = Math.PI * i / 240, c = Math.cos(a), s = Math.sin(a); o.push(new THREE.Vector2(HW * Math.sign(c) * Math.abs(c) ** (2 / NO), D * Math.abs(s) ** (2 / NO))); }
  const m = []; for (let i = 1; i < 240; i++) { const t = o[i + 1].clone().sub(o[i - 1]).normalize(), n = new THREE.Vector2(-t.y, t.x); if (o[i].y > 4) m.push(o[i].clone().addScaledVector(n, 5.5)); }
  const L = [0]; for (let i = 1; i < m.length; i++) L.push(L[i - 1] + m[i].distanceTo(m[i - 1]));
  const len = L.at(-1); return { len, at(s) { s = clamp(s, 0, len - .001); let i = L.findIndex(l => l > s); i = Math.max(1, i); const f = (s - L[i - 1]) / (L[i] - L[i - 1]), p = m[i - 1].clone().lerp(m[i], f), q = m[Math.min(m.length - 1, i + 2)].clone().sub(m[Math.max(0, i - 3)]).normalize(); return { x: p.x, z: p.y, t: q }; } };
}
function tooth(w, h, d, kind, dir) {                  // dir -1 = biting edge down (upper), +1 = up (lower)
  let g = new THREE.BoxGeometry(2, 2, 2, 9, 9, 9); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g, 1e-4);
  const p = g.attributes.position; for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const X = x * x, Y = y * y, Z = z * z, k = .5;
    x = mix(x, x * Math.sqrt(1 - Y / 2 - Z / 2 + Y * Z / 3), k); y = mix(y, y * Math.sqrt(1 - Z / 2 - X / 2 + Z * X / 3), k); z = mix(z, z * Math.sqrt(1 - X / 2 - Y / 2 + X * Y / 3), k);
    const e = clamp((y * dir + 1) / 2, 0, 1);         // 0 at the gum, 1 at the biting edge
    if (kind === 'i') { z *= mix(1, .42, e); x *= mix(.84, 1, e); } else if (kind === 'c') { z *= mix(1, .5, e); x *= mix(.9, 1 - .35 * Math.max(0, e - .6) / .4, e); y += dir * .12 * e * (1 - Math.abs(x)); }
    else { x *= mix(.9, 1, e); y += dir * e * .09 * (Math.cos(x * Math.PI * (kind === 'm' ? 1.6 : .8) + (kind === 'm' ? Math.PI : 0)) + Math.cos(z * Math.PI * 1.1 + Math.PI)); }
    p.setXYZ(i, x * w / 2, y * h / 2, z * d / 2);
  } g.computeVertexNormals(); return g;
}
function arch(group, dir, edge) {
  const line = archLine(), up = dir < 0;
  const set = up ? [['m', 9.6, 6.4, 9], ['m', 10.2, 7, 9.4], ['p', 6.8, 7.8, 8.4], ['p', 7, 8.2, 8.2], ['c', 7.6, 9.8, 7], ['i', 6.8, 8.8, 5.4], ['i', 8.8, 10, 5.8]] : [['m', 10.2, 6.2, 8.8], ['m', 10.8, 6.6, 9], ['p', 7, 7.4, 7.6], ['p', 7, 7.8, 7.2], ['c', 6.8, 9.4, 6.6], ['i', 6, 8.4, 5], ['i', 5.6, 8.2, 4.8]];
  const all = [...set, ...set.slice().reverse()], sum = all.reduce((a, t) => a + t[1], 0), k = line.len / sum; let s = 0; const mids = [];
  for (const [kind, w, h, d] of all) { const W = w * k, q = line.at(s + W / 2), m = new THREE.Mesh(tooth(W * .99, h, d, kind, dir), M.tooth); mids.push([s + W / 2, W, h]); m.position.set(q.x, edge - dir * h / 2, q.z); m.rotation.y = Math.atan2(-q.t.y, q.t.x); group.add(m); s += W; }
  const N = 150, K = 18, v = [], ix = []; for (let i = 0; i <= N; i++) {
    const a = line.len * i / N, q = line.at(a), near = mids.reduce((b, m) => Math.abs(m[0] - a) < Math.abs(b[0] - a) ? m : b), b = Math.cos(clamp((a - near[0]) / near[1] * 2, -1, 1) * Math.PI / 2), end = Math.sqrt(clamp(Math.min(i, N - i) / 7, 0.02, 1)), nx = -q.t.y, nz = q.t.x;
    for (let j = 0; j < K; j++) { const f = j / K * Math.PI * 2, cs = Math.cos(f), sn = Math.sin(f), toEdge = sn * dir > 0, hh = (toEdge ? 4.6 - 1.7 * b : 7.5) * end, ww = (5.1 + .55 * b) * end; v.push(q.x + nx * cs * ww, edge - dir * (near[2] + 1.2) + sn * hh, q.z + nz * cs * ww); }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < K; j++) { const a = i * K + j, b = i * K + (j + 1) % K, c = a + K, d = b + K; ix.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(ix); g.computeVertexNormals(); const gm = M.gum.clone(); gm.side = 2; group.add(new THREE.Mesh(g, gm));
}
{ const upA = new THREE.Group(), loA = new THREE.Group(), r2 = HINGE / Math.PI * 2; arch(upA, -1, r2 + 2.1); arch(loA, 1, -2.1); jaw.add(loA); jaw.position.set(0, 14, -40); loA.position.set(0, -14, 40); mouth.add(upA, jaw); mouth.visible = false; }

/* ------------------------------------------------ pose the model from the numbers in cur */
function pose() {
  if (!ready) return;
  const b = Math.max(cur.fold, .01) * Math.PI / 180, r = HINGE / b;
  P.UP.position.set(0, r * (1 - Math.cos(b)), -r * Math.sin(b)); P.UP.rotation.x = b;
  for (const br of P.bridges) { const inf = br.morphTargetInfluences; inf.fill(0); const f = clamp(cur.fold, 0, 180) / 30, i = Math.min(5, Math.floor(f)), t = f - i; inf[i] = 1 - t; if (i < 5) inf[i + 1] = t; }
  P.lo.position.set(0, -cur.loOff, cur.loSl); P.up.position.set(0, -cur.upOff, -cur.upSl); sq.value = cur.sq;
  const u = cur.in; rig.position.set(0, u < 1 ? -14 * (1 - clamp((u - .74) / .26, 0, 1)) * (cur.teeth > 0 ? 1 : 0) : 0, 70 * (1 - clamp(u / .74, 0, 1)) - (cur.teeth > .01 ? cur.upSl : 0));
  P.lo.visible = P.up.visible = cur.loOff < 34; rig.scale.y = 1 - (1 - THIN_Y) * cur.thin * clamp((cur.loOff - 34) / 20, 0, 1) * clamp(1 - cur.fold / 12, 0, 1);   // the card part draws the frame 0.01 in thinner than the card
  card.visible = cur.card > .01; floor.position.y = -20 - mix(Math.min(cur.loOff, 34), mix(-4, -17, cur.card), cur.thin); floor.visible = cur.teeth < .02 && cur.el > 5; card.position.set(32 + 110 * (1 - cur.card), .126, -4.4); rig.position.x = -33 * cur.card;
  mouth.visible = cur.teeth > .01; mouth.scale.setScalar(Math.max(.01, cur.teeth)); jaw.rotation.x = cur.jaw * Math.PI / 180; jaw.position.z = -40 + cur.jawZ;
}
/* camera: the model sits in the middle of the part of the stage that the text leaves free */
let W = 1, H = 1, box = { x: 0, y: 0, w: 1, h: 1 };
function layout() {
  W = stage.clientWidth; H = stage.clientHeight; const p = $('panel'), s = small.matches;
  if (s) { const c = p.offsetTop + $('copy').offsetTop; box = { x: 0, y: 22, w: W, h: Math.max(130, c - 34) }; } else { const l = p.offsetLeft + p.offsetWidth; box = { x: l + 10, y: 20, w: W - l - 30, h: H - 40 }; }
  renderer.setSize(W, H, false); cam.aspect = W / H;
  const k = .35; bg.width = Math.round(W * k); bg.height = Math.round(H * k); const c = bg.getContext('2d'), x = (box.x + box.w / 2) * k, y = (box.y + box.h / 2) * k, R = Math.max(box.w, box.h) * .75 * k;
  c.fillStyle = '#e6e6e8'; c.fillRect(0, 0, bg.width, bg.height); const g = c.createRadialGradient(x, y, 0, x, y, R); g.addColorStop(0, '#f1f1f2'); g.addColorStop(.6, '#e9e9eb'); g.addColorStop(1, '#e6e6e8'); c.fillStyle = g; c.fillRect(0, 0, bg.width, bg.height); bgT.dispose(); bgT.needsUpdate = true;
  const a = $('air'), r = Math.min((box.w - (s ? 112 : 0)) / 540, box.h / 600) * (s ? 1 : .94); a.style.cssText = `width:${540 * r}px;height:${600 * r}px;left:${box.x + box.w / 2 - 270 * r}px;top:${box.y + box.h / 2 - 300 * r}px`;
}
function camera() {
  cam.fov = cur.fov;
  const f = Math.tan(cam.fov * Math.PI / 360), d = cur.R * H / (Math.min(box.w, box.h * 1.12) * f), az = (cur.az + orbit.az) * Math.PI / 180, el = clamp(cur.el + orbit.el, -70, 80) * Math.PI / 180;
  cam.position.set(cur.cx + d * Math.cos(el) * Math.sin(az), cur.cy + d * Math.sin(el), cur.cz + d * Math.cos(el) * Math.cos(az)); cam.lookAt(cur.cx, cur.cy, cur.cz);
  cam.setViewOffset(W, H, W / 2 - (box.x + box.w / 2), H / 2 - (box.y + box.h / 2), W, H); cam.updateMatrixWorld();
}
const v3 = new THREE.Vector3(), scr = p => { const q = p.clone().project(cam); return { x: (q.x + 1) / 2 * W, y: (1 - q.y) / 2 * H }; };

/* ------------------------------------------------ handling: every drag follows the real path of the part */
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(); let drag = null;
const parent = { lo: () => P.LO, up: () => P.UP };
const shellPoint = (w, off, sl, base) => parent[w]().localToWorld(v3.set(base.x, base.y - off, base.z + (w === 'lo' ? sl : -sl)).clone());
function pick(e) {
  const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; mouse.set(x / W * 2 - 1, 1 - y / H * 2); ray.setFromCamera(mouse, cam);
  const h = ray.intersectObjects([rig, ...(mouth.visible ? [mouth] : [])], true).find(h => h.object.userData.part); let best = h ? { part: h.object.userData.part, p: h.point } : null;
  if (!best) { let m = 60; for (const w of ['lo', 'up', 'jaw']) { const a = anchor(w); if (!a) continue; const s = scr(a), d = Math.hypot(s.x - x, s.y - y); if (d < m) { m = d; best = { part: w, p: a }; } } }
  return { x, y, ...best };
}
function anchor(w) {
  if (!ready) return null; if (step === 6) return w === 'frame' ? P.LO.localToWorld(new THREE.Vector3(cardOn ? (to.fov < 10 ? HW - 9 : 0) : -HW + 4, .8, cardOn ? (to.fov < 10 ? 0 : D + 3) : 8)) : w === 'card' && cardOn ? card.localToWorld(new THREE.Vector3(to.fov < 10 ? -20 : 0, -.4, to.fov < 10 ? 0 : 42)) : null;
  if (w === 'lo') return P.lo.localToWorld(new THREE.Vector3(0, -6, D - 4)); if (w === 'up') return P.up.localToWorld(new THREE.Vector3(0, -6, -D + 4));
  if (w === 'frame') return P.LO.localToWorld(new THREE.Vector3(HW - 7, 1, 6)); if (w === 'jaw' && mouth.visible) return jaw.localToWorld(new THREE.Vector3(0, -22, 40 + D - 6));
  return null;
}
const solve1 = (f, x, h, dx, dy) => { const a = scr(f(x)), b = scr(f(x + h)), tx = (b.x - a.x) / h, ty = (b.y - a.y) / h, l = tx * tx + ty * ty; return l < 1e-6 ? 0 : (dx * tx + dy * ty) / l; };
function canGrab(part) {
  if (done && !free && step !== 1) return null; if (busy) return null;
  if (step === 1) return part === 'lo' || part === 'up' ? part : null;
  if (step === 3) return part === 'up' || part === 'upf' ? 'fold' : null;
  if (step === 4) return sub === 0 ? (part && part !== 'jaw' && part !== 'gumtop' ? 'in' : null) : (part === 'jaw' ? 'jaw' : null);
  return null;
}
cv.addEventListener('pointerdown', e => {
  if (!ready || step === 0 || e.button) return; audio(); idle = 0; const h = pick(e), k = canGrab(h.part); if (h.part) name(h.part);
  drag = { k, x: h.x, y: h.y, x0: h.x, y0: h.y, id: e.pointerId }; try { cv.setPointerCapture(e.pointerId); } catch {}
  if (k === 'lo' || k === 'up') { const l = P[k].worldToLocal(h.p.clone()); Object.assign(drag, { base: l, off: cur[k + 'Off'], sl: cur[k + 'Sl'], raw: cur[k + 'Off'], n: click[k] }); }
  if (k === 'fold') drag.base = P.UP.worldToLocal(h.p.clone());
  cv.classList.toggle('has', !!k);
});
cv.addEventListener('pointermove', e => {
  if (!drag) { if (e.pointerType === 'mouse' && ready && step && (e.timeStamp - (pointer.t || 0)) > 70) { pointer.t = e.timeStamp; cv.classList.toggle('can', !!canGrab(pick(e).part)); } return; }
  const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, dx = x - drag.x, dy = y - drag.y, k = drag.k; drag.x = x; drag.y = y; idle = 0;
  if (!k) { orbit.az -= dx * .35; orbit.el = clamp(orbit.el + (e.pointerType === 'touch' ? 0 : dy * .25), -50, 55); return; }
  if (k === 'lo' || k === 'up') moveTray(k, dx, dy);
  else if (k === 'fold') { const f = a => { const b = a * Math.PI / 180, r = HINGE / b, p = drag.base; return rig.localToWorld(new THREE.Vector3(p.x, r * (1 - Math.cos(b)) + p.y * Math.cos(b) - p.z * Math.sin(b), -r * Math.sin(b) + p.y * Math.sin(b) + p.z * Math.cos(b))); };
    to.fold = clamp(to.fold + clamp(solve1(f, cur.fold, 1, dx, dy), -14, 14), 60, 180); cur.fold = to.fold; if (to.fold > 171) { endDrag(); foldDone(); } }
  else if (k === 'in') { const f = u => new THREE.Vector3(0, -14, 70 * (1 - u / .74) + 30); to.in = clamp(to.in + solve1(f, .3, .05, dx, dy), 0, 1); cur.in = to.in; if (to.in > .6) { endDrag(); inDone(); } }
  else if (k === 'jaw') { to.jaw = clamp(to.jaw + dy * .14, 0, 26); cur.jaw = to.jaw; if (to.jaw < 7) { endDrag(); biteDone(); } }
});
const pointer = {};
function moveTray(k, dx, dy) {
  const d = drag, a = scr(shellPoint(k, d.raw, d.sl, d.base)), o = scr(shellPoint(k, d.raw + 1, d.sl, d.base)), s = scr(shellPoint(k, d.raw, d.sl + 1, d.base));
  const ox = o.x - a.x, oy = o.y - a.y, sx = s.x - a.x, sy = s.y - a.y, det = ox * sy - oy * sx; if (Math.abs(det) < .05) return;
  d.raw = clamp(d.raw + (dx * sy - dy * sx) / det, -3, 34); const ds = (ox * dy - oy * dx) / det;
  if (on[k]) {                                        // pegs still in: it gives a little, then lets go
    if (d.raw > 5) { on[k] = false; pop(); d.off = d.raw; refresh(); } else { cur[k + 'Off'] = to[k + 'Off'] = Math.max(0, d.raw) * .3; return; }
  }
  d.sl = clamp(d.sl + ds, -9, 9); const n = clamp(Math.round(d.sl / CLICK), -2, 2); cur[k + 'Off'] = to[k + 'Off'] = Math.max(0, d.raw);
  if (d.raw < 11) to[k + 'Sl'] = n * CLICK; else cur[k + 'Sl'] = to[k + 'Sl'] = d.sl; name(k, d.raw < 16 ? word(n) : '');
  if (n !== d.n && d.raw < 16) { d.n = n; tick(); }
  if (d.raw < 3.2 && d.max > 7) { endDrag(); seat(k, n); } d.max = Math.max(d.max || 0, d.raw);
}
function endDrag() { drag = null; cv.classList.remove('has'); }
cv.addEventListener('pointerup', e => {
  const d = drag; if (!d) return; endDrag(); if (e.type === 'pointerup' && Math.hypot(d.x - d.x0, d.y - d.y0) < 6) { if (d.k) tap(d.k); return; }
  if (d.k === 'fold' && to.fold > 150) foldDone(); if (d.k === 'in' && to.in > .38) inDone(); if (d.k === 'jaw' && to.jaw < 16) biteDone();
  if (d.k === 'lo' || d.k === 'up') { if (on[d.k]) set({ [d.k + 'Off']: 0 }); else if (cur[d.k + 'Off'] < 11) seat(d.k, near(d.k)); }
});
cv.addEventListener('pointercancel', () => { const d = drag; endDrag(); if (d && (d.k === 'lo' || d.k === 'up') && on[d.k]) set({ [d.k + 'Off']: 0 }); });
function tap(k) {
  if (k === 'lo' || k === 'up') { if (on[k]) { if (step === 1) { on[k] = false; set({ [k + 'Off']: 14 }); pop(); refresh(); } } else seat(k, near(k)); }
  else if (k === 'fold') foldDone(); else if (k === 'in') inDone(); else if (k === 'jaw') biteDone();
}
const near = k => clamp(Math.round(cur[k + 'Sl'] / CLICK), -2, 2);
const wait = ms => new Promise(r => setTimeout(r, ms));
function seat(k, n) { on[k] = true; name(k, word(n)); click[k] = n; set({ [k + 'Off']: 0, [k + 'Sl']: n * CLICK }); setTimeout(snap, 130); refresh(); check(); }
async function move(k, n) {                          // the same move by button: off, along, in
  if (busy) return; audio(); busy = true; const t = step; if (on[k]) { on[k] = false; pop(); } set({ [k + 'Off']: 13 }); refresh(); await wait(330); set({ [k + 'Sl']: n * CLICK }); await wait(300); busy = false; if (step === t) seat(k, n);
}
function foldDone() { set({ fold: 180 }); setTimeout(snap, 160); finish(); }
async function inDone() { if (busy) return; busy = true; speed.in = 6; set({ in: 1 }); await wait(620); snap(); busy = false; if (step !== 4) return; sub = 1; set({ R: 50, cz: 16, cy: -6 }); say(...TXT.bite); refresh(); }
function biteDone() { set({ jaw: 0, jawZ: rel() * CLICK, R: 40, cz: 14, cy: 2 }); setTimeout(snap, 220); finish(); }

/* ------------------------------------------------ steps */
const TXT = {
  1: ['Click The Trays In', 'Drag each <b>clear tray</b> onto the <b>blue frame</b>. Its pegs can sit at the front, middle or back of the toothed windows.', 'Both trays slide, and that is how you get 25 settings. They all keep your airway open, so keep the fit that feels best to you.'],
  3: ['Fold It Closed', 'Swing the <b>upper half</b> over the lower half. The blue frame is the hinge.', 'Folded closed: upper tray on top. This is how it goes into your mouth.'],
  4: ['Upper Teeth First', 'Slide it toward the <b>teeth</b>. It settles on the upper teeth first.', 'Your lower jaw now rests slightly forward, held there gently.'],
  bite: ['Now Close Gently', 'Lift the <b>lower jaw</b> into the lower tray.'],
  6: ['Feel How Thin It Is', 'This is the <b>blue frame</b> on its own. Turn it with your finger and look at it from the side.', 'The blue frame is <b>thinner than a credit card</b>, so there is very little between your teeth.'],
  5: ['Now Hear The Difference', 'Without it, the tongue falls back, narrows the airway and vibrates. That is the snore. <b>Slide QuietLab Pro in.</b>', 'Your lower jaw is held gently forward and the tongue stays out of the way. Every one of the 25 settings does this.']
};
function say(t, x) { $('title').textContent = t; $('text').innerHTML = x; requestAnimationFrame(layout); }
const VIEW = {
  0: { az: 42, el: 20, R: 43, cx: 0, cy: 12, cz: 12, fold: OPEN, teeth: 0, in: 1, jaw: 0, sq: 0, loOff: 0, upOff: 0 },
  1: { az: 50, el: 10, R: 60, cx: 0, cy: 10, cz: 8, fold: OPEN, teeth: 0, in: 1, sq: 0 },
  3: { az: 60, el: 14, R: 47, cx: 0, cy: 11, cz: 12, teeth: 0, in: 1, sq: 0, loOff: 0, upOff: 0 },
  4: { az: 50, el: 5, R: 68, cx: 0, cy: -4, cz: 40, fold: 180, teeth: 1, in: 0, jaw: 25, jawZ: 0, sq: 0, loOff: 0, upOff: 0 },
  6: { az: 62, el: 16, R: 46, cx: 0, cy: 0, cz: -4, fold: 0, teeth: 0, in: 1, jaw: 0, sq: 0, loOff: 60, upOff: 60, thin: 1 },
  5: { az: 78, el: 2, R: 44, cx: 0, cy: 2, cz: 16, fold: 180, teeth: 1, in: 1, jaw: 0, sq: 0, loOff: 0, upOff: 0 },
  7: { az: 40, el: 20, R: 44, cx: 0, cy: 12, cz: 12, fold: OPEN, teeth: 0, in: 1, jaw: 0, sq: 0, loOff: 0, upOff: 0 }
};
function go(n) {
  if (n > 2) on.lo = on.up = true;
  cv.style.touchAction = n > 0 && n < 5 ? 'none' : 'pan-y'; step = n; sub = 0; done = false; free = false; idle = 0; busy = false; orbit = { az: 0, el: 0 }; speed.in = 9; stage.dataset.step = n; stage.dataset.view = ''; tools.innerHTML = ''; set(VIEW[n]);
  helpB.hidden = false; helpB.textContent = 'Do this move for me'; nextB.hidden = true;
  if (n === 1) { on.lo = on.up = false; click.lo = click.up = 0; set({ loOff: 21, upOff: 21, loSl: 7, upSl: 6 }); pop(); }
  else { on.lo = on.up = true; set({ loSl: click.lo * CLICK, upSl: click.up * CLICK }); }
  if (n === 4) cur.in = 0;
  if (n === 7) finale(); else say(TXT[n][0], TXT[n][1]);
  build(); if (n === 5) breathe(false); cardOn = false; to.card = 0; to.fov = 26; to.thin = n === 6 ? 1 : 0; refresh(); name(null); requestAnimationFrame(layout);
}
function finish() {
  if (done) return; done = true; win(); helpB.hidden = true; nextB.hidden = false; nextB.disabled = false; $('text').innerHTML = TXT[step][2];
  nextB.textContent = ['', 'Keep this setting', '', 'Next: put it on', 'Next: see your airway', 'Next: see how thin it is', afterThin()][step]; requestAnimationFrame(layout);
}
function check() { if (step === 1 && on.lo && on.up) { set({ R: 48, cy: 9, cz: 12 }); finish(); } }
const stops = (k, label) => `<div class="rail"><div class="cap"><b>${label}</b><span id="cap-${k}"></span></div><div class="stops" role="radiogroup" aria-label="${label} position">${[-2, -1, 0, 1, 2].map(i => `<button type="button" role="radio" data-t="${k}" data-n="${-i}" aria-label="${word(-i)}"></button>`).join('')}</div></div>`;
const word = n => ({ 2: 'front', 1: '1 click forward', 0: 'middle', '-1': '1 click back', '-2': 'back' })[n];
function build() {
  if (step === 1) tools.innerHTML = stops('up', 'Upper tray') + stops('lo', 'Lower tray') + `<div class="ends"><span>Front</span><span>Middle</span><span>Back</span></div>`;
  if (step === 6) tools.innerHTML = `<div class="row"><button class="key" type="button" data-c="1">Compare with credit card</button></div><div class="row" id="views" hidden><button class="key" type="button" data-v="side">Side by side</button><button class="key" type="button" data-v="edge">Zoom in</button></div>`;
  if (step === 6) { helpB.hidden = true; nextB.hidden = false; nextB.disabled = false; nextB.textContent = afterThin(); }
  if (step === 5) tools.innerHTML = `<div class="state" id="st"><i></i><span></span></div><div class="row"><button class="key" type="button" data-w="0">Without it</button><button class="key" type="button" data-w="1">With QuietLab Pro</button></div>`;
  if (step === 7) tools.innerHTML = [['fold', 'Fold', 0, 180, OPEN], ['apart', 'Take apart', 0, 100, 0], ['sq', 'Squeeze', 0, 100, 0]].map(([i, l, a, b, v]) => `<label class="slide" for="r-${i}">${l}<input type="range" id="r-${i}" min="${a}" max="${b}" value="${v}"></label>`).join('') + `<div class="row"><button class="key" type="button" data-thin="1">See only the thin blue frame</button></div>`;
}
tools.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || busy) return; idle = 0; audio();
  if (b.dataset.thin) { from = 7; go(6); } else if (b.dataset.v) lookAt(b.dataset.v); else if (b.dataset.c) compare(!cardOn); else if (b.dataset.w) breathe(b.dataset.w === '1'); else if (b.dataset.t) { const n = +b.dataset.n; if (n !== click[b.dataset.t] || !on[b.dataset.t]) move(b.dataset.t, n); }
});
tools.addEventListener('keydown', e => { const b = e.target.closest('[data-t]'), d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!b || !d) return; e.preventDefault(); const all = [...b.parentNode.children], t = all[clamp(all.indexOf(b) + d, 0, 4)]; t.focus(); t.click(); });
tools.addEventListener('input', e => {
  const v = +e.target.value; idle = 0; if (e.target.id === 'r-fold') { set({ fold: v }); } if (e.target.id === 'r-sq') set({ sq: v / 100 * .42 });
  if (e.target.id === 'r-apart') { set({ loOff: v * .2, upOff: v * .2, R: 44 + v * .15 }); }
});
function refresh() {
  for (const b of tools.querySelectorAll('[data-t]')) { const s = +b.dataset.n === click[b.dataset.t]; b.setAttribute('aria-checked', s && on[b.dataset.t]); b.tabIndex = s ? 0 : -1; }
  for (const k of ['up', 'lo']) { const c = $('cap-' + k); if (c) c.textContent = on[k] ? word(click[k]) : 'off the frame'; }
}
/* the airway: frames of the approved QuietLab Pro animation. 0-3 the tongue vibrates, 4-31 it goes in, 32-35 seated, 36-54 the airway opens */
const sheet = new Image(); let sheetOk = false; sheet.onload = () => { sheetOk = true; }; sheet.src = 'airway.webp';
const ac2 = $('airc').getContext('2d'), air = { p: 0, held: false, going: false, open: 0, seat: 0 };
function breathe(on) {
  if (on) { air.going = true; } else { Object.assign(air, { p: 0, held: false, going: false, open: 0, seat: 0 }); }
  airState();
}
function airState() {
  const s = $('st'); if (!s) return; const v = air.open >= 1 ? 2 : air.open > 0 ? 1 : 0;
  s.className = 'state ' + ['', 'mid', 'open'][v]; s.lastElementChild.textContent = ['Narrowed airway, snoring', 'The jaw comes forward', 'Normal airway, quiet'][v];
  for (const b of tools.querySelectorAll('[data-w]')) b.setAttribute('aria-pressed', (b.dataset.w === '1') === (air.going || air.open > 0));
}
function airStep(dt) {
  const was = air.open; if (air.held) return;
  if (!air.going) { air.p = Math.max(0, air.p - dt * 3); return; }
  if (air.p < 1) { air.p = Math.min(1, air.p + dt * 1.1); if (air.p === 1) snap(); return; }
  if ((air.seat += dt) < .7) return; air.open = Math.min(1, air.open + dt / 2);
  if ((was === 0) !== (air.open === 0) || (was < 1 && air.open === 1)) airState(); if (was < 1 && air.open === 1 && !done) finish();
}
function drawAir(t) {
  if (!sheetOk) return; const c = ac2, cell = (n, a) => { c.globalAlpha = a; c.drawImage(sheet, n % 8 * 480, (n / 8 | 0) * 533, 480, 533, 0, 0, 540, 600); };
  const level = air.open > 0 ? 0 : snoring(t), beat = level > .16 && !calm ? Math.floor(t * 24) % 4 : 0;
  if (air.open > 0) { const f = air.open * 18, i = Math.floor(f); cell(36 + i, 1); if (i < 18) cell(37 + i, f - i); } else cell(air.p === 0 ? beat : air.p === 1 ? 32 + beat : 4 + Math.min(27, air.p * 28 | 0), 1);
  c.globalAlpha = 1; const glow = (x, y, r, col, a) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, col); g.addColorStop(1, 'transparent'); c.globalAlpha = a; c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r); c.globalAlpha = 1; };
  if (air.open < .4) glow(390, 285, 78, '#ff2d2d', (1 - air.open / .4) * (.3 + .5 * level));
  if (air.open > 0) { const a = calm ? .5 : (t % 1.8) / 1.8, x = 218 - a * 46; c.globalAlpha = Math.sin(a * Math.PI) * .95; c.strokeStyle = '#fff'; c.lineWidth = 9; c.lineCap = c.lineJoin = 'round'; c.beginPath(); c.moveTo(x + 52, 262); c.lineTo(x - 20, 262); c.moveTo(x + 2, 242); c.lineTo(x - 20, 262); c.lineTo(x + 2, 282); c.stroke(); c.globalAlpha = 1; }
}
{ let sx = null, moved = 0; const a = $('air'), end = () => { if (sx === null) return; sx = null; air.held = false; if (air.p > .35 || moved < 6) breathe(true); };
  a.addEventListener('pointerdown', e => { audio(); idle = 0; if (air.going) return; sx = e.clientX; moved = 0; air.held = true; try { a.setPointerCapture(e.pointerId); } catch {} });
  a.addEventListener('pointermove', e => { if (sx === null) return; const d = e.clientX - sx; sx = e.clientX; moved += Math.abs(d); idle = 0; air.p = clamp(air.p + d / (a.clientWidth * .26), 0, .98); if (air.p > .8) end(); });
  a.addEventListener('pointerup', end); a.addEventListener('pointercancel', end); }

/* a plain credit card at its real size: 85.6 x 54 x 0.76 mm */
let cardOn = false; const card = new THREE.Group(); card.visible = false; scene.add(card);
{ const w = 27, l = 42.8, r = 3.18, s = new THREE.Shape(); s.moveTo(-w + r, -l); s.lineTo(w - r, -l); s.absarc(w - r, -l + r, r, -Math.PI / 2, 0); s.lineTo(w, l - r); s.absarc(w - r, l - r, r, 0, Math.PI / 2); s.lineTo(-w + r, l); s.absarc(-w + r, l - r, r, Math.PI / 2, Math.PI); s.lineTo(-w, -l + r); s.absarc(-w + r, -l + r, r, Math.PI, Math.PI * 1.5);
  const face = new THREE.MeshPhysicalMaterial({ color: 0x101a55, roughness: .35, clearcoat: .6 }), edge = new THREE.MeshPhysicalMaterial({ color: 0x1a2668, roughness: .5 }), g = new THREE.ExtrudeGeometry(s, { depth: .76, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -.38).rotateX(-Math.PI / 2); card.add(new THREE.Mesh(g, [face, edge])); card.children[0].castShadow = true;
  const flat = (x, z, a, b, col) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(a, b).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: col, roughness: .4 })); m.position.set(x, .4, z); card.add(m); };
  flat(7, 25, 9.5, 12, 0xd9b45a); for (let i = 0; i < 4; i++) flat(-8, 28 - i * 18, 4, 14, 0x8fa2e6); }
const PAIR = { side: { az: 0, el: 34, R: 70, cx: 0, cy: 0, cz: -4.4, fov: 18 }, edge: { az: 0, el: 0, R: 19, cx: 1, cy: .1, cz: -4.4, fov: 6 } };
function lookAt(v) { stage.dataset.view = v; orbit = { az: 0, el: 0 }; idle = 0; set({ card: 1, ...PAIR[v] }); for (const b of tools.querySelectorAll('[data-v]')) b.setAttribute('aria-pressed', b.dataset.v === v); }
function compare(on) {
  cardOn = on; idle = 0; orbit = { az: 0, el: 0 }; for (const b of tools.querySelectorAll('[data-c]')) { b.textContent = on ? 'Hide the credit card' : 'Compare with credit card'; }
  $('views').hidden = !on; requestAnimationFrame(layout); if (on) lookAt('side'); else stage.dataset.view = ''; if (!on) set({ card: 0, fov: 26, ...VIEW[6] }); if (on) { setTimeout(tick, 350); if (!done) finish(); }
}

let from = 7;   // where the thin part was opened from: 0 the start screen, 7 the guide or the free play
const afterThin = () => from ? 'Finish' : 'Start the guide';
function finale() {
  free = true; done = true; say('You Know How It Works', `Your setting: lower tray <b>${word(click.lo)}</b>, upper tray <b>${word(click.up)}</b>. Now play with it freely, or turn it with your finger.`);
  nextB.hidden = false; nextB.disabled = false; nextB.textContent = 'Get QuietLab Pro'; helpB.hidden = false; helpB.textContent = 'Start again'; win();
}
nextB.onclick = () => { audio(); if (step === 7) { const a = document.createElement('a'); a.href = PRODUCT; a.target = '_blank'; a.rel = 'noopener'; a.click(); return; } if (step === 5) from = 7; go(step === 6 && !from ? 1 : step === 1 ? 3 : step + 1); if (step === 1) $('title').scrollIntoView({ block: 'nearest' }); };
helpB.onclick = async () => {
  audio(); if (busy) return; idle = 0;
  if (step === 0) { from = 0; go(6); } else if (step === 7) { click.lo = click.up = 0; go(1); }
  else if (step === 1) { if (!on.up) seat('up', 0); await wait(on.lo ? 0 : 700); if (step === 1 && !on.lo) seat('lo', 0); }
  else if (step === 3) foldDone(); else if (step === 4) sub ? biteDone() : inDone();
  else if (step === 5) breathe(true); else if (step === 6) compare(true);
};

/* ------------------------------------------------ labels and the hint finger */
const THIN = { frame: 'Blue frame', card: 'Credit card' };
const TAG = { card: 'Credit card', up: 'Upper clear tray', lo: 'Lower clear tray', frame: 'Blue frame' };
$('tags').innerHTML = Object.keys(TAG).map(k => `<span data-k="${k}">${TAG[k]}</span>`).join(''); const tagEl = [...$('tags').children]; let shown = null, shownAt = 0, note = '';
function name(p, extra = '') { shown = p === 'upf' ? 'frame' : p; shownAt = performance.now(); note = extra; for (const e of tagEl) { const k = e.dataset.k, t = step === 6 && THIN[k] || TAG[k] + (k === shown && note ? ': ' + note : ''); if (e.textContent !== t) e.textContent = t; } }
function labels(now) {
  const all = step === 1 && !done && idle > .8; tagEl.forEach(e => { const k = e.dataset.k, a = anchor(k), v = a && (step === 6 || step < 3) && step > 0 && (all || step === 6 || (shown === k && now - shownAt < 2600)) && !mouth.visible; e.style.opacity = v ? 1 : 0; if (v) { const s = scr(a), w = e.offsetWidth; e.style.transform = `translate(${clamp(s.x - w / 2, box.x + 4, W - w - 8)}px,${clamp(s.y + (k === 'up' || step === 6 && k === 'frame' && !(cardOn && to.fov > 10) ? -52 : 26), 6, box.y + box.h - 30)}px)`; } });
}
function ghost(t) {
  const g = $('ghost'); let a, b; if (!drag && !done && !busy && idle > 1.6 && ready) {
    if (step === 1) { const k = on.lo ? 'up' : 'lo'; if (!on[k]) { const q = new THREE.Vector3(0, -5, k === 'lo' ? D - 5 : -D + 5); a = shellPoint(k, cur[k + 'Off'], cur[k + 'Sl'], q); b = shellPoint(k, 0, 0, q); } }
    if (step === 3) { a = anchor('up'); b = anchor('lo').add(new THREE.Vector3(0, 16, 0)); } if (step === 5 && !air.going) { const e = $('air'), k = e.clientWidth / 540, X = e.offsetLeft, Y = e.offsetTop; a = { x: X + 70 * k, y: Y + 135 * k }; b = { x: X + 185 * k, y: Y + 150 * k }; } if (step === 4) { if (!sub) { a = rig.localToWorld(new THREE.Vector3(8, 0, D)); b = new THREE.Vector3(8, -6, D); } else { a = anchor('jaw'); b = a.clone().add(new THREE.Vector3(0, 26, 0)); } }
  }
  if (!a) { g.style.opacity = 0; return; } const u = (t % 2.2) / 2.2, e = clamp((u - .15) / .6, 0, 1), k = e * e * (3 - 2 * e), p = a.isVector3 ? scr(a) : a, q = b.isVector3 ? scr(b) : b; g.style.opacity = u < .1 ? u * 10 : u > .82 ? Math.max(0, (1 - u) / .18) : 1; g.style.transform = `translate(${mix(p.x, q.x, k)}px,${mix(p.y, q.y, k)}px) scale(${u < .15 ? 1.35 - u * 2.300 : 1})`;
}

/* ------------------------------------------------ loop */
let last = 0, seen = true; new IntersectionObserver(e => seen = e[0].isIntersecting).observe(stage);
function frame(ms) {
  requestAnimationFrame(frame); const dt = Math.min(.05, (ms - last) / 1000 || .016), t = ms / 1000; last = ms;
  if (loops.snore && ac) { const s5 = step === 5 && seen && !document.hidden, n = ac.currentTime; loops.snore.gain.setTargetAtTime(s5 ? .9 * clamp(1 - air.open * 1.6, 0, 1) : 0, n, .12); loops.breath?.gain.setTargetAtTime(s5 ? .75 * clamp((air.open - .5) / .5, 0, 1) : 0, n, .2); }
  if (!seen || document.hidden) return; idle += dt;
  for (const k in cur) { const s = speed[k] || (k.endsWith('Off') ? 13 : k.endsWith('Sl') ? 24 : k === 'fold' || k === 'jaw' ? 9 : 5.5); cur[k] += (to[k] - cur[k]) * (calm ? 1 : 1 - Math.exp(-s * dt)); }
  if ((step === 0 || step === 7) && !drag && !calm && idle > (step ? 2 : 0)) orbit.az += dt * 9;
  rig.visible = step !== 5 || cur.az < 70; if (step === 5 && cur.az > 70) mouth.visible = false; pose(); if (step === 5 && cur.az > 70) mouth.visible = false;
  scene.updateMatrixWorld(); camera(); labels(ms); ghost(t); if (step === 5) { airStep(dt); drawAir(t); } renderer.render(scene, cam);
}

/* ------------------------------------------------ start */
import('./model.js').then(m => {
  const bin = Uint8Array.from(atob(m.default), c => c.charCodeAt(0)).buffer;
  new GLTFLoader().parse(bin, '', g => {
    const n = k => g.scene.getObjectByName('QuietLabPro_' + k); rig.add(g.scene);
    Object.assign(P, { LO: n('LOWER'), UP: n('UPPER'), lo: n('lower_SHELL'), up: n('upper_SHELL'), bridges: [n('bridge_L'), n('bridge_R')] });
    g.scene.traverse(o => { if (!o.isMesh) return; const k = o.name; o.frustumCulled = false; o.material = /shell/.test(k) ? M.shell : /pegs/.test(k) ? M.peg : /bridge/.test(k) ? M.bridge : M.plate; o.castShadow = !/shell|pegs/.test(k); o.renderOrder = /shell|pegs/.test(k) ? 2 : 1; o.userData.part = /lower_(shell|pegs)/.test(k) ? 'lo' : /upper_(shell|pegs)/.test(k) ? 'up' : /upper_plate/.test(k) ? 'upf' : 'frame'; });
    { const bb = new THREE.Box3().setFromObject(n('lower_plate')), t = bb.max.y - bb.min.y; THIN_Y = .508 / t; P.t = t; }
    prepPegs(n('lower_pegs')); prepPegs(n('upper_pegs'));
    jaw.traverse(o => { if (o.isMesh) o.userData.part = 'jaw'; }); mouth.children[0].traverse(o => { if (o.isMesh) o.userData.part = 'gumtop'; });
    Object.assign(cur, VIEW[0]); set(VIEW[0]); ready = true; layout(); nextB.disabled = false; nextB.textContent = 'Start'; helpB.hidden = false; helpB.textContent = 'See only the thin blue frame';
    const h = window.claude?.hot; h?.snapshot?.(() => ({ step, lo: click.lo, up: click.up })); const back = d => { if (d?.step) { click.lo = d.lo | 0; click.up = d.up | 0; go(d.step === 2 ? 1 : clamp(d.step | 0, 1, 7)); } }; h?.ready ? h.ready(back) : back(h?.data);
  }, () => { nextB.textContent = 'The 3D model could not load'; });
}).catch(() => { nextB.textContent = 'The 3D model could not load'; });
new ResizeObserver(layout).observe(stage); document.fonts?.ready.then(layout); layout(); requestAnimationFrame(frame);
window.__qlp = { go, cur, to, click, on, get step() { return step; }, get done() { return done; }, P, scr, anchor, shellPoint, THREE, orbit: () => orbit, air };
