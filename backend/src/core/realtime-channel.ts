interface RealtimeSocket {
  readyState: number;
  send(message: string): void;
}

export function realtimeChannelFromPath(pathname: string) {
  const match = pathname.match(/\/api\/v1\/match\/([^/]+)\/live$/);
  if (match) return `match:${decodeURIComponent(match[1])}`;

  const devices = pathname.match(/\/api\/v1\/devices\/sessions\/([^/]+)\/live$/);
  if (devices) return `devices:${decodeURIComponent(devices[1])}`;
  return null;
}

export function broadcastRealtime(sockets: RealtimeSocket[], message: unknown) {
  const serialized = JSON.stringify(message);
  for (const socket of sockets) {
    if (socket.readyState === 1) socket.send(serialized);
  }
}
