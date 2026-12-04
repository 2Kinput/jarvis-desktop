// Modo voz do Jarvinho: ele vai para o centro da tela, vira um robô sério,
// ouve você com efeitos na tela, transcreve, responde e fala com voz de robô.
(function () {
  const $ = (id) => document.getElementById(id);
  const vfx = $('vfx'), cv = $('fxCanvas'), g = cv.getContext('2d');
  const vPhase = $('vPhase'), vHeard = $('vHeard'), vCaption = $('vCaption'), hudClock = $('hudClock');
  const bridge = window.mascot || { onCommand() {}, onJarvisMood() {}, synth: null };
  const Pet = window.Pet;
  const API = 'http://127.0.0.1:8000';
  const COLORS = { listening: [34, 211, 238], thinking: [245, 158, 11], speaking: [239, 68, 68] };
  const LABEL = { listening: 'OUVINDO', thinking: 'PROCESSANDO', speaking: 'RESPONDENDO' };
  const SYSTEM = 'Você é o J.A.R.V.I.S., um assistente de inteligência artificial sério, preciso e eficiente, com tom formal e levemente robótico. ' +
    'Responda sempre em português do Brasil, em no máximo três frases curtas, próprias para serem faladas em voz alta: sem Markdown, sem listas, sem emojis.';

  const recorder = new Voice.Recorder();
  const speaker = new Voice.Speaker();
  const history = [];
  let session = null;                 // { mode: 'own' | 'mirror', phase, t0, abort }
  let level = 0, shownLevel = 0;
  let modelId = '';
  const voiceProfile = () => Voice.VoiceStore.selected();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // marcas do HUD
  (function ticks() {
    const gt = document.querySelector('#hud .ticks');
    let s = '';
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2, r1 = i % 6 === 0 ? 244 : 249, r2 = 256;
      s += `<line x1="${Math.cos(a) * r1}" y1="${Math.sin(a) * r1}" x2="${Math.cos(a) * r2}" y2="${Math.sin(a) * r2}" />`;
    }
    gt.innerHTML = s;
  })();

  // ------------------------------------------------ microfone (para os efeitos)
  let mic = null;
  async function micOn() {
    if (mic) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const ctx = new AudioContext(), an = ctx.createAnalyser();
      an.fftSize = 512; an.smoothingTimeConstant = 0.7;
      ctx.createMediaStreamSource(stream).connect(an);
      mic = { stream, ctx, an, data: new Uint8Array(an.frequencyBinCount) };
    } catch (e) { console.warn('mic visual', e); }
  }
  function micOff() {
    if (!mic) return;
    mic.stream.getTracks().forEach((t) => t.stop()); mic.ctx.close(); mic = null;
  }

  // ------------------------------------------------------------- fases
  function setPhase(p) {
    if (!session) return;
    session.phase = p;
    vfx.classList.remove('thinking', 'speaking');
    if (p !== 'listening') vfx.classList.add(p);
    vPhase.textContent = LABEL[p];
    Pet.setPhase(p);
    vfx.classList.remove('flash'); void vfx.offsetWidth; vfx.classList.add('flash');
  }

  function show() {
    vHeard.textContent = ''; vCaption.textContent = '';
    vfx.classList.remove('off'); vfx.classList.add('flash');
    startLoop();
  }

  // ------------------------------------------------------- iniciar/parar
  async function start(mode = 'own') {
    if (session) {
      // apertou de novo: se estava ouvindo, encerra a fala; senão cancela
      if (session.mode === 'own' && session.phase === 'listening' && recorder.active) recorder.stop();
      else cancel();
      return;
    }
    session = { mode, phase: 'listening', t0: Date.now(), abort: null };
    const s = session;
    show(); setPhase('listening');
    Pet.goCenter(() => {});
    micOn();
    if (mode === 'own') listen(s);
  }

  function end(delay = 0) {
    const s = session;
    setTimeout(() => {
      if (session !== s) return;
      session = null;
      micOff();
      if (recorder.active) recorder.cancel();
      vfx.classList.add('off');
      Pet.leaveCenter();
    }, delay);
  }

  function cancel() {
    if (!session) return;
    if (session.abort) session.abort.abort();
    if (recorder.active) recorder.cancel();
    speaker.stop();
    vCaption.textContent = '';
    end(0);
  }

  // ------------------------------------------------------- conversa por voz
  async function listen(s) {
    let wav = null;
    try {
      wav = await recorder.start({ silenceSec: 1.1, maxSec: 25, onLevel: (v) => { level = v; } });
    } catch (e) {
      vHeard.textContent = 'Microfone indisponível: ' + e.message; return end(2500);
    }
    if (session !== s) return;
    micOff();
    if (!wav) { vHeard.textContent = 'Não ouvi nada.'; return end(1600); }

    setPhase('thinking');
    let text = '';
    try {
      const fd = new FormData(); fd.append('file', wav, 'fala.wav'); fd.append('language', 'pt'); fd.append('hotwords', 'Jarvis');
      const r = await fetch(`${API}/v1/speech/transcribe`, { method: 'POST', body: fd });
      if (!r.ok) throw new Error('transcrição ' + r.status);
      text = ((await r.json()).text || '').trim();
    } catch (e) { vHeard.textContent = 'Falha ao transcrever. O servidor está ligado?'; return end(2500); }
    if (session !== s) return;
    if (!text) { vHeard.textContent = 'Não entendi. Pode repetir?'; return end(1800); }
    vHeard.textContent = '“' + text + '”';
    await answer(s, text);
  }

  async function getModel() {
    if (modelId) return modelId;
    const j = await (await fetch(`${API}/v1/models`)).json();
    modelId = ((j.data || []).find((m) => m.owned_by !== 'nim') || {}).id || '';
    return modelId;
  }

  async function answer(s, question) {
    history.push({ role: 'user', content: question });
    s.abort = new AbortController();
    let full = '', spoken = 0;
    const opts = { profile: voiceProfile(), synth: bridge.synth, rate: 1 };
    const speakNew = (final) => {
      const clean = full.replace(/^\s*<think>[\s\S]*?(<\/think>|$)/, '');
      if (/^\s*<think>/.test(full) && !/<\/think>/.test(full)) return;
      const rest = clean.slice(spoken);
      const m = final ? rest.length : ((rest.match(/^[\s\S]*?[.!?…:;](\s|$)/) || [''])[0].length);
      if (m > 0) {
        const chunk = rest.slice(0, m).replace(/[*_#`>|]/g, '').replace(/\s+/g, ' ').trim();
        spoken += m;
        if (chunk.length > 1) speaker.enqueue(chunk, opts);
      }
      vCaption.textContent = clean.replace(/[*_#`]/g, '').trim();
    };
    try {
      const model = await getModel();
      if (!model) throw new Error('sem modelo');
      const r = await fetch(`${API}/v1/chat/completions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: s.abort.signal,
        body: JSON.stringify({ model, stream: true, max_tokens: 300, temperature: 0.5,
          messages: [{ role: 'system', content: SYSTEM + ` Data e hora atuais: ${new Date().toLocaleString('pt-BR')}.` }, ...history.slice(-8)] }),
      });
      if (!r.ok) throw new Error('chat ' + r.status);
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
            try { const d = JSON.parse(data).choices?.[0]?.delta?.content; if (d) full += d; } catch {}
          }
        }
        speakNew(false);
      }
      speakNew(true);
      history.push({ role: 'assistant', content: full.replace(/^\s*<think>[\s\S]*?<\/think>/, '').trim() });
    } catch (e) {
      if (e.name === 'AbortError' || session !== s) return;
      const msg = 'Desculpe. Não consegui processar sua solicitação.';
      vCaption.textContent = msg; speaker.enqueue(msg, opts);
    }
    // espera terminar de falar
    while (session === s && speaker.speaking) await sleep(150);
    if (session === s) end(1300);
  }

  // ------------------------------------------- espelha a janela principal
  bridge.onJarvisMood((m) => {
    if (m === 'listening') { if (!session) start('mirror'); else if (session.mode === 'mirror') setPhase('listening'); }
    else if (session && session.mode === 'mirror') {
      if (m === 'thinking') { micOff(); setPhase('thinking'); }
      else if (m === 'speaking') setPhase('speaking');
      else if (m === 'idle') end(900);
    }
  });

  bridge.onCommand((cmd) => {
    if (cmd === 'voice') start('own');
    if (typeof cmd === 'string' && cmd.startsWith('voice:')) {
      Voice.VoiceStore.select(cmd.slice(6)); bridge.voicesChanged && bridge.voicesChanged();
      speaker.stop(); speaker.enqueue('Voz selecionada: ' + voiceProfile().name.replace(/^[^\wÀ-ú]+/, '') + '.', { profile: voiceProfile(), synth: bridge.synth });
    }
  });
  Pet.onPetClick = () => {
    if (!session) return;
    if (session.mode === 'own' && session.phase === 'listening' && recorder.active) recorder.stop();
    else cancel();
  };
  $('vCancel').addEventListener('click', cancel);

  // ------------------------------------------------------- efeitos animados
  let running = false, particles = [], lastT = 0;
  function startLoop() { if (!running) { running = true; lastT = performance.now(); requestAnimationFrame(loop); } }
  function resize() { cv.width = innerWidth; cv.height = innerHeight; }
  addEventListener('resize', resize); resize();

  function spectrum() {
    const N = 64, out = new Array(N).fill(0);
    const ph = session ? session.phase : 'listening';
    const t = performance.now() / 1000;
    let src = null;
    if (ph === 'listening' && mic) { mic.an.getByteFrequencyData(mic.data); src = mic.data; }
    else if (ph === 'speaking' && speaker.analyser && speaker.src) {
      const a = speaker.analyser, d = new Uint8Array(a.frequencyBinCount); a.getByteFrequencyData(d); src = d;
    }
    if (src) {
      const usable = Math.floor(src.length * 0.6);
      for (let i = 0; i < N; i++) out[i] = src[Math.floor((i / N) * usable)] / 255;
    } else {
      for (let i = 0; i < N; i++) out[i] = ph === 'thinking'
        ? 0.25 + 0.25 * Math.sin(t * 6 + i * 0.5) * Math.sin(t * 2.3 + i * 0.2)
        : 0.08 + 0.06 * Math.sin(t * 3 + i);
    }
    return out;
  }

  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
    const W = cv.width, H = cv.height, cx = W / 2, cy = H / 2;
    g.clearRect(0, 0, W, H);
    if (vfx.classList.contains('off') && !session) {
      if (getComputedStyle(vfx).opacity < 0.02) { running = false; particles = []; return; }
    }
    // começou a sair som: fase "respondendo"
    if (session && session.mode === 'own' && session.phase === 'thinking' && speaker.src) setPhase('speaking');
    const ph = session ? session.phase : 'listening';
    const [r, gg, b] = COLORS[ph];
    const col = (a) => `rgba(${r},${gg},${b},${a})`;
    const spec = spectrum();
    const avg = spec.reduce((s, v) => s + v, 0) / spec.length;
    const lv = ph === 'listening' ? Math.max(level, avg * 1.4) : ph === 'speaking' ? Math.max(avg * 1.6, speaker.analyser ? 0 : 0.3 + 0.2 * Math.sin(now / 90)) : avg;
    shownLevel += (Math.min(1, lv) - shownLevel) * Math.min(1, dt * 12);
    vfx.style.setProperty('--lv', shownLevel.toFixed(3));

    // equalizador no rosto do robô
    Pet.setEq([spec[2], spec[6], spec[10], spec[15], spec[22]].map((v) => (ph === 'thinking' ? v : v * 1.5 + shownLevel * 0.3)));

    // grade sutil
    g.strokeStyle = col(0.05); g.lineWidth = 1; g.beginPath();
    for (let x = (now / 40) % 60; x < W; x += 60) { g.moveTo(x, 0); g.lineTo(x, H); }
    for (let y = (now / 60) % 60; y < H; y += 60) { g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();

    // linha de varredura
    const sy = ((now / 2600) % 1) * H;
    const grad = g.createLinearGradient(0, sy - 60, 0, sy + 2);
    grad.addColorStop(0, col(0)); grad.addColorStop(1, col(0.22));
    g.fillStyle = grad; g.fillRect(0, sy - 60, W, 62);
    g.fillStyle = col(0.5); g.fillRect(0, sy, W, 1.5);

    // brilho central
    const R0 = 150;
    const glow = g.createRadialGradient(cx, cy, 20, cx, cy, R0 + 120);
    glow.addColorStop(0, col(0.16 + shownLevel * 0.25)); glow.addColorStop(1, col(0));
    g.fillStyle = glow; g.beginPath(); g.arc(cx, cy, R0 + 120, 0, Math.PI * 2); g.fill();

    // espectro circular
    g.lineCap = 'round';
    const N = spec.length * 2;
    for (let i = 0; i < N; i++) {
      const v = spec[i < spec.length ? i : N - 1 - i];
      const a = (i / N) * Math.PI * 2 - Math.PI / 2 + now / 4000;
      const len = 4 + v * 95;
      g.strokeStyle = col(0.35 + v * 0.65); g.lineWidth = 3;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * R0, cy + Math.sin(a) * R0);
      g.lineTo(cx + Math.cos(a) * (R0 + len), cy + Math.sin(a) * (R0 + len));
      g.stroke();
    }
    g.strokeStyle = col(0.6); g.lineWidth = 2;
    g.beginPath(); g.arc(cx, cy, R0 - 6, 0, Math.PI * 2); g.stroke();

    // partículas
    const spawn = ph === 'listening' ? 2 + shownLevel * 6 : ph === 'speaking' ? 1 + shownLevel * 5 : 1.5;
    for (let k = 0; k < spawn && particles.length < 160; k++) {
      if (ph === 'listening') { // vêm das bordas e são "absorvidas"
        const a = Math.random() * Math.PI * 2, d = Math.max(W, H) * 0.6;
        particles.push({ x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, mode: 'in', life: 1, s: 1 + Math.random() * 2 });
      } else if (ph === 'speaking') { // saem do robô
        const a = Math.random() * Math.PI * 2;
        particles.push({ x: cx + Math.cos(a) * R0, y: cy + Math.sin(a) * R0, vx: Math.cos(a) * (120 + Math.random() * 260), vy: Math.sin(a) * (120 + Math.random() * 260), mode: 'out', life: 1, s: 1 + Math.random() * 2.5 });
      } else { // orbitam processando
        particles.push({ a: Math.random() * Math.PI * 2, rr: R0 + 40 + Math.random() * 120, w: (Math.random() < 0.5 ? -1 : 1) * (1 + Math.random() * 2), mode: 'orbit', life: 1, s: 1 + Math.random() * 2 });
      }
    }
    for (const p of particles) {
      if (p.mode === 'in') {
        const dx = cx - p.x, dy = cy - p.y, d = Math.hypot(dx, dy) || 1, sp = 180 + (1 - d / 900) * 500;
        p.x += (dx / d) * sp * dt; p.y += (dy / d) * sp * dt;
        if (d < R0 * 0.8) p.life -= dt * 4;
      } else if (p.mode === 'out') { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt * 0.7; }
      else { p.a += p.w * dt; p.rr -= dt * 25; p.x = cx + Math.cos(p.a) * p.rr; p.y = cy + Math.sin(p.a) * p.rr; p.life -= dt * 0.5; }
      g.fillStyle = col(Math.max(0, p.life) * 0.9);
      g.beginPath(); g.arc(p.x, p.y, p.s, 0, Math.PI * 2); g.fill();
    }
    particles = particles.filter((p) => p.life > 0 && p.x > -50 && p.x < W + 50 && p.y > -50 && p.y < H + 50);

    // relógio do HUD
    if (session) {
      const s = Math.floor((Date.now() - session.t0) / 1000);
      hudClock.textContent = `T+${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    }
    requestAnimationFrame(loop);
  }

  window.__voice = { start, cancel, get session() { return session; }, speaker };
})();
