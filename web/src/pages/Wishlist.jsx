import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ProductCard, ErrorNote } from '../components.jsx';

export default function Wishlist() {
  const { user, loading } = useAuth();
  const [products, setProducts] = useState(null);
  const [error, setError] = useState(null);
  const load = () => api('/products/wishlist').then((r) => setProducts(r.products)).catch(setError);
  useEffect(() => { if (user) load(); }, [user]);

  if (loading) return <p>Loading…</p>;
  if (!user) return <p><Link to="/login">Log in</Link> to see your wishlist.</p>;
  // A remove that fails said nothing at all: the row stayed and the person could not tell
  // whether the tap had registered. Say what went wrong, and read the list back either way,
  // because the server may have removed it and failed on the way out.
  async function remove(id) {
    setError(null);
    try { await api(`/products/wishlist/${id}`, { method: 'DELETE' }); } catch (err) { setError(err); }
    load();
  }
  return (
    <div>
      <h1>Your wishlist</h1>
      <ErrorNote error={error} />
      {products && products.length === 0 && <p>Nothing saved yet.</p>}
      <div className="grid">
        {(products || []).map((p) => (
          <div key={p.id}><ProductCard product={p} saved /><button onClick={() => remove(p.id)}>Remove</button></div>
        ))}
      </div>
    </div>
  );
}
