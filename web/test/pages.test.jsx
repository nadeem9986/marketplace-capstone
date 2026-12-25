import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App.jsx';
import { AuthProvider } from '../src/auth.jsx';

const products = [
  { id: 'p1', name: 'Blue Shirt', price: 499, ratingAvg: 4, ratingCount: 2, inStock: true, images: [] },
  { id: 'p2', name: 'Phone X', price: 20000, ratingAvg: 0, ratingCount: 0, inStock: false, images: [] },
];

function mockBackend(handlers) {
  vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => {
    const key = `${opts.method || 'GET'} ${url.split('?')[0]}`;
    const h = handlers[key];
    if (!h) return { ok: false, status: 404, json: async () => ({ error: { code: 'NOT_FOUND', message: `no mock for ${key}` } }) };
    const [status, body] = h(url, opts);
    return { ok: status < 400, status, json: async () => body };
  }));
}
const shell = (path = '/') => render(<MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter>);

beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

describe('shop page', () => {
  it('lists products, trending, and shows out-of-stock', async () => {
    mockBackend({
      'GET /api/products/categories': () => [200, { categories: [] }],
      'GET /api/products/trending': () => [200, { products: [products[0]] }],
      'GET /api/products': () => [200, { total: 2, page: 1, limit: 12, products }],
    });
    shell();
    await waitFor(() => expect(screen.getAllByText('Blue Shirt').length).toBeGreaterThan(0));
    expect(screen.getByText('Phone X')).toBeTruthy();
    expect(screen.getByText('Out of stock')).toBeTruthy();
    expect(screen.getByText('Trending')).toBeTruthy();
  });

  it('gives the page one h1, and a skip link that points at the main region', async () => {
    mockBackend({
      'GET /api/products/categories': () => [200, { categories: [] }],
      'GET /api/products/trending': () => [200, { products: [] }],
      'GET /api/products': () => [200, { total: 1, page: 1, limit: 12, products: [products[0]] }],
    });
    const { container } = shell();
    await waitFor(() => expect(screen.getByText('Blue Shirt')).toBeTruthy());
    const h1s = container.querySelectorAll('h1');
    expect(h1s.length).toBe(1);
    expect(h1s[0].textContent).toMatch(/All products/);
    const skip = container.querySelector('a.skip-link');
    expect(skip).toBeTruthy();
    expect(skip.getAttribute('href')).toBe('#main');
    const main = container.querySelector('main#main');
    expect(main).toBeTruthy();
    expect(main.getAttribute('tabindex')).toBe('-1');
  });

  it('sends the search words to the backend', async () => {
    const seen = [];
    mockBackend({
      'GET /api/products/categories': () => [200, { categories: [] }],
      'GET /api/products/trending': () => [200, { products: [] }],
      'GET /api/products': (url) => { seen.push(url); return [200, { total: 0, page: 1, limit: 12, products: [] }]; },
    });
    shell();
    await waitFor(() => expect(seen.length).toBeGreaterThan(0));
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'blue' } });
    fireEvent.click(screen.getByText('Search'));
    await waitFor(() => expect(seen.some((u) => u.includes('q=blue'))).toBe(true));
    await waitFor(() => expect(screen.getByText(/No products match/)).toBeTruthy());
  });

  it('shows a friendly error when the backend is down', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
    shell();
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0));
    expect(screen.getAllByRole('alert')[0].textContent).toMatch(/Cannot reach the server/);
  });
});

describe('login', () => {
  it('logs in, stores the token and shows the user name', async () => {
    mockBackend({
      'GET /api/products/categories': () => [200, { categories: [] }],
      'GET /api/products/trending': () => [200, { products: [] }],
      'GET /api/products': () => [200, { total: 0, page: 1, limit: 12, products: [] }],
      'POST /api/users/login': () => [200, { token: 't123', user: { id: 'u1', name: 'Asha', role: 'customer' } }],
    });
    shell('/login');
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.co' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Passw0rd!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
    await waitFor(() => expect(screen.getByText(/Asha \(customer\)/)).toBeTruthy());
    expect(localStorage.getItem('marketplace_token')).toBe('t123');
    expect(screen.getByText('Wishlist')).toBeTruthy();
  });

  it('shows the server message on a wrong password', async () => {
    mockBackend({ 'POST /api/users/login': () => [401, { error: { code: 'INVALID_CREDENTIALS', message: 'Wrong email or password' } }] });
    shell('/login');
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.co' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Wrong email or password'));
  });
});
