import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App.jsx';
import { AuthProvider } from '../src/auth.jsx';

const customer = { id: 'u1', name: 'Asha', role: 'customer' };
const agent = { id: 's1', name: 'Agent', role: 'support' };
const sum = (o = {}) => ({ id: 't1', number: 'TKT-0001', subject: 'Late order', orderId: null, status: 'open', customerId: 'u1', customerName: 'Asha', assignedTo: null, assignedName: null, lastMessage: 'Where is it?', ...o });
const msg = (o = {}) => ({ id: 'm1', senderRole: 'customer', senderName: 'Asha', text: 'Where is it?', at: new Date().toISOString(), ...o });

let sockets;
class FakeSocket {
  constructor(url) { this.url = url; this.readyState = 1; this.sent = []; sockets.push(this); }
  send(d) { this.sent.push(JSON.parse(d)); }
  close() { this.readyState = 3; }
}
const push = (ev) => act(() => { sockets.forEach((s) => s.onmessage && s.onmessage({ data: JSON.stringify(ev) })); });

function backend(handlers) {
  vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => {
    const h = handlers[`${opts.method || 'GET'} ${url.split('?')[0]}`];
    if (!h) return { ok: false, status: 404, json: async () => ({ error: { code: 'NOT_FOUND', message: `no mock for ${opts.method || 'GET'} ${url}` } }) };
    const [status, body] = h(url, opts);
    return { ok: status < 400, status, json: async () => body };
  }));
}
const open = (path) => {
  localStorage.setItem('marketplace_token', 't');
  return render(<MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter>);
};
beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); sockets = []; vi.stubGlobal('WebSocket', FakeSocket); });

describe('support chat', () => {
  it('customer starts a chat and the form sends subject and message', async () => {
    let posted;
    backend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/support/tickets': () => [200, { tickets: [] }],
      'POST /api/support/tickets': (u, o) => { posted = JSON.parse(o.body); return [201, { ticket: { ...sum(), messages: [msg()] } }]; },
      'GET /api/support/tickets/t1': () => [200, { ticket: { ...sum(), messages: [msg()] } }],
    });
    open('/support');
    fireEvent.change(await screen.findByLabelText(/Subject/), { target: { value: 'Late order' } });
    fireEvent.change(screen.getByLabelText(/What is the problem/), { target: { value: 'Where is it?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start chat' }));
    await screen.findByText(/TKT-0001: Late order/);
    expect(posted).toEqual({ subject: 'Late order', message: 'Where is it?', type: 'support' });
  });

  it('a second tap while the ticket is being created does not open a second one', async () => {
    const posted = [];
    let release;
    const pending = new Promise((resolve) => { release = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => {
      const method = opts.method || 'GET';
      if (method === 'GET' && url === '/api/users/me') return { ok: true, status: 200, json: async () => ({ user: customer }) };
      if (method === 'GET' && url === '/api/support/tickets') return { ok: true, status: 200, json: async () => ({ tickets: [] }) };
      if (method === 'POST' && url === '/api/support/tickets') {
        posted.push(JSON.parse(opts.body));
        await pending; // still in flight while the second tap lands
        return { ok: true, status: 201, json: async () => ({ ticket: { ...sum(), messages: [msg()] } }) };
      }
      return { ok: false, status: 404, json: async () => ({ error: { code: 'NOT_FOUND', message: `no mock for ${method} ${url}` } }) };
    }));
    open('/support');
    fireEvent.change(await screen.findByLabelText(/Subject/), { target: { value: 'Late order' } });
    fireEvent.change(screen.getByLabelText(/What is the problem/), { target: { value: 'Where is it?' } });
    const button = screen.getByRole('button', { name: 'Start chat' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(posted).toHaveLength(1));
    release();
    await act(async () => { await pending; });
    expect(posted).toHaveLength(1);
  });

  it('shows history, receives a live reply, and sends over the socket', async () => {
    backend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/support/tickets/t1': () => [200, { ticket: { ...sum(), messages: [msg()] } }],
    });
    open('/support/t1');
    await screen.findByText('Where is it?');
    await push({ type: 'message', ticket: sum({ status: 'in_progress' }), message: msg({ id: 'm2', senderRole: 'support', text: 'On its way' }) });
    await screen.findByText('On its way');
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Thanks' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(sockets[0].sent).toEqual([{ type: 'send', ticketId: 't1', text: 'Thanks' }]);
  });

  it('agent dashboard lists chats, shows a live new-chat alert, and can resolve', async () => {
    let resolved = false;
    const t = () => sum({ status: resolved ? 'resolved' : 'open' });
    backend({
      'GET /api/users/me': () => [200, { user: agent }],
      'GET /api/support/tickets': () => [200, { tickets: [t()] }],
      'GET /api/support/tickets/t1': () => [200, { ticket: { ...t(), messages: [msg()] } }],
      'POST /api/support/tickets/t1/resolve': () => { resolved = true; return [200, { ticket: { ...t(), messages: [msg()] } }]; },
    });
    open('/agent');
    fireEvent.click(await screen.findByText(/TKT-0001: Late order/));
    await push({ type: 'ticket:new', ticket: sum({ id: 't2', subject: 'Refund please' }), message: msg() });
    await screen.findByText(/New chat: Refund please/);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark resolved' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Mark resolved' })).toBeNull());
  });

  it('a customer cannot use the agent dashboard', async () => {
    backend({ 'GET /api/users/me': () => [200, { user: customer }] });
    open('/agent');
    await screen.findByText(/for support staff/);
  });
});
