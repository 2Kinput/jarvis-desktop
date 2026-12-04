// Jarvis Desktop — lógica da interface
(async function () {
  const $ = (id) => document.getElementById(id);
  // Fora do Electron (pré-visualização no navegador): ponte simulada
  if (!window.jarvis) {
    const noop = () => {};
    window.jarvis = { info: async () => ({ apiUrl: 'http://127.0.0.1:8000', openjarvisDir: '(navegador)', state: 'iniciando' }),
      restartBackend: async () => true, readLog: async () => '(pré-visualização)', openLog: noop,
      onBackendState: noop, onVoiceToggle: noop, minimize: noop, maximize: noop, close: noop, pin: noop };
  }
  const info = await window.jarvis.info();
  const API = info.apiUrl;

  // ------------------------------------------------------------ estado
  const DEFAULT_SYSTEM = 'Você é o Jarvis, um assistente pessoal inteligente, educado e objetivo. Responda sempre em português do Brasil, de forma clara e concisa, a menos que o usuário peça mais detalhes.';
  const cfg = Object.assign({
    name: '', model: '', temperature: 0.7, maxTokens: 1024, system: DEFAULT_SYSTEM, showThink: false,
    ttsEngine: 'robot', voiceName: '', rate: 1.05, lang: 'pt', silence: 1.2, micId: '',
    speak: false, handsFree: false,
  }, JSON.parse(localStorage.getItem('jarvis.cfg') || '{}'));
  const saveCfg = () => localStorage.setItem('jarvis.cfg', JSON.stringify(cfg));
  if (!cfg.voiceV2) { cfg.ttsEngine = 'robot'; cfg.voiceV2 = true; saveCfg(); } // nova voz padrão: robô

  let convs = JSON.parse(localStorage.getItem('jarvis.convs') || '[]');
  let currentId = localStorage.getItem('jarvis.current') || null;
  const saveConvs = () => { localStorage.setItem('jarvis.convs', JSON.stringify(convs)); localStorage.setItem('jarvis.current', currentId || ''); };
  const current = () => convs.find((c) => c.id === currentId);

  let online = false, abortCtl = null, generating = false;
  let sttAvailable = null;
  const recorder = new Voice.Recorder();
  const speaker = new Voice.Speaker();

  // ---------------------------------------------------------- utilidades
  function toast(msg, err = false, ms = 3200) {
    const t = $('toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : '');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), ms);
  }
  const setLevel = (v) => document.documentElement.style.setProperty('--level', v.toFixed(3));
  speaker.onLevel = setLevel;
  let lastMood = '';
  function sendMood(m) { if (m !== lastMood) { lastMood = m; window.jarvis.mood && window.jarvis.mood(m); } }
  function orbMode(mode) {
    sendMood(mode || 'idle');
    for (const id of ['orbWelcome', 'orbVoice']) {
      const el = $(id); el.classList.toggle('thinking', mode === 'thinking'); el.classList.toggle('speaking', mode === 'speaking');
    }
  }
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // ------------------------------------------------------- janela/título
  $('btnMin').onclick = () => window.jarvis.minimize();
  $('btnMax').onclick = () => window.jarvis.maximize();
  $('btnClose').onclick = () => window.jarvis.close();
  let pinned = false;
  $('btnPin').onclick = () => { pinned = !pinned; window.jarvis.pin(pinned); $('btnPin').classList.toggle('on', pinned); toast(pinned ? 'Janela fixada no topo' : 'Janela solta'); };

  // ----------------------------------------------------- status servidor
  const stateLabel = { parado: 'servidor parado', iniciando: 'iniciando servidor…', online: 'online', erro: 'erro no servidor' };
  function showState({ state, detail }) {
    online = state === 'online';
    $('statusPill').className = 'status-pill ' + state;
    $('statusText').textContent = stateLabel[state] || state;
    $('statusPill').title = detail || 'Clique para ver configurações do servidor';
    if (state === 'erro' && detail) toast(detail, true, 6000);
    if (online) { loadModels(); checkSpeech(); }
  }
  window.jarvis.onBackendState(showState);
  showState({ state: info.state });
  $('statusPill').onclick = () => openSettings(true);

  // poll de segurança (caso o servidor já estivesse rodando ou caia)
  setInterval(async () => {
    try { const r = await fetch(`${API}/health`); if (r.ok && !online) showState({ state: 'online' }); }
    catch { if (online) showState({ state: 'erro', detail: 'Conexão com o servidor perdida' }); }
  }, 5000);

  // ------------------------------------------------------------- modelos
  async function loadModels() {
    try {
      const r = await fetch(`${API}/v1/models`); const j = await r.json();
      // só modelos locais (os "nim" são de nuvem e exigem chave de API)
      const ids = (j.data || []).filter((m) => m.owned_by !== 'nim').map((m) => m.id);
      for (const sel of [$('cfgModel'), $('modelQuick')]) {
        sel.innerHTML = ids.length ? ids.map((id) => `<option value="${MD.esc(id)}">${MD.esc(id)}</option>`).join('') : '<option value="">(nenhum modelo — rode: ollama pull qwen3.5:2b)</option>';
      }
      if (!cfg.model || !ids.includes(cfg.model)) { cfg.model = ids[0] || ''; saveCfg(); }
      $('cfgModel').value = $('modelQuick').value = cfg.model;
    } catch (e) { console.warn(e); }
  }
  $('modelQuick').onchange = (e) => { cfg.model = e.target.value; $('cfgModel').value = cfg.model; saveCfg(); toast('Modelo: ' + cfg.model); };

  async function checkSpeech() {
    try { const j = await (await fetch(`${API}/v1/speech/health`)).json(); sttAvailable = !!j.available; $('cfgStt').textContent = j.available ? `ok (${j.backend})` : 'indisponível'; }
    catch { sttAvailable = false; $('cfgStt').textContent = 'indisponível'; }
    try { const j = await (await fetch(`${API}/v1/speech/tts/health`)).json(); $('cfgTts').textContent = j.available ? `ok (${j.backend || ''})` : 'indisponível'; }
    catch { $('cfgTts').textContent = 'indisponível'; }
  }

  // ---------------------------------------------------------- conversas
  function newConv() {
    const c = { id: uid(), title: 'Nova conversa', created: Date.now(), updated: Date.now(), messages: [] };
    convs.unshift(c); currentId = c.id; saveConvs(); renderList(); renderChat(); $('input').focus();
    return c;
  }
  function groupName(ts) {
    const d = new Date(ts), now = new Date(); const day = 864e5;
    const diff = (new Date(now.toDateString()) - new Date(d.toDateString())) / day;
    return diff === 0 ? 'Hoje' : diff === 1 ? 'Ontem' : diff < 7 ? 'Últimos 7 dias' : 'Mais antigas';
  }
  function renderList() {
    const q = $('search').value.toLowerCase();
    const list = convs.filter((c) => c.messages.length || c.id === currentId)
      .filter((c) => !q || c.title.toLowerCase().includes(q) || c.messages.some((m) => m.content.toLowerCase().includes(q)))
      .sort((a, b) => b.updated - a.updated);
    let html = '', last = '';
    for (const c of list) {
      const g = groupName(c.updated); if (g !== last) { html += `<div class="conv-group">${g}</div>`; last = g; }
      html += `<button class="conv ${c.id === currentId ? 'active' : ''}" data-id="${c.id}"><span class="t">${MD.esc(c.title)}</span><span class="del" data-del="${c.id}" title="Apagar">✕</span></button>`;
    }
    $('convList').innerHTML = html || '<div class="conv-group">Nenhuma conversa</div>';
  }
  $('convList').onclick = (e) => {
    const del = e.target.dataset.del;
    if (del) {
      if (!confirm('Apagar esta conversa?')) return;
      convs = convs.filter((c) => c.id !== del); if (currentId === del) currentId = convs[0]?.id || null;
      saveConvs(); renderList(); renderChat(); return;
    }
    const b = e.target.closest('.conv'); if (!b) return;
    stopAll(); currentId = b.dataset.id; saveConvs(); renderList(); renderChat();
  };
  $('search').oninput = renderList;
  $('btnNew').onclick = () => { stopAll(); newConv(); };

  // ------------------------------------------------------------ mensagens
  function splitThink(text) {
    const m = text.match(/^\s*<think>([\s\S]*?)(<\/think>|$)/);
    if (!m) return { think: '', answer: text };
    return { think: m[1].trim(), answer: m[2] ? text.slice(m.index + m[0].length).trim() : '', open: !m[2] };
  }
  function msgHtml(m, idx) {
    const who = m.role === 'user' ? (cfg.name ? cfg.name[0].toUpperCase() : 'V') : 'J';
    let body;
    if (m.role === 'user') body = MD.esc(m.content);
    else {
      const { think, answer, open } = splitThink(m.content);
      body = '';
      if (think && cfg.showThink) body += `<details class="think" ${open ? 'open' : ''}><summary>Raciocínio</summary>${MD.render(think)}</details>`;
      body += answer ? MD.render(answer) : (m.pending ? '<span class="typing"><i></i><i></i><i></i></span>' : '');
    }
    const meta = m.role === 'assistant' && !m.pending
      ? `<div class="meta"><button data-act="copy" data-i="${idx}">Copiar</button><button data-act="speak" data-i="${idx}">🔊 Ouvir</button>${idx === current().messages.length - 1 ? `<button data-act="regen" data-i="${idx}">↻ Refazer</button>` : ''}${m.stats ? `<span class="stat">${m.stats}</span>` : ''}</div>`
      : m.role === 'user' ? `<div class="meta" style="justify-content:flex-end"><button data-act="edit" data-i="${idx}">✎ Editar</button><button data-act="copy" data-i="${idx}">Copiar</button></div>` : '';
    return `<div class="msg ${m.role} ${m.error ? 'error' : ''}" data-i="${idx}"><div class="avatar">${who}</div><div class="bubble"><div class="content ${m.pending && m.content ? 'cursor' : ''}">${body}</div>${meta}</div></div>`;
  }
  function renderChat() {
    const c = current();
    const empty = !c || !c.messages.length;
    $('welcome').classList.toggle('hidden', !empty);
    $('messages').classList.toggle('hidden', empty);
    if (empty) { $('messages').innerHTML = ''; return; }
    $('messages').innerHTML = c.messages.map(msgHtml).join('');
    scrollDown(true);
  }
  function updateLast() {
    const c = current(); const i = c.messages.length - 1;
    const el = $('messages').querySelector(`.msg[data-i="${i}"]`);
    if (el) el.outerHTML = msgHtml(c.messages[i], i); else renderChat();
    scrollDown();
  }
  function scrollDown(force) {
    const m = $('messages');
    if (force || m.scrollHeight - m.scrollTop - m.clientHeight < 160) m.scrollTop = m.scrollHeight;
  }
  $('messages').onclick = async (e) => {
    if (e.target.classList.contains('copy-code')) {
      navigator.clipboard.writeText(e.target.nextElementSibling.textContent); e.target.textContent = 'copiado!'; return;
    }
    const act = e.target.dataset.act; if (!act) return;
    const c = current(); const i = +e.target.dataset.i; const m = c.messages[i];
    if (act === 'copy') { navigator.clipboard.writeText(splitThink(m.content).answer || m.content); toast('Copiado'); }
    if (act === 'speak') { speaker.stop(); speakText(splitThink(m.content).answer); }
    if (act === 'regen') { c.messages.splice(i, 1); saveConvs(); renderChat(); generate(); }
    if (act === 'edit') { $('input').value = m.content; c.messages.splice(i); saveConvs(); renderChat(); autoGrow(); $('input').focus(); }
  };

  // ---------------------------------------------------------- sugestões
  const CHIPS = [
    ['Resumir um texto', 'Cole um texto e eu resumo os pontos principais', 'Resuma o texto a seguir em tópicos curtos:\n\n'],
    ['Planejar meu dia', 'Organizo suas tarefas em uma agenda', 'Me ajude a planejar meu dia. Minhas tarefas são: '],
    ['Escrever um e-mail', 'Redijo um e-mail profissional', 'Escreva um e-mail educado e profissional para '],
    ['Explicar um conceito', 'Explicações simples, com exemplos', 'Explique de forma simples, com um exemplo: '],
    ['Ajuda com código', 'Escrevo, explico ou corrijo código', 'Me ajude com este código:\n\n'],
    ['Ideias criativas', 'Brainstorm para qualquer projeto', 'Me dê 10 ideias criativas para '],
  ];
  $('chips').innerHTML = CHIPS.map((c, i) => `<button class="chip" data-i="${i}"><b>${c[0]}</b><span>${c[1]}</span></button>`).join('');
  $('chips').onclick = (e) => { const b = e.target.closest('.chip'); if (!b) return; $('input').value = CHIPS[b.dataset.i][2]; autoGrow(); $('input').focus(); };
  function greet() {
    const h = new Date().getHours();
    const s = h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
    $('greeting').textContent = `${s}${cfg.name ? ', ' + cfg.name : ''}. Como posso ajudar?`;
  }

  // -------------------------------------------------------------- envio
  const input = $('input');
  function autoGrow() { input.style.height = '0px'; input.style.height = Math.max(40, Math.min(220, input.scrollHeight)) + 'px'; $('btnSend').disabled = !input.value.trim(); }
  input.oninput = autoGrow;
  input.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
  $('btnSend').onclick = () => send();
  $('btnStop').onclick = () => stopAll();

  function send(text) {
    text = (text ?? input.value).trim();
    if (!text || generating) return;
    if (!online) return toast('O servidor ainda não está online. Aguarde ou veja Configurações → Servidor.', true);
    if (!cfg.model) return toast('Nenhum modelo disponível. Instale um com: ollama pull qwen3.5:2b', true);
    speaker.stop();
    const c = current() || newConv();
    c.messages.push({ role: 'user', content: text, ts: Date.now() });
    if (c.title === 'Nova conversa') c.title = text.slice(0, 48) + (text.length > 48 ? '…' : '');
    input.value = ''; autoGrow(); saveConvs(); renderList(); renderChat();
    generate();
  }

  async function generate() {
    const c = current();
    const history = c.messages.slice(-20).map((m) => ({ role: m.role, content: m.role === 'assistant' ? splitThink(m.content).answer : m.content }));
    const sys = cfg.system + (cfg.name ? `\nO nome do usuário é ${cfg.name}.` : '') + `\nData e hora atuais: ${new Date().toLocaleString('pt-BR')}.`;
    const msg = { role: 'assistant', content: '', pending: true, ts: Date.now() };
    c.messages.push(msg); renderChat();
    setGenerating(true); orbMode('thinking');
    abortCtl = new AbortController();
    const t0 = performance.now(); let firstTok = 0, spokenUpTo = 0;
    const willSpeak = cfg.speak || voiceTurn;

    const speakNew = (final) => {
      if (!willSpeak) return;
      const { answer, open } = splitThink(msg.content);
      if (open) return;
      const rest = answer.slice(spokenUpTo);
      const m = final ? rest.length : (() => { const r = rest.match(/^[\s\S]*?[.!?…:](\s|$)|^[\s\S]*?\n\n/); return r ? r[0].length : 0; })();
      if (m > 0) {
        const chunk = MD.plain(rest.slice(0, m));
        spokenUpTo += m;
        if (chunk.length > 1) speakText(chunk);
      }
    };

    try {
      const r = await fetch(`${API}/v1/chat/completions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: abortCtl.signal,
        body: JSON.stringify({ model: cfg.model, stream: true, temperature: +cfg.temperature, max_tokens: +cfg.maxTokens, messages: [{ role: 'system', content: sys }, ...history] }),
      });
      if (!r.ok) throw new Error(`Servidor respondeu ${r.status}: ${(await r.text()).slice(0, 300)}`);
      const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
      let lastPaint = 0;
      while (true) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, idx); buf = buf.slice(idx + 2);
          for (const line of block.split('\n')) {
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim(); if (data === '[DONE]') continue;
            try {
              const j = JSON.parse(data);
              if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
              const d = j.choices?.[0]?.delta?.content;
              if (d) { if (!firstTok) firstTok = performance.now(); msg.content += d; }
            } catch (e) { if (e instanceof SyntaxError) continue; throw e; }
          }
        }
        if (performance.now() - lastPaint > 50) { updateLast(); lastPaint = performance.now(); }
        speakNew(false);
      }
      if (!msg.content.trim()) msg.content = '_(resposta vazia)_';
      const secs = (performance.now() - t0) / 1000;
      msg.stats = `${secs.toFixed(1)}s${firstTok ? ` · 1º token ${((firstTok - t0) / 1000).toFixed(1)}s` : ''}`;
      speakNew(true);
    } catch (e) {
      if (e.name === 'AbortError') { msg.content += msg.content ? '\n\n_(interrompido)_' : '_(interrompido)_'; }
      else { msg.error = true; msg.content = '⚠ ' + e.message; }
    } finally {
      msg.pending = false; c.updated = Date.now(); saveConvs(); updateLast(); renderList();
      setGenerating(false); abortCtl = null;
      if (!speaker.speaking) afterTurn();
    }
  }

  function setGenerating(on) {
    generating = on;
    $('btnSend').classList.toggle('hidden', on); $('btnStop').classList.toggle('hidden', !on);
    if (!on) orbMode(speaker.speaking ? 'speaking' : '');
  }

  function stopAll() {
    if (abortCtl) abortCtl.abort();
    speaker.stop(); voiceTurn = false;
    if (recorder.active) recorder.cancel();
    closeVoice(); orbMode('');
  }

  // ------------------------------------------------------------- fala
  function speakText(text) {
    orbMode('speaking');
    speaker.enqueue(text, { profile: Voice.VoiceStore.selected(), rate: +cfg.rate, synth: window.jarvis.synth });
  }
  speaker.onIdle = () => { if (!generating) { orbMode(''); afterTurn(); } };

  // modo conversa: volta a ouvir depois que o Jarvis termina de falar
  let voiceTurn = false;
  function afterTurn() {
    const wasVoice = voiceTurn; voiceTurn = false;
    if (cfg.handsFree && wasVoice) setTimeout(() => startListening(), 350);
    else closeVoice();
  }

  // ------------------------------------------------------------ escuta
  function openVoice(state) { $('voiceOverlay').classList.remove('hidden'); $('voiceState').textContent = state; }
  function closeVoice() {
    $('voiceOverlay').classList.add('hidden'); $('btnMic').classList.remove('live'); setLevel(0);
    if (lastMood === 'listening') sendMood('idle');
  }

  async function startListening() {
    if (recorder.active) { recorder.stop(); return; }
    if (generating) stopAll();
    speaker.stop();
    if (!online) return toast('O servidor não está online ainda.', true);
    if (sttAvailable === false) return toast('Reconhecimento de voz indisponível no servidor (instale o extra "speech").', true, 5000);
    $('btnMic').classList.add('live'); openVoice('Ouvindo… pode falar'); $('voiceText').textContent = '';
    orbMode(''); sendMood('listening');
    let wav;
    try {
      wav = await recorder.start({
        deviceId: cfg.micId, silenceSec: +cfg.silence, onLevel: setLevel,
        onSpeech: () => { $('voiceState').textContent = 'Ouvindo…'; },
      });
    } catch (e) { closeVoice(); return toast('Não consegui acessar o microfone: ' + e.message, true); }
    $('btnMic').classList.remove('live');
    if (!wav) { closeVoice(); if (!recorder.cancelled) toast('Não ouvi nada. Tente de novo.'); return; }
    $('voiceState').textContent = 'Transcrevendo…'; orbMode('thinking');
    try {
      const fd = new FormData(); fd.append('file', wav, 'fala.wav'); if (cfg.lang) fd.append('language', cfg.lang);
      fd.append('hotwords', 'Jarvis');
      const r = await fetch(`${API}/v1/speech/transcribe`, { method: 'POST', body: fd });
      if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
      const j = await r.json(); const text = (j.text || '').trim();
      if (!text) { closeVoice(); orbMode(''); return toast('Não entendi. Pode repetir?'); }
      $('voiceText').textContent = '“' + text + '”';
      $('voiceState').textContent = 'Pensando…';
      voiceTurn = true;
      send(text);
      if (!generating) { voiceTurn = false; closeVoice(); }
    } catch (e) { closeVoice(); orbMode(''); toast('Falha na transcrição: ' + e.message, true, 6000); }
  }
  $('btnMic').onclick = startListening;
  $('btnVoiceDone').onclick = () => (recorder.active ? recorder.stop() : stopAll());
  $('btnVoiceCancel').onclick = () => stopAll();
  window.jarvis.onVoiceToggle(startListening);
  // pergunta vinda da barra do mascote ("Abrir no Jarvis")
  if (window.jarvis.onAsk) window.jarvis.onAsk((q) => { if (!generating) { newConv(); send(q); } });

  // --------------------------------------------------------- toggles
  $('tglSpeak').checked = cfg.speak; $('tglHands').checked = cfg.handsFree;
  $('tglSpeak').onchange = (e) => { cfg.speak = e.target.checked; saveCfg(); if (!cfg.speak) speaker.stop(); };
  $('tglHands').onchange = (e) => { cfg.handsFree = e.target.checked; saveCfg(); if (cfg.handsFree) toast('Modo conversa: fale pelo microfone e o Jarvis continuará ouvindo após responder.'); };

  // ------------------------------------------------------ configurações
  // ---- vozes do Jarvis (perfis) e criador de vozes
  const VS = Voice.VoiceStore;
  function fillVoices() {
    const sel = VS.selectedId();
    $('cfgVoiceProfile').innerHTML =
      '<optgroup label="Prontas">' + Voice.BUILTIN_VOICES.map((v) => `<option value="${v.id}">${MD.esc(v.name)}</option>`).join('') + '</optgroup>' +
      (VS.custom().length ? '<optgroup label="Suas vozes">' + VS.custom().map((v) => `<option value="${v.id}">${MD.esc(v.name)}</option>`).join('') + '</optgroup>' : '');
    $('cfgVoiceProfile').value = VS.get(sel).id;
    const builtin = VS.selected().builtin;
    $('btnVoiceDel').disabled = builtin; $('btnVoiceDel').style.opacity = builtin ? 0.4 : 1;
    $('btnVoiceEdit').textContent = builtin ? '✎ Personalizar' : '✎ Editar';
  }
  fillVoices();
  window.jarvis.onVoicesChanged && window.jarvis.onVoicesChanged(fillVoices);
  const voicesChanged = () => { fillVoices(); window.jarvis.voicesChanged && window.jarvis.voicesChanged(); };
  $('cfgVoiceProfile').onchange = (e) => { VS.select(e.target.value); voicesChanged(); speaker.stop(); speakText('Voz selecionada.'); };

  let editing = null; // perfil sendo editado
  let winVoices = [];
  async function loadWinVoices() {
    try { winVoices = await window.jarvis.listVoices(); } catch (e) { winVoices = []; toast('Não consegui listar as vozes do Windows: ' + e.message, true); }
    const pt = winVoices.filter((v) => /^pt/i.test(v.lang)), other = winVoices.filter((v) => !/^pt/i.test(v.lang));
    const opt = (v) => `<option value="${MD.esc(v.name)}">${MD.esc(v.name)} — ${v.lang} ${v.gender === 'Male' ? '♂' : v.gender === 'Female' ? '♀' : ''}</option>`;
    $('veBase').innerHTML = (pt.length ? '<optgroup label="Português">' + pt.map(opt).join('') + '</optgroup>' : '') +
      (other.length ? '<optgroup label="Outros idiomas">' + other.map(opt).join('') + '</optgroup>' : '');
    if (editing) $('veBase').value = editing.base;
  }
  const KEYS = ['speed', 'pitch', 'deepen', 'bass', 'treble', 'robot', 'robotHz', 'echo', 'drive', 'volume'];
  const fmt = { speed: (v) => v.toFixed(2) + 'x', pitch: (v) => v.toFixed(2), deepen: (v) => v.toFixed(2), bass: (v) => (v > 0 ? '+' : '') + v + ' dB', treble: (v) => (v > 0 ? '+' : '') + v + ' dB',
    robot: (v) => Math.round(v * 100) + '%', robotHz: (v) => v + ' Hz', echo: (v) => Math.round(v * 100) + '%', drive: (v) => v.toFixed(1), volume: (v) => Math.round(v * 100) + '%' };
  function editorFill(p) {
    for (const k of KEYS) {
      const inp = document.querySelector(`#voiceEditor [data-k="${k}"]`); inp.value = p[k];
      document.querySelector(`#voiceEditor [data-v="${k}"]`).textContent = fmt[k](+p[k]);
    }
    $('veBase').value = p.base;
  }
  function editorRead() {
    const p = { ...editing, name: $('veName').value.trim() || 'Minha voz', base: $('veBase').value || editing.base };
    for (const k of KEYS) p[k] = +document.querySelector(`#voiceEditor [data-k="${k}"]`).value;
    return p;
  }
  function openEditor(profile, isNew) {
    editing = { ...Voice.DEFAULT_PROFILE, ...profile };
    if (isNew || profile.builtin) { delete editing.id; editing.name = isNew ? '' : profile.name.replace(/^[^\wÀ-ú]+/, '') + ' (minha)'; }
    $('veTitle').textContent = editing.id ? 'Editar voz' : 'Adicionar voz';
    $('veName').value = editing.name || '';
    $('veFrom').innerHTML = '<option value="">—</option>' + VS.all().map((v) => `<option value="${v.id}">${MD.esc(v.name)}</option>`).join('');
    editorFill(editing);
    $('voiceEditor').classList.remove('hidden');
    loadWinVoices();
    $('veName').focus();
  }
  $('veFrom').onchange = (e) => { if (!e.target.value) return; const src = VS.get(e.target.value); editing = { ...editing, ...src, id: editing.id, name: editing.name }; editorFill(editing); };
  document.querySelectorAll('#voiceEditor [data-k]').forEach((inp) => (inp.oninput = () => {
    document.querySelector(`#voiceEditor [data-v="${inp.dataset.k}"]`).textContent = fmt[inp.dataset.k](+inp.value);
  }));
  $('veReload').onclick = () => { loadWinVoices(); toast('Lista de vozes atualizada.'); };
  $('veInstall').onclick = () => { window.jarvis.installVoices(); toast('Nas Configurações do Windows: "Adicionar vozes". Depois volte e clique em "Atualizar lista".', false, 7000); };
  $('vePlay').onclick = () => { speaker.stop(); speaker.enqueue($('veText').value, { profile: editorRead(), rate: 1, synth: window.jarvis.synth }); };
  const closeEditor = () => { speaker.stop(); $('voiceEditor').classList.add('hidden'); };
  $('veCancel').onclick = $('veClose').onclick = closeEditor;
  $('voiceEditor').onclick = (e) => { if (e.target.id === 'voiceEditor') closeEditor(); };
  $('veSave').onclick = () => {
    const p = editorRead();
    if (!$('veName').value.trim()) { $('veName').focus(); return toast('Dê um nome para a voz.', true); }
    const saved = VS.save(p); VS.select(saved.id); voicesChanged(); closeEditor();
    toast(`Voz "${saved.name}" salva e selecionada.`);
  };
  $('btnVoiceNew').onclick = () => openEditor(VS.get('daniel'), true);
  window.jarvis.onOpenVoiceEditor && window.jarvis.onOpenVoiceEditor(() => openEditor(VS.get('daniel'), true));
  $('btnVoiceEdit').onclick = () => openEditor(VS.selected(), false);
  $('btnVoiceDel').onclick = () => {
    const v = VS.selected(); if (v.builtin) return;
    if (!confirm(`Excluir a voz "${v.name}"?`)) return;
    VS.remove(v.id); voicesChanged(); toast('Voz excluída.');
  };
  $('btnVoiceExport').onclick = () => {
    const v = { ...VS.selected() }; delete v.builtin; v.jarvisVoice = 1;
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(v, null, 2)], { type: 'application/json' }));
    a.download = 'voz-' + v.name.replace(/[^\wÀ-ú -]/g, '').trim().replace(/\s+/g, '-') + '.json'; a.click();
  };
  $('btnVoiceImport').onclick = () => $('voiceFile').click();
  $('voiceFile').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const v = JSON.parse(await f.text());
      if (typeof v !== 'object' || !v.base) throw new Error('arquivo não é uma voz do Jarvis');
      const clean = { name: String(v.name || 'Voz importada').slice(0, 60), base: String(v.base).slice(0, 120) };
      for (const k of KEYS) if (Number.isFinite(+v[k])) clean[k] = +v[k];
      const saved = VS.save(clean); VS.select(saved.id); voicesChanged(); toast(`Voz "${saved.name}" importada.`);
    } catch (err) { toast('Não consegui importar: ' + err.message, true); }
  };

  async function fillMics() {
    try {
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
      $('cfgMic').innerHTML = '<option value="">Padrão do sistema</option>' + devs.map((d, i) => `<option value="${d.deviceId}">${MD.esc(d.label || 'Microfone ' + (i + 1))}</option>`).join('');
      $('cfgMic').value = cfg.micId;
    } catch {}
  }

  function openSettings(scrollServer) {
    $('cfgName').value = cfg.name; $('cfgTemp').value = cfg.temperature; $('cfgMaxTok').value = cfg.maxTokens;
    $('cfgSystem').value = cfg.system; $('cfgThink').checked = cfg.showThink;
    $('cfgRate').value = cfg.rate; $('cfgLang').value = cfg.lang; $('cfgSil').value = cfg.silence;
    $('cfgApi').textContent = API; $('cfgDir').textContent = info.openjarvisDir;
    labels(); fillVoices(); fillMics(); if (online) checkSpeech();
    $('settings').classList.remove('hidden');
    if (scrollServer) $('btnRestart').scrollIntoView({ block: 'center' });
  }
  function labels() {
    $('cfgTempVal').textContent = (+$('cfgTemp').value).toFixed(2);
    $('cfgRateVal').textContent = (+$('cfgRate').value).toFixed(2) + 'x';
    $('cfgSilVal').textContent = (+$('cfgSil').value).toFixed(1) + 's de pausa';
  }
  const bind = (id, key, conv = (v) => v, ev = 'change') => $(id).addEventListener(ev, (e) => { cfg[key] = conv(e.target.type === 'checkbox' ? e.target.checked : e.target.value); saveCfg(); labels(); });
  bind('cfgName', 'name', String, 'input'); bind('cfgTemp', 'temperature', Number, 'input'); bind('cfgMaxTok', 'maxTokens', Number);
  bind('cfgSystem', 'system', (v) => v.trim() || DEFAULT_SYSTEM); bind('cfgThink', 'showThink');
  bind('cfgRate', 'rate', Number, 'input');
  bind('cfgLang', 'lang'); bind('cfgSil', 'silence', Number, 'input'); bind('cfgMic', 'micId');
  $('cfgModel').onchange = (e) => { cfg.model = e.target.value; $('modelQuick').value = cfg.model; saveCfg(); };
  $('cfgName').addEventListener('input', greet);
  $('btnSettings').onclick = () => openSettings();
  $('btnCloseSettings').onclick = () => { $('settings').classList.add('hidden'); renderChat(); };
  $('settings').onclick = (e) => { if (e.target.id === 'settings') $('btnCloseSettings').click(); };
  $('btnShortcuts').onclick = () => $('shortcuts').classList.remove('hidden');
  document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => $(b.dataset.close).classList.add('hidden')));
  $('shortcuts').onclick = (e) => { if (e.target.id === 'shortcuts') e.target.classList.add('hidden'); };

  $('btnTestVoice').onclick = () => { speaker.stop(); speakText(`Olá${cfg.name ? ' ' + cfg.name : ''}! Eu sou o Jarvis. Esta é a minha voz.`); };
  $('btnTestMic').onclick = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: cfg.micId ? { deviceId: { exact: cfg.micId } } : true });
      fillMics();
      const ctx = new AudioContext(); const an = ctx.createAnalyser(); ctx.createMediaStreamSource(s).connect(an);
      const data = new Float32Array(an.fftSize); const end = Date.now() + 5000;
      toast('Fale algo por 5 segundos…');
      (function loop() {
        an.getFloatTimeDomainData(data); let sum = 0; for (const x of data) sum += x * x;
        $('micMeter').style.width = Math.min(100, Math.sqrt(sum / data.length) * 900) + '%';
        if (Date.now() < end) requestAnimationFrame(loop); else { s.getTracks().forEach((t) => t.stop()); ctx.close(); $('micMeter').style.width = '0'; }
      })();
    } catch (e) { toast('Microfone indisponível: ' + e.message, true); }
  };
  $('btnRestart').onclick = async () => { await window.jarvis.restartBackend(); toast('Reiniciando servidor…'); };
  $('btnLog').onclick = async () => { const v = $('logView'); v.textContent = await window.jarvis.readLog(); v.classList.toggle('hidden'); v.scrollTop = v.scrollHeight; };
  $('btnExport').onclick = () => {
    const c = current(); if (!c || !c.messages.length) return toast('Nada para exportar.');
    const md = `# ${c.title}\n\n` + c.messages.map((m) => `**${m.role === 'user' ? (cfg.name || 'Você') : 'Jarvis'}:**\n\n${m.role === 'assistant' ? splitThink(m.content).answer : m.content}`).join('\n\n---\n\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
    a.download = c.title.replace(/[\\/:*?"<>|]/g, '_') + '.md'; a.click();
  };
  $('btnClearAll').onclick = () => {
    if (!confirm('Apagar TODAS as conversas? Isso não pode ser desfeito.')) return;
    convs = []; currentId = null; saveConvs(); renderList(); renderChat(); toast('Conversas apagadas.');
  };

  // ------------------------------------------------------------ atalhos
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('voiceEditor').classList.contains('hidden')) return closeEditor();
      if (!$('settings').classList.contains('hidden')) return $('btnCloseSettings').click();
      if (!$('shortcuts').classList.contains('hidden')) return $('shortcuts').classList.add('hidden');
      return stopAll();
    }
    if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'n') { e.preventDefault(); stopAll(); newConv(); }
    if (e.ctrlKey && e.key === ',') { e.preventDefault(); openSettings(); }
    if (e.ctrlKey && e.key === '/') { e.preventDefault(); $('shortcuts').classList.toggle('hidden'); }
    if (e.ctrlKey && e.key.toLowerCase() === 'l') { e.preventDefault(); input.focus(); }
  });

  // --------------------------------------------------------------- início
  if (!current()) currentId = null;
  greet(); renderList(); renderChat(); autoGrow(); input.focus();
})();
