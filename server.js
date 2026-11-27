import { createServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';

const server = createServer((_request, response) => {
  response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  response.end('AR relay is running');
});

const relay = new WebSocketServer({ server, maxPayload: 512 });
const introStates = new Set(['idle', 'intro', 'game']);
const puzzleStates = new Set(['explore', 'memo', 'keypad', 'stone']);

let latestPose;

function notifyPhones() {
  const clients = [...relay.clients];
  const ready = clients.some(client =>
    client.role === 'tv' && client.introReady && client.readyState === WebSocket.OPEN);
  const message = JSON.stringify({ type: 'tv-ready', ready });
  for (const phone of clients) {
    if (phone.role === 'phone' && phone.readyState === WebSocket.OPEN) phone.send(message);
  }
}

relay.on('connection', (socket, request) => {
  const url = new URL(request.url, 'http://localhost');
  const role = url.searchParams.get('role');

  socket.on('error', error => {
    console.error('WebSocket error:', error.message);
  });

  if (role !== 'phone' && role !== 'tv') {
    socket.close(1008, 'Choose a phone or TV role');
    return;
  }

  socket.role = role;
  socket.on('close', notifyPhones);
  notifyPhones();

  if (role === 'tv' && latestPose) {
    socket.send(latestPose);
  }

  socket.on('message', raw => {
    let pose;
    try {
      pose = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (role === 'tv') {
      if (pose?.type === 'tv-ready') {
        socket.introReady = pose.ready === true;
        notifyPhones();
      }
      return;
    }

    const { x, y, z, yaw, introState, introId, introStartsAt, introDelayMs, puzzle, tvMuted } = pose ?? {};
    if (![x, z, yaw].every(Number.isFinite)) return;

    latestPose = JSON.stringify({
      x,
      y: Number.isFinite(y) ? y : undefined,
      z,
      yaw,
      introState: introStates.has(introState) ? introState : 'idle',
      introId: typeof introId === 'string' ? introId.slice(0, 64) : '',
      introStartsAt: Number.isFinite(introStartsAt) ? introStartsAt : 0,
      introDelayMs: Number.isFinite(introDelayMs)
        ? Math.max(0, Math.min(introDelayMs, 5000)) : undefined,
      puzzle: puzzleStates.has(puzzle) ? puzzle : 'explore',
      tvMuted: typeof tvMuted === 'boolean' ? tvMuted : undefined
    });

    for (const viewer of relay.clients) {
      if (viewer.role === 'tv' && viewer.readyState === WebSocket.OPEN) {
        viewer.send(latestPose);
      }
    }
  });
});

const port = Number(process.env.PORT || 10000);
server.listen(port, '0.0.0.0', () => {
  console.log(`AR relay is listening on port ${port}`);
});


