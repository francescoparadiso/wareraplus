// ═══════════════════════════════════════════════════════════════════════════
// Screenshot della Vista Senato di WarEra+ con Edge headless + CDP (WebSocket
// globale di Node, nessuna dipendenza). È la ricetta di articles/README.md
// ("Congresso: la vista Senato a tutto schermo"): viewport 1600×1100, dpr 1,5,
// attesa di `#senateOverlay.active` + ~7 s, ritaglio dal bordo alto dell'overlay.
//
// Uso:  node senateShot.cjs <baseUrl> <outDir> <KEY=countryId> [<KEY=countryId> …]
//   es. node senateShot.cjs http://localhost:5173 out DZ=6813b6d546e731854c7ac84b
// Scrive <outDir>/senate-<KEY>.png. Va puntato su localhost o sul deploy dev,
// mai sul live (scrive su /visits, Umami e Vercel Analytics a ogni caricamento).
// ═══════════════════════════════════════════════════════════════════════════
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const [, , base, outDir, ...pairs] = process.argv;
if (!base || !outDir || !pairs.length) { console.error('uso: senateShot.cjs <baseUrl> <outDir> KEY=countryId …'); process.exit(1); }
fs.mkdirSync(outDir, { recursive: true });
const PORT = 9400 + Math.floor(Math.random() * 300);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-edge-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const edge = spawn(EDGE, [`--remote-debugging-port=${PORT}`, '--headless=new', '--disable-gpu', '--hide-scrollbars', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  let ws, id = 0; const pending = new Map();
  try {
    let target;
    for (let i = 0; i < 50 && !target; i++) {
      await sleep(300);
      try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page'); } catch (_) { /* in avvio */ }
    }
    if (!target) throw new Error('Edge non risponde');
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r) => { ws.onopen = r; });
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, (d) => (d.error ? rej(new Error(d.error.message)) : res(d.result))); ws.send(JSON.stringify({ id: i, method, params })); });
    const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.value;
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1100, deviceScaleFactor: 1.5, mobile: false });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: "try{localStorage.setItem('we_lang','en')}catch(e){}" });
    for (const p of pairs) {
      const [key, cid] = p.split('=');
      await send('Page.navigate', { url: `${base}/?section=political&country=${cid}&senate=1` });
      let ok = false;
      for (let i = 0; i < 90 && !ok; i++) { await sleep(1000); ok = await evaluate("!!document.querySelector('#senateOverlay.active') && !!document.querySelector('#senateOverlay svg, #senateOverlay canvas')"); }
      await sleep(7000);
      await evaluate(`(()=>{for(const s of ['#wp-deploy-badge','#statsRow']){const e=document.querySelector(s);if(e)e.style.display='none'}
        for(const e of document.querySelectorAll('body *')){const cs=getComputedStyle(e);if(cs.position==='fixed'&&(e.innerText||'').length<80&&/Fetching|Loading|Caricamento/i.test(e.innerText||'')&&e.id!=='senateOverlay'&&!e.closest('#senateOverlay'))e.style.display='none'}})()`);
      const rect = await evaluate("(()=>{const r=document.querySelector('#senateOverlay').getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()");
      const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: rect.y, width: 1600, height: Math.min(1100 - rect.y, rect.h), scale: 1 } });
      const file = path.join(outDir, `senate-${key}.png`);
      fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
      console.log(key, ok ? 'ok' : 'TIMEOUT', file);
    }
  } finally { try { ws && ws.close(); } catch (_) { /* */ } edge.kill(); }
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
