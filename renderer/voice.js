// Voz: gravação com detecção de silêncio (VAD) -> WAV 16 kHz, e fala (TTS) em fila.
(function () {
  // ------------------------------------------------------------ gravação
  class Recorder {
    constructor() { this.active = false; }

    async start({ deviceId, silenceSec = 1.2, maxSec = 30, onLevel, onSpeech }) {
      if (this.active) return null;
      this.active = true;
      this.cancelled = false;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      const chunks = [];
      const rate = ctx.sampleRate;
      let noise = 0.008, calib = 0, heard = false, silentFor = 0, total = 0;

      return new Promise((resolve) => {
        const finish = () => {
          if (!this.active) return;
          this.active = false;
          proc.disconnect(); src.disconnect();
          stream.getTracks().forEach((t) => t.stop());
          ctx.close();
          onLevel && onLevel(0);
          if (this.cancelled || !heard) return resolve(null);
          resolve(encodeWav(downsample(concat(chunks), rate, 16000), 16000));
        };
        this._finish = finish;
        proc.onaudioprocess = (e) => {
          const data = e.inputBuffer.getChannelData(0);
          chunks.push(new Float32Array(data));
          const dt = data.length / rate;
          total += dt;
          let sum = 0; for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
          const rms = Math.sqrt(sum / data.length);
          if (calib < 0.35) { noise = Math.max(0.004, (noise + rms) / 2); calib += dt; }
          const thr = Math.max(noise * 2.6, 0.015);
          onLevel && onLevel(Math.min(1, rms / 0.12));
          if (rms > thr) { if (!heard) { heard = true; onSpeech && onSpeech(); } silentFor = 0; }
          else { silentFor += dt; noise = noise * 0.98 + rms * 0.02; }
          if ((heard && silentFor >= silenceSec) || total >= maxSec || (!heard && total >= 9)) finish();
        };
        src.connect(proc); proc.connect(ctx.destination);
      });
    }
    stop() { this._finish && this._finish(); }
    cancel() { this.cancelled = true; this.stop(); }
  }

  function concat(arrs) {
    const out = new Float32Array(arrs.reduce((n, a) => n + a.length, 0));
    let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; }
    return out;
  }
  function downsample(buf, from, to) {
    if (from === to) return buf;
    const ratio = from / to, out = new Float32Array(Math.floor(buf.length / ratio));
    for (let i = 0; i < out.length; i++) {
      const s = Math.floor(i * ratio), e = Math.min(buf.length, Math.floor((i + 1) * ratio));
      let sum = 0; for (let j = s; j < e; j++) sum += buf[j];
      out[i] = sum / Math.max(1, e - s);
    }
    return out;
  }
  function encodeWav(samples, rate) {
    const buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) { const s = Math.max(-1, Math.min(1, samples[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    return new Blob([buf], { type: 'audio/wav' });
  }

  // ---------------------------------------------------------------- fala
  // ------------------------------------------------------------ perfis de voz
  // Uma "voz" do Jarvis = uma voz base do Windows + efeitos.
  //   speed: velocidade · pitch: tom da voz base (0.5 grave … 1.5 agudo) · deepen: engrossar (toca mais devagar)
  //   bass/treble: graves/agudos (dB) · robot: efeito robô (0…1) · robotHz · echo: eco metálico · drive: distorção
  const BUILTIN_VOICES = [
    { id: 'robot', name: '🤖 Robô (Jarvis)', builtin: true, base: 'Microsoft Daniel', speed: 1.1, pitch: 0.8, deepen: 0.9, bass: 6, treble: -2, robot: 0.55, robotHz: 46, echo: 0.5, drive: 1.6, volume: 1.2 },
    { id: 'deep', name: '🎙 Voz grossa', builtin: true, base: 'Microsoft Daniel', speed: 1.05, pitch: 0.55, deepen: 0.88, bass: 9, treble: -4, robot: 0, robotHz: 46, echo: 0.15, drive: 0, volume: 1.3 },
    { id: 'daniel', name: 'Natural — Daniel', builtin: true, base: 'Microsoft Daniel', speed: 1.05, pitch: 1, deepen: 1, bass: 0, treble: 0, robot: 0, robotHz: 46, echo: 0, drive: 0, volume: 1 },
    { id: 'maria', name: 'Natural — Maria', builtin: true, base: 'Microsoft Maria', speed: 1.05, pitch: 1, deepen: 1, bass: 0, treble: 0, robot: 0, robotHz: 46, echo: 0, drive: 0, volume: 1 },
  ];
  const DEFAULT_PROFILE = { base: 'Microsoft Daniel', speed: 1, pitch: 1, deepen: 1, bass: 0, treble: 0, robot: 0, robotHz: 46, echo: 0, drive: 0, volume: 1 };
  const VoiceStore = {
    custom() { try { return JSON.parse(localStorage.getItem('jarvis.voices') || '[]'); } catch { return []; } },
    all() { return [...BUILTIN_VOICES, ...this.custom()]; },
    get(id) { return this.all().find((v) => v.id === id) || BUILTIN_VOICES[0]; },
    selectedId() { return localStorage.getItem('jarvis.voiceSel') || 'robot'; },
    selected() { return this.get(this.selectedId()); },
    select(id) { localStorage.setItem('jarvis.voiceSel', id); },
    save(p) {
      const list = this.custom();
      const v = { ...DEFAULT_PROFILE, ...p, builtin: false };
      if (!v.id || BUILTIN_VOICES.some((b) => b.id === v.id)) v.id = 'v' + Date.now().toString(36);
      const i = list.findIndex((x) => x.id === v.id);
      if (i >= 0) list[i] = v; else list.push(v);
      localStorage.setItem('jarvis.voices', JSON.stringify(list));
      return v;
    },
    remove(id) {
      localStorage.setItem('jarvis.voices', JSON.stringify(this.custom().filter((v) => v.id !== id)));
      if (this.selectedId() === id) this.select('robot');
    },
  };
  const LEGACY = { robot: 'robot', deep: 'deep' };
  function profileFor(opts) {
    if (opts.profile) return { ...DEFAULT_PROFILE, ...opts.profile };
    if (LEGACY[opts.engine]) return VoiceStore.get(LEGACY[opts.engine]);
    return null;
  }

  class Speaker {
    constructor() { this.queue = []; this.busy = false; this.gen = 0; this.onLevel = null; this.onIdle = null; this.audio = null; }

    systemVoices() { return speechSynthesis.getVoices(); }

    enqueue(text, opts) {
      text = (text || '').trim();
      if (!text) return;
      const item = { text, opts, gen: this.gen };
      // vozes do Jarvis (com efeito): já começa a sintetizar enquanto a frase anterior toca
      const p = profileFor(opts);
      if (p && opts.synth) {
        item.profile = p;
        item.wav = opts.synth({ text, voice: p.base, rate: (p.speed * (opts.rate || 1)) / (p.deepen || 1), pitch: p.pitch });
        item.wav.catch(() => {});
      }
      this.queue.push(item);
      this._pump();
    }

    stop() {
      this.gen++;
      this.queue = [];
      speechSynthesis.cancel();
      if (this.audio) { this.audio.pause(); this.audio = null; }
      if (this.src) { try { this.src.stop(); } catch {} this.src = null; }
      this.busy = false;
      this.onLevel && this.onLevel(0);
    }

    get speaking() { return this.busy || this.queue.length > 0; }

    async _pump() {
      if (this.busy) return;
      const item = this.queue.shift();
      if (!item) { this.onLevel && this.onLevel(0); this.onIdle && this.onIdle(); return; }
      if (item.gen !== this.gen) return this._pump();
      this.busy = true;
      try {
        if (item.opts.engine === 'server') await this._server(item.text, item.opts);
        else if (item.wav) await this._fx(item, item.profile);
        else await this._system(item.text, item.opts);
      } catch (e) {
        console.warn('TTS falhou', e);
        if (item.gen === this.gen && item.opts.engine !== 'system') { try { await this._system(item.text, item.opts); } catch {} }
      }
      this.busy = false;
      this._pump();
    }

    _system(text, { voiceName, rate = 1 }) {
      return new Promise((resolve) => {
        const u = new SpeechSynthesisUtterance(text);
        const v = speechSynthesis.getVoices().find((x) => x.name === voiceName)
          || speechSynthesis.getVoices().find((x) => /^pt(-|_)BR/i.test(x.lang));
        if (v) { u.voice = v; u.lang = v.lang; }
        u.rate = rate;
        let t = setInterval(() => this.onLevel && this.onLevel(0.25 + Math.random() * 0.5), 110);
        u.onend = u.onerror = () => { clearInterval(t); this.onLevel && this.onLevel(0); resolve(); };
        speechSynthesis.speak(u);
      });
    }

    // Toca o WAV do Windows com efeitos: tom grave, modulação em anel (robô), eco metálico.
    async _fx(item, prof) {
      const p = { playback: prof.deepen || 1, bass: +prof.bass || 0, treble: +prof.treble || 0, ring: +prof.robot || 0, ringHz: +prof.robotHz || 46,
        comb: Math.min(0.85, +prof.echo || 0), combTime: (+prof.robot || 0) > 0.2 ? 0.0085 : 0.019, drive: +prof.drive || 0, volume: +prof.volume || 1 };
      const bytes = await item.wav;
      if (item.gen !== this.gen) return;
      const ctx = this.ctx || (this.ctx = new AudioContext());
      if (ctx.state === 'suspended') await ctx.resume();
      const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      const buffer = await ctx.decodeAudioData(ab);
      if (item.gen !== this.gen) return;

      const src = ctx.createBufferSource(); src.buffer = buffer; src.playbackRate.value = p.playback;
      const bass = ctx.createBiquadFilter(); bass.type = 'lowshelf'; bass.frequency.value = 220; bass.gain.value = p.bass;
      const treble = ctx.createBiquadFilter(); treble.type = 'highshelf'; treble.frequency.value = 3800; treble.gain.value = p.treble;
      src.connect(bass).connect(treble);
      const mix = ctx.createGain();
      // seco
      const dry = ctx.createGain(); dry.gain.value = 1 - p.ring; treble.connect(dry).connect(mix);
      // modulação em anel (voz de robô)
      let osc = null;
      if (p.ring > 0) {
        const ringIn = ctx.createGain(); ringIn.gain.value = 0;
        osc = ctx.createOscillator(); osc.type = 'sine'; osc.frequency.value = p.ringHz; osc.connect(ringIn.gain); osc.start();
        const ringOut = ctx.createGain(); ringOut.gain.value = p.ring * 1.6;
        treble.connect(ringIn).connect(ringOut).connect(mix);
      }
      let out = mix;
      // distorção leve
      if (p.drive) {
        const ws = ctx.createWaveShaper(); const n = 1024, c = new Float32Array(n);
        for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * p.drive) / Math.tanh(p.drive); }
        ws.curve = c; out.connect(ws); out = ws;
      }
      // eco curto metálico (filtro pente)
      const final = ctx.createGain();
      out.connect(final);
      if (p.comb) {
        const d = ctx.createDelay(0.05); d.delayTime.value = p.combTime;
        const fb = ctx.createGain(); fb.gain.value = p.comb;
        const wet = ctx.createGain(); wet.gain.value = 0.55;
        out.connect(d); d.connect(fb).connect(d); d.connect(wet).connect(final);
      }
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4;
      const vol = ctx.createGain(); vol.gain.value = p.volume;
      const an = ctx.createAnalyser(); an.fftSize = 256;
      final.connect(comp).connect(vol).connect(an).connect(ctx.destination);
      this.analyser = an; this.src = src;

      const data = new Uint8Array(an.fftSize);
      const t = setInterval(() => {
        an.getByteTimeDomainData(data); let s = 0; for (const v of data) { const x = (v - 128) / 128; s += x * x; }
        this.onLevel && this.onLevel(Math.min(1, Math.sqrt(s / data.length) * 4));
      }, 50);
      await new Promise((resolve) => { src.onended = resolve; src.start(); });
      clearInterval(t); if (osc) osc.stop();
      this.src = null; this.onLevel && this.onLevel(0);
    }

    async _server(text, { apiUrl, rate = 1, serverVoice }) {
      const r = await fetch(`${apiUrl}/v1/speech/synthesize`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, speed: rate, voice_id: serverVoice || undefined }),
      });
      if (!r.ok) throw new Error(`TTS servidor: ${r.status}`);
      const url = URL.createObjectURL(await r.blob());
      await new Promise((resolve) => {
        const a = new Audio(url); this.audio = a;
        let t = setInterval(() => this.onLevel && this.onLevel(0.25 + Math.random() * 0.5), 110);
        a.onended = a.onerror = a.onpause = () => { clearInterval(t); URL.revokeObjectURL(url); resolve(); };
        a.play().catch(resolve);
      });
    }
  }

  window.Voice = { Recorder, Speaker, VoiceStore, BUILTIN_VOICES, DEFAULT_PROFILE };
})();
