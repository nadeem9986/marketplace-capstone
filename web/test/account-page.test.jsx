import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App.jsx';
import { AuthProvider } from '../src/auth.jsx';

// The account screen talks to the user service directly, so the mock is that service.
const customer = {
  id: 'u1', name: 'Asha', email: 'asha@demo.local', role: 'customer', phone: '',
  preferences: { orderEmails: true, offers: false },
  addresses: [{ id: 'a1', label: 'Home', line1: '12 MG Road', line2: '', city: 'Bengaluru', state: 'KA', pincode: '560001' }],
};

function backend(handlers) {
  vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => {
    const key = `${opts.method || 'GET'} ${url.split('?')[0]}`;
    const h = handlers[key];
    if (!h) return { ok: false, status: 404, json: async () => ({ error: { code: 'NOT_FOUND', message: `no mock for ${key}` } }) };
    const [status, body] = h(url, opts);
    return { ok: status < 400, status, json: async () => body };
  }));
}
const open = () => {
  localStorage.setItem('marketplace_token', 't');
  return render(<MemoryRouter initialEntries={['/account']}><AuthProvider><App /></AuthProvider></MemoryRouter>);
};

beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

describe('account page', () => {
  it('shows the details, preferences and saved addresses the user service holds', async () => {
    backend({ 'GET /api/users/me': () => [200, { user: customer }] });
    open();
    expect(await screen.findByText(/asha@demo.local · customer/)).toBeTruthy();
    expect(screen.getByLabelText('Name').value).toBe('Asha');
    expect(screen.getByLabelText('Email me about my orders').checked).toBe(true);
    expect(screen.getByLabelText('Send me offers and new arrivals').checked).toBe(false);
    expect(screen.getByText(/12 MG Road/)).toBeTruthy();
  });

  it('saves a new name, phone and preference together', async () => {
    let put;
    backend({
      'GET /api/users/me': () => [200, { user: customer }],
      'PUT /api/users/me': (u, o) => { put = JSON.parse(o.body); return [200, { user: { ...customer, ...put } }]; },
    });
    open();
    await screen.findByText(/asha@demo.local/);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Asha Rao' } });
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '9999999999' } });
    fireEvent.click(screen.getByLabelText('Send me offers and new arrivals'));
    fireEvent.click(screen.getByText('Save changes'));
    await screen.findByRole('status');
    expect(put).toEqual({ name: 'Asha Rao', phone: '9999999999', preferences: { orderEmails: true, offers: true } });
  });

  it('saving the same address twice leaves one row on the page', async () => {
    backend({
      'GET /api/users/me': () => [200, { user: customer }],
      // The service answers with the address it already holds, as it does for a repeat save.
      'POST /api/users/me/addresses': () => [201, { address: { id: 'a1', label: 'Home', line1: '12 MG Road', line2: '', city: 'Bengaluru', state: 'KA', pincode: '560001' } }],
    });
    open();
    await screen.findByText('Home');
    fireEvent.change(screen.getByLabelText('Address line 1'), { target: { value: '12 MG Road' } });
    fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Bengaluru' } });
    fireEvent.change(screen.getByLabelText('State'), { target: { value: 'KA' } });
    fireEvent.change(screen.getByLabelText('Pincode'), { target: { value: '560001' } });
    fireEvent.click(screen.getByText('Add address'));
    await waitFor(() => expect(screen.getByText('Address added.')).toBeTruthy());
    fireEvent.click(screen.getByText('Add address'));
    await waitFor(() => expect(screen.getAllByLabelText('Remove Home address')).toHaveLength(1));
  });

  it('adds an address and removes it again', async () => {
    let posted; let removed;
    backend({
      'GET /api/users/me': () => [200, { user: customer }],
      'POST /api/users/me/addresses': (u, o) => { posted = JSON.parse(o.body); return [201, { address: { ...posted, id: 'a2' } }]; },
      'DELETE /api/users/me/addresses/a2': () => { removed = true; return [200, { removed: true }]; },
    });
    open();
    await screen.findByText(/12 MG Road/);
    fireEvent.change(screen.getByLabelText('Address label'), { target: { value: 'Office' } });
    fireEvent.change(screen.getByLabelText('Address line 1'), { target: { value: '5 Residency Rd' } });
    fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Bengaluru' } });
    fireEvent.change(screen.getByLabelText('State'), { target: { value: 'KA' } });
    fireEvent.change(screen.getByLabelText('Pincode'), { target: { value: '560025' } });
    fireEvent.click(screen.getByText('Add address'));
    expect(await screen.findByText(/5 Residency Rd/)).toBeTruthy();
    expect(posted).toMatchObject({ label: 'Office', line1: '5 Residency Rd', pincode: '560025' });

    fireEvent.click(screen.getByLabelText('Remove Office address'));
    await waitFor(() => expect(screen.queryByText(/5 Residency Rd/)).toBeNull());
    expect(removed).toBe(true);
  });
});
