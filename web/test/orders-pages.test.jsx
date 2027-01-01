import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App.jsx';
import { AuthProvider } from '../src/auth.jsx';

const customer = { id: 'u1', name: 'Asha', role: 'customer' };
const summary = { subtotal: 900, tax: 162, shipping: 50, total: 1112 };
const line = { id: 'c1', productId: 'p1', name: 'Pan', price: 300, qty: 3, available: 10, problem: null, variantLabel: '' };

function backend(handlers) {
  vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => {
    const h = handlers[`${opts.method || 'GET'} ${url.split('?')[0]}`];
    if (!h) return { ok: false, status: 404, json: async () => ({ error: { code: 'NOT_FOUND', message: `no mock for ${opts.method || 'GET'} ${url}` } }) };
    const [status, body] = h(url, opts);
    return { ok: status < 400, status, json: async () => body };
  }));
}
const open = (path, role = customer) => {
  localStorage.setItem('marketplace_token', 't');
  return render(<MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter>);
};
beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

describe('cart', () => {
  it('shows lines with totals, and changes quantity through the API', async () => {
    const calls = [];
    backend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/orders/cart': () => [200, { items: [line], summary }],
      'PUT /api/orders/cart/items/c1': (u, o) => { calls.push(JSON.parse(o.body)); return [200, { items: [{ ...line, qty: 4 }], summary: { ...summary, total: 1416, shipping: 0 } }]; },
    });
    open('/cart');
    await waitFor(() => expect(screen.getByText('Pan')).toBeTruthy());
    expect(screen.getByText('₹1,112.00')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('More Pan'));
    await waitFor(() => expect(screen.getByText('₹1,416.00')).toBeTruthy());
    expect(calls).toEqual([{ qty: 4 }]);
    expect(screen.getByText('Free')).toBeTruthy();
  });

  it('blocks checkout when an item is low on stock', async () => {
    backend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/orders/cart': () => [200, { items: [{ ...line, problem: 'LOW_STOCK', available: 1 }], summary }],
    });
    open('/cart');
    await waitFor(() => expect(screen.getByText(/Only 1 left/)).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Place order' }).disabled).toBe(true);
  });

  it('places the order and goes to the order page', async () => {
    let posted;
    backend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/orders/cart': () => [200, { items: [line], summary }],
      'POST /api/orders': (u, o) => { posted = JSON.parse(o.body); return [201, { order: { id: 'o1' } }]; },
      'GET /api/orders/o1': () => [200, { order: { id: 'o1', number: 'ORD-1', customerId: 'u1', status: 'pending', paymentStatus: 'unpaid', items: [{ id: 'i1', name: 'Pan', qty: 3, price: 300, status: 'pending' }], subtotal: 900, tax: 162, shipping: 50, total: 1112, history: [] } }],
    });
    open('/cart');
    await waitFor(() => screen.getByLabelText('Address line 1'));
    for (const [label, value] of [['Address line 1', '12 MG Road'], ['City', 'Bengaluru'], ['State', 'Karnataka'], ['Pincode', '560001']]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    await waitFor(() => expect(screen.getByText('ORD-1')).toBeTruthy());
    expect(posted.shippingAddress.pincode).toBe('560001');
    expect(screen.getByText('Cancel order')).toBeTruthy();
  });
});

describe('seller orders', () => {
  it('lets a seller mark confirmed items as shipped', async () => {
    let moved;
    backend({
      'GET /api/users/me': () => [200, { user: { id: 's1', name: 'Sam', role: 'seller' } }],
      'GET /api/orders/seller/mine': () => [200, { orders: [{ id: 'o1', number: 'ORD-1', status: 'confirmed', sellerTotal: 500, shippingAddress: { city: 'Pune', pincode: '411001' }, items: [{ id: 'i1', name: 'Shirt', qty: 1, status: 'confirmed' }] }] }],
      'PUT /api/orders/o1/seller-status': (u, o) => { moved = JSON.parse(o.body); return [200, { order: {} }]; },
    });
    open('/seller/orders');
    await waitFor(() => screen.getByText('Mark shipped'));
    fireEvent.click(screen.getByText('Mark shipped'));
    await waitFor(() => expect(moved).toEqual({ status: 'shipped' }));
  });
});

describe('payment', () => {
  it('pays in practice mode and shows the invoice link', async () => {
    let paid = false; const calls = [];
    const order = () => ({ id: 'o1', number: 'ORD-1', customerId: 'u1', status: paid ? 'confirmed' : 'pending', paymentStatus: paid ? 'paid' : 'unpaid', items: [{ id: 'i1', name: 'Pan', price: 300, qty: 1, status: 'pending' }], ...summary, history: [] });
    backend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/orders/o1': () => [200, { order: order() }],
      'POST /api/payments/create': () => { calls.push('create'); return [200, { mode: 'mock', amountPaise: 111200 }]; },
      'POST /api/payments/mock-pay': () => { calls.push('mock-pay'); paid = true; return [200, { status: 'paid' }]; },
    });
    open('/orders/o1');
    fireEvent.click(await screen.findByRole('button', { name: /Pay/ }));
    await screen.findByText(/Payment received/);
    expect(calls).toEqual(['create', 'mock-pay']);
    expect(await screen.findByText('View invoice')).toBeTruthy();
  });
});

describe('the customer order list', () => {
  it('says when the money is coming back, so a cancelled order is not just a price', async () => {
    const line = { id: 'i1', name: 'Pan', qty: 1, status: 'cancelled', price: 300 };
    backend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/orders': () => [200, { orders: [
        { id: 'o1', number: 'ORD-1', status: 'cancelled', paymentStatus: 'paid', total: 300, refundStatus: 'requested', refundedAmount: 0, createdAt: '2026-12-30T10:00:00Z', items: [line] },
        { id: 'o2', number: 'ORD-2', status: 'delivered', paymentStatus: 'paid', total: 500, createdAt: '2026-12-29T10:00:00Z', items: [{ ...line, id: 'i2', status: 'delivered', price: 500 }] },
      ] }],
    });
    open('/orders');
    await waitFor(() => expect(screen.getByText('ORD-1')).toBeTruthy());
    expect(screen.getByText(/Refund requested/)).toBeTruthy();
    // The order that needs no refund says nothing about one.
    const plain = screen.getByText('ORD-2').closest('li');
    expect(plain.textContent).not.toMatch(/Refund/);
  });
});

describe('the invoice link', () => {
  it('is offered to the customer who paid and not to a seller, whose copy is not theirs to open', async () => {
    const seller = { id: 's1', name: 'Ravi', role: 'seller' };
    const item = { id: 'i1', name: 'Gold Watch', qty: 1, status: 'confirmed', sellerId: 's1', price: 5000 };
    const paid = { id: 'o1', number: 'ORD-1', status: 'confirmed', paymentStatus: 'paid', items: [item], createdAt: '2026-12-30T10:00:00Z' };
    backend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/orders/o1': () => [200, { order: { ...paid, subtotal: 5000, tax: 900, shipping: 0, total: 5900 } }],
    });
    open('/orders/o1');
    await waitFor(() => expect(screen.getByText('ORD-1')).toBeTruthy());
    expect(screen.getByText('View invoice')).toBeTruthy();
    cleanup();

    backend({
      'GET /api/users/me': () => [200, { user: seller }],
      // What the order service sends a seller: their lines and their figure, no order total.
      'GET /api/orders/o1': () => [200, { order: { ...paid, sellerTotal: 5000 } }],
    });
    open('/orders/o1', seller);
    await waitFor(() => expect(screen.getByText('ORD-1')).toBeTruthy());
    expect(screen.queryByText('View invoice')).toBeNull();
  });
});

describe('a token that has expired', () => {
  it('drops the signed-in name instead of leaving every page failing', async () => {
    backend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/orders': () => [401, { error: { code: 'UNAUTHORIZED', message: 'Not signed in' } }],
    });
    open('/orders');
    await waitFor(() => expect(screen.getByText('Log out')).toBeTruthy());
    // The orders call answers 401: the token is gone, so the header has to stop claiming a
    // signed-in customer.
    await waitFor(() => expect(screen.getAllByText('Log in').length).toBeGreaterThan(0));
    expect(screen.queryByText('Log out')).toBeNull();
  });
});

describe('a seller opening one order', () => {
  it('sees the money that is theirs and no broken figure when part of it was refunded', async () => {
    const seller = { id: 's1', name: 'Ravi', role: 'seller' };
    const kept = { id: 'i1', name: 'Gold Watch', qty: 1, status: 'delivered', sellerId: 's1', price: 5000 };
    const sentBack = { id: 'i2', name: 'Pan', qty: 1, status: 'returned', sellerId: 's1', price: 1000 };
    backend({
      'GET /api/users/me': () => [200, { user: seller }],
      'GET /api/orders/o1': () => [200, { order: {
        id: 'o1', number: 'ORD-1', status: 'delivered', paymentStatus: 'paid', items: [kept, sentBack],
        // What the server sends: only the lines that stayed, so the pan is not in it.
        sellerTotal: 5000, refundStatus: 'partial', refundedAmount: 1000,
        shippingAddress: { city: 'Bengaluru', pincode: '560001' },
      } }],
    });
    open('/orders/o1', seller);
    await waitFor(() => expect(screen.getByText('ORD-1')).toBeTruthy());
    // A seller's copy of an order has no order total - it is the shop's number, not theirs -
    // so the refund line must not print "of ₹NaN", and the page has to say what they are
    // paid: the net figure the list and the report use.
    expect(document.body.textContent).not.toMatch(/NaN/);
    expect(screen.getByText('Your share').closest('dt').nextElementSibling.textContent).toBe('₹5,000.00');
  });
});

describe('seller incoming orders', () => {
  it('offers no ship step on an order that was refunded, and says why', async () => {
    const seller = { id: 's1', name: 'Ravi', role: 'seller' };
    const item = { id: 'i1', name: 'Gold Watch', qty: 1, status: 'confirmed', sellerId: 's1' };
    const order = (over) => ({ id: 'o1', number: 'ORD-1', status: 'confirmed', paymentStatus: 'paid', items: [item], sellerTotal: 5000, shippingAddress: { city: 'Bengaluru', pincode: '560001' }, ...over });
    backend({
      'GET /api/users/me': () => [200, { user: seller }],
      'GET /api/orders/seller/mine': () => [200, { orders: [
        order({ id: 'o2', number: 'ORD-2', refundStatus: 'refunded', refundedAmount: 5000 }),
        order({}),
      ] }],
    });
    open('/seller/orders', seller);
    await waitFor(() => expect(screen.getByText('ORD-2')).toBeTruthy());
    // The refunded one says so, and only the order still to be shipped offers the button.
    expect(screen.getByText('Refunded')).toBeTruthy();
    expect(screen.getAllByText(/Mark shipped/)).toHaveLength(1);
  });
});
