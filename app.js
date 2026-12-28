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
const cur = { fold: OPEN, loOff: 0, loSl: 0, upOff: 0, upSl: 0, sq: 0, in: 1, jaw: 0, jawZ: 0, teeth: 0, card: 0, thin: 0, fov: 26, head: 0, az: 48, el: 14, R: 40, cx: 0, cy: 6, cz: 12 };
const to = { ...cur }, speed = {};
const click = { lo: 0, up: 0 }, on = { lo: true, up: true };
let step = 0, sub = 0, done = false, ready = false, free = false, orbit = { az: 0, el: 0, z: 1, x: 0, y: 0 }, idle = 0, busy = false;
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
/* Interface sounds, made in code: soft, warm and short, like closing a well-made case. Everything stays between about 100 and 2500 Hz,
   the range that people over 40 hear best, with a small room around it and nothing sharp. */
const rooms = new WeakMap();
function room(c, out) {
  if (rooms.has(c)) return rooms.get(c);
  const n = c.sampleRate * .9 | 0, b = c.createBuffer(2, n, c.sampleRate); for (let h = 0; h < 2; h++) { const d = b.getChannelData(h); let y = 0; for (let i = 0; i < n; i++) { y += .22 * ((Math.random() * 2 - 1) - y); d[i] = y * (1 - i / n) ** 4; } }
  const dry = c.createBiquadFilter(), wet = c.createConvolver(), g = c.createGain(); dry.type = 'lowpass'; dry.frequency.value = 3200; dry.Q.value = .4; wet.buffer = b; g.gain.value = .32; dry.connect(out); dry.connect(wet).connect(g).connect(out); rooms.set(c, dry); return dry;
}
function ping(c, out, at, f0, f1, vol, attack, len) {
  const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + len * .6);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(.0001, t + len); o.connect(g).connect(room(c, out)); o.start(t); o.stop(t + len + .02);
}
function felt(c, out, at, freq, vol, len) {
  const n = c.sampleRate * len | 0, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.min(1, i / (n * .08)) * (1 - i / n) ** 3;
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = .9; g.gain.value = vol; s.connect(f).connect(g).connect(room(c, out)); s.start(c.currentTime + at);
}
const bell = (c, o, at, f, v, len) => { ping(c, o, at, f, f, v, .014, len); ping(c, o, at, f * 2, f * 2, v * .22, .01, len * .55); ping(c, o, at, f * 3, f * 3, v * .06, .008, len * .3); };
const SFX = {
  snap(c, o) { ping(c, o, 0, 210, 118, .42, .003, .13); ping(c, o, .004, 560, 470, .1, .002, .07); felt(c, o, 0, 1500, .5, .03); },
  pop(c, o) { ping(c, o, 0, 165, 235, .24, .008, .12); felt(c, o, 0, 900, .3, .06); },
  tick(c, o) { ping(c, o, 0, 620, 540, .055, .002, .04); felt(c, o, 0, 1300, .16, .018); },
  win(c, o) { bell(c, o, .2, 392, .13, 1.3); bell(c, o, .33, 587.33, .1, 1.6); },
  end(c, o) { bell(c, o, .1, 293.66, .1, 1.8); bell(c, o, .24, 392, .1, 1.8); bell(c, o, .38, 493.88, .09, 2); bell(c, o, .52, 587.33, .09, 2.4); }
};
const play = k => { if (ac && soundOn) SFX[k](ac, master); };
const buzz = ms => { try { navigator.vibrate?.(ms); } catch {} };
const snap = () => { play('snap'); buzz(18); };
const pop = () => { play('pop'); buzz(8); };
const tick = () => { play('tick'); buzz(5); };
const win = last => play(last ? 'end' : 'win');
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

const sq = { value: 0 }, vis = { value: 1 };
/* Both plastics are thin and see-through, as in the product photos. Every wall is blended over what is behind it.
   clear: almost nothing face-on, grey-blue where the wall turns away. blue: light travels 1.6 mm face-on (pale) but far along the edge (deep azure). */
const plastic = (m, kind) => {
  m.transparent = true; m.customProgramCacheKey = () => 'p' + kind;
  m.onBeforeCompile = s => {
    s.uniforms.uSq = sq; s.uniforms.uVis = vis;
    s.vertexShader = 'uniform float uSq; varying vec3 vN0;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n vN0=objectNormal; transformed.x*=1.-uSq*(1.-clamp(abs(transformed.z)/${D},0.,1.));`);
    s.fragmentShader = 'uniform float uVis; varying vec3 vN0;\n' + s.fragmentShader.replace('#include <opaque_fragment>', `
      float nv = abs(dot(normalize(normal), normalize(vViewPosition))), fr = 1. - nv; vec3 n0 = normalize(vN0);
      vec3 sp = totalSpecular; ` + (kind === 'clear' ? `
      vec3 V = normalize(vViewPosition), rd = refract(-V, normalize(normal) * (dot(normal, V) < 0. ? -1. : 1.), .667);
      float b1 = smoothstep(.10, .0, abs(rd.x - .22)) + smoothstep(.07, .0, abs(rd.x + .30)) + smoothstep(.09, .0, abs(rd.y - .26)) + smoothstep(.06, .0, abs(rd.y + .20));   // the dark cards of the studio, bent by the plastic
      float a = .07 + .22 * pow(fr, 1.5) + .62 * pow(fr, 4.) + .2 * min(b1, 1.); a = min(a, .85); vec3 body = mix(vec3(.62, .72, .85), vec3(.16, .25, .42), pow(fr, 1.6)); sp = sp * 1.25 + vec3(.5) * smoothstep(.55, 1.4, max(sp.r, max(sp.g, sp.b)));` : `
      float side = ${kind === 'blue' ? '1. - abs(n0.y)' : 'abs(n0.x)'}; side = smoothstep(.25, .95, side);
      float path = mix(1.6 / max(nv, .16), 13., side), dens = 1. - exp(-path * .125); float a = clamp(.16 + .86 * dens, 0., .96);
      vec3 body = mix(vec3(.22, .55, .97), vec3(.0, .20, .84), dens); body *= .86 + .22 * clamp(dot(totalDiffuse, vec3(.333)) * 2.2, 0., 1.); sp *= .5;`) + `
      float l = clamp(max(sp.r, max(sp.g, sp.b)), 0., 1.), A = a + l - a * l; outgoingLight = (body * a * (1. - l) + sp) / max(A, .001); diffuseColor.a = A * uVis;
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
  mouth.visible = cur.teeth > .01; mouth.scale.setScalar(Math.max(.01, cur.teeth)); const q = airPose(); jaw.rotation.x = (cur.jaw + q.deg) * Math.PI / 180; jaw.position.z = -40 + cur.jawZ + q.fwd + q.back;
  vis.value = q.vis; rig.visible = q.vis > .01; if (q.on) { rig.position.z += q.z; rig.position.y += q.y; } headPose(q);
}
/* camera: the model sits in the middle of the part of the stage that the text leaves free */
let W = 1, H = 1, box = { x: 0, y: 0, w: 1, h: 1 };
function layout() {
  W = stage.clientWidth; H = stage.clientHeight; const p = $('panel'), s = small.matches;
  if (s) { const c = p.offsetTop + $('copy').offsetTop; box = { x: 0, y: 22, w: W, h: Math.max(130, c - 34) }; } else { const l = p.offsetLeft + p.offsetWidth; box = { x: l + 10, y: 20, w: W - l - 30, h: H - 40 }; }
  renderer.setSize(W, H, false); cam.aspect = W / H;
  const k = .35; bg.width = Math.round(W * k); bg.height = Math.round(H * k); const c = bg.getContext('2d'), x = (box.x + box.w / 2) * k, y = (box.y + box.h / 2) * k, R = Math.max(box.w, box.h) * .75 * k;
  c.fillStyle = '#e6e6e8'; c.fillRect(0, 0, bg.width, bg.height); const g = c.createRadialGradient(x, y, 0, x, y, R); g.addColorStop(0, '#f1f1f2'); g.addColorStop(.6, '#e9e9eb'); g.addColorStop(1, '#e6e6e8'); c.fillStyle = g; c.fillRect(0, 0, bg.width, bg.height); bgT.dispose(); bgT.needsUpdate = true;
}
function camera() {
  const near = orbit.z > 1.04 ? '1' : ''; if (stage.dataset.near !== near) stage.dataset.near = near;   // zoomed in: the text gets a plain ground
  cam.fov = cur.fov; cam.zoom = orbit.z;              // a lens zoom, so the point under the cursor stays exactly there
  const f = Math.tan(cam.fov * Math.PI / 360), d = cur.R * H / (Math.min(box.w, box.h * 1.12) * f), az = (cur.az + orbit.az) * Math.PI / 180, el = clamp(cur.el + orbit.el, -86, 86) * Math.PI / 180;
  cam.position.set(cur.cx + d * Math.cos(el) * Math.sin(az), cur.cy + d * Math.sin(el), cur.cz + d * Math.cos(el) * Math.cos(az)); cam.lookAt(cur.cx, cur.cy, cur.cz);
  cam.setViewOffset(W, H, W / 2 - (box.x + box.w / 2) - orbit.x, H / 2 - (box.y + box.h / 2) - orbit.y, W, H); cam.updateMatrixWorld();
}
const v3 = new THREE.Vector3(), scr = p => { const q = p.clone().project(cam); return { x: (q.x + 1) / 2 * W, y: (1 - q.y) / 2 * H }; };

/* ------------------------------------------------ handling: every drag follows the real path of the part */
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(); let drag = null;
const parent = { lo: () => P.LO, up: () => P.UP };
const shellPoint = (w, off, sl, base) => parent[w]().localToWorld(v3.set(base.x, base.y - off, base.z + (w === 'lo' ? sl : -sl)).clone());
function pick(e) {
  const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; mouse.set(x / W * 2 - 1, 1 - y / H * 2); ray.setFromCamera(mouse, cam);
  const h = ray.intersectObjects([rig, ...(mouth.visible ? [mouth] : [])], true).find(h => h.object.userData.part); let best = h ? { part: h.object.userData.part, p: h.point } : null;
  if (!best) { let m = step === 4 ? 60 : 24; for (const w of ['lo', 'up', 'jaw']) { const a = anchor(w); if (!a) continue; const s = scr(a), d = Math.hypot(s.x - x, s.y - y); if (d < m) { m = d; best = { part: w, p: a }; } } }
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
  if (done && !free && step !== 1 && step !== 3 && step !== 5) return null; if (busy) return null;
  if (step === 1) return part === 'lo' || part === 'up' ? part : null;
  if (step === 3) return part === 'up' || part === 'upf' || part && done && shut ? 'fold' : null;   // closed: any part opens it again
  if (step === 5) return air.going && air.open === 1 && (part === 'lo' || part === 'jaw') ? 'slide' : null;
  if (step === 4) return sub === 0 ? (part && part !== 'jaw' && part !== 'gumtop' ? 'in' : null) : (part === 'jaw' ? 'jaw' : null);
  return null;
}
/* the camera is free in every step: one finger beside the parts turns it, two fingers apart or together zoom, two fingers side by side move it, the wheel zooms */
const touches = new Map(); let pinch = null;
function turn(dx, dy) { orbit.used = true; orbit.az -= dx * .35; orbit.el = clamp(orbit.el + dy * .3, -86 - cur.el, 86 - cur.el); }
function zoom(k, x, y) {                              // the point under the fingers stays where it is
  const z = clamp(orbit.z * k, .6, 4), r = z / orbit.z, cx = box.x + box.w / 2, cy = box.y + box.h / 2, free = orbit.moved ? .45 : 0, mx = (free + Math.abs(z - 1) * .6) * box.w, my = (free + Math.abs(z - 1) * .6) * box.h; orbit.used = true; orbit.z = z;
  orbit.x = clamp(orbit.x * r + (1 - r) * (x - cx), -mx, mx); orbit.y = clamp(orbit.y * r + (1 - r) * (y - cy), -my, my);
}
function shift(dx, dy) { if (Math.hypot(dx, dy) < .01) return; orbit.moved = orbit.used = true; orbit.x += dx; orbit.y += dy; }
const two = () => { const [a, b] = [...touches.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) }; };
const at = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
cv.addEventListener('wheel', e => {
  if (!ready || (scrollY > 60 && !e.ctrlKey)) return; const dy = e.deltaY * (e.deltaMode ? 33 : 1), z = orbit.z, p = at(e); zoom(Math.exp(-clamp(dy, -160, 160) * (e.ctrlKey ? .01 : .0018)), p.x, p.y); if (orbit.z !== z || e.ctrlKey) { e.preventDefault(); idle = 0; }   // fully zoomed out: the page scrolls on
}, { passive: false });
stage.addEventListener('pointerdown', () => idle = 0, true);
stage.addEventListener('gesturestart', e => e.preventDefault());
cv.addEventListener('pointerdown', e => {
  if (!ready || e.button) return; audio(); idle = 0; try { cv.setPointerCapture(e.pointerId); } catch {}
  touches.set(e.pointerId, at(e)); if (touches.size > 1) { const d = drag; endDrag(); if (d) release(d); pinch = touches.size === 2 ? two() : pinch; return; }
  const h = pick(e), k = canGrab(h.part); if (h.part) name(h.part);
  drag = { k, x: h.x, y: h.y, x0: h.x, y0: h.y, id: e.pointerId };
  if (k === 'lo' || k === 'up') { const l = P[k].worldToLocal(h.p.clone()); Object.assign(drag, { base: l, off: cur[k + 'Off'], sl: cur[k + 'Sl'], raw: cur[k + 'Off'], n: click[k] }); }
  if (k === 'fold') { drag.base = P.UP.worldToLocal(h.p.clone()); drag.shut = done && shut; }
  cv.classList.toggle('has', !!k);
});
cv.addEventListener('pointermove', e => {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, at(e));
  if (pinch) { if (touches.size === 2) { const n = two(); idle = 0; shift(n.x - pinch.x, n.y - pinch.y); zoom(n.d / pinch.d, n.x, n.y); pinch = n; } return; }
  if (!drag) { if (e.pointerType === 'mouse' && ready && step && (e.timeStamp - (pointer.t || 0)) > 70) { pointer.t = e.timeStamp; cv.classList.toggle('can', !!canGrab(pick(e).part)); } return; }
  if (e.pointerId !== drag.id) return; const { x, y } = at(e), dx = x - drag.x, dy = y - drag.y, k = drag.k; drag.x = x; drag.y = y; idle = 0;
  if (!k) { turn(dx, dy); return; }
  if (k === 'slide') { const f = z => new THREE.Vector3(HW, 0, z); drag.sl = clamp((drag.sl ?? click.lo * CLICK) + clamp(solve1(f, 10, 2, dx, dy), -4, 4), -2 * CLICK, 2 * CLICK); slideIn('lo', clamp(Math.round(drag.sl / CLICK), -2, 2)); return; }
  if (k === 'lo' || k === 'up') moveTray(k, dx, dy);
  else if (k === 'fold') { const f = a => { const b = Math.max(.3, a) * Math.PI / 180, r = HINGE / b, p = drag.base; return rig.localToWorld(new THREE.Vector3(p.x, r * (1 - Math.cos(b)) + p.y * Math.cos(b) - p.z * Math.sin(b), -r * Math.sin(b) + p.y * Math.sin(b) + p.z * Math.cos(b))); };
    const arc = solve1(f, cur.fold, 1, dx, dy), line = solve1(f, 0, 180, dx, dy);   // along its curve, or straight across to the other tray
    to.fold = clamp(to.fold + clamp(cur.fold < 90 && Math.abs(line) > Math.abs(arc) ? line : arc, -14, 14), 0, 180); cur.fold = to.fold; roomy(); if (done) { if (shut !== to.fold > 171) hinge(to.fold > 171); } else if (to.fold > 171) { endDrag(); foldDone(); } }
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
function lift(e) {                                    // one of two fingers lifted: the other one turns the model
  touches.delete(e.pointerId); if (!pinch) return false; if (touches.size === 1) { const [[id, p]] = touches; pinch = null; drag = { k: null, x: p.x, y: p.y, x0: 1e4, y0: 1e4, id }; } else pinch = touches.size === 2 ? two() : touches.size ? pinch : null; return true;
}
cv.addEventListener('pointerup', e => {
  if (lift(e)) return; const d = drag; if (!d || e.pointerId !== d.id) return; endDrag(); if (Math.hypot(d.x - d.x0, d.y - d.y0) < 6) { if (d.k) tap(d.k); return; } release(d);
});
function release(d) {
  if (d.k === 'fold' && (to.fold > 150 || d.shut)) { if (!done) foldDone(); else if (d.shut && to.fold < 174) { set({ fold: 0 }); if (shut) hinge(false); } else { set({ fold: 180 }); if (!shut) hinge(true); } roomy(); } /* from closed, any pull opens it fully */ if (d.k === 'in' && to.in > .38) inDone(); if (d.k === 'jaw' && to.jaw < 16) biteDone();
  if (d.k === 'lo' || d.k === 'up') { if (on[d.k]) set({ [d.k + 'Off']: 0 }); else if (cur[d.k + 'Off'] < 11) seat(d.k, near(d.k)); }
}
cv.addEventListener('pointercancel', e => { if (lift(e)) return; const d = drag; endDrag(); if (d && (d.k === 'lo' || d.k === 'up') && on[d.k]) set({ [d.k + 'Off']: 0 }); });
function tap(k) {
  if (k === 'lo' || k === 'up') { if (on[k]) { if (step === 1) { on[k] = false; set({ [k + 'Off']: 14 }); pop(); refresh(); } } else seat(k, near(k)); }
  else if (k === 'fold') swing(); else if (k === 'in') inDone(); else if (k === 'jaw') biteDone();
}
const near = k => clamp(Math.round(cur[k + 'Sl'] / CLICK), -2, 2);
const wait = ms => new Promise(r => setTimeout(r, ms));
function seat(k, n) { on[k] = true; name(k, word(n)); click[k] = n; set({ [k + 'Off']: 0, [k + 'Sl']: n * CLICK }); setTimeout(snap, 130); refresh(); check(); }
async function move(k, n) {                          // the same move by button: off, along, in
  if (busy) return; audio(); busy = true; const t = step; if (on[k]) { on[k] = false; pop(); } set({ [k + 'Off']: 13 }); refresh(); await wait(330); set({ [k + 'Sl']: n * CLICK }); await wait(300); busy = false; if (step === t) seat(k, n);
}
let shut = false;                                     // after the fold step is done the piece still opens and closes, by hand or by button
function hinge(closed) { shut = closed; if (closed) snap(); else pop(); const b = $('hinge'); if (b) b.textContent = closed ? 'Open it again' : 'Close it'; }
const roomy = () => { if (step !== 3) return; const k = 1 - clamp(to.fold / OPEN, 0, 1); set({ R: mix(47, 58, k), el: mix(14, 24, k), cy: mix(11, -2, k), cz: mix(12, 0, k) }); };   // flat open it is twice as long: the camera steps back
function foldDone() { set({ fold: 180 }); roomy(); shut = true; setTimeout(snap, 160); finish(); if (!$('hinge')) tools.innerHTML = '<div class="row"><button class="key" type="button" id="hinge">Open it again</button></div>'; }
function swing() { if (!done) return foldDone(); set({ fold: shut ? 0 : 180 }); roomy(); if (shut) hinge(false); else { shut = true; setTimeout(() => step === 3 && shut && hinge(true), 160); } }
async function inDone() { if (busy) return; busy = true; speed.in = 6; set({ in: 1 }); await wait(620); snap(); busy = false; if (step !== 4) return; sub = 1; set({ R: 50, cz: 16, cy: -6 }); say(...TXT.bite); refresh(); }
function biteDone() { set({ jaw: 0, jawZ: rel() * CLICK, R: 40, cz: 14, cy: 2 }); setTimeout(snap, 220); finish(); }

/* ------------------------------------------------ steps */
const TXT = {
  1: ['Click The Trays In', 'Drag each <b>clear tray</b> onto the <b>blue frame</b>. Its pegs can sit at the front, middle or back of the toothed windows.', 'Both trays slide, and that is how you get 25 settings. They all keep your airway open, so keep the fit that feels best to you.'],
  3: ['Fold It Closed', 'Swing the <b>upper half</b> over the lower half. The blue frame is the hinge.', 'Folded closed: upper tray on top. This is how it goes into your mouth. Open and close it as often as you like.'],
  4: ['Upper Teeth First', 'Slide it toward the <b>teeth</b>. It settles on the upper teeth first.', 'Your lower jaw now rests slightly forward, held there gently.'],
  bite: ['Now Close Gently', 'Lift the <b>lower jaw</b> into the lower tray.'],
  6: ['Feel How Thin It Is', 'This is the <b>blue frame</b> on its own. Turn it with your finger and look at it from the side.', 'The blue frame is <b>thinner than a credit card</b>, so there is very little between your teeth.'],
  5: ['Now Hear The Difference', 'Asleep, the jaw relaxes and the mouth falls slightly open. The tongue falls back, narrows the airway and vibrates. That is the snore. Now choose <b>With QuietLab Pro</b>.', 'Your lower jaw is held gently forward, so the airway stays open. <b>Move the trays</b> and your jaw follows. It stays open in all 25 settings.']
};
function say(t, x) { $('title').textContent = t; $('text').innerHTML = x; requestAnimationFrame(layout); }
const VIEW = {
  0: { head: 0, az: 42, el: 20, R: 43, cx: 0, cy: 12, cz: 12, fold: OPEN, teeth: 0, in: 1, jaw: 0, sq: 0, loOff: 0, upOff: 0 },
  1: { head: 0, az: 50, el: 10, R: 60, cx: 0, cy: 10, cz: 8, fold: OPEN, teeth: 0, in: 1, sq: 0 },
  3: { az: 60, el: 14, R: 47, cx: 0, cy: 11, cz: 12, teeth: 0, in: 1, sq: 0, loOff: 0, upOff: 0 },
  4: { head: 0, az: 50, el: 5, R: 68, cx: 0, cy: -4, cz: 40, fold: 180, teeth: 1, in: 0, jaw: 25, jawZ: 0, sq: 0, loOff: 0, upOff: 0 },
  6: { head: 0, az: 62, el: 16, R: 46, cx: 0, cy: 0, cz: -4, fold: 0, teeth: 0, in: 1, jaw: 0, sq: 0, loOff: 60, upOff: 60, thin: 1 },
  5: { az: 66, el: 7, R: 80, cx: 0, cy: -2, cz: -6, fold: 180, teeth: 1, in: 1, jaw: 0, head: 1, sq: 0, loOff: 0, upOff: 0 },
  7: { head: 0, az: 40, el: 20, R: 44, cx: 0, cy: 12, cz: 12, fold: OPEN, teeth: 0, in: 1, jaw: 0, sq: 0, loOff: 0, upOff: 0 }
};
function go(n) {
  if (n > 2) on.lo = on.up = true;
  touches.clear(); pinch = drag = null; step = n; sub = 0; done = false; free = false; idle = 0; busy = false; orbit = { az: 0, el: 0, z: 1, x: 0, y: 0 }; speed.in = 9; stage.dataset.step = n; stage.dataset.view = ''; tools.innerHTML = ''; set(VIEW[n]);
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
  if (step === 5) tools.innerHTML = `<div class="state" id="st"><i></i><span></span></div><div class="row"><button class="key" type="button" data-w="0">Without it</button><button class="key" type="button" data-w="1">With QuietLab Pro</button></div><div id="fit" hidden>${stops('up', 'Upper tray')}${stops('lo', 'Lower tray')}<div class="ends"><span>Front</span><span>Middle</span><span>Back</span></div></div>`;
  if (step === 7) tools.innerHTML = [['fold', 'Fold', 0, 180, OPEN], ['apart', 'Take apart', 0, 100, 0], ['sq', 'Squeeze', 0, 100, 0]].map(([i, l, a, b, v]) => `<label class="slide" for="r-${i}">${l}<input type="range" id="r-${i}" min="${a}" max="${b}" value="${v}"></label>`).join('') + `<div class="row"><button class="key" type="button" data-thin="1">See only the thin blue frame</button></div>`;
}
tools.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || busy) return; idle = 0; audio();
  if (b.id === 'hinge') swing(); else if (b.dataset.thin) { from = 7; go(6); } else if (b.dataset.v) lookAt(b.dataset.v); else if (b.dataset.c) compare(!cardOn); else if (b.dataset.w) breathe(b.dataset.w === '1'); else if (b.dataset.t) { const n = +b.dataset.n; if (step === 5) slideIn(b.dataset.t, n); else if (n !== click[b.dataset.t] || !on[b.dataset.t]) move(b.dataset.t, n); }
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
/* the airway: half a head, cut down the middle, around the same teeth and the same QuietLab Pro. Head shape after Z-Anatomy (CC BY-SA 4.0). */
const air = { p: 0, going: false, open: 0, seat: 0, level: 0 }, head = new THREE.Group(), U = { uJ: { value: new THREE.Vector2() }, uSl: { value: 0 }, uTr: { value: 0 }, uRed: { value: 0 }, uGrow: { value: 0 }, uBg: { value: bgT }, uRes: { value: new THREE.Vector2(1, 1) }, uT: { value: 0 }, uNar: { value: 1 }, uCut: { value: null }, uCutN: { value: null } };
head.visible = false; scene.add(head);
const ease = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
/* where the jaw, the tongue and QuietLab Pro are. 0 = seated on QuietLab Pro with the jaw held forward. */
const now5 = { back: 0, hold: 0, deg: 0, fwd: 0, sl: 0, vis: 1, z: 0, y: 0, on: false };
function airPose() {
  const h = cur.head, p = air.p, o = air.open; now5.on = step === 5; if (step !== 5) { now5.deg *= h > .02 ? .9 : 0; now5.fwd *= h > .02 ? .9 : 0; now5.sl *= .9; now5.back = 0; now5.hold *= .9; now5.vis = 1; now5.z = now5.y = 0; return now5; }
  const gap = 13 * ease(0, .45, p) * (1 - ease(0, .4, o)), k = calm ? 1 : .16; const e = ease(.15, .75, o); const g = { deg: gap + (3.4 + .5 * air.level) * (1 - ease(0, .45, p)) * (1 - o), fwd: -5 * (1 - e), sl: -7.6 * (1 - ease(.3, 1, o)) + gap * .5 };   // asleep: the jaw hangs relaxed, the mouth a little open
  for (const n in g) now5[n] += (g[n] - now5[n]) * k; now5.back = -cur.jawZ * (1 - e); now5.hold = -cur.jawZ * e;   // the setting moves the jaw and its teeth, the tongue stays where it is
  now5.vis = ease(.12, .6, p); now5.z = 40 * (1 - ease(.1, 1, p)); now5.y = -4.5 * ease(0, .4, p) * (1 - ease(0, .4, o)); return now5;
}
const GLSL = `
uniform vec2 uJ; uniform float uSl, uTr, uRed, uGrow, uT; varying vec3 vR, vQ;
vec3 jawMove(vec3 p, float w) { float a = uJ.x * w, c = cos(a), s = sin(a); vec2 d = p.yz - vec2(14., -40.); return vec3(p.x, 14. + d.x * c - d.y * s, -40. + d.y * c + d.x * s + uJ.y * w); }
float under(vec3 p) { return smoothstep(8., 21., length(p.yz - vec2(-26., 2.))) * smoothstep(25., 8., p.z) * smoothstep(-38., -26., p.y); }`;   // how much the muscle below goes back with the tongue
const NOISE = `
uniform sampler2D uBg, uCut, uCutN; uniform vec2 uRes; float wet;
float h3(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y), mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fade() { return max(max(smoothstep(56., 88., vR.y), smoothstep(-62., -90., vR.y)), max(smoothstep(-82., -110., vR.z), smoothstep(uGrow - 26., uGrow, distance(vR, vec3(0., 4., 20.))))); }`;
function flesh(kind) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: .4, clearcoat: .55, clearcoatRoughness: .28, envMapIntensity: .5 }); m.customProgramCacheKey = () => 'f' + kind;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = GLSL + (kind === 'head' ? 'attribute float aW, aS; varying float vS;\n' : 'attribute float aW, aS; varying float vS;\n') + s.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n { float w = aW, a = uJ.x * w; objectNormal.yz = mat2(cos(a), sin(a), -sin(a), cos(a)) * objectNormal.yz; }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n vR = position; ` + (kind === 'head' ? `vS = aS; transformed = jawMove(position, aW);
        { float u = smoothstep(17., 3., distance(position.yz, vec2(8., -39.))) * step(position.x, 8.); transformed.z += u * (uTr * sin(uT * 150.) * 1.5 - uSl * -.12);
          transformed.z += uSl * under(position) * smoothstep(8., 2., position.y) * smoothstep(-40., -33., position.z) * smoothstep(-21., -14., position.x); }   // the muscle under the tongue goes back with it`
        : `vS = aS; { float b = smoothstep(4., -26., position.z) * aS * aS; transformed.z += uSl * mix(under(position), 1., aS) + uTr * b * sin(uT * 95. + position.y * .3) * 1.35; transformed.y += uTr * b * sin(uT * 95. + position.z * .3) * .8; transformed = jawMove(transformed, aW); }`) + ` vQ = transformed;`);
    s.fragmentShader = GLSL + NOISE + 'varying float vS;\n' + s.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>\n float fd = fade(); if (fd > .995) discard; wet = 1.; float cut = 0.; vec3 cc; float g1 = n3(vR * .35), g2 = n3(vR * 1.7);
      ` + (kind === 'head' ? `cut = smoothstep(-.32, -.12, vR.x); vec2 cuv = vec2((vR.z + 118.) / 180., (vR.y + 100.) / 212.);
        vec3 wall = mix(vec3(.66, .17, .17), vec3(.80, .31, .28), g1 * .6 + g2 * .4) * mix(1., .55, smoothstep(2., 32., -vR.x));
        vec3 sk = mix(vec3(.82, .55, .42), vec3(.85, .59, .46), g1 * .6 + g2 * .2); float lp = smoothstep(9., 4., abs(vR.y - 7.)) * smoothstep(36., 41., vR.z) * smoothstep(25., 20., -vR.x); sk = mix(sk, vec3(.70, .30, .27), lp * .7);
        cc = mix(wall, sk, smoothstep(.35, .65, vS)); wet = mix(1., .12, smoothstep(.35, .65, vS)); cc = mix(cc, texture2D(uCut, cuv).rgb, cut); wet = mix(wet, .6, cut);`
      : `float pap = n3(vR * 4.5); cc = mix(vec3(.78, .30, .31), vec3(.84, .38, .37), .6 * g1 + .4 * pap); cc = mix(cc, vec3(.70, .22, .24), smoothstep(-6., -30., vR.y) * .7); cc = mix(cc, vec3(.62, .17, .19), exp(-vR.x * vR.x * .9) * smoothstep(2., 8., vR.y) * .45);
        cut = smoothstep(.93, .30, vS + (g1 - .5) * .22); vec2 cuv = vec2((vR.z + 118.) / 180., (vR.y + 100.) / 212.); cc = mix(cc, texture2D(uCut, cuv).rgb, cut); wet = mix(1., .6, cut);   // one body: the tongue runs into the muscle that carries it`) + `
      diffuseColor.rgb = cc;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(.62, .36, wet);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n ` + (kind === 'head' ? `if (cut > .01) { vec3 tn = texture2D(uCutN, cuv).xyz * 2. - 1.; normal = normalize(mix(normal, normalize(mat3(viewMatrix) * vec3(tn.z, tn.y * 1.5, tn.x * 1.5)), cut)); }`
        : `{ vec3 tn = texture2D(uCutN, cuv).xyz * 2. - 1.; normal = normalize(mix(normal, normalize(mat3(viewMatrix) * vec3(tn.z, tn.y * 1.5, tn.x * 1.5)), cut * .8)); vec3 e = vec3(.25, 0., 0.); float c0 = n3(vR * 3.4); vec3 gd = vec3(n3((vR + e.xyy) * 3.4) - c0, n3((vR + e.yxy) * 3.4) - c0, n3((vR + e.yyx) * 3.4) - c0); normal = normalize(normal - mat3(viewMatrix) * gd * .07); }`))
      .replace('#include <clearcoat_normal_fragment_begin>', '#include <clearcoat_normal_fragment_begin>\n #ifdef USE_CLEARCOAT\n clearcoatNormal = normal;\n #endif')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.clearcoat *= wet;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(.95, .03, .02) * uRed * wet * smoothstep(21., 1., distance(vQ.yz, vec2(-13., -39.)));`)
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.rgb = mix(gl_FragColor.rgb, sRGBTransferOETF(texture2D(uBg, gl_FragCoord.xy / uRes)).rgb, fd);');
  }; return m;
}
/* the air: nose, throat, windpipe. It is squeezed where the tongue falls back. */
const airWay = new THREE.CatmullRomCurve3([[76, 20], [65, 26], [55, 31], [49, 38], [38, 47], [14, 50.5], [-14, 49], [-36, 43], [-46.5, 30], [-46, 14], [-42, -2], [-38.5, -16], [-37.5, -32], [-35.5, -46], [-30, -60], [-29.5, -76], [-29.5, -100]].map(([z, y]) => new THREE.Vector3(-.6, y, z)));
const flow = new THREE.Mesh(new THREE.TubeGeometry(airWay, 260, 1, 14), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: U,
  vertexShader: `uniform float uNar, uT, uTr; varying float vU, vA, vF; varying vec2 vUv2; void main() { vU = uv.x; vUv2 = uv; vec3 c = position - normal; float g = smoothstep(.2, .0, abs(vU - .655)); g *= g;
    float r = mix(3.9, 2.6, smoothstep(.0, .12, vU)) * (1. + .1 * sin(vU * 60. - uT * 7.)); r = mix(r, .55, g * uNar); r *= mix(1., .62, uNar * smoothstep(.62, .7, vU)); c.z += -5. * g * uNar + uTr * g * sin(uT * 150.) * .5; vec3 p = c + normal * r;
    vec4 mv = modelViewMatrix * vec4(p, 1.); vF = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz))); vA = mix(1., .38, uNar * smoothstep(.62, .7, vU)); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform float uNar, uT, uGrow, uRed; varying float vU, vA, vF; varying vec2 vUv2; void main() { float sp = mix(1.35, .55, uNar), s = vU * 15. - uT * sp; float a = .5 + .5 * sin(s * 6.283 + sin(vUv2.y * 12.566 + vU * 20.) * .9), b = .5 + .5 * sin(s * 13.7 + vUv2.y * 18.85);
    float k = pow(vF, 1.2) * (.68 + .28 * a * a + .06 * b); float n = smoothstep(.13, .0, abs(vU - .655)) * uNar; vec3 col = mix(mix(vec3(.36, .74, 1.), vec3(.97, .99, 1.), .25 + .75 * a * vF), vec3(1., .30, .24), n * .85);
    gl_FragColor = vec4(col, k * vA * smoothstep(0., .13, vU) * smoothstep(.97, .84, vU) * smoothstep(90., 170., uGrow)); }` })); flow.renderOrder = 3; flow.frustumCulled = false; head.add(flow);
let tongue = null;
function buildHead(b64) {
  const b = Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer, [n, f, m, g] = new Uint32Array(b, 0, 4); let o = 16; const read = (T, k) => { const a = new T(b.slice(o, o + k * T.BYTES_PER_ELEMENT)); o += k * T.BYTES_PER_ELEMENT; return a; };
  const mesh = (p, i, mat) => { const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(p, v => v / 200), 3)); q.setIndex(new THREE.BufferAttribute(i, 1)); q.computeVertexNormals(); const e = new THREE.Mesh(q, mat); e.frustumCulled = false; e.castShadow = e.receiveShadow = true; head.add(e); return e; };
  const p = read(Int16Array, n * 3), i = read(Uint16Array, f * 3), tp = read(Int16Array, m * 3), ti = read(Uint16Array, g * 3), w = read(Uint8Array, n), k = read(Uint8Array, n);
  const h = mesh(p, i, flesh('head')); h.geometry.setAttribute('aW', new THREE.BufferAttribute(w, 1, true)); h.geometry.setAttribute('aS', new THREE.BufferAttribute(k, 1, true)); tongue = mesh(tp, ti, flesh('tongue')); tongue.geometry.setAttribute('aS', new THREE.BufferAttribute(read(Uint8Array, m), 1, true)); tongue.geometry.setAttribute('aW', new THREE.BufferAttribute(read(Uint8Array, m), 1, true));
}
{ const L = new THREE.TextureLoader(), tx = (f, c) => { const t = L.load(f); t.anisotropy = 8; if (c) t.colorSpace = THREE.SRGBColorSpace; return t; }; U.uCut.value = tx('head-cut.webp', 1); U.uCutN.value = tx('head-normal.webp'); }
import('./head.js').then(m => buildHead(m.default)).catch(() => {});
function headPose(q) {
  head.visible = cur.head > .03 && !!tongue; if (!head.visible) return; U.uJ.value.set((cur.jaw + q.deg) * Math.PI / 180, cur.jawZ + q.fwd + q.back); U.uSl.value = q.sl + q.hold; U.uGrow.value = cur.head * 215; renderer.getDrawingBufferSize(U.uRes.value);
}
function airFlow(t, dt) {
  const wide = step === 5, c = key.shadow.camera; if (wide !== (c.top > 80)) { const s = wide ? 105 : 75; Object.assign(c, { left: -s, right: s, top: s, bottom: -s }); c.updateProjectionMatrix(); }
  if (!wide && cur.head < .03) return; const n = 1 - ease(.3, 1, air.open), l = air.open > .3 ? 0 : snoring(t); air.level += (l - air.level) * Math.min(1, dt * 14);
  U.uT.value = calm ? 0 : t % 600; U.uTr.value = calm ? 0 : n * clamp(air.level * 1.3 - .1, 0, 1); U.uNar.value = n; U.uRed.value = n * (.2 + .5 * air.level);
}
function breathe(on) { air.going = on; if (on) set({ jawZ: rel() * CLICK }); airState(); }
/* a new setting while it is worn: the upper tray stays on the upper teeth, so it is the lower jaw with its teeth that moves */
function slideIn(k, n) { if (n === click[k]) return; click[k] = n; tick(); set({ [k + 'Sl']: n * CLICK, jawZ: rel() * CLICK }); refresh(); }
function airState() {
  const s = $('st'); if (!s) return; const v = air.open >= 1 ? 2 : air.open > 0 ? 1 : 0;
  s.className = 'state ' + ['', 'mid', 'open'][v]; s.lastElementChild.textContent = air.going ? ['Narrowed airway, snoring', 'The jaw comes forward', 'Normal airway, quiet'][v] : 'Narrowed airway, snoring';
  if (!air.going) s.className = 'state '; for (const b of tools.querySelectorAll('[data-w]')) b.setAttribute('aria-pressed', (b.dataset.w === '1') === air.going);
  const worn = air.going && v === 2, x = TXT[5][worn ? 2 : 1]; if ($('fit').hidden === worn) { $('fit').hidden = !worn; refresh(); } if ($('text').innerHTML !== x) { $('text').innerHTML = x; } requestAnimationFrame(layout);
}
function airStep(dt) {
  const was = air.open;
  if (!air.going) { air.open = Math.max(0, air.open - dt * 1.6); if (!air.open) air.p = Math.max(0, air.p - dt * 1.8); return; }
  if (air.p < 1) { air.p = Math.min(1, air.p + dt * .8); return; }
  air.open = Math.min(1, air.open + dt / 2.6); if (was < .34 && air.open >= .34) snap();
  if ((was === 0) !== (air.open === 0) || (was < 1 && air.open === 1)) airState(); if (was < 1 && air.open === 1 && !done) finish();
}

/* a plain credit card at its real size: 85.6 x 54 x 0.76 mm */
let cardOn = false; const card = new THREE.Group(); card.visible = false; scene.add(card);
{ const w = 27, l = 42.8, r = 3.18, s = new THREE.Shape(); s.moveTo(-w + r, -l); s.lineTo(w - r, -l); s.absarc(w - r, -l + r, r, -Math.PI / 2, 0); s.lineTo(w, l - r); s.absarc(w - r, l - r, r, 0, Math.PI / 2); s.lineTo(-w + r, l); s.absarc(-w + r, l - r, r, Math.PI / 2, Math.PI); s.lineTo(-w, -l + r); s.absarc(-w + r, -l + r, r, Math.PI, Math.PI * 1.5);
  const face = new THREE.MeshPhysicalMaterial({ color: 0x101a55, roughness: .35, clearcoat: .6 }), edge = new THREE.MeshPhysicalMaterial({ color: 0x1a2668, roughness: .5 }), g = new THREE.ExtrudeGeometry(s, { depth: .76, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -.38).rotateX(-Math.PI / 2); card.add(new THREE.Mesh(g, [face, edge])); card.children[0].castShadow = true;
  const flat = (x, z, a, b, col) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(a, b).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: col, roughness: .4 })); m.position.set(x, .4, z); card.add(m); };
  flat(7, 25, 9.5, 12, 0xd9b45a); for (let i = 0; i < 4; i++) flat(-8, 28 - i * 18, 4, 14, 0x8fa2e6); }
const PAIR = { side: { az: 0, el: 34, R: 70, cx: 0, cy: 0, cz: -4.4, fov: 18 }, edge: { az: 0, el: 0, R: 19, cx: 1, cy: .1, cz: -4.4, fov: 6 } };
function lookAt(v) { stage.dataset.view = v; orbit = { az: 0, el: 0, z: 1, x: 0, y: 0 }; idle = 0; set({ card: 1, ...PAIR[v] }); for (const b of tools.querySelectorAll('[data-v]')) b.setAttribute('aria-pressed', b.dataset.v === v); }
function compare(on) {
  cardOn = on; idle = 0; orbit = { az: 0, el: 0, z: 1, x: 0, y: 0 }; for (const b of tools.querySelectorAll('[data-c]')) { b.textContent = on ? 'Hide the credit card' : 'Compare with credit card'; }
  $('views').hidden = !on; requestAnimationFrame(layout); if (on) lookAt('side'); else stage.dataset.view = ''; if (!on) set({ card: 0, fov: 26, ...VIEW[6] }); if (on) { setTimeout(tick, 350); if (!done) finish(); }
}

let from = 7;   // where the thin part was opened from: 0 the start screen, 7 the guide or the free play
const afterThin = () => from ? 'Finish' : 'Start the guide';
function finale() {
  free = true; done = true; say('You Know How It Works', `Your setting: lower tray <b>${word(click.lo)}</b>, upper tray <b>${word(click.up)}</b>. Now play with it freely, or turn it with your finger.`);
  nextB.hidden = false; nextB.disabled = false; nextB.textContent = 'Get QuietLab Pro'; helpB.hidden = false; helpB.textContent = 'Start again'; win(true);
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
  const all = step === 1 && !done && idle > .8 && idle < GUIDE; tagEl.forEach(e => { const k = e.dataset.k, a = anchor(k), v = a && (step === 6 || step < 3) && step > 0 && (all || step === 6 || (shown === k && now - shownAt < 2600)) && !mouth.visible; e.style.opacity = v ? 1 : 0; if (v) { const s = scr(a), w = e.offsetWidth; e.style.transform = `translate(${clamp(s.x - w / 2, box.x + 4, W - w - 8)}px,${clamp(s.y + (k === 'up' || step === 6 && k === 'frame' && !(cardOn && to.fov > 10) ? -52 : 26), 6, box.y + box.h - 30)}px)`; } });
}
/* nothing touched for 4 seconds: an arrow shows which part to move and where to, or the button to press lights up; gone at the first touch */
const GUIDE = 4, at3 = (x, y, z) => new THREE.Vector3(x, y, z), line = (a, b) => [0, .25, .5, .75, 1].map(k => a.clone().lerp(b, k));
const swingAt = a => { const b = Math.max(.3, a) * Math.PI / 180, r = HINGE / b, y = -4, z = -D + 2; return rig.localToWorld(at3(0, r * (1 - Math.cos(b)) + y * Math.cos(b) - z * Math.sin(b), -r * Math.sin(b) + y * Math.sin(b) + z * Math.cos(b))); };
const swept = (a, b) => Array.from({ length: 17 }, (_, i) => swingAt(mix(a, b, i / 16)));
function guide() {
  if (step === 1 && !done) { const k = on.lo ? 'up' : 'lo', q = at3(0, -5, k === 'lo' ? D - 5 : -D + 5); return { p: [1, .75, .5, .25, 0].map(u => shellPoint(k, cur[k + 'Off'] * u, cur[k + 'Sl'] * u, q)), say: 'Drag it in' }; }
  if (step === 3) return done && shut ? { p: swept(180, 40), say: 'Pull to open' } : { p: swept(cur.fold, 172), say: 'Swing it closed' };
  if (step === 4 && !done) { if (!sub) return { p: line(rig.localToWorld(at3(8, 0, D)), at3(8, -6, D)), say: 'Push it onto the teeth' }; const a = anchor('jaw'); return { p: line(a, a.clone().add(at3(0, 26, 0))), say: 'Lift the lower jaw' }; }
  if (step === 5) { if (!air.going) return { b: tools.querySelector('[data-w="1"]') }; if (air.open < 1) return null; const f = z => P.lo.localToWorld(at3(28, -13, z)); return { p: line(f(-4), f(32)), both: true, say: 'Slide the lower jaw' }; }
  if (step === 6 && !cardOn) return { b: tools.querySelector('[data-c]') };
  return step === 7 ? null : { b: nextB };
}
let lit = null;
function ghost() {
  const box5 = $('guide'), show = ready && !drag && !pinch && !busy && idle > GUIDE, g = show ? guide() : null, b = g && g.b && !g.b.hidden ? g.b : null;
  if (lit !== b) { lit?.classList.remove('nudge'); lit = b; lit?.classList.add('nudge'); }
  let p = g?.p?.map(scr); const L = [0];
  if (p && g.both) { const a = p[0], c = p[p.length - 1], n = Math.hypot(c.x - a.x, c.y - a.y) || 1, k = Math.max(1, 96 / n), mx = (a.x + c.x) / 2, my = (a.y + c.y) / 2; p = p.map(q => ({ x: mx + (q.x - mx) * k, y: my + (q.y - my) * k })); }   // small screens: long enough to read
  if (p) for (let i = 1; i < p.length; i++) L.push(L[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y));
  const all = L[L.length - 1], ok = p && all > 26 && p.some(q => q.x > box.x && q.x < W && q.y > 0 && q.y < box.y + box.h); box5.style.opacity = ok ? clamp((idle - GUIDE) * 3, 0, 1) : 0; if (!ok) return;
  const on5 = d => { let i = 1; while (i < L.length - 1 && L[i] < d) i++; const k = (d - L[i - 1]) / (L[i] - L[i - 1] || 1); return { x: mix(p[i - 1].x, p[i].x, k), y: mix(p[i - 1].y, p[i].y, k) }; };
  const head = (a, c) => { const n = Math.hypot(c.x - a.x, c.y - a.y) || 1, x = (c.x - a.x) / n, y = (c.y - a.y) / n; return `M${c.x - x * 14 - y * 10},${c.y - y * 14 + x * 10}L${c.x},${c.y}L${c.x - x * 14 + y * 10},${c.y - y * 14 - x * 10}`; };
  const d = 'M' + p.map(q => q.x.toFixed(1) + ',' + q.y.toFixed(1)).join('L') + head(on5(Math.max(0, all - 16)), p[p.length - 1]) + (g.both ? head(on5(Math.min(all, 16)), p[0]) : ''); for (const e of box5.querySelectorAll('path')) e.setAttribute('d', d);
  const u = calm ? 0 : ((idle - GUIDE) % 2.2) / 2.2, e = clamp((u - .12) / .62, 0, 1), k = g.both ? .5 - .5 * Math.cos(u * 6.283) : e * e * (3 - 2 * e), f = on5(k * all), dot = $('ghost');
  dot.style.opacity = g.both ? 1 : u > .84 ? Math.max(0, (1 - u) / .16) : 1; dot.style.transform = `translate(${f.x}px,${f.y}px) scale(${!g.both && u < .12 ? 1.3 - u * 2.5 : 1})`;
  const s = $('guide-say'); if (s.textContent !== g.say) s.textContent = g.say; const w = s.offsetWidth, x0 = Math.min(...p.map(q => q.x)), x1 = Math.max(...p.map(q => q.x)), y0 = Math.min(...p.map(q => q.y)), y1 = Math.max(...p.map(q => q.y)), wide = x1 - x0 > y1 - y0;
  s.style.transform = `translate(${clamp(wide ? (x0 + x1 - w) / 2 : x1 + 30 + w < W - 8 ? x1 + 30 : x0 - 30 - w, box.x + 4, W - w - 8)}px,${clamp(wide ? y1 + 30 : (y0 + y1) / 2 - 17, 6, box.y + box.h - 38)}px)`;
}

/* ------------------------------------------------ loop */
let last = 0, seen = true; new IntersectionObserver(e => seen = e[0].isIntersecting).observe(stage);
function frame(ms) {
  requestAnimationFrame(frame); const dt = Math.min(.05, (ms - last) / 1000 || .016), t = ms / 1000; last = ms;
  if (loops.snore && ac) { const s5 = step === 5 && seen && !document.hidden, n = ac.currentTime; loops.snore.gain.setTargetAtTime(s5 ? .9 * clamp(1 - air.open * 1.6, 0, 1) : 0, n, .12); loops.breath?.gain.setTargetAtTime(s5 ? .75 * clamp((air.open - .5) / .5, 0, 1) : 0, n, .2); }
  if (!seen || document.hidden) return; idle += dt;
  for (const k in cur) { const s = speed[k] || (k.endsWith('Off') ? 13 : k.endsWith('Sl') ? 24 : k === 'fold' || k === 'jaw' ? 9 : 5.5); cur[k] += (to[k] - cur[k]) * (calm ? 1 : 1 - Math.exp(-s * dt)); }
  if ((step === 0 || step === 7) && !drag && !calm && !pinch && idle > (step || orbit.used ? 2 : 0)) orbit.az += dt * 9;
  if (step === 5) airStep(dt); airFlow(t, dt); pose();
  scene.updateMatrixWorld(); camera(); labels(ms); ghost(); renderer.render(scene, cam);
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
window.__qlp = { SFX, go, cur, to, click, on, get step() { return step; }, get done() { return done; }, P, scr, anchor, shellPoint, THREE, orbit: () => orbit, air, head, U };
