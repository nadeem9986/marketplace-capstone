// Live updates from the support service over a WebSocket. Reconnects by itself if the line drops.
import { useEffect, useRef } from 'react';
import { tokenStore } from './api.js';

export function liveUrl() {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${window.location.host}/api/support/ws?token=${encodeURIComponent(tokenStore.get() || '')}`;
}

// Returns a ref whose .current.send(obj) sends over the socket (false when not connected).
export function useLive(enabled, onEvent) {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  const sock = useRef({ send: () => false });
  useEffect(() => {
    if (!enabled || typeof WebSocket === 'undefined') return undefined;
    let ws; let stopped = false; let timer;
    const open = () => {
      ws = new WebSocket(liveUrl());
      ws.onmessage = (e) => { try { handler.current(JSON.parse(e.data)); } catch { /* ignore bad data */ } };
      ws.onclose = () => { if (!stopped) timer = setTimeout(open, 2000); };
      sock.current = { send: (o) => { if (ws.readyState === 1) { ws.send(JSON.stringify(o)); return true; } return false; } };
    };
    open();
    return () => { stopped = true; clearTimeout(timer); if (ws) ws.close(); sock.current = { send: () => false }; };
  }, [enabled]);
  return sock;
}
