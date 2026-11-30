import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { once } from 'node:events';
import test from 'node:test';
import WebSocket from 'ws';

const waitFor = async predicate => {
  for (let i = 0; i < 4000; i++) {
    const result = predicate();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw Error('Timed out waiting for online server');
};

test('clients share snapshots, custom time and a persistent rematch lobby', { timeout: 85000 }, async t => {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const server = spawn(process.execPath, ['scripts/serve-online.mjs'], {
    env: { ...process.env, ONLINE_PORT: String(port), ONLINE_HOST: '127.0.0.1', ONLINE_ORIGINS: '' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(async () => {
    server.kill();
    if (server.exitCode === null && server.signalCode === null) await once(server, 'exit');
  });
  let output = '';
  server.stdout.on('data', chunk => output += chunk);
  await waitFor(() => output.includes('联机服务'));
  const peers = [];
  t.after(() => peers.forEach(peer => peer.socket.terminate()));
  const connect = async compression => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/match`, {
      origin: 'http://localhost', perMessageDeflate: compression
    });
    const peer = { socket, messages: [], frames: new Map(), send: message => socket.send(JSON.stringify(message)) };
    peers.push(peer);
    socket.on('message', bytes => {
      const message = JSON.parse(bytes);
      peer.messages.push(message);
      if (message.type === 'frame') peer.frames.set(message.state.frame, message.state);
    });
    await once(socket, 'open');
    return peer;
  };
  const host = await connect(false), guest = await connect(true);
  assert.equal(host.socket.extensions, '');
  assert.match(guest.socket.extensions, /permessage-deflate/);
  const build = (await readFile(new URL('../dist/online-version.txt', import.meta.url), 'utf8')).trim();
  host.send({ type: 'create', build });
  const { code } = await waitFor(() => host.messages.find(message => message.type === 'waiting'));
  guest.send({ type: 'join', code, build });
  await waitFor(() => guest.messages.some(message => message.type === 'lobby'));
  for (const [index, peer] of peers.entries()) {
    peer.send({ type: 'select', lineup: [index ? 'gaga' : 'whale', null], ready: true, revision: 1 });
  }
  await waitFor(() => host.messages.some(message => message.type === 'lobby' && message.ready.every(Boolean)));
  host.send({ type: 'rules', roundSeconds: 137, winsToFinish: 2 });
  await waitFor(() => guest.messages.some(message => message.type === 'lobby' && message.roundSeconds === 137));
  host.send({ type: 'rules', roundSeconds: 30, winsToFinish: 1 });
  await waitFor(() => guest.messages.some(message => message.type === 'lobby' && message.roundSeconds === 30));
  host.send({ type: 'start' });
  const lastLobby = peer => peer.messages.findLast(message => message.type === 'lobby');
  const first = await waitFor(() => lastLobby(guest)?.preparation);
  const report = (peer, id, status) => peer.send({ type: 'asset-status', id, status });
  assert.deepEqual(first.progress, [null, null]);
  host.send({ type: 'asset-progress', id: first.id, completed: 2, total: 5 });
  await waitFor(() => lastLobby(guest)?.preparation?.progress[0]?.completed === 2);
  assert.deepEqual(lastLobby(guest).preparation.progress, [{ completed: 2, total: 5 }, null]);
  assert.deepEqual(lastLobby(guest).preparation.status, ['loading', 'loading']);
  host.send({ type: 'asset-progress', id: first.id, completed: 2, total: 8 });
  await waitFor(() => lastLobby(guest)?.preparation?.progress[0]?.total === 8);
  host.send({ type: 'asset-progress', id: first.id, completed: 1, total: 9 });
  host.send({ type: 'asset-progress', id: first.id, completed: 3, total: 7 });
  report(host, first.id, 'ready');
  await waitFor(() => lastLobby(guest)?.preparation?.status[0] === 'ready');
  assert.deepEqual(lastLobby(guest).preparation.progress[0], { completed: 2, total: 8 });
  host.send({ type: 'arena', arena: 'star-station' });
  await waitFor(() => lastLobby(guest)?.arena === 'star-station');
  assert.equal(lastLobby(guest).preparation, null);
  host.send({ type: 'start' });
  for (const cancellingPeer of [guest, host]) {
    const attempt = await waitFor(() => lastLobby(cancellingPeer)?.preparation);
    cancellingPeer.send({ type: 'cancel-preparation', id: attempt.id });
    await waitFor(() => peers.every(peer => lastLobby(peer)?.preparation === null));
    for (const peer of peers) {
      assert.deepEqual(lastLobby(peer).ready, [true, true]);
      assert.equal(lastLobby(peer).arena, 'star-station');
      report(peer, attempt.id, 'ready');
    }
    host.send({ type: 'start' });
    await waitFor(() => peers.every(peer => lastLobby(peer)?.preparation));
    cancellingPeer.send({ type: 'cancel-preparation', id: attempt.id });
  }
  const second = await waitFor(() => lastLobby(guest)?.preparation);
  assert.notEqual(second.id, first.id);
  guest.send({ type: 'asset-progress', id: first.id, completed: 5, total: 5 });
  report(guest, first.id, 'ready');
  report(host, second.id, 'ready');
  await waitFor(() => lastLobby(guest)?.preparation?.status[0] === 'ready');
  report(guest, second.id, 'failed');
  await waitFor(() => lastLobby(host)?.preparation?.status[1] === 'failed');
  assert.deepEqual(lastLobby(host).preparation.status, ['ready', 'failed']);
  assert.deepEqual(lastLobby(host).preparation.progress, [null, null]);
  guest.send({ type: 'retry-assets', id: second.id });
  const third = await waitFor(() => {
    const attempt = lastLobby(host)?.preparation;
    return attempt && attempt.id !== second.id && attempt;
  });
  assert.deepEqual(third.status, ['loading', 'loading']);
  report(host, third.id, 'ready');
  report(guest, second.id, 'ready');
  await waitFor(() => lastLobby(guest)?.preparation?.status[0] === 'ready');
  await new Promise(resolve => setTimeout(resolve, 100));
  for (const peer of peers) {
    assert.ok(!peer.messages.some(message => ['start', 'frame'].includes(message.type)));
  }
  report(guest, third.id, 'ready');
  const start = await waitFor(() => guest.messages.find(message => message.type === 'start'));
  assert.equal(start.roundSeconds, 30);
  await waitFor(() => [...host.frames.values()].some(state => state.phase === 'fight'));
  const frame = await waitFor(() => [...host.frames.keys()].find(frame =>
    guest.frames.has(frame) && host.frames.get(frame).phase === 'fight'));
  assert.deepEqual(guest.frames.get(frame), host.frames.get(frame));
  await waitFor(() => guest.messages.some(message => message.type === 'frame' && message.state.phase === 'match-over'));
  assert.equal(host.socket.readyState, WebSocket.OPEN);
  assert.equal(guest.socket.readyState, WebSocket.OPEN);
  const before = guest.messages.length;
  guest.send({ type: 'return-lobby' });
  const lobby = await waitFor(() => guest.messages.slice(before).find(message => message.type === 'lobby'));
  assert.deepEqual(lobby.ready, [false, false]);
  assert.equal(lobby.roundSeconds, 30);
  for (const [index, peer] of peers.entries()) peer.send({ type: 'select', lineup: [index ? 'gaga' : 'whale', null], ready: true, revision: 2 });
  await waitFor(() => guest.messages.slice(before).some(message => message.type === 'lobby' && message.ready.every(Boolean)));
  host.send({ type: 'start' });
  const rematch = await waitFor(() => lastLobby(guest)?.preparation);
  assert.notEqual(rematch.id, third.id);
  for (const peer of peers) report(peer, rematch.id, 'ready');
  await waitFor(() => guest.messages.slice(before).some(message => message.type === 'start'));
});
