// Live updates from the support service over a WebSocket. Reconnects by itself if the line drops.
// It also says whether the line is up, because a host that does not proxy WebSocket upgrades
// (a static host, for instance) will never connect, and the chat has to keep working without it.
import { useEffect, useRef, useState } from 'react';
import { tokenStore } from './api.js';

export function liveUrl() {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${window.location.host}/api/support/ws?token=${encodeURIComponent(tokenStore.get() || '')}`;
}

// Returns { sock, connected }: sock.current.send(obj) sends over the socket and says whether it
// went, and connected is true only while the socket is open.
export function useLive(enabled, onEvent) {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  const sock = useRef({ send: () => false });
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!enabled || typeof WebSocket === 'undefined') { setConnected(false); return undefined; }
    let ws; let stopped = false; let timer;
    const open = () => {
      try { ws = new WebSocket(liveUrl()); } catch { setConnected(false); timer = setTimeout(open, 2000); return; }
      ws.onopen = () => setConnected(true);
      ws.onmessage = (e) => { try { handler.current(JSON.parse(e.data)); } catch { /* ignore bad data */ } };
      ws.onclose = () => { setConnected(false); if (!stopped) timer = setTimeout(open, 2000); };
      ws.onerror = () => setConnected(false);
      sock.current = { send: (o) => { if (ws.readyState === 1) { ws.send(JSON.stringify(o)); return true; } return false; } };
    };
    open();
    return () => { stopped = true; clearTimeout(timer); if (ws) ws.close(); sock.current = { send: () => false }; setConnected(false); };
  }, [enabled]);
  return { sock, connected };
}
