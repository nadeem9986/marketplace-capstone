// Saving a product has to be visible: the product page used to offer "Add to wishlist" even after the
// product was saved, and the grid said nothing at all, so a save looked like it had done nothing.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App.jsx';
import { AuthProvider } from '../src/auth.jsx';

const product = { id: 'p1', name: 'Blue Shirt', price: 499, ratingAvg: 4, ratingCount: 2, inStock: true, images: [], variants: [] };
const customer = { id: 'u1', name: 'Cus', email: 'c@x.co', role: 'customer' };

function mockBackend(handlers) {
  vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => {
    const key = `${opts.method || 'GET'} ${url.split('?')[0]}`;
    const h = handlers[key];
    if (!h) return { ok: false, status: 404, json: async () => ({ error: { code: 'NOT_FOUND', message: `no mock for ${key}` } }) };
    const [status, body] = h(url, opts);
    return { ok: status < 400, status, json: async () => body };
  }));
}
const shell = (path) => render(<MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter>);

beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); localStorage.setItem('marketplace_token', 't'); });

describe('a saved product says so', () => {
  it('shows Remove from wishlist on the product page when it is already saved', async () => {
    mockBackend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/products/p1': () => [200, { product }],
      'GET /api/products/p1/reviews': () => [200, { reviews: [] }],
      'GET /api/products/p1/related': () => [200, { products: [] }],
      'GET /api/products/wishlist': () => [200, { products: [product] }],
    });
    shell('/product/p1');
    await waitFor(() => expect(screen.getByRole('button', { name: /remove from wishlist/i })).toBeTruthy());
    expect(screen.queryByRole('button', { name: /^add to wishlist$/i })).toBeNull();
  });

  it('saves from the product page, then offers to remove it', async () => {
    let saved = false;
    mockBackend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/products/p1': () => [200, { product }],
      'GET /api/products/p1/reviews': () => [200, { reviews: [] }],
      'GET /api/products/p1/related': () => [200, { products: [] }],
      'GET /api/products/wishlist': () => [200, { products: saved ? [product] : [] }],
      'PUT /api/products/wishlist/p1': () => { saved = true; return [204, null]; },
      'DELETE /api/products/wishlist/p1': () => { saved = false; return [204, null]; },
    });
    shell('/product/p1');
    const add = await screen.findByRole('button', { name: /^add to wishlist$/i });
    fireEvent.click(add);
    await waitFor(() => expect(screen.getByRole('button', { name: /remove from wishlist/i })).toBeTruthy());
    expect(screen.getByText(/saved to your wishlist/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /remove from wishlist/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /^add to wishlist$/i })).toBeTruthy());
    expect(screen.getByText(/removed from your wishlist/i)).toBeTruthy();
  });

  it('marks a saved product on the grid, through filters as well', async () => {
    mockBackend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/products/categories': () => [200, { categories: [] }],
      'GET /api/products/trending': () => [200, { products: [] }],
      'GET /api/products': () => [200, { total: 1, page: 1, limit: 12, products: [product] }],
      'GET /api/products/wishlist': () => [200, { products: [product] }],
    });
    shell('/?minPrice=100&sort=price_asc');
    await waitFor(() => expect(screen.getByText(/saved/i)).toBeTruthy());
    expect(screen.getByText('Blue Shirt')).toBeTruthy();
  });

  it('a remove that fails says why instead of doing nothing', async () => {
    let listed = [product];
    mockBackend({
      'GET /api/users/me': () => [200, { user: customer }],
      'GET /api/products/wishlist': () => [200, { products: listed }],
      // The server says the product is not on the list after all.
      'DELETE /api/products/wishlist/p1': () => [404, { error: { code: 'NOT_FOUND', message: 'Not in your wishlist' } }],
    });
    shell('/wishlist');
    await waitFor(() => expect(screen.getByText('Blue Shirt')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.getByText(/Not in your wishlist/)).toBeTruthy());
    listed = [];
  });
});
