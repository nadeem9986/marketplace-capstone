import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorNote } from '../components.jsx';

// A seller's own catalogue: add a product, change its price or stock, take it out of the shop.
export default function SellerProducts() {
  const { user, loading } = useAuth();
  const [mine, setMine] = useState(null);
  const [categories, setCategories] = useState([]);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(null);
  const addImages = useRef(null);
  const editImages = useRef(null);

  function load() {
    api('/products/seller/mine').then((r) => setMine(r.products)).catch(setError);
    api('/products/categories', { auth: false }).then((r) => setCategories(r.categories)).catch(() => {});
  }
  useEffect(() => { if (user && user.role === 'seller') load(); }, [user]);

  if (loading) return <p>Loading…</p>;
  if (!user || user.role !== 'seller') return <p>This page is for sellers.</p>;

  // A picture from the seller's own computer: read it, post it, and put the URL the service
  // hands back into the image links box, so the rest of the form does not change.
  async function uploadPicture(e, ref) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    setError(null); setNotice('');
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('The file could not be read'));
        reader.readAsDataURL(file);
      });
      const r = await api('/products/images', { method: 'POST', body: { filename: file.name, contentType: file.type, base64: dataUrl } });
      const box = ref.current;
      if (box) box.value = [box.value.trim(), r.image.url].filter(Boolean).join('\n');
      setNotice(`${file.name} uploaded. Save the product to keep it.`);
    } catch (err) { setError(err); }
  }

  async function add(e) {
    e.preventDefault();
    setError(null); setNotice('');
    const f = new FormData(e.target);
    const size = String(f.get('variantSize') || '').trim();
    const color = String(f.get('variantColor') || '').trim();
    const body = {
      name: f.get('name'),
      description: f.get('description') || '',
      price: Number(f.get('price')),
      categoryId: f.get('categoryId'),
    };
    const links = String(f.get('images') || '').split(/\s+/).filter(Boolean);
    if (links.length) body.images = links.slice(0, 8);
    if (size || color) body.variants = [{ size, color, stock: Number(f.get('variantStock') || 0) }];
    else body.stock = Number(f.get('stock') || 0);
    try {
      await api('/products', { method: 'POST', body });
      e.target.reset();
      setNotice('Product added.');
      load();
    } catch (err) { setError(err); }
  }

  async function save(e, p) {
    e.preventDefault();
    setError(null); setNotice('');
    const f = new FormData(e.target);
    const body = { name: f.get('name'), price: Number(f.get('price')) };
    const links = String(f.get('images') || '').split(/\s+/).filter(Boolean);
    if (links.length) body.images = links.slice(0, 8);
    if (!p.variants || p.variants.length === 0) {
      // An empty stock box became 0, which took the product off sale without a word. 0 is a
      // real number a seller may want, so an empty box is refused instead of guessed at.
      const raw = String(f.get('stock') ?? '').trim();
      const n = Number(raw);
      if (raw === '' || !Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
        setError({ message: 'Stock must be a whole number, 0 or more. Nothing was saved.' });
        return;
      }
      body.stock = n;
    }
    try {
      await api(`/products/${p.id}`, { method: 'PUT', body });
      setEditing(null);
      setNotice('Saved.');
      load();
    } catch (err) { setError(err); }
  }

  async function remove(p) {
    if (!window.confirm(`Remove ${p.name} from the shop?`)) return;
    setError(null); setNotice('');
    try {
      await api(`/products/${p.id}`, { method: 'DELETE' });
      setNotice('Removed from the shop.');
      load();
    } catch (err) { setError(err); }
  }

  const stockOf = (p) => (p.variants && p.variants.length ? p.variants.reduce((a, v) => a + v.stock, 0) : p.stock);

  return (
    <div>
      <h1>My products</h1>
      <ErrorNote error={error} />
      {notice && <p role="status" className="note-ok">{notice}</p>}

      <form onSubmit={add} className="stack narrow wide">
        <h2>Add a product</h2>
        <label>Name <input name="name" required minLength="2" maxLength="120" /></label>
        <label>Description <textarea name="description" rows="2" maxLength="5000" /></label>
        <label>Picture from your computer <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Upload a picture" onChange={(e) => uploadPicture(e, addImages)} /></label>
        <label>Image links <textarea name="images" ref={addImages} rows="2" placeholder="https://... one per line" /></label>
        <label>Price <input name="price" type="number" min="1" step="1" required /></label>
        <label>Category
          <select name="categoryId" required defaultValue="">
            <option value="" disabled>Pick one</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>Stock <input name="stock" type="number" min="0" step="1" defaultValue="0" /></label>
        <p className="muted">Optional: sell it in sizes or colours instead of a single stock number.</p>
        <label>Size <input name="variantSize" maxLength="30" placeholder="M" /></label>
        <label>Colour <input name="variantColor" maxLength="30" placeholder="Blue" /></label>
        <label>Stock for that option <input name="variantStock" type="number" min="0" step="1" placeholder="0" /></label>
        <button>Add product</button>
      </form>

      <h2>In your shop</h2>
      {mine && mine.length === 0 && <p>You have no products yet. Add the first one above.</p>}
      <ul className="lines">
        {(mine || []).map((p) => (
          <li key={p.id}>
            {editing === p.id ? (
              <form onSubmit={(e) => save(e, p)} className="stack narrow">
                <label>Name <input name="name" defaultValue={p.name} required minLength="2" /></label>
                <label>Price <input name="price" type="number" min="1" defaultValue={p.price} required /></label>
                <label>Picture from your computer <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Upload a picture" onChange={(e) => uploadPicture(e, editImages)} /></label>
                <label>Image links <textarea name="images" ref={editImages} rows="2" defaultValue={(p.images || []).join('\n')} placeholder="https://... one per line" /></label>
                {(!p.variants || p.variants.length === 0) && <label>Stock <input name="stock" type="number" min="0" defaultValue={p.stock} /></label>}
                <div><button>Save</button> <button type="button" className="link" onClick={() => setEditing(null)}>Cancel</button></div>
              </form>
            ) : (
              <div>
                <Link to={`/product/${p.id}`}>{p.name}</Link>
                <div className="muted">{money(p.price)} · {stockOf(p)} in stock{p.variants && p.variants.length ? ` (${p.variants.length} option${p.variants.length > 1 ? 's' : ''})` : ''}</div>
              </div>
            )}
            <div>
              <button onClick={() => setEditing(p.id)}>Edit</button>{' '}
              <button className="link" onClick={() => remove(p)}>Remove</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
