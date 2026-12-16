// Hintergrund: ein Glas Cola mit Spezi-Streifen dahinter. Die Cola hat Wellen, Schaum und
// aufsteigende Bläschen und schwappt mit, wenn man das Handy kippt (oder die Seite scrollt).
const canvas = document.getElementById('cola');
const ctx = canvas?.getContext('2d', { alpha: false });
const root = document.documentElement;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

const SPEZI = ['#f4b41f', '#ef7d16', '#e5332a', '#d81b80', '#4f2a85']; // gelb, orange, rot, pink, lila

let W = 0, H = 0, DPR = 0;
const S = {
  target: 0,      // Neigung, die der Sensor meldet (Bogenmaß, 0 = Handy gerade)
  angle: 0,       // Neigung der Cola-Oberfläche (folgt dem Ziel mit Schwappen)
  vel: 0,
  energy: 0.25,   // wie stark die Oberfläche gerade wellt
  t: 0,
  motion: false,
};
let bubbles = [];
let foam = [];

// Kleiner Schubs von außen, z. B. beim Aktualisieren durch Herunterziehen
addEventListener('cola-kick', (e) => {
  if (reduceMotion.matches) return;
  S.vel += Number(e.detail) || 0;
  S.energy = Math.min(1.4, S.energy + 0.35);
});

function resize() {
  if (!canvas) return;
  const r = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  // Gleiche Größe und Schärfe wie bisher? Dann nichts tun. Beim Zurückkehren in die App meldet das iPhone
  // manchmal kurz eine falsche Größe oder Pixeldichte – deshalb wird das regelmäßig nachgeprüft (siehe unten).
  if (w === W && h === H && dpr === DPR && canvas.width === Math.round(W * dpr)) return;
  const sameSize = w === W && h === H;
  W = w; H = h; DPR = dpr;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (sameSize && bubbles.length) { if (reduceMotion.matches) draw(); return; } // nur schärfer gestellt: Bläschen behalten
  const n = Math.round(Math.min(70, (W * H) / 6500));
  bubbles = Array.from({ length: n }, () => spawn(true));
  foam = Array.from({ length: Math.round(W / 7) }, () => ({ x: Math.random(), r: 1 + Math.random() * 2.6, o: Math.random() * 4 }));
  if (reduceMotion.matches) draw();
}

const level = () => H * 0.56;
function surfaceY(x) {
  const tilt = Math.tan(Math.max(-1.1, Math.min(1.1, S.angle)));
  const amp = 2 + S.energy * 12;
  const t = S.t;
  return level() - tilt * (x - W / 2)
    + amp * (0.55 * Math.sin(x * 0.017 + t * 1.5) + 0.35 * Math.sin(x * 0.043 - t * 2.4))
    + S.energy * 10 * Math.sin((Math.PI * x) / W) * Math.cos(t * 3.1);
}

// Bläschen: viele kleine aus drei "Perlschnüren" und ein paar größere irgendwo
const streams = [0.17, 0.48, 0.81];
function spawn(anywhere = false) {
  const fromStream = Math.random() < 0.55;
  const x = fromStream ? streams[Math.floor(Math.random() * streams.length)] * W + (Math.random() - 0.5) * 6 : Math.random() * W;
  const y = anywhere ? level() + Math.random() * (H - level()) : H + 6 + Math.random() * 30;
  return {
    x, y,
    r: fromStream ? 0.9 + Math.random() * 1.3 : 1.4 + Math.random() * 2.8,
    v: 22 + Math.random() * 46,
    p: Math.random() * Math.PI * 2,
  };
}

function drawStripes() {
  // Hintergrund oben: Spezi-Lila
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#1d0f38');
  sky.addColorStop(0.55, '#341a62');
  sky.addColorStop(1, '#1d0f38');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // Retro-Streifen: waagerecht von links, dann in einem Bogen nach oben (wie auf dem Kasten)
  const bw = Math.max(16, Math.min(30, W * 0.058));
  const r0 = Math.max(70, W * 0.26);
  const px = Math.sin(S.angle) * 14, py = Math.cos(S.angle) * 4 - 4; // leichte Tiefe beim Kippen
  const cx = W * 0.5 + px, cy = H * 0.33 - r0 + py;
  ctx.lineCap = 'butt';
  SPEZI.forEach((c, i) => {
    const r = r0 + bw * (i + 0.5);
    ctx.beginPath();
    ctx.moveTo(-40, cy + r);
    ctx.lineTo(cx, cy + r);
    ctx.arc(cx, cy, r, Math.PI / 2, 0, true);
    ctx.lineTo(cx + r, -40);
    ctx.strokeStyle = c;
    ctx.lineWidth = bw + 0.8;
    ctx.stroke();
  });
  // weicher Glanz über den Streifen
  const shine = ctx.createLinearGradient(0, 0, W, H * 0.6);
  shine.addColorStop(0, 'rgba(255,255,255,0.10)');
  shine.addColorStop(0.5, 'rgba(255,255,255,0)');
  ctx.fillStyle = shine;
  ctx.fillRect(0, 0, W, H);
}

function drawCola() {
  const N = 48;
  const pts = [];
  let top = Infinity;
  for (let i = 0; i <= N; i++) {
    const x = (i / N) * W;
    const y = surfaceY(x);
    pts.push([x, y]);
    top = Math.min(top, y);
  }
  // Flüssigkeit
  ctx.beginPath();
  ctx.moveTo(-2, pts[0][1]);
  for (const [x, y] of pts) ctx.lineTo(x, y);
  ctx.lineTo(W + 2, pts[N][1]);
  ctx.lineTo(W + 2, H + 2);
  ctx.lineTo(-2, H + 2);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, top, 0, H);
  g.addColorStop(0, '#8a3f12');
  g.addColorStop(0.08, '#5c240a');
  g.addColorStop(0.45, '#2e0f05');
  g.addColorStop(1, '#170602');
  ctx.fillStyle = g;
  ctx.fill();

  // Licht im Glas: orangefarbener Schimmer unter der Oberfläche und ein senkrechter Glanzstreifen
  ctx.save();
  ctx.clip();
  const glow = ctx.createRadialGradient(W * 0.5, top + 30, 10, W * 0.5, top + 30, W * 0.9);
  glow.addColorStop(0, 'rgba(239,125,22,0.28)');
  glow.addColorStop(1, 'rgba(239,125,22,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, top - 20, W, H);
  const streak = ctx.createLinearGradient(W * 0.06, 0, W * 0.2, 0);
  streak.addColorStop(0, 'rgba(255,255,255,0)');
  streak.addColorStop(0.5, 'rgba(255,230,200,0.07)');
  streak.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = streak;
  ctx.fillRect(W * 0.06, top, W * 0.14, H);

  // Bläschen
  for (const b of bubbles) {
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,226,190,0.13)';
    ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = 'rgba(255,236,214,0.5)';
    ctx.stroke();
    if (b.r > 1.8) {
      ctx.beginPath();
      ctx.arc(b.x - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.3, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fill();
    }
  }
  ctx.restore();

  // Schaum an der Oberfläche
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts) ctx.lineTo(x, y);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(214,160,104,0.55)';
  ctx.lineWidth = 9;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,236,210,0.75)';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  for (const f of foam) {
    const x = f.x * W;
    ctx.beginPath();
    ctx.arc(x, surfaceY(x) - 1 - f.o * 0.6, f.r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,240,222,0.5)';
    ctx.fill();
  }
}

function draw() {
  if (!ctx || !W) return;
  drawStripes();
  drawCola();
}

// ---------- Bewegung ----------
let last = 0, raf = 0;
let hlFrame = 0, hx = -1;
function step(now) {
  raf = 0;
  const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
  last = now;
  S.t += dt;
  scrollSlosh(now, dt);
  // ohne Sensor ganz leicht hin und her
  const target = S.motion ? S.target : 0.035 * Math.sin(S.t * 0.45);
  const acc = 26 * (target - S.angle) - 3.2 * S.vel; // Feder mit Dämpfung = Schwappen
  S.vel += acc * dt;
  S.angle += S.vel * dt;
  S.energy = Math.min(1.4, S.energy * Math.exp(-dt * 0.7) + Math.abs(S.vel) * dt * 0.9);
  S.energy = Math.max(S.energy, 0.18);

  const ux = -Math.sin(S.angle), uy = -Math.cos(S.angle); // nach oben = gegen die Schwerkraft
  for (let i = 0; i < bubbles.length; i++) {
    const b = bubbles[i];
    const wob = Math.sin(b.p + S.t * 3) * 0.25;
    b.x += (ux * b.v + -uy * wob * b.v) * dt;
    b.y += (uy * b.v + ux * wob * b.v) * dt;
    b.v = Math.min(95, b.v + dt * 8); // Bläschen werden beim Aufsteigen schneller
    if (b.y < surfaceY(b.x) + b.r || b.x < -10 || b.x > W + 10) bubbles[i] = spawn();
  }
  draw();

  // Glanzlicht der Glas-Karten wandert beim Kippen (wie Licht, das sich spiegelt)
  if (++hlFrame % 3 === 0) {
    const nx = Math.round((30 - Math.sin(S.angle) * 60) * 2) / 2;
    if (nx !== hx) { hx = nx; root.style.setProperty('--hx', nx + '%'); }
  }
  if (!document.hidden) raf = requestAnimationFrame(step);
}

function onOrientation(e) {
  if (e.beta == null || e.gamma == null) return;
  const b = (e.beta * Math.PI) / 180, g = (e.gamma * Math.PI) / 180;
  // Schwerkraft in Bildschirm-Koordinaten (x nach rechts, y nach unten)
  const gx = Math.sin(g) * Math.cos(b), gy = Math.sin(b);
  if (Math.hypot(gx, gy) < 0.25) return; // Handy liegt flach: Richtung unklar
  const screenAngle = ((screen.orientation?.angle ?? window.orientation ?? 0) * Math.PI) / 180;
  let a = Math.atan2(gx, gy) - screenAngle;
  a = Math.atan2(Math.sin(a), Math.cos(a));
  a = Math.max(-1.2, Math.min(1.2, a));
  S.target += (a - S.target) * 0.3;
}

function listen() {
  if (S.motion) return;
  S.motion = true;
  addEventListener('deviceorientation', onOrientation);
  const btn = document.getElementById('motion');
  if (btn) btn.hidden = true;
}

function setupMotion() {
  if (typeof DeviceOrientationEvent === 'undefined') return;
  const btn = document.getElementById('motion');
  // Liefert das Handy schon ohne Nachfrage Werte (z. B. Android), sofort mitmachen
  addEventListener('deviceorientation', function first(e) {
    if (e.beta == null) return;
    removeEventListener('deviceorientation', first);
    listen();
    onOrientation(e);
  });
  if (typeof DeviceOrientationEvent.requestPermission !== 'function') return;
  // iPhone: Die Erlaubnis gilt nur, bis die App neu startet – das lässt sich nicht dauerhaft
  // einstellen. Deshalb nur fragen, wenn man selbst auf den Knopf tippt, nie bei anderem Antippen.
  localStorage.removeItem('motion'); // frühere Version: hat bei jedem ersten Antippen gefragt
  const ask = async () => {
    try {
      if ((await DeviceOrientationEvent.requestPermission()) === 'granted') {
        listen();
        return true;
      }
    } catch { /* abgelehnt oder nicht möglich */ }
    return false;
  };
  if (btn) {
    btn.hidden = false;
    btn.addEventListener('click', async () => {
      if (!(await ask()) && btn) btn.textContent = '📱 Kippen nicht erlaubt';
    });
  }
}

// Scrollen bringt die Cola zum Schwappen: Beim Ziehen lehnt sie sich etwas zurück, beim
// Anfahren und Abbremsen bekommt sie einen Schubs und schwappt ein paarmal hin und her.
// Schnelles Wischen ist sanft begrenzt, damit es nicht übertrieben wird.
const SCROLL = { cap: 1000, lean: 0.025, kick: 0.0012, maxVel: 1.4, tau: 0.06 };
let lastScroll = scrollY, lastScrollT = 0, scrollRaw = 0, scrollV = 0;
addEventListener('scroll', () => {
  const now = performance.now();
  const dt = Math.min(0.1, Math.max(1 / 240, (now - lastScrollT) / 1000));
  scrollRaw = (scrollY - lastScroll) / dt; // Pixel pro Sekunde
  lastScroll = scrollY;
  lastScrollT = now;
}, { passive: true });
const softSpeed = (v) => SCROLL.cap * Math.tanh(v / SCROLL.cap);
function scrollSlosh(now, dt) {
  if (now - lastScrollT > 100) scrollRaw = 0; // keine Scroll-Ereignisse mehr = Seite steht
  const before = softSpeed(scrollV);
  scrollV += (scrollRaw - scrollV) * (1 - Math.exp(-dt / SCROLL.tau));
  const sv = softSpeed(scrollV);
  const push = SCROLL.lean * Math.sign(sv) * Math.sqrt(Math.abs(sv)) * dt + SCROLL.kick * (sv - before);
  if (push) {
    const v = S.vel + push;
    // Scrollen allein schubst nie über maxVel hinaus (Kippen des Handys bleibt davon unberührt)
    S.vel = Math.abs(v) > SCROLL.maxVel && Math.abs(v) > Math.abs(S.vel)
      ? Math.sign(v) * Math.max(Math.abs(S.vel), SCROLL.maxVel) : v;
  }
  S.energy = Math.min(1.4, S.energy + Math.abs(sv) * 0.003 * dt);
}

if (canvas && ctx) {
  resize();
  addEventListener('resize', resize);
  setupMotion();
  if (reduceMotion.matches) {
    draw();
  } else {
    raf = requestAnimationFrame(step);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !raf) { last = 0; raf = requestAnimationFrame(step); }
    });
  }
  // Beim Zurückkehren (und sicherheitshalber jede Sekunde) Größe und Schärfe prüfen – sonst bleibt der
  // Hintergrund verpixelt, wenn das iPhone beim Fortsetzen kurz falsche Werte gemeldet hat
  const recheck = () => { resize(); setTimeout(resize, 300); setTimeout(resize, 1000); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) recheck(); });
  addEventListener('pageshow', recheck);
  addEventListener('orientationchange', recheck);
  setInterval(() => { if (!document.hidden) resize(); }, 1000);
}
