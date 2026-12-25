// A host that will not carry a WebSocket upgrade (a static host) must not leave the chat frozen.
// With no socket the ticket page asks for the conversation every few seconds instead.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TicketChat from '../src/pages/TicketChat.jsx';

const customer = { id: 'u1', name: 'Asha', role: 'customer' };
const msg = (id, text) => ({ id, senderRole: 'support', senderName: 'Agent', text, at: new Date().toISOString() });
const ticket = (messages) => ({ id: 't1', number: 'TKT-0001', subject: 'Late order', status: 'open', customerId: 'u1', customerName: 'Asha', type: 'support', messages });

let messages;

beforeEach(() => {
  messages = [msg('m1', 'Where is it?')];
  localStorage.setItem('marketplace_token', 't');
  // No WebSocket at all, which is what a browser gets when the host refuses the upgrade.
  vi.stubGlobal('WebSocket', undefined);
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ticket: ticket([...messages]) }) })));
});

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('a ticket with no live socket', () => {
  it('shows a reply that arrives later, without a reload', async () => {
    vi.useFakeTimers();
    render(<MemoryRouter><TicketChat id="t1" user={customer} /></MemoryRouter>);
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText('Where is it?')).toBeTruthy();
    expect(screen.queryByText('A replacement lid is on its way.')).toBeNull();

    // support answers; the page does not reload
    messages = [...messages, msg('m2', 'A replacement lid is on its way.')];
    await act(async () => { vi.advanceTimersByTime(5100); });
    await act(async () => { await Promise.resolve(); });

    expect(screen.getByText('A replacement lid is on its way.')).toBeTruthy();
  });

  it('does not re-render the conversation when nothing has changed', async () => {
    vi.useFakeTimers();
    render(<MemoryRouter><TicketChat id="t1" user={customer} /></MemoryRouter>);
    await act(async () => { await Promise.resolve(); });
    const before = global.fetch.mock.calls.length;
    await act(async () => { vi.advanceTimersByTime(5100); });
    await act(async () => { await Promise.resolve(); });
    // it did ask again, and the same one message is still on screen exactly once
    expect(global.fetch.mock.calls.length).toBeGreaterThan(before);
    expect(screen.getAllByText('Where is it?').length).toBe(1);
  });
});
