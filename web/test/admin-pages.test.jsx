import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App.jsx';
import { AuthProvider } from '../src/auth.jsx';

const admin = { id: 'a1', name: 'Admin', role: 'admin' };
const seller = { id: 's1', name: 'Sam', role: 'seller' };
const days = Array.from({ length: 14 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, revenue: i * 100, orders: i, registrations: 0 }));
const report = {
  sales: { totalRevenue: 4200, paidOrders: 6, averageOrderValue: 700, commissionPercent: 10, platformCommission: 420, byDay: days },
  orders: { total: 8, byStatus: { pending: 1, confirmed: 2, shipped: 0, delivered: 4, cancelled: 1 }, unpaid: 1, fulfillmentRate: 66.67 },
  sellers: [{ sellerId: 's1', revenue: 4200, units: 9, orders: 6, fulfillmentRate: 50 }],
  products: { topProducts: [{ productId: 'p1', name: 'Steel Bottle', units: 5, revenue: 2500 }], lowStock: [{ id: 'p2', name: 'Desk Lamp', stock: 2 }], byCategory: [{ category: 'Home', units: 5, revenue: 2500 }] },
  customers: { totalUsers: 4, byRole: { customer: 2, seller: 1 }, pendingSellers: 1, registrationsByDay: days, mostActive: [{ customerId: 'c1', name: 'Asha', orders: 3, spent: 2100 }] },
};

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

describe('admin', () => {
  it('dashboard shows the numbers, charts, low stock and commission', async () => {
    backend({ 'GET /api/users/me': () => [200, { user: admin }], 'GET /api/support/analytics/report': () => [200, { report }] });
    open('/admin');
    await screen.findByText('Paid orders');
    expect(screen.getByText('Steel Bottle')).toBeTruthy();
    expect(screen.getByText(/Desk Lamp: 2 left/)).toBeTruthy();
    expect(screen.getByText(/Commission \(10%\)/)).toBeTruthy();
    expect(screen.getAllByRole('img', { name: 'bar chart' }).length).toBeGreaterThan(3);
  });

  it('approves a pending seller from the users tab', async () => {
    let approved = false; const calls = [];
    backend({
      'GET /api/users/me': () => [200, { user: admin }],
      'GET /api/support/analytics/report': () => [200, { report }],
      'GET /api/users/users': () => [200, { users: [{ id: 's9', name: 'New Seller', email: 'n@x.com', role: 'seller', status: approved ? 'active' : 'pending_approval' }] }],
      'POST /api/users/sellers/s9/approve': () => { calls.push('approve'); approved = true; return [200, { user: {} }]; },
    });
    open('/admin');
    fireEvent.click(await screen.findByRole('button', { name: 'Users and sellers' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve seller' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Deactivate' })).toBeTruthy());
    expect(calls).toEqual(['approve']);
  });

  it("does not offer to deactivate the admin's own account, which the server refuses", async () => {
    backend({
      'GET /api/users/me': () => [200, { user: admin }],
      'GET /api/support/analytics/report': () => [200, { report }],
      'GET /api/users/users': () => [200, { users: [
        { id: 'a1', name: 'Admin', email: 'a@x.com', role: 'admin', status: 'active' },
        { id: 'c1', name: 'Asha', email: 'asha@x.com', role: 'customer', status: 'active' },
      ] }],
    });
    open('/admin');
    fireEvent.click(await screen.findByRole('button', { name: 'Users and sellers' }));
    await waitFor(() => screen.getByText('Asha'));
    // only the other account can be deactivated; the admin's own row says so instead
    expect(screen.getAllByRole('button', { name: 'Deactivate' }).length).toBe(1);
    expect(screen.getByText('This is you')).toBeTruthy();
  });

  it('refuses to save a settings form with a blank field instead of sending zero', async () => {
    let sent = null;
    const settings = { taxPercent: 18, shippingFlat: 50, freeShippingOver: 999, commissionPercent: 10, returnWindowDays: 7 };
    backend({
      'GET /api/users/me': () => [200, { user: admin }],
      'GET /api/support/analytics/report': () => [200, { report }],
      'GET /api/orders/settings': () => [200, { settings }],
      'PUT /api/orders/settings': (u, o) => { sent = JSON.parse(o.body); return [200, { settings: sent }]; },
    });
    open('/admin');
    fireEvent.click(await screen.findByRole('button', { name: 'Platform settings' }));
    // A blank tax box used to be sent as 0, which the order service accepts: every order after
    // that would charge no tax at all.
    fireEvent.change(await screen.findByLabelText(/Tax \(%\)/), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(screen.getByText(/Tax \(%\) must be a number/)).toBeTruthy());
    expect(sent).toBeNull();
  });

  it('saves platform settings as numbers', async () => {
    let sent;
    const settings = { taxPercent: 18, shippingFlat: 50, freeShippingOver: 999, commissionPercent: 10, returnWindowDays: 7 };
    backend({
      'GET /api/users/me': () => [200, { user: admin }],
      'GET /api/support/analytics/report': () => [200, { report }],
      'GET /api/orders/settings': () => [200, { settings }],
      'PUT /api/orders/settings': (u, o) => { sent = JSON.parse(o.body); return [200, { settings: sent }]; },
    });
    open('/admin');
    fireEvent.click(await screen.findByRole('button', { name: 'Platform settings' }));
    fireEvent.change(await screen.findByLabelText(/Tax/), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await screen.findByText(/Saved/);
    expect(sent.taxPercent).toBe(12);
    expect(sent.commissionPercent).toBe(10);
  });

  it('is closed to non-admins', async () => {
    backend({ 'GET /api/users/me': () => [200, { user: seller }] });
    open('/admin');
    await screen.findByText(/for administrators/);
  });
});

describe('seller dashboard', () => {
  it('shows the seller own numbers', async () => {
    backend({
      'GET /api/users/me': () => [200, { user: seller }],
      'GET /api/support/analytics/seller': () => [200, { summary: { revenue: 900, orders: 2, units: 3, fulfillmentRate: 50 }, sales: { byDay: days }, topProducts: [{ name: 'Pan', units: 3, revenue: 900 }] }],
    });
    open('/seller/dashboard');
    await screen.findByText('Your sales');
    expect(screen.getByText('Pan')).toBeTruthy();
  });
});
