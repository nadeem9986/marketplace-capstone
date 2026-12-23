import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App.jsx';
import { AuthProvider } from '../src/auth.jsx';

const seller = { id: 's1', name: 'Demo Seller', role: 'seller' };
const pan = { id: 'p1', name: 'Frying Pan', price: 1299, stock: 8, variants: [], images: ['https://img.example/pan.jpg'], status: 'active' };
const categories = [{ id: 'c1', name: 'Home & Kitchen', parentId: null }];

function backend(handlers) {
  vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => {
    const h = handlers[`${opts.method || 'GET'} ${url.split('?')[0]}`];
    if (!h) return { ok: false, status: 404, json: async () => ({ error: { code: 'NOT_FOUND', message: `no mock for ${opts.method || 'GET'} ${url}` } }) };
    const [status, body] = h(url, opts);
    return { ok: status < 400, status, json: async () => body };
  }));
}
const open = () => {
  localStorage.setItem('marketplace_token', 't');
  return render(<MemoryRouter initialEntries={['/seller/products']}><AuthProvider><App /></AuthProvider></MemoryRouter>);
};
beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

describe('product images', () => {
  it('sends the image links typed into the add form, and drops the blanks', async () => {
    let sent = null;
    backend({
      'GET /api/users/me': () => [200, { user: seller }],
      'GET /api/products/seller/mine': () => [200, { products: [pan] }],
      'GET /api/products/categories': () => [200, { categories }],
      'POST /api/products': (u, o) => { sent = JSON.parse(o.body); return [201, { product: { ...pan, id: 'p9' } }]; },
    });
    open();
    await waitFor(() => expect(screen.getByText('Frying Pan')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Steel Pan' } });
    fireEvent.change(screen.getByLabelText('Price'), { target: { value: '899' } });
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'c1' } });
    fireEvent.change(screen.getByLabelText('Image links'), { target: { value: 'https://img.example/a.jpg\n\nhttps://img.example/b.jpg' } });
    fireEvent.click(screen.getByText('Add product'));
    await waitFor(() => expect(sent).toBeTruthy());
    expect(sent.images).toEqual(['https://img.example/a.jpg', 'https://img.example/b.jpg']);
  });

  it('keeps the existing images when the edit form is saved without touching them', async () => {
    let put = null;
    backend({
      'GET /api/users/me': () => [200, { user: seller }],
      'GET /api/products/seller/mine': () => [200, { products: [pan] }],
      'GET /api/products/categories': () => [200, { categories }],
      'PUT /api/products/p1': (u, o) => { put = JSON.parse(o.body); return [200, { product: { ...pan, price: 999 } }]; },
    });
    open();
    await waitFor(() => expect(screen.getByText('Frying Pan')).toBeTruthy());
    fireEvent.click(screen.getByText('Edit'));
    fireEvent.change(screen.getAllByLabelText('Price')[1], { target: { value: '999' } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(put).toBeTruthy());
    expect(put.images).toEqual(['https://img.example/pan.jpg']);
    expect(put.price).toBe(999);
  });
});
