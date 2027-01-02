import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App.jsx';
import { AuthProvider } from '../src/auth.jsx';

const seller = { id: 's1', name: 'Demo Seller', role: 'seller' };
const pan = { id: 'p1', name: 'Frying Pan', price: 1299, stock: 8, variants: [], status: 'active' };
const tee = { id: 'p2', name: 'Cotton Tee', price: 499, stock: 5, variants: [{ id: 'v1', size: 'M', color: 'Blue', stock: 5 }], status: 'active' };
const categories = [{ id: 'c1', name: 'Home & Kitchen', parentId: null }, { id: 'c2', name: 'Fashion', parentId: null }];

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

describe('seller products', () => {
  it('lists the seller own products with price and stock', async () => {
    backend({
      'GET /api/users/me': () => [200, { user: seller }],
      'GET /api/products/seller/mine': () => [200, { products: [pan, tee] }],
      'GET /api/products/categories': () => [200, { categories }],
    });
    open();
    await waitFor(() => expect(screen.getByText('Frying Pan')).toBeTruthy());
    expect(screen.getByText(/8 in stock/)).toBeTruthy();
    expect(screen.getByText(/5 in stock \(1 option\)/)).toBeTruthy();
  });

  it('adds a product with a variant through the API', async () => {    let sent = null;
    backend({
      'GET /api/users/me': () => [200, { user: seller }],
      'GET /api/products/seller/mine': () => [200, { products: [pan] }],
      'GET /api/products/categories': () => [200, { categories }],
      'POST /api/products': (u, o) => { sent = JSON.parse(o.body); return [201, { product: { ...pan, id: 'p9' } }]; },
    });
    open();
    await waitFor(() => expect(screen.getByText('Frying Pan')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Cotton Tee' } });
    fireEvent.change(screen.getByLabelText('Price'), { target: { value: '499' } });
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'c2' } });
    fireEvent.change(screen.getByLabelText('Size'), { target: { value: 'M' } });
    fireEvent.change(screen.getByLabelText('Stock for that option'), { target: { value: '4' } });
    fireEvent.click(screen.getByText('Add product'));
    await waitFor(() => expect(sent).toBeTruthy());
    expect(sent.name).toBe('Cotton Tee');
    expect(sent.price).toBe(499);
    expect(sent.categoryId).toBe('c2');
    expect(sent.variants).toEqual([{ size: 'M', color: '', stock: 4 }]);
    expect(sent.stock).toBeUndefined();
    await waitFor(() => expect(screen.getByText('Product added.')).toBeTruthy());
  });

  it('edits a price and removes a listing', async () => {
    let put = null;
    let deleted = false;
    backend({
      'GET /api/users/me': () => [200, { user: seller }],
      'GET /api/products/seller/mine': () => [200, { products: [pan] }],
      'GET /api/products/categories': () => [200, { categories }],
      'PUT /api/products/p1': (u, o) => { put = JSON.parse(o.body); return [200, { product: { ...pan, price: 999 } }]; },
      'DELETE /api/products/p1': () => { deleted = true; return [204, null]; },
    });
    vi.stubGlobal('confirm', () => true);
    open();
    await waitFor(() => expect(screen.getByText('Frying Pan')).toBeTruthy());
    fireEvent.click(screen.getByText('Edit'));
    fireEvent.change(screen.getAllByLabelText('Price')[1], { target: { value: '999' } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(put).toBeTruthy());
    expect(put.price).toBe(999);
    fireEvent.click(screen.getByText('Remove'));
    await waitFor(() => expect(deleted).toBe(true));
  });

  it('tells a customer that the page is for sellers', async () => {
    backend({ 'GET /api/users/me': () => [200, { user: { id: 'u1', name: 'Asha', role: 'customer' } }] });
    open();
    await waitFor(() => expect(screen.getByText('This page is for sellers.')).toBeTruthy());
  });
});

describe('a picture from the seller computer', () => {
  it('uploads the file and puts the URL the service returns into the image links box', async () => {
    let posted;
    backend({
      'GET /api/users/me': () => [200, { user: seller }],
      'GET /api/products/seller/mine': () => [200, { products: [] }],
      'GET /api/products/categories': () => [200, { categories: [{ id: 'c1', name: 'Shirts' }] }],
      'POST /api/products/images': (u, o) => { posted = JSON.parse(o.body); return [201, { image: { id: 'img1', url: '/api/products/images/img1', contentType: 'image/png', bytes: 68 } }]; },
    });
    open();
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'shirt.png', { type: 'image/png' });
    const input = await screen.findByLabelText('Upload a picture');
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(posted).toBeTruthy());
    expect(posted.filename).toBe('shirt.png');
    expect(posted.contentType).toBe('image/png');
    expect(String(posted.base64)).toMatch(/^data:image\/png;base64,/);
    await waitFor(() => expect(document.querySelector('textarea[name=images]').value).toBe('/api/products/images/img1'));
  });
});

describe('a blank stock box', () => {
  it('is refused instead of saving the product as out of stock', async () => {
    const calls = [];
    backend({
      'GET /api/users/me': () => [200, { user: seller }],
      'GET /api/products/seller/mine': () => [200, { products: [pan] }],
      'GET /api/products/categories': () => [200, { categories }],
      'PUT /api/products/p1': (u, o) => { calls.push(JSON.parse(o.body)); return [200, { product: pan }]; },
    });
    open();
    await waitFor(() => screen.getByText('Frying Pan'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    const stock = await screen.findByDisplayValue('8');
    fireEvent.change(stock, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => screen.getByText(/Stock must be a whole number/));
    expect(calls).toEqual([]);
  });
});
