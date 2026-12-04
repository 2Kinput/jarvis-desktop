// Jarvinho — mascote pequeno que mora numa barra de pesquisa no topo da tela.
(function () {
  const $ = (id) => document.getElementById(id);
  const pet = $('pet'), flip = $('petFlip'), bar = $('bar'), ask = $('ask'), panel = $('panel'), answer = $('answer');
  const shadow = $('shadow'), bubble = $('bubble'), fx = $('fx'), eyes = $('eyes');
  const bridge = window.mascot || { setIgnore() {}, onCursor() {}, onJarvisMood() {}, onCommand() {}, openJarvis() {}, talk() {}, menu() {}, focus() {}, askMain() {} };
  const API = 'http://127.0.0.1:8000';

  // ------------------------------------------------------------ medidas
  const PW = 38, PH = 44;            // tamanho do boneco
  const BAR_H = 46, BAR_TOP = 6, BAR_W = 300, BAR_W_OPEN = 480;
  const HIDE = PH + 2;               // quanto ele desce para "sumir" dentro da barra
  const EYE_Y = PH * 62 / 140;       // altura dos olhos dentro do boneco
  let W = innerWidth, H = innerHeight;

  const saved = JSON.parse(localStorage.getItem('jarvinho2') || '{}');
  const opts = Object.assign({ sound: true, wander: true }, saved.opts || {});
  let battery = typeof saved.battery === 'number' ? saved.battery : 100;
  const save = () => localStorage.setItem('jarvinho2', JSON.stringify({ opts, battery: Math.round(battery) }));
  setInterval(save, 10000);
  const nestEl = $('nest'), battEl = $('batt'), battFill = $('battFill');
  let lowWarned = false, napUntil = 0;

  let barOpen = false;
  const barW = () => (barOpen ? BAR_W_OPEN : BAR_W);
  const barX = () => Math.round((W - barW()) / 2);
  const nestX = () => barX() + 26;
  const nestY = () => BAR_TOP + BAR_H - 3;   // onde ficam os pés dele sentado

  // --------------------------------------------------------------- estado
  let px = nestX(), py = nestY(), vx = 0, vy = 0;
  let state = 'nest';        // nest | held | air | floor | fly | hover
  let facing = 1, hide = 0, hideTarget = 0, tilt = 0, petScale = 1, scaleTarget = 1;
  const CENTER_SCALE = 3.4;
  const centerPos = () => ({ x: W / 2, y: H / 2 + (PH * CENTER_SCALE) / 2 });
  let cursor = { x: -999, y: -999 }, lastNear = Date.now(), lastInteract = Date.now();
  let jarvisMood = 'idle', localMood = null, tempMood = null, tempMoodUntil = 0, asleep = false;
  let clicks = [], furiousUntil = 0, lastGreet = 0, dizzy = false;
  let flyTarget = null, onArrive = null, hoverAt = null;
  const timers = new Set();
  let idleTimer = 0;
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
  const clearTimers = () => { timers.forEach(clearTimeout); timers.clear(); clearTimeout(idleTimer); };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const inNest = () => state === 'nest';

  // -------------------------------------------------------------- falas
  const SAY = {
    hello: () => { const h = new Date().getHours(); return h < 12 ? 'Bom dia! ☀️' : h < 18 ? 'Boa tarde!' : 'Boa noite! 🌙'; },
    tickle: ['Hihi!', 'Cócegas!', 'Oi! 😄', 'Eba!', 'Hehe!', 'Opa!'],
    angry: ['Ei! Para!', 'Para de me cutucar!', 'Grrr...', 'Tô ficando bravo!', 'Chega, hein!'],
    furious: ['CHEGA! 😤', 'Não falo mais com você!', 'Hmpf! Vou me esconder!', 'Me deixa em paz!'],
    hiding: ['Me deixa!', 'Não tô aqui.', 'Hmpf.'],
    grab: ['Ei! Me solta!', 'Uaaaa!', 'Pra onde a gente vai?', 'Tô voando! ✈️', 'Cuidado comigo!'],
    dizzy: ['Tudo tá girando...', 'Que tontura...', 'Quantos dedos tem aí?'],
    ouch: ['Ai!', 'Isso doeu!', 'Ouch!'],
    goHome: ['Voltando pra minha barra!', 'Lá vou eu! 🚀', 'Minha casinha...', 'Fui!'],
    home: ['Ahh, bem melhor.', 'Casinha! 🏠', 'Cheguei!', 'Ufa!'],
    greet: ['Oi! 👋', 'E aí?', 'Me pergunte algo aqui do lado!', 'Precisa de ajuda?'],
    idle: ['Hmm hmm ♪', 'Que tédio...', 'Tô de olho 👀', 'Beba água! 💧', 'Faz uma pausa?', 'Me arrasta pra passear!'],
    wake: ['Hã?! Eu tava acordado!', 'Ah, oi! Cochilei...'],
    wanderStart: ['Vou dar uma voltinha!', 'Esticar as pernas!', 'Explorando...'],
    wanderLook: ['Que lugar legal.', 'Olha só!', '♪ la la la ♪'],
    thinking: 'Pensando... 🤔',
    listening: 'Tô ouvindo! 👂',
  };

  // --------------------------------------------------------------- som
  let actx = null;
  function beep(notes, type = 'sine', vol = 0.04) {
    if (!opts.sound) return;
    try {
      actx = actx || new AudioContext();
      let t = actx.currentTime;
      for (const [f, d] of notes) {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = type; o.frequency.setValueAtTime(f, t);
        g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        o.connect(g).connect(actx.destination); o.start(t); o.stop(t + d);
        t += d * 0.8;
      }
    } catch {}
  }
  const SFX = {
    happy: () => beep([[660, .08], [880, .1]], 'triangle'),
    giggle: () => beep([[900, .05], [1100, .05], [900, .05], [1200, .07]], 'triangle', .03),
    angry: () => beep([[160, .18], [130, .2]], 'sawtooth', .03),
    pop: () => beep([[520, .05], [1040, .08]], 'square', .02),
    thud: () => beep([[110, .12]], 'sine', .08),
    woo: () => beep([[400, .1], [600, .1], [900, .12]], 'sine', .03),
    jet: () => beep([[200, .25], [320, .25]], 'sawtooth', .012),
    sleep: () => beep([[300, .25], [220, .3]], 'sine', .02),
  };

  // ------------------------------------------------------------ humor
  function setMood(m, ms = 2200) { tempMood = m; tempMoodUntil = Date.now() + ms; renderMood(); }
  function currentMood() {
    if (tempMood && Date.now() < tempMoodUntil) return tempMood;
    tempMood = null;
    if (Date.now() < furiousUntil) return 'furious';
    if (asleep) return 'sleep';
    const jm = localMood || jarvisMood;
    if (jm === 'thinking') return 'thinking';
    if (jm === 'speaking') return 'talking';
    if (jm === 'listening') return 'listening';
    return 'neutral';
  }
  let lastMood = '';
  function renderMood() {
    const m = currentMood();
    if (m === lastMood) return;
    pet.classList.remove('mood-' + lastMood); pet.classList.add('mood-' + m); lastMood = m;
  }
  function flash(cls, ms) { pet.classList.remove(cls); void pet.offsetWidth; pet.classList.add(cls); later(() => pet.classList.remove(cls), ms); }

  // ----------------------------------------------------------- balão
  let bubbleTimer = 0, bubbleSticky = false;
  function say(text, ms = 2600, angry = false, sticky = false) {
    if (voiceActive) return;
    if (typeof text === 'function') text = text();
    if (Array.isArray(text)) text = pick(text);
    bubble.textContent = text; bubble.className = angry ? 'angry' : '';
    bubble.style.animation = 'none'; void bubble.offsetWidth; bubble.style.animation = '';
    bubbleSticky = sticky; clearTimeout(bubbleTimer);
    if (!sticky) bubbleTimer = setTimeout(() => bubble.classList.add('hidden'), ms);
  }
  const unsay = () => { bubbleSticky = false; bubble.classList.add('hidden'); };

  function particle(ch, n = 1) {
    for (let i = 0; i < n; i++) {
      const p = document.createElement('div'); p.className = 'particle'; p.textContent = ch;
      p.style.left = px + rnd(-14, 8) + 'px'; p.style.top = py - PH / 2 + hide + rnd(-6, 10) + 'px';
      p.style.setProperty('--dx', rnd(-20, 20) + 'px'); p.style.animationDelay = i * 0.12 + 's';
      fx.appendChild(p); setTimeout(() => p.remove(), 1800);
    }
  }
  let zzzTimer = 0;
  function startZzz() {
    clearInterval(zzzTimer);
    zzzTimer = setInterval(() => {
      if (!asleep) return clearInterval(zzzTimer);
      const z = document.createElement('div'); z.className = 'zzz'; z.textContent = pick(['z', 'Z']);
      z.style.left = px + 10 + 'px'; z.style.top = py - PH / 2 + 'px'; z.style.fontSize = rnd(9, 13) + 'px';
      fx.appendChild(z); setTimeout(() => z.remove(), 2700);
    }, 1200);
  }

  // ---------------------------------------------------- piscar e olhar
  (function blinkLoop() {
    if (!asleep) { pet.classList.add('blink'); setTimeout(() => pet.classList.remove('blink'), 130); }
    setTimeout(blinkLoop, Math.random() < 0.15 ? 250 : rnd(2200, 5500));
  })();
  let lookAt = null;
  function updateEyes() {
    if (asleep || lastMood === 'dizzy' || lastMood === 'thinking') return;
    const target = lookAt || cursor;
    const ex = px, ey = py - PH + hide + EYE_Y;
    const dx = (target.x - ex) * facing, dy = target.y - ey;
    const d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 200);
    eyes.style.transform = `translate(${(dx / d) * 4.2 * k}px, ${(dy / d) * 3.2 * k}px)`;
  }

  // ------------------------------------------------------ desenho/posição
  function place() {
    pet.style.transform = `translate(${px - PW / 2}px, ${py - PH}px) rotate(${tilt}deg) scale(${petScale})`;
    flip.classList.toggle('left', facing < 0);
    // dentro do ninho: corta o que passa da borda de baixo da barra (efeito de "entrar" nela)
    const below = py - (BAR_TOP + BAR_H - 1);
    pet.style.clipPath = inNest() && below > 0 ? `inset(0 0 ${below}px 0)` : '';
    pet.classList.toggle('outside', !inNest());

    const bw = barW(), bx = barX();
    bar.style.width = bw + 'px'; bar.style.transform = `translate(${bx}px, ${BAR_TOP}px)`;
    panel.style.width = bw + 'px'; panel.style.transform = `translate(${bx}px, ${BAR_TOP + BAR_H + 6}px)`;

    const airborne = !inNest() && state !== 'floor';
    const show = !inNest();
    shadow.style.display = show ? 'block' : 'none';
    if (show) {
      const h = Math.max(0, H - 2 - py), s = Math.max(0.3, 1 - h / 500);
      shadow.style.transform = `translate(${px - 14}px, ${H - 6}px) scale(${s})`;
      shadow.style.opacity = airborne ? s * 0.8 : 1;
    }
    if (!bubble.classList.contains('hidden')) {
      const bwid = bubble.offsetWidth, bh = bubble.offsetHeight;
      let top = py - PH + hide - bh - 10, below = false;
      if (inNest() || top < 4) { top = inNest() ? BAR_TOP + BAR_H + 8 : py + 8; below = true; }
      if (inNest() && !panel.classList.contains('hidden')) top = BAR_TOP + BAR_H + 6 + panel.offsetHeight + 8;
      const left = Math.max(bwid / 2 + 4, Math.min(W - bwid / 2 - 4, px));
      bubble.classList.toggle('below', below);
      bubble.style.setProperty('--ax', Math.max(10, Math.min(bwid - 10, px - left + bwid / 2)) + 'px');
      bubble.style.left = left + 'px'; bubble.style.top = top + 'px';
    }
  }

  // ------------------------------------------------------------ loop
  let last = performance.now(), tt = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; tt += dt;
    hide += (hideTarget - hide) * Math.min(1, dt * 10);
    petScale += (scaleTarget - petScale) * Math.min(1, dt * 7);

    if (state === 'center') {
      const c = centerPos();
      px += (c.x - px) * Math.min(1, dt * 8); py += (c.y - py) * Math.min(1, dt * 8) + Math.sin(tt * 1.6) * 0.15; tilt *= 0.85;
      facing = 1;
    } else if (state === 'nest') {
      px += (nestX() - px) * Math.min(1, dt * 12); py = nestY() + hide; tilt *= 0.8;
    } else if (state === 'held') {
      const tx = drag.x - drag.ox, ty = drag.y - drag.oy;
      const nx = px + (tx - px) * Math.min(1, dt * 18), ny = py + (ty - py) * Math.min(1, dt * 18);
      vx = (nx - px) / dt; vy = (ny - py) / dt; px = nx; py = ny;
      tilt += (Math.max(-35, Math.min(35, -vx * 0.03)) - tilt) * Math.min(1, dt * 10);
      const sgn = Math.sign(vx);
      if (Math.abs(vx) > 650 && sgn !== drag.lastSign) { drag.shakes.push(now); drag.lastSign = sgn; }
      drag.shakes = drag.shakes.filter((t) => now - t < 1300);
      if (drag.shakes.length >= 6 && !dizzy) { dizzy = true; say(SAY.dizzy, 2000); SFX.woo(); }
    } else if (state === 'air') {
      vy += 2000 * dt; px += vx * dt; py += vy * dt;
      tilt += (Math.max(-40, Math.min(40, vx * 0.03)) - tilt) * Math.min(1, dt * 6);
      if (px < PW / 2) { px = PW / 2; vx = -vx * 0.5; SFX.thud(); }
      if (px > W - PW / 2) { px = W - PW / 2; vx = -vx * 0.5; SFX.thud(); }
      if (py < PH) { py = PH; vy = Math.abs(vy) * 0.3; }
      if (py >= H) {
        py = H;
        if (vy > 380) { const impact = vy; vy = -vy * 0.35; vx *= 0.7; SFX.thud(); flash('squash', 360); if (impact > 1400 && !dizzy) { setMood('sad', 1500); say(SAY.ouch, 1400); } }
        else land();
      }
      airTime += dt;
      // ficou muito tempo no ar (jogado pra cima várias vezes)? liga os jatos e volta
      if (airTime > 2.5 && py < H - 60) flyHome();
    } else if (state === 'fly') {
      const t = typeof flyTarget === 'function' ? flyTarget() : flyTarget;
      const dx = t.x - px, dy = t.y - py, d = Math.hypot(dx, dy);
      const sp = Math.min(560, 70 + d * 3.2);
      if (d < 2.5) { px = t.x; py = t.y; const f = onArrive; onArrive = null; f && f(); }
      else {
        px += (dx / d) * Math.min(d, sp * dt) + Math.sin(tt * 9) * 0.35;
        py += (dy / d) * Math.min(d, sp * dt);
        if (Math.abs(dx) > 4) facing = Math.sign(dx);
        tilt += (Math.max(-20, Math.min(20, dx * 0.08)) - tilt) * Math.min(1, dt * 6);
      }
    } else if (state === 'hover') {
      px = hoverAt.x + Math.sin(tt * 1.3) * 6; py = hoverAt.y + Math.sin(tt * 2.6) * 4; tilt = Math.sin(tt * 1.3) * 5;
    } else if (state === 'floor') {
      py = H; tilt *= 0.8;
    }

    updateBattery(dt);
    renderMood(); updateEyes(); place();
    requestAnimationFrame(frame);
  }
  let airTime = 0;

  // ---------------------------------------------------------- bateria
  // Na base ele recarrega (mais rápido dormindo). Fora dela, gasta — voar gasta mais.
  let battShown = -1;
  function updateBattery(dt) {
    const rate = inNest() ? (asleep ? 2.2 : 0.5) : state === 'center' ? 0 : state === 'fly' ? -2.5 : state === 'held' ? -1.2 : state === 'hover' ? -1.8 : -0.8;
    battery = Math.max(0, Math.min(100, battery + rate * dt));
    const b = Math.round(battery);
    if (b !== battShown) {
      battShown = b;
      battFill.style.width = b + '%';
      battFill.style.background = b < 20 ? '#ef4444' : b < 50 ? '#facc15' : '#22c55e';
      battEl.title = `Bateria: ${b}%`;
    }
    nestEl.classList.toggle('charging', inNest() && battery < 99.5);
    battEl.classList.toggle('show', battery < 25 || (inNest() && asleep));
    pet.classList.toggle('lowbatt', battery < 20 && !inNest());
    // bateria fraca fora da base: volta pra carregar
    if (battery < 15 && !inNest() && state !== 'held' && state !== 'fly' && state !== 'center' && !lowWarned) {
      lowWarned = true; say('Bateria fraca! 🪫 Vou carregar...', 2200); setMood('sad', 2000);
      flyHome(true);
    }
    if (battery > 30) lowWarned = false;
    // dormindo na base: acorda sozinho quando a soneca acaba e a carga está boa
    if (asleep && inNest() && Date.now() > napUntil && battery >= 99.5) {
      wakeUp(false); say('Carga completa! 🔋', 2000); SFX.happy(); particle('⚡', 2);
    }
  }

  // --------------------------------------------------------- transições
  function enterNest() {
    state = 'nest'; vx = vy = 0; tilt = 0; hideTarget = 0; hide = 0;
    pet.classList.remove('held', 'flying', 'walking'); pet.classList.add('breathe');
    flash('squash', 360); SFX.pop();
    if (dizzy) { dizzy = false; setMood('dizzy', 2500); say(SAY.dizzy, 2400); }
    else { setMood('happy', 1500); say(SAY.home, 1700); particle('✨', 2); }
    scheduleIdle();
  }

  function land() {
    state = 'floor'; vx = vy = 0; py = H; tilt = 0;
    clearTimers();
    if (dizzy) { dizzy = false; setMood('dizzy', 2800); say(SAY.dizzy, 2600); SFX.woo(); later(flyHome, 3000); }
    else later(flyHome, 900);
  }

  function flyTo(target, done) {
    state = 'fly'; flyTarget = target; onArrive = done;
    pet.classList.add('flying'); pet.classList.remove('breathe', 'walking', 'held');
  }

  function flyHome(toCharge = false) {
    if (state === 'nest' || state === 'held') return;
    clearTimers();
    if (!toCharge) say(SAY.goHome, 1800);
    SFX.jet();
    // primeiro vai para baixo da base, depois sobe para encaixar nela
    flyTo(() => ({ x: nestX(), y: nestY() + PH + 10 }), () => {
      flyTo(() => ({ x: nestX(), y: nestY() }), () => {
        enterNest();
        if (toCharge || battery < 30) later(() => nap(true), 1400);
      });
    });
  }

  // soneca na base (carregando)
  function nap(lowBattery = false) {
    if (!inNest() || asleep) return;
    say(lowBattery ? 'Recarregando... 😴⚡' : pick(['Vou tirar uma soneca...', 'Hora de carregar 🔌', '*boceja* ...só cinco minutinhos']), 2200);
    setMood('sleep', 2000);
    later(() => { napUntil = Date.now() + rnd(20000, 45000); fallAsleep(); }, 1800);
  }

  // ---------------------------------------------------------- passeio
  function wander() {
    if (!inNest() || asleep || Date.now() < furiousUntil || barOpen) return;
    if (battery < 50) { say('Tô sem bateria pra passear... 🪫', 2000); return; }
    clearTimers();
    say(SAY.wanderStart, 1600); flash('bounce', 450);
    later(() => {
      SFX.jet();
      const spot = { x: Math.max(60, Math.min(W - 60, nestX() + rnd(-320, 320))), y: rnd(130, 260) };
      flyTo(spot, () => {
        state = 'hover'; hoverAt = spot; pet.classList.remove('flying');
        lookAt = { x: px - 300, y: py + 100 };
        later(() => { lookAt = { x: px + 300, y: py + 60 }; say(SAY.wanderLook, 1700); }, 900);
        later(() => {
          lookAt = null;
          if (Math.random() < 0.5) { pet.classList.add('dance'); setMood('happy', 2000); particle('🎵', 3); later(() => pet.classList.remove('dance'), 1900); }
          else flash('stretch', 1400);
        }, 2100);
        later(() => { state = 'air'; flyHome(); }, 4500);
      });
    }, 700);
  }

  // ---------------------------------------------------- ações ociosas
  function scheduleIdle() { clearTimeout(idleTimer); idleTimer = setTimeout(idleAction, rnd(8000, 16000)); }
  function idleAction() {
    if (!inNest()) return;
    const idleFor = Date.now() - Math.max(lastInteract, lastNear);
    const busy = jarvisMood !== 'idle' || localMood || barOpen;
    if (!asleep && !busy && idleFor > 75000 && Date.now() > furiousUntil) { napUntil = Infinity; return fallAsleep(); }
    if (asleep || busy || Date.now() < furiousUntil) return scheduleIdle();
    if (battery < 40) { nap(true); return scheduleIdle(); }
    if (Math.random() < 0.08) { nap(); return scheduleIdle(); }
    const r = Math.random();
    if (opts.wander && r < 0.1) return wander();
    if (r < 0.3) { lookAt = { x: px + pick([-1, 1]) * 400, y: py + rnd(50, 300) }; later(() => (lookAt = { x: px + pick([-1, 1]) * 400, y: py + 150 }), 900); later(() => (lookAt = null), 1900); }
    else if (r < 0.45) flash('wave', 1700);
    else if (r < 0.58) say(SAY.idle, 2600);
    else if (r < 0.68) { particle('🎵', 2); say('Hmm hmm ♪', 2000); flash('dance', 1500); }
    else if (r < 0.78) { setMood('surprised', 1300); say('*boceja*', 1500); flash('stretch', 1400); }
    else if (r < 0.9) { hideTarget = HIDE; later(() => { hideTarget = 0; setMood('happy', 1200); say('Achou! 😄', 1300); SFX.happy(); }, rnd(1500, 3000)); }
    else flash('bounce', 450);
    scheduleIdle();
  }

  function fallAsleep() { asleep = true; renderMood(); SFX.sleep(); startZzz(); hideTarget = 10; }
  function wakeUp(startled) {
    if (!asleep) return;
    asleep = false; hideTarget = 0; lastInteract = Date.now();
    setMood('surprised', 1200); flash('bounce', 450);
    if (startled) say(SAY.wake, 2000);
    scheduleIdle();
  }

  // ------------------------------------------------------------ cliques
  function onClick() {
    lastInteract = Date.now();
    if (asleep) return wakeUp(true);
    battery = Math.max(0, battery - 0.5);
    const now = Date.now();
    clicks = clicks.filter((t) => now - t < 2500); clicks.push(now);
    if (now < furiousUntil) { say(SAY.hiding, 1400, true); SFX.angry(); flash('shake', 400); return; }
    const n = clicks.length;
    if (n >= 8) {
      furiousUntil = now + 7000; clicks = [];
      setMood('furious', 7000); say(SAY.furious, 2600, true); SFX.angry(); particle('💢', 3); flash('shake', 900);
      if (inNest()) { later(() => (hideTarget = HIDE), 900); later(() => { hideTarget = 0; say('...tá bom, desculpa. 😒', 2200); setMood('sad', 2000); }, 7000); }
      else later(flyHome, 2500);
    } else if (n >= 4) {
      setMood('angry', 2600); say(SAY.angry, 1800, true); SFX.angry(); flash('shake', 500); particle('💢');
    } else {
      setMood('happy', 1300); say(SAY.tickle, 1300); SFX.giggle(); flash('giggle', 750);
      if (n === 1) particle('💙');
    }
  }

  // ------------------------------------------------- arrastar o boneco
  const drag = { on: false, moved: false, x: 0, y: 0, ox: 0, oy: 0, sx: 0, sy: 0, shakes: [], lastSign: 0 };
  pet.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (voiceActive) { Pet.onPetClick && Pet.onPetClick(); return; } // no modo voz: clique cancela
    pet.setPointerCapture(e.pointerId);
    Object.assign(drag, { on: true, moved: false, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, ox: e.clientX - px, oy: e.clientY - py, shakes: [], lastSign: 0 });
    bridge.setIgnore(false);
  });
  pet.addEventListener('pointermove', (e) => {
    if (!drag.on) return;
    drag.x = e.clientX; drag.y = e.clientY;
    if (!drag.moved && Math.hypot(drag.x - drag.sx, drag.y - drag.sy) > 5) {
      if (Date.now() < furiousUntil && inNest() && hide > PH / 2) return; // escondido e emburrado: não sai
      drag.moved = true; startHold();
    }
  });
  pet.addEventListener('pointerup', (e) => {
    if (!drag.on) return;
    drag.on = false; try { pet.releasePointerCapture(e.pointerId); } catch {}
    if (!drag.moved) return onClick();
    release();
  });
  pet.addEventListener('dblclick', () => { lastInteract = Date.now(); clicks = []; say('Chamando o Jarvis! 🚀', 1500); SFX.woo(); bridge.openJarvis(); });
  pet.addEventListener('contextmenu', (e) => { e.preventDefault(); bridge.menu({ sound: opts.sound, wander: opts.wander, asleep, voices: Voice.VoiceStore.all().map((x) => ({ id: x.id, name: x.name })), voiceSel: Voice.VoiceStore.selectedId() }); });
  bar.addEventListener('contextmenu', (e) => { e.preventDefault(); bridge.menu({ sound: opts.sound, wander: opts.wander, asleep, voices: Voice.VoiceStore.all().map((x) => ({ id: x.id, name: x.name })), voiceSel: Voice.VoiceStore.selectedId() }); });

  function startHold() {
    clearTimers(); lookAt = null; asleep = false;
    hideTarget = 0; hide = 0;
    state = 'held'; pet.classList.add('held'); pet.classList.remove('breathe', 'walking', 'dance', 'flying');
    onArrive = null; dizzy = false;
    setMood('surprised', 1500); say(SAY.grab, 1700); SFX.woo();
    lastInteract = Date.now();
  }
  function release() {
    pet.classList.remove('held');
    state = 'air'; airTime = 0;
    vx = Math.max(-2400, Math.min(2400, vx)); vy = Math.max(-2400, Math.min(2400, vy));
    lastInteract = Date.now();
    // solto perto da barra: volta voando direto
    if (Math.abs(px - nestX()) < 70 && py < BAR_TOP + BAR_H + 70) flyHome();
  }

  // ---------------------------------------- clique-através (fora do boneco)
  let ignoring = true;
  const hitTest = (x, y) => { const el = document.elementFromPoint(x, y); return !!(el && el.closest('.hit')); };
  addEventListener('mousemove', (e) => {
    cursor = { x: e.clientX, y: e.clientY };
    if (drag.on) return;
    const over = hitTest(e.clientX, e.clientY);
    if (over === ignoring) { ignoring = !over; bridge.setIgnore(ignoring); }
  });
  bridge.onCursor((c) => {
    if (drag.on) return;
    cursor = c;
    const d = Math.hypot(c.x - px, c.y - (py - PH / 2 + hide));
    if (d < 120) {
      lastNear = Date.now();
      if (asleep && d < 60) wakeUp(true);
      else if (inNest() && !asleep && !barOpen && Date.now() - lastGreet > 45000 && Date.now() - lastInteract > 8000 && jarvisMood === 'idle' && Date.now() > furiousUntil) {
        lastGreet = Date.now(); flash('wave', 1700); setMood('happy', 1500); say(SAY.greet, 2400);
      }
    }
  });

  // -------------------------------------------------- barra de pesquisa
  function openBar() {
    if (barOpen) return;
    barOpen = true; bar.classList.add('focus'); bridge.focus(true);
    if (asleep) wakeUp(false);
    setTimeout(() => ask.focus(), 30);
  }
  function closeBar(force) {
    if (!force && (ask.value.trim() || !panel.classList.contains('hidden') || streaming)) return;
    barOpen = false; bar.classList.remove('focus'); ask.blur(); bridge.focus(false);
  }
  ask.addEventListener('pointerdown', openBar);
  bar.addEventListener('pointerdown', (e) => { if (e.target === bar || e.target.id === 'nest') openBar(); });
  ask.addEventListener('focus', openBar);
  addEventListener('blur', () => closeBar(false));
  ask.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && ask.value.trim()) askJarvis(ask.value.trim());
    if (e.key === 'Escape') { if (streaming) stopAsk(); else { hidePanel(); ask.value = ''; closeBar(true); } }
  });
  $('barMic').addEventListener('click', () => { bridge.talk(); });
  $('pClose').addEventListener('click', () => { stopAsk(); hidePanel(); ask.value = ''; closeBar(true); });
  $('pCopy').addEventListener('click', () => { navigator.clipboard.writeText(answer.textContent); say('Copiado! 📋', 1200); });
  $('pOpen').addEventListener('click', () => { bridge.askMain(lastQuestion); hidePanel(); ask.value = ''; closeBar(true); });
  function hidePanel() { panel.classList.add('hidden'); }

  let streaming = false, abortCtl = null, lastQuestion = '', modelId = '';
  async function getModel() {
    if (modelId) return modelId;
    const j = await (await fetch(`${API}/v1/models`)).json();
    modelId = ((j.data || []).find((m) => m.owned_by !== 'nim') || {}).id || '';
    return modelId;
  }
  function stopAsk() { if (abortCtl) abortCtl.abort(); }
  async function askJarvis(q) {
    if (streaming) return;
    lastQuestion = q; streaming = true; lastInteract = Date.now();
    panel.classList.remove('hidden'); answer.innerHTML = '<span class="typing">Pensando…</span>'; $('panelInfo').textContent = '';
    localMood = 'thinking'; say(SAY.thinking, 0, false, true);
    abortCtl = new AbortController();
    const t0 = performance.now(); let text = '';
    try {
      const model = await getModel();
      if (!model) throw new Error('Nenhum modelo disponível. O servidor do Jarvis está ligado?');
      const r = await fetch(`${API}/v1/chat/completions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: abortCtl.signal,
        body: JSON.stringify({ model, stream: true, max_tokens: 600, temperature: 0.6, messages: [
          { role: 'system', content: 'Você é o Jarvis. Responda em português do Brasil, de forma curta e direta (no máximo alguns parágrafos curtos), sem formatação Markdown pesada.' },
          { role: 'user', content: q }] }),
      });
      if (!r.ok) throw new Error(`Servidor respondeu ${r.status}`);
      const reader = r.body.getReader(), dec = new TextDecoder(); let buf = '';
      while (true) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          for (const line of block.split('\n')) {
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim(); if (data === '[DONE]') continue;
            try { const d = JSON.parse(data).choices?.[0]?.delta?.content; if (d) text += d; } catch {}
          }
        }
        const clean = text.replace(/^\s*<think>[\s\S]*?(<\/think>|$)/, '').replace(/\*\*/g, '').trim();
        if (clean) { answer.textContent = clean; if (localMood !== 'speaking') { localMood = 'speaking'; unsay(); } }
      }
      if (!answer.textContent.trim() || answer.querySelector('.typing')) answer.textContent = '(sem resposta)';
      $('panelInfo').textContent = `${((performance.now() - t0) / 1000).toFixed(1)}s`;
      setMood('happy', 1500);
    } catch (e) {
      answer.textContent = e.name === 'AbortError' ? '(interrompido)' : '⚠ ' + e.message;
      setMood('sad', 1800);
    } finally {
      streaming = false; abortCtl = null; localMood = null; if (bubbleSticky) unsay(); renderMood();
    }
  }

  // ------------------------------------------------------- Jarvis
  bridge.onJarvisMood((m) => {
    jarvisMood = m || 'idle';
    if (voiceActive) return renderMood();
    if (jarvisMood !== 'idle') { if (asleep) wakeUp(false); lastInteract = Date.now(); }
    if (!localMood) {
      if (jarvisMood === 'thinking') say(SAY.thinking, 0, false, true);
      else if (jarvisMood === 'listening') say(SAY.listening, 0, false, true);
      else if (bubbleSticky) unsay();
    }
    renderMood();
  });

  // ------------------------------------------------------ menu
  bridge.onCommand((cmd) => {
    lastInteract = Date.now();
    if (cmd === 'focusBar') openBar();
    if (cmd === 'sound') { opts.sound = !opts.sound; save(); say(opts.sound ? 'Som ligado 🔊' : 'Som desligado 🔇', 1400); }
    if (cmd === 'wander') { opts.wander = !opts.wander; save(); say(opts.wander ? 'Vou passear às vezes!' : 'Ok, fico quietinho.', 1800); }
    if (cmd === 'walk') { if (inNest()) wander(); }
    if (cmd === 'sleep') { if (inNest()) { napUntil = Infinity; fallAsleep(); } }
    if (cmd === 'wake') wakeUp(true);
    if (cmd === 'dance') { setMood('happy', 3000); pet.classList.add('dance'); particle('🎵', 4); SFX.happy(); later(() => pet.classList.remove('dance'), 3000); }
    if (cmd === 'home') { if (!inNest()) { state = 'air'; flyHome(); } }
  });

  // ------------------------------------------- API para o modo voz (voicemode.js)
  let voiceActive = false;
  const Pet = window.Pet = {
    onPetClick: null,
    get active() { return voiceActive; },
    center: () => ({ x: px, y: py - (PH * petScale) / 2, scale: petScale }),
    // voa até o centro e se transforma no robô sério
    goCenter(done) {
      voiceActive = true;
      clearTimers(); unsay(); hidePanel(); closeBar(true); lookAt = null;
      asleep = false; hideTarget = 0; dizzy = false;
      pet.classList.remove('held', 'dance', 'walking', 'breathe');
      if (state === 'held') state = 'air';
      if (state === 'center') return done && done();
      SFX.jet();
      flyTo(centerPos, () => {
        state = 'center'; pet.classList.remove('flying');
        pet.classList.add('serious', 'transforming'); scaleTarget = CENTER_SCALE;
        beep([[180, .12], [360, .12], [720, .18], [1440, .25]], 'sawtooth', .03);
        setTimeout(() => pet.classList.remove('transforming'), 750);
        done && done();
      });
      // durante o voo para o centro, já vai crescendo
      setTimeout(() => { if (voiceActive && state === 'fly') scaleTarget = 1.8; }, 200);
    },
    setPhase(phase) {
      pet.classList.remove('phase-listening', 'phase-thinking', 'phase-speaking');
      if (phase) pet.classList.add('phase-' + phase);
    },
    setEq(levels) {
      for (let i = 0; i < 5; i++) {
        const b = pet.querySelector('.eq .b' + i);
        if (b) b.style.transform = `scaleY(${Math.max(0.15, Math.min(1, levels[i] || 0))})`;
      }
    },
    // volta a ser fofinho e voa de volta para a base
    leaveCenter() {
      if (!voiceActive) return;
      pet.classList.add('transforming'); setTimeout(() => pet.classList.remove('transforming'), 750);
      setTimeout(() => {
        pet.classList.remove('serious'); Pet.setPhase(null); scaleTarget = 1;
        voiceActive = false;
        setMood('happy', 1500);
        state = 'air'; airTime = 0; flyHome();
      }, 380);
    },
  };

  addEventListener('resize', () => { W = innerWidth; H = innerHeight; if (py > H) py = H; });
  window.__pet = () => ({ state, px: Math.round(px), py: Math.round(py), barX: barX(), nestX: nestX(), nestY: nestY(), W, H, hide: Math.round(hide), mood: lastMood, barOpen, battery: Math.round(battery), asleep });
  window.__setBattery = (v) => { battery = v; };

  // ------------------------------------------------------- início
  hide = HIDE; hideTarget = HIDE;
  pet.classList.add('breathe');
  place();
  requestAnimationFrame(frame);
  setTimeout(() => { hideTarget = 0; SFX.pop(); }, 700);
  setTimeout(() => { flash('wave', 1700); setMood('happy', 1800); say(SAY.hello, 2400); }, 1300);
  scheduleIdle();
})();
