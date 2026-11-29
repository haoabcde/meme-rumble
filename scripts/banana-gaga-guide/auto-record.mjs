import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';

const port = Number(process.env.GUIDE_PORT ?? 4196);
const debugPort = Number(process.env.CDP_PORT ?? 9335);
const chromePath = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';

function waitForServer(child) {
  return new Promise((resolve, reject) => {
    let out = '';
    const onData = d => {
      const s = String(d);
      out += s;
      process.stdout.write('[serve] ' + s);
      if (out.includes(`http://127.0.0.1:${port}/record`)) {
        child.stdout.off('data', onData);
        resolve();
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', d => process.stderr.write('[serve:err] ' + String(d)));
    child.on('exit', code => reject(Error('serve.mjs exited early with ' + code)));
  });
}

async function getPageWs() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      const targets = await res.json();
      const page = targets.find(t => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {}
    await new Promise(r => setTimeout(r, 200));
  }
  throw Error('Could not connect to Chrome DevTools');
}

function createCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let seq = 0;
  const pending = new Map();
  const ready = new Promise((resolve, reject) => {
    ws.on('open', resolve);
    ws.on('error', reject);
  });
  ws.on('message', raw => {
    const msg = JSON.parse(String(raw));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(Error(msg.error.message));
      else resolve(msg.result);
    }
  });
  const send = async (method, params = {}) => {
    await ready;
    const id = ++seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  };
  const evalJs = async expression => {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) throw Error(res.exceptionDetails.text ?? 'Eval failed');
    return res.result?.value;
  };
  const close = () => { try { ws.close(); } catch {} };
  return { send, evalJs, close };
}

async function runPhase(cdp, url, doneText) {
  console.log('Navigating to', url);
  await cdp.send('Page.navigate', { url });
  for (let i = 0; i < 60; i++) {
    const status = await cdp.evalJs('document.querySelector("#status")?.textContent ?? ""');
    if (status.includes('就绪')) break;
    await new Promise(r => setTimeout(r, 250));
  }
  const rect = await cdp.evalJs('(() => { const r = document.querySelector("#all").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()');
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });

  let lastStatus = '';
  const deadline = Date.now() + 15 * 60 * 1000;
  while (Date.now() < deadline) {
    const status = await cdp.evalJs('document.querySelector("#status")?.textContent ?? ""');
    if (status !== lastStatus) {
      console.log('[status]', status);
      lastStatus = status;
    }
    if (status === doneText) return;
    if (status.includes('失败')) throw Error('Recording failed: ' + status);
    await new Promise(r => setTimeout(r, 1200));
  }
  throw Error('Timed out waiting for ' + doneText);
}

const hqOnly = process.argv.includes('--hq-only');
const serve = spawn(process.execPath, ['scripts/banana-gaga-guide/serve.mjs'], {
  env: { ...process.env, GUIDE_PORT: String(port) },
  stdio: ['ignore', 'pipe', 'pipe']
});
const profile = await mkdtemp(join(tmpdir(), 'bg-guide-chrome-'));
let chrome;
let cdp;
try {
  await waitForServer(serve);
  chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${debugPort}`,
    '--autoplay-policy=no-user-gesture-required',
    '--mute-audio',
    '--window-size=1920,1080',
    `--user-data-dir=${profile}`,
    'about:blank'
  ], { stdio: 'ignore' });
  const wsUrl = await getPageWs();
  cdp = createCdp(wsUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  if (!hqOnly) await runPhase(cdp, `http://127.0.0.1:${port}/record`, '本轮录制完成。');
  await runPhase(cdp, `http://127.0.0.1:${port}/record?hq=1`, '本轮高清逐帧导出完成。');
  console.log('Recording pipeline completed.');
} finally {
  cdp?.close();
  if (chrome) try { chrome.kill(); } catch {}
  try { serve.kill(); } catch {}
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}
