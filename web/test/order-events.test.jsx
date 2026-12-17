import { useState } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { readEvents, useOrderEvents, orderEventsUrl } from '../src/orderEvents.js';

// A fake response body that hands out the chunks a test gives it, then ends.
function body(chunks) {
  let i = 0;
  return {
    getReader: () => ({
      read: async () => (i < chunks.length
        ? { value: new TextEncoder().encode(chunks[i++]), done: false }
        : { done: true }),
    }),
  };
}

// Shows the last status the hook reported, so a test can assert what arrived.
function Live({ orderId }) {
  const [last, setLast] = useState('none');
  useOrderEvents(orderId, (event) => setLast(event.status));
  return <p>{last}</p>;
}

beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('order event stream', () => {
  it('parses complete events, keeps a partial tail, and skips comments and junk', () => {
    const first = readEvents(': connected\n\nevent: order\ndata: {"status":"shipped"}\n\n');
    expect(first.events).toEqual([{ status: 'shipped' }]);
    expect(first.rest).toBe('');

    const partial = readEvents('event: order\ndata: {"status":"deliv');
    expect(partial.events).toEqual([]);
    expect(partial.rest).toContain('deliv');
    expect(readEvents(partial.rest + 'ered"}\n\n').events).toEqual([{ status: 'delivered' }]);

    expect(readEvents('data: not json\n\n').events).toEqual([]);
    expect(readEvents('data: {"a":1}\n\ndata: {"a":2}\n\n').events).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it('builds the order service path and escapes the id', () => {
    expect(orderEventsUrl('ord-1')).toBe('/api/orders/ord-1/events');
    expect(orderEventsUrl('a/b c')).toBe('/api/orders/a%2Fb%20c/events');
  });

  it('sends the token in the header and reports each event', async () => {
    localStorage.setItem('marketplace_token', 'tkn');
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      body: body([
        ': connected\n\n',
        'event: order\ndata: {"status":"shipped"}\n\n',
        'event: order\ndata: {"status":"delivered"}\n\n',
      ]),
    }));
    vi.stubGlobal('fetch', fetchMock);
    render(<Live orderId="ord-1" />);
    await waitFor(() => expect(screen.getByText('delivered')).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/orders/ord-1/events');
    expect(options.headers.authorization).toBe('Bearer tkn');
    expect(options.signal).toBeTruthy();
  });

  it('does not open a stream without an order', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<Live orderId={null} />);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText('none')).toBeTruthy();
  });
});
