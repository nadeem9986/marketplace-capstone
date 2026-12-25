import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App.jsx';
import { AuthProvider } from '../src/auth.jsx';

const customer = { id: 'u1', name: 'Asha', role: 'customer' };
const seller = { id: 's1', name: 'Sam', role: 'seller' };
const admin = { id: 'a1', name: 'Admin', role: 'admin' };
const order = { id: 'o1', number: 'ORD-1', customerId: 'u1', status: 'delivered', paymentStatus: 'paid', refundStatus: 'partial', refundedAmount: 300, items: [{ id: 'i1', name: 'Pan', qty: 1, price: 300, status: 'delivered' }, { id: 'i2', name: 'Cup', qty: 1, price: 100, status: 'returned' }], subtotal: 400, tax: 0, shipping: 0, total: 400, history: [] };
const ret = (o = {}) => ({ id: 'r1', number: 'RET-0001', orderId: 'o1', orderNumber: 'ORD-1', amount: 300, reason: 'Arrived damaged', images: [], items: [{ name: 'Pan', qty: 1 }], status: 'requested', ...o });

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
beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

describe('returns', () => {
  it('customer picks a delivered item, gives a reason and photo links', async () => {
    let posted;
    backend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/orders/o1': () => [200, { order }],
      'POST /api/orders/o1/returns': (u, o) => { posted = JSON.parse(o.body); return [201, { return: ret() }]; },
    });
    open('/orders/o1');
    await waitFor(() => screen.getByText('Return items'));
    expect(screen.getByText(/300\.00 refunded/)).toBeTruthy();
    expect(screen.queryByLabelText(/Cup/)).toBeNull(); // already returned, not offered again
    fireEvent.click(screen.getByLabelText(/Pan/));
    fireEvent.change(screen.getByLabelText(/Why are you returning/), { target: { value: 'Arrived damaged' } });
    fireEvent.change(screen.getByLabelText(/Photo links/), { target: { value: 'https://x.test/a.jpg https://x.test/b.jpg' } });
    fireEvent.click(screen.getByRole('button', { name: 'Request return' }));
    await waitFor(() => screen.getByText(/Return requested/));
    expect(posted).toEqual({ items: [{ itemId: 'i1', qty: 1 }], reason: 'Arrived damaged', images: ['https://x.test/a.jpg', 'https://x.test/b.jpg'] });
  });

  it('shows a refund that includes the tax charged on those units', async () => {
    // goods 600, tax 108 on the order: two units back must offer 708, one unit 354
    const taxed = { ...order, items: [{ id: 'i1', name: 'Pan', qty: 2, price: 300, status: 'delivered' }], subtotal: 600, tax: 108, shipping: 50, total: 758, refundStatus: null, refundedAmount: 0 };
    backend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/orders/o1': () => [200, { order: taxed }],
      'POST /api/orders/o1/returns': (u, o) => [201, { return: ret() }],
    });
    open('/orders/o1');
    await waitFor(() => screen.getByText('Return items'));
    fireEvent.click(screen.getByLabelText(/Pan/));
    expect(screen.getByText(/Refund ₹708\.00/)).toBeTruthy();
    expect(screen.getByText(/includes tax/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('How many Pan'), { target: { value: '1' } });
    expect(screen.getByText(/Refund ₹354\.00/)).toBeTruthy();
  });

  it('lets the buyer choose how many of a multi-unit line to send back', async () => {
    const multi = { ...order, items: [{ id: 'i1', name: 'Pan', qty: 2, price: 300, status: 'delivered' }], refundStatus: null, refundedAmount: 0 };
    let posted;
    backend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/orders/o1': () => [200, { order: multi }],
      'POST /api/orders/o1/returns': (u, o) => { posted = JSON.parse(o.body); return [201, { return: ret() }]; },
    });
    open('/orders/o1');
    await waitFor(() => screen.getByText('Return items'));
    fireEvent.click(screen.getByLabelText(/Pan/));
    const howMany = screen.getByLabelText('How many Pan');
    expect(howMany.value).toBe('2');
    expect(screen.getByText(/Refund ₹600\.00/)).toBeTruthy();
    fireEvent.change(howMany, { target: { value: '1' } });
    expect(screen.getByText(/Refund ₹300\.00/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Why are you returning/), { target: { value: 'One of the two was damaged' } });
    fireEvent.click(screen.getByRole('button', { name: 'Request return' }));
    await waitFor(() => screen.getByText(/Return requested/));
    expect(posted.items).toEqual([{ itemId: 'i1', qty: 1 }]);
  });

  it('shows the server error when a return is refused', async () => {
    backend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/orders/o1': () => [200, { order }],
      'POST /api/orders/o1/returns': () => [409, { error: { code: 'WINDOW_CLOSED', message: 'The return window has closed' } }],
    });
    open('/orders/o1');
    await waitFor(() => screen.getByText('Return items'));
    fireEvent.click(screen.getByLabelText(/Pan/));
    fireEvent.change(screen.getByLabelText(/Why are you returning/), { target: { value: 'Too late' } });
    fireEvent.click(screen.getByRole('button', { name: 'Request return' }));
    await waitFor(() => screen.getByText(/return window has closed/));
  });

  it('customer sees their returns with status', async () => {
    backend({ 'GET /api/users/me': () => [200, { user: customer }], 'GET /api/orders/returns/mine': () => [200, { returns: [ret({ status: 'refunded' })] }] });
    open('/returns');
    await waitFor(() => screen.getByText('RET-0001'));
    expect(screen.getByText('Refunded')).toBeTruthy();
  });

  it('seller approves a request with a note', async () => {
    let sent;
    backend({
      'GET /api/users/me': () => [200, { user: seller }],
      'GET /api/orders/returns/mine': () => [200, { returns: [ret()] }],
      'PUT /api/orders/returns/r1/seller': (u, o) => { sent = JSON.parse(o.body); return [200, { return: ret({ status: 'seller_approved' }) }]; },
    });
    open('/seller/returns');
    await waitFor(() => screen.getByText('RET-0001'));
    fireEvent.change(screen.getByLabelText('Note for RET-0001'), { target: { value: 'Sorry' } });
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(sent).toEqual({ decision: 'approve', note: 'Sorry' }));
  });

  it('admin approves, then the refund is requested for that return', async () => {
    const calls = [];
    backend({
      'GET /api/users/me': () => [200, { user: admin }],
      'GET /api/orders/returns/all': () => [200, { returns: [ret({ status: 'seller_approved' })] }],
      'PUT /api/orders/returns/r1/admin': (u, o) => { calls.push(['admin', JSON.parse(o.body)]); return [200, { return: ret({ status: 'approved' }) }]; },
      'POST /api/payments/refund': (u, o) => { calls.push(['refund', JSON.parse(o.body)]); return [201, { refund: {} }]; },
    });
    open('/admin');
    await waitFor(() => screen.getByRole('heading', { name: 'Admin' }));
    fireEvent.click(screen.getByRole('button', { name: 'Returns' }));
    await waitFor(() => screen.getByText('RET-0001'));
    fireEvent.click(screen.getByRole('button', { name: 'Approve and refund' }));
    await waitFor(() => screen.getByText(/approved and refunded/));
    expect(calls[0]).toEqual(['admin', { decision: 'approve' }]);
    expect(calls[1][1]).toMatchObject({ orderId: 'o1', returnId: 'r1' });
  });

  it('admin can retry the refund when approval worked but the refund failed', async () => {
    let n = 0;
    backend({
      'GET /api/users/me': () => [200, { user: admin }],
      'GET /api/orders/returns/all': () => [200, { returns: [ret({ status: 'approved' })] }],
      'POST /api/payments/refund': () => (++n === 1 ? [502, { error: { code: 'X', message: 'Gateway down' } }] : [201, { refund: {} }]),
    });
    open('/admin');
    await waitFor(() => screen.getByRole('heading', { name: 'Admin' }));
    fireEvent.click(screen.getByRole('button', { name: 'Returns' }));
    await waitFor(() => screen.getByRole('button', { name: 'Retry refund' }));
    fireEvent.click(screen.getByRole('button', { name: 'Retry refund' }));
    await waitFor(() => screen.getByText(/Gateway down/));
    fireEvent.click(screen.getByRole('button', { name: 'Retry refund' }));
    await waitFor(() => screen.getByText(/RET-0001 refunded/));
  });
});

describe('disputes and verified reviews', () => {
  it('customer can tick formal complaint and the ticket is sent as a dispute', async () => {
    let posted;
    backend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/support/tickets': () => [200, { tickets: [] }],
      'POST /api/support/tickets': (u, o) => { posted = JSON.parse(o.body); return [201, { ticket: { id: 't1', number: 'TKT-1', subject: 's', status: 'open', messages: [] } }]; },
      'GET /api/support/tickets/t1': () => [200, { ticket: { id: 't1', number: 'TKT-1', subject: 's', status: 'open', messages: [] } }],
    });
    vi.stubGlobal('WebSocket', class { constructor() { this.readyState = 1; } send() {} close() {} });
    open('/support');
    await waitFor(() => screen.getByText('Start a new chat'));
    fireEvent.change(screen.getByLabelText(/Subject/), { target: { value: 'Seller scam' } });
    fireEvent.change(screen.getByLabelText(/What is the problem/), { target: { value: 'Took money, no item' } });
    fireEvent.click(screen.getByLabelText(/formal complaint/));
    fireEvent.click(screen.getByRole('button', { name: 'Start chat' }));
    await waitFor(() => expect(posted.type).toBe('dispute'));
  });

  it('seller sees Disputes, with no formal complaint tickbox', async () => {
    backend({ 'GET /api/users/me': () => [200, { user: seller }], 'GET /api/support/tickets': () => [200, { tickets: [] }] });
    vi.stubGlobal('WebSocket', class { constructor() { this.readyState = 1; } send() {} close() {} });
    open('/support');
    await waitFor(() => screen.getByText('Open a dispute'));
    expect(screen.queryByLabelText(/formal complaint/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Open dispute' })).toBeTruthy();
  });

  it('product page shows a verified purchase badge and the not-purchased message', async () => {
    backend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/products/p1': () => [200, { product: { id: 'p1', name: 'Pan', price: 300, stock: 5, description: 'd', images: [], variants: [], sellerId: 's1', ratingAvg: 5, ratingCount: 1 } }],
      'GET /api/products/p1/reviews': () => [200, { reviews: [{ id: 'r', rating: 5, comment: 'Great pan', verifiedPurchase: true }] }],
      'POST /api/products/p1/reviews': () => [403, { error: { code: 'NOT_PURCHASED', message: 'Only customers who bought this product can review it' } }],
      'GET /api/products/wishlist': () => [200, { products: [] }],
    });
    open('/product/p1');
    await waitFor(() => screen.getByText('Verified purchase'));
    fireEvent.click(screen.getByRole('button', { name: /Submit review|Post review|Send review|Review/ }));
    await waitFor(() => screen.getByText(/Only customers who bought/));
  });
});
