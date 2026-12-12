import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';

// Wait for the exporter itself, including asynchronous audio and GPU work.
export async function readExport(chrome, directory, html, flags = [], consume) {
  const profile = join(directory, 'profile');
  const child = spawn(chrome, [
    '--headless', '--no-first-run', '--remote-debugging-port=0',
    '--user-data-dir=' + profile, ...flags,
  ], { stdio: 'ignore' });
  let socket;
  try {
    let port;
    for (let attempt = 0; attempt < 100 && !port; attempt++) {
      await pause(100);
      port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0];
    }
    if (!port) throw new Error('Chrome did not start its local DevTools endpoint');
    const [page] = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
    socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = reject;
    });
    let id = 0;
    const calls = new Map();
    socket.onmessage = ({ data }) => {
      const response = JSON.parse(data);
      const settle = calls.get(response.id);
      if (settle) {
        calls.delete(response.id);
        settle(response);
      }
    };
    const call = (method, params) => new Promise((resolve, reject) => {
      const next = ++id;
      calls.set(next, ({ result, error }) => error ? reject(new Error(error.message)) : resolve(result));
      socket.send(JSON.stringify({ id: next, method, params }));
    });
    await call('Page.navigate', { url: pathToFileURL(html).href });
    for (let attempt = 0; attempt < 600; attempt++) {
      const { result } = await call('Runtime.evaluate', {
        expression: 'document.querySelector("pre")?.textContent',
        returnByValue: true,
      });
      if (result.value) {
        if (result.value.startsWith('ERROR:')) throw new Error(result.value);
        if (!consume || result.value === 'DONE') return result.value;
        await consume(result.value);
        await call('Runtime.evaluate', { expression: 'document.querySelector("pre").textContent = ""' });
        attempt = 0;
      }
      await pause(150);
    }
    throw new Error('Chrome exporter did not complete');
  } finally {
    socket?.close();
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve));
      child.kill();
      await exited;
    }
  }
}
