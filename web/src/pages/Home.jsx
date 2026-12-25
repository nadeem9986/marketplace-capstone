import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, queryString } from '../api.js';
import { ProductCard, ErrorNote } from '../components.jsx';
import { useAuth } from '../auth.jsx';

const FILTERS = ['q', 'category', 'minPrice', 'maxPrice', 'minRating', 'inStock', 'sort', 'page'];

export default function Home() {
  const [params, setParams] = useSearchParams();
  const [categories, setCategories] = useState([]);
  const [result, setResult] = useState(null);
  const [trending, setTrending] = useState([]);
  const [error, setError] = useState(null);
  const [savedIds, setSavedIds] = useState(new Set());
  const { user } = useAuth();

  const filters = Object.fromEntries(FILTERS.map((k) => [k, params.get(k) || '']));
  const key = params.toString();

  useEffect(() => {
    api('/products/categories', { auth: false }).then((r) => setCategories(r.categories)).catch(setError);
    api('/products/trending', { auth: false }).then((r) => setTrending(r.products)).catch(() => {});
  }, []);

  useEffect(() => {
    setError(null);
    api(`/products${queryString(filters)}`, { auth: false }).then(setResult).catch(setError);
  }, [key]);

  // The saved state belongs to the account, not to the grid: loaded once, then reused while filters,
  // sorting and paging move the products under it.
  useEffect(() => {
    if (user?.role !== 'customer') { setSavedIds(new Set()); return; }
    api('/products/wishlist').then((r) => setSavedIds(new Set(r.products.map((p) => p.id)))).catch(() => setSavedIds(new Set()));
  }, [user]);

  function update(changes) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries({ page: '', ...changes })) (v === '' || v === false ? next.delete(k) : next.set(k, v));
    setParams(next);
  }

  const pages = result ? Math.max(1, Math.ceil(result.total / result.limit)) : 1;
  const isFiltering = FILTERS.some((k) => k !== 'page' && filters[k]);

  return (
    <div className="shop">
      <aside className="filters">
        <form onSubmit={(e) => { e.preventDefault(); update({ q: new FormData(e.target).get('q').trim() }); }}>
          <input name="q" placeholder="Search products" defaultValue={filters.q} aria-label="Search" />
          <button>Search</button>
        </form>
        <label>Category
          <select value={filters.category} onChange={(e) => update({ category: e.target.value })}>
            <option value="">All</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.parentId ? '— ' : ''}{c.name}</option>)}
          </select>
        </label>
        <label>Min price <input type="number" min="0" value={filters.minPrice} onChange={(e) => update({ minPrice: e.target.value })} /></label>
        <label>Max price <input type="number" min="0" value={filters.maxPrice} onChange={(e) => update({ maxPrice: e.target.value })} /></label>
        <label>Min rating
          <select value={filters.minRating} onChange={(e) => update({ minRating: e.target.value })}>
            <option value="">Any</option>{[4, 3, 2].map((n) => <option key={n} value={n}>{n}+ stars</option>)}
          </select>
        </label>
        <label><input type="checkbox" checked={filters.inStock === 'true'} onChange={(e) => update({ inStock: e.target.checked ? 'true' : '' })} /> In stock only</label>
        <label>Sort
          <select value={filters.sort} onChange={(e) => update({ sort: e.target.value })}>
            <option value="">Newest</option><option value="price_asc">Price: low to high</option>
            <option value="price_desc">Price: high to low</option><option value="rating">Top rated</option>
          </select>
        </label>
        {isFiltering && <button type="button" onClick={() => setParams({})}>Clear filters</button>}
      </aside>
      <section>
        <h1 className="page-title">{filters.q ? `Results for "${filters.q}"` : 'All products'}</h1>
        <ErrorNote error={error} />
        {!isFiltering && trending.length > 0 && (
          <><h2>Trending</h2><div className="grid">{trending.map((p) => <ProductCard key={p.id} product={p} saved={savedIds.has(p.id)} />)}</div></>
        )}
        {!result && !error && <p>Loading…</p>}
        {result && result.products.length === 0 && <p>No products match. Try fewer filters.</p>}
        {result && <div className="grid">{result.products.map((p) => <ProductCard key={p.id} product={p} saved={savedIds.has(p.id)} />)}</div>}
        {result && pages > 1 && (
          <div className="pager">
            <button disabled={result.page <= 1} onClick={() => update({ page: String(result.page - 1) })}>Previous</button>
            <span>Page {result.page} of {pages}</span>
            <button disabled={result.page >= pages} onClick={() => update({ page: String(result.page + 1) })}>Next</button>
          </div>
        )}
      </section>
    </div>
  );
}
