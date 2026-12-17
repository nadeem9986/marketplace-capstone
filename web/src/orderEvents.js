// Live order updates. The order service streams them as text/event-stream, and a
// browser's EventSource cannot send the Authorization header this app uses for
// every other request, so the stream is read with fetch() and parsed here.
import { useEffect, useRef } from 'react';
import { tokenStore } from './api.js';

export function orderEventsUrl(orderId) {
  return `/api/orders/${encodeURIComponent(orderId)}/events`;
}

// Splits a growing buffer into complete server-sent events. Returns the events it
// could parse and the remainder to keep for the next chunk. Comment lines (the
// server's keep-alive) carry no data and produce nothing.
export function readEvents(buffer) {
  const events = [];
  let rest = buffer;
  let cut = rest.indexOf('\n\n');
  while (cut !== -1) {
    const block = rest.slice(0, cut);
    rest = rest.slice(cut + 2);
    const data = block.split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n');
    if (data) {
      try { events.push(JSON.parse(data)); } catch { /* a malformed event is dropped, not fatal */ }
    }
    cut = rest.indexOf('\n\n');
  }
  return { events, rest };
}

// Calls onEvent for every order event while the component is mounted. Reconnects
// after a drop, and stops on unmount or when the order changes.
export function useOrderEvents(orderId, onEvent) {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  useEffect(() => {
    if (!orderId) return undefined;
    const controller = new AbortController();
    let stopped = false;
    let retry;
    async function connect() {
      try {
        const res = await fetch(orderEventsUrl(orderId), {
          headers: { authorization: `Bearer ${tokenStore.get() || ''}` },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) throw new Error(`order event stream failed (${res.status})`);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parsed = readEvents(buffer);
          buffer = parsed.rest;
          for (const event of parsed.events) handler.current(event);
        }
      } catch (e) {
        if (stopped || (e && e.name === 'AbortError')) return;
      }
      if (!stopped) retry = setTimeout(connect, 2000);
    }
    connect();
    return () => { stopped = true; clearTimeout(retry); controller.abort(); };
  }, [orderId]);
}
