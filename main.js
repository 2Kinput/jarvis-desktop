// Jarvis Desktop — processo principal (Electron)
// Abre a janela, inicia o servidor do OpenJarvis se ele não estiver rodando,
// cria o ícone na bandeja e registra os atalhos globais.

const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, session, shell, nativeImage, screen } = require('electron');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, execFile } = require('child_process');

const API_HOST = '127.0.0.1';
const API_PORT = Number(process.env.JARVIS_API_PORT || 8000);
const API_URL = `http://${API_HOST}:${API_PORT}`;
const OPENJARVIS_DIR = process.env.OPENJARVIS_DIR || path.resolve(__dirname, '..', 'OpenJarvis');

let win = null;
let tray = null;
let backend = null; // processo do servidor iniciado por nós
let backendState = 'parado'; // parado | iniciando | online | erro
let quitting = false;
const logFile = () => path.join(app.getPath('userData'), 'backend.log');

// ---------------------------------------------------------------- backend

function findUv() {
  const home = os.homedir();
  const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const candidates = [
    path.join(home, '.local', 'bin', 'uv.exe'),
    path.join(local, 'Microsoft', 'WinGet', 'Links', 'uv.exe'),
    path.join(home, '.cargo', 'bin', 'uv.exe'),
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  return 'uv'; // confia no PATH
}

async function isBackendUp() {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1500);
    const r = await fetch(`${API_URL}/health`, { signal: ctrl.signal });
    clearTimeout(t);
    return r.ok;
  } catch {
    return false;
  }
}

function setState(s, detail = '') {
  backendState = s;
  if (win && !win.isDestroyed()) win.webContents.send('backend:state', { state: s, detail });
  if (tray) tray.setToolTip(`Jarvis — servidor ${s}`);
}

// Versão instalada: tudo vem junto na pasta "runtime" ao lado do Jarvis.exe
// (Python com OpenJarvis, Ollama, modelo de IA e modelo do Whisper).
const RUNTIME = path.join(path.dirname(process.execPath), 'runtime');
const BUNDLED = app.isPackaged && fs.existsSync(path.join(RUNTIME, 'python', 'python.exe'));
let ollamaProc = null;

async function isUp(url) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1500);
    const r = await fetch(url, { signal: ctrl.signal });
    clearTimeout(t);
    return r.ok;
  } catch { return false; }
}

async function startBundledOllama(out) {
  const url = 'http://127.0.0.1:11434/api/version';
  if (await isUp(url)) return; // já existe um Ollama rodando
  fs.writeSync(out, 'iniciando Ollama embutido\n');
  ollamaProc = spawn(path.join(RUNTIME, 'ollama', 'ollama.exe'), ['serve'], {
    env: { ...process.env, OLLAMA_MODELS: path.join(RUNTIME, 'models'), OLLAMA_HOST: '127.0.0.1:11434' },
    windowsHide: true, stdio: ['ignore', out, out],
  });
  ollamaProc.on('exit', () => { ollamaProc = null; });
  for (let i = 0; i < 60; i++) { if (await isUp(url)) return; await new Promise((r) => setTimeout(r, 500)); }
}

async function startBackend() {
  if (await isBackendUp()) return setState('online');
  if (backend) return;
  if (!BUNDLED && !fs.existsSync(path.join(OPENJARVIS_DIR, 'pyproject.toml'))) {
    return setState('erro', `OpenJarvis não encontrado em ${OPENJARVIS_DIR}`);
  }
  setState('iniciando');
  const out = fs.openSync(logFile(), 'a');
  fs.writeSync(out, `\n===== ${new Date().toISOString()} iniciando servidor =====\n`);
  const env = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', NO_COLOR: '1' };
  if (BUNDLED) {
    await startBundledOllama(out);
    Object.assign(env, {
      HF_HUB_CACHE: path.join(RUNTIME, 'hf'), HF_HUB_OFFLINE: '1', HF_HUB_DISABLE_SYMLINKS_WARNING: '1',
      PYTHONNOUSERSITE: '1', PYTHONHOME: '', PYTHONPATH: '',
    });
    // usa o primeiro modelo local do Ollama como padrão
    let model = '';
    try { model = ((await (await fetch('http://127.0.0.1:11434/api/tags')).json()).models || [])[0]?.name || ''; } catch {}
    const args = ['-m', 'openjarvis.cli', 'serve', '--host', API_HOST, '--port', String(API_PORT)];
    if (model) args.push('-m', model);
    backend = spawn(path.join(RUNTIME, 'python', 'python.exe'), args, {
      cwd: app.getPath('userData'), env, windowsHide: true, stdio: ['ignore', out, out],
    });
  } else {
    backend = spawn(findUv(), ['run', 'jarvis', 'serve', '--host', API_HOST, '--port', String(API_PORT)], {
      cwd: OPENJARVIS_DIR,
      env,
      windowsHide: true,
      stdio: ['ignore', out, out],
    });
  }
  backend.on('error', (e) => { backend = null; setState('erro', `Falha ao iniciar: ${e.message}`); });
  backend.on('exit', (code) => {
    backend = null;
    if (!quitting) setState('erro', `O servidor encerrou (código ${code}). Veja o log.`);
  });
  // espera até ~3 min (a primeira carga pode ser lenta)
  for (let i = 0; i < 180 && backend; i++) {
    if (await isBackendUp()) return setState('online');
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (backend) setState('erro', 'O servidor não respondeu a tempo. Veja o log.');
}

function stopBackend() {
  if (ollamaProc && quitting) { try { execFile('taskkill', ['/PID', String(ollamaProc.pid), '/T', '/F']); } catch {} ollamaProc = null; }
  return new Promise((resolve) => {
    if (!backend) return resolve();
    const pid = backend.pid;
    backend = null;
    // mata a árvore inteira (uv -> python)
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], () => resolve());
  });
}

// ------------------------------------------------------------------ janela

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 760,
    minHeight: 520,
    frame: false,
    backgroundColor: '#070b12',
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('close', (e) => {
    if (!quitting) { e.preventDefault(); win.hide(); } // fecha para a bandeja
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// ----------------------------------------------------------------- mascote
// Janela transparente do tamanho da área de trabalho, sempre no topo.
// Os cliques atravessam, exceto sobre o boneco e a caixa.

let mascot = null;
let cursorTimer = null;
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function readSettings() { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; } }
function writeSettings(s) { fs.writeFileSync(settingsFile(), JSON.stringify({ ...readSettings(), ...s }, null, 2)); }

function createMascot() {
  if (mascot) return;
  const wa = screen.getPrimaryDisplay().workArea;
  mascot = new BrowserWindow({
    x: wa.x, y: wa.y, width: wa.width, height: wa.height,
    transparent: true, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, skipTaskbar: true, focusable: false, hasShadow: false, alwaysOnTop: true,
    backgroundColor: '#00000000', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload-mascot.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  mascot.setAlwaysOnTop(true, 'screen-saver');
  mascot.setIgnoreMouseEvents(true, { forward: true });
  mascot.loadFile(path.join(__dirname, 'mascot', 'mascot.html'));
  mascot.once('ready-to-show', () => mascot.showInactive());
  mascot.on('closed', () => { mascot = null; clearInterval(cursorTimer); });

  // posição do mouse (para os olhos seguirem e para ele perceber você chegando)
  let last = '';
  cursorTimer = setInterval(() => {
    if (!mascot || mascot.isDestroyed()) return;
    const p = screen.getCursorScreenPoint(), b = mascot.getBounds();
    const key = p.x + ',' + p.y;
    if (key === last) return;
    last = key;
    mascot.webContents.send('mascot:cursor', { x: p.x - b.x, y: p.y - b.y });
  }, 60);
}

function fitMascot() {
  if (!mascot) return;
  const wa = screen.getPrimaryDisplay().workArea;
  mascot.setBounds(wa);
}

function setMascot(on) {
  writeSettings({ mascot: on });
  if (on) createMascot(); else if (mascot) mascot.close();
  if (tray) buildTrayMenu();
}

ipcMain.on('mascot:ignore', (_e, on) => { if (mascot) mascot.setIgnoreMouseEvents(on, { forward: true }); });
ipcMain.on('mascot:open-jarvis', () => showWindow());
ipcMain.on('mascot:talk', () => talk());
ipcMain.on('mascot:ask-main', (_e, q) => { showWindow(); if (q) win.webContents.send('jarvis:ask', q); });
// a barra precisa receber teclado só enquanto você digita nela
ipcMain.on('mascot:focus', (_e, on) => {
  if (!mascot) return;
  mascot.setFocusable(on);
  if (on) mascot.focus(); else mascot.blur();
});
function focusMascotBar() {
  if (!mascot) setMascot(true);
  mascot.setFocusable(true); mascot.focus();
  mascot.webContents.send('mascot:command', 'focusBar');
}
ipcMain.on('jarvis:mood', (_e, m) => { if (mascot) mascot.webContents.send('mascot:jarvis-mood', m); });
ipcMain.on('mascot:menu', (_e, st) => {
  if (!mascot) return;
  const cmd = (c) => () => mascot && mascot.webContents.send('mascot:command', c);
  Menu.buildFromTemplate([
    { label: 'Abrir o Jarvis', click: showWindow },
    { label: 'Falar com o Jarvis', click: () => talk() },
    { type: 'separator' },
    { label: 'Dar uma voltinha', click: cmd('walk') },
    { label: 'Dançar', click: cmd('dance') },
    st && st.asleep ? { label: 'Acordar', click: cmd('wake') } : { label: 'Dormir e carregar', click: cmd('sleep') },
    { label: 'Voltar pra base', click: cmd('home') },
    { type: 'separator' },
    { label: 'Passear sozinho de vez em quando', type: 'checkbox', checked: !!(st && st.wander), click: cmd('wander') },
    { label: 'Sons', type: 'checkbox', checked: !!(st && st.sound), click: cmd('sound') },
    { label: 'Voz', submenu: ((st && st.voices) || []).map((v) => ({ label: v.name, type: 'radio', checked: v.id === st.voiceSel, click: cmd('voice:' + v.id) })).concat([{ type: 'separator' }, { label: 'Adicionar voz…', click: () => { showWindow(); win.webContents.send('voices:open-editor'); } }]) },
    { label: 'Pesquisar  (Alt+J)', click: () => focusMascotBar() },
    { label: 'Esconder mascote', click: () => setMascot(false) },
  ]).popup({ window: mascot });
});

function createTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, 'assets', '32x32.png'));
  tray = new Tray(img.resize({ width: 16, height: 16 }));
  buildTrayMenu();
  tray.on('click', () => (win.isVisible() && win.isFocused() ? win.hide() : showWindow()));
}

function buildTrayMenu() {
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir Jarvis', click: showWindow },
    { label: 'Falar com o Jarvis  (Ctrl+Shift+Espaço)', click: () => talk() },
    { label: 'Mascote na tela', type: 'checkbox', checked: !!mascot, click: (i) => setMascot(i.checked) },
    { type: 'separator' },
    { label: 'Reiniciar servidor', click: async () => { await stopBackend(); startBackend(); } },
    { label: 'Abrir log do servidor', click: () => shell.openPath(logFile()) },
    { type: 'separator' },
    { label: 'Sair', click: () => { quitting = true; app.quit(); } },
  ]));
}

// --------------------------------------------------------------- CORS local
// A página é carregada de file:// e o servidor só aceita origens configuradas.
// Removemos o Origin das chamadas ao servidor local e liberamos a resposta,
// apenas para o host/porta do próprio Jarvis.
function allowLocalApi() {
  const filter = { urls: [`${API_URL}/*`, `http://localhost:${API_PORT}/*`] };
  session.defaultSession.webRequest.onBeforeSendHeaders(filter, (d, cb) => {
    const h = { ...d.requestHeaders };
    delete h.Origin; delete h.origin;
    cb({ requestHeaders: h });
  });
  session.defaultSession.webRequest.onHeadersReceived(filter, (d, cb) => {
    const h = { ...d.responseHeaders };
    for (const k of Object.keys(h)) if (k.toLowerCase().startsWith('access-control-')) delete h[k];
    h['Access-Control-Allow-Origin'] = ['*'];
    h['Access-Control-Allow-Headers'] = ['*'];
    h['Access-Control-Allow-Methods'] = ['GET, POST, PUT, PATCH, DELETE, OPTIONS'];
    const res = { responseHeaders: h };
    if (d.method === 'OPTIONS') res.statusLine = 'HTTP/1.1 200 OK';
    cb(res);
  });
  // permite microfone
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'media' || perm === 'clipboard-sanitized-write'));
}

// ------------------------------------------------------------ fala (TTS)
// Um PowerShell fica aberto gerando WAVs com a voz pt-BR do Windows; o efeito
// de voz grossa/robô é aplicado depois, na página, com Web Audio.
let tts = null, ttsSeq = 0;
const ttsPending = new Map();
function ttsWorker() {
  if (tts) return tts;
  tts = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'tts-worker.ps1')], { windowsHide: true });
  let buf = '';
  tts.stdout.setEncoding('utf8');
  tts.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      const [id, a, b] = line.split('|');
      const p = ttsPending.get(id);
      if (!p) continue;
      ttsPending.delete(id);
      if (a === 'ERR') p.reject(new Error(b));
      else if (a === 'LIST') { try { p.resolve(JSON.parse(Buffer.from(b, 'base64').toString('utf8'))); } catch (e) { p.reject(e); } }
      else fs.readFile(a, (err, data) => { fs.unlink(a, () => {}); err ? p.reject(err) : p.resolve(data); });
    }
  });
  tts.on('exit', () => { tts = null; for (const p of ttsPending.values()) p.reject(new Error('TTS encerrado')); ttsPending.clear(); });
  return tts;
}
function ttsRequest(req) {
  return new Promise((resolve, reject) => {
    const id = 't' + ++ttsSeq;
    ttsPending.set(id, { resolve, reject });
    ttsWorker().stdin.write(JSON.stringify({ id, ...req }) + '\n');
  });
}
ipcMain.handle('tts:synth', (_e, { text, voice, rate, pitch }) =>
  ttsRequest({ cmd: 'synth', voice: voice || '', rate: rate || 1, pitch: pitch || 1, b64: Buffer.from(String(text), 'utf8').toString('base64') }));
ipcMain.handle('tts:voices', () => ttsRequest({ cmd: 'list' }));
ipcMain.handle('tts:installVoices', () => shell.openExternal('ms-settings:speech'));
// avisa todas as janelas quando as vozes do Jarvis mudarem (criadas/editadas/escolhidas)
ipcMain.on('voices:changed', (e) => {
  for (const w of BrowserWindow.getAllWindows()) if (w.webContents !== e.sender) w.webContents.send('voices:changed');
});

// --------------------------------------------------------------------- IPC

ipcMain.handle('app:info', () => ({ apiUrl: API_URL, openjarvisDir: OPENJARVIS_DIR, state: backendState }));
ipcMain.handle('backend:restart', async () => { await stopBackend(); startBackend(); return true; });
ipcMain.handle('backend:log', () => {
  try {
    const txt = fs.readFileSync(logFile(), 'utf8');
    return txt.slice(-6000);
  } catch { return '(sem log ainda)'; }
});
ipcMain.handle('backend:openLog', () => shell.openPath(logFile()));
ipcMain.on('win:minimize', () => win.minimize());
ipcMain.on('win:maximize', () => (win.isMaximized() ? win.unmaximize() : win.maximize()));
ipcMain.on('win:close', () => win.hide());
ipcMain.on('win:pin', (_e, on) => win.setAlwaysOnTop(!!on));

// ------------------------------------------------------------------- boot

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  app.whenReady().then(() => {
    app.setAppUserModelId('local.jarvis.desktop');
    allowLocalApi();
    createWindow();
    if (readSettings().mascot !== false) createMascot();
    createTray();
    screen.on('display-metrics-changed', fitMascot);
    screen.on('display-added', fitMascot);
    screen.on('display-removed', fitMascot);
    globalShortcut.register('CommandOrControl+Shift+J', () => (win.isVisible() && win.isFocused() ? win.hide() : showWindow()));
    globalShortcut.register('Alt+J', focusMascotBar);
    globalShortcut.register('CommandOrControl+Shift+Space', () => talk());
    startBackend();
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', async (e) => {
    globalShortcut.unregisterAll();
    if (tts) tts.kill();
    if (backend || ollamaProc) { e.preventDefault(); quitting = true; await stopBackend(); app.exit(0); }
  });
}

// Falar com o Jarvis: com o mascote ativo, ele vai para o centro da tela e ouve;
// sem mascote, usa a janela principal.
function talk() {
  if (mascot && !mascot.isDestroyed()) mascot.webContents.send('mascot:command', 'voice');
  else { showWindow(); win.webContents.send('voice:toggle'); }
}
