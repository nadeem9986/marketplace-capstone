import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, money } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorNote } from '../components.jsx';

export function Summary({ summary }) {
  return (
    <dl className="summary">
      <dt>Items</dt><dd>{money(summary.subtotal)}</dd>
      <dt>Tax</dt><dd>{money(summary.tax)}</dd>
      <dt>Shipping</dt><dd>{summary.shipping === 0 ? 'Free' : money(summary.shipping)}</dd>
      <dt><strong>Total</strong></dt><dd><strong>{money(summary.total)}</strong></dd>
    </dl>
  );
}

export default function Cart() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [cart, setCart] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = () => api('/orders/cart').then(setCart).catch(setError);
  useEffect(() => { if (user) load(); }, [user]);

  if (loading) return <p>Loading…</p>;
  if (!user) return <p><Link to="/login">Log in</Link> to use your cart.</p>;
  if (user.role !== 'customer') return <p>Only customers have a cart.</p>;

  async function change(item, qty) {
    setError(null);
    try { setCart(await api(`/orders/cart/items/${item.id}`, { method: 'PUT', body: { qty } })); } catch (e) { setError(e); }
  }
  async function remove(item) {
    setError(null);
    try { setCart(await api(`/orders/cart/items/${item.id}`, { method: 'DELETE' })); } catch (e) { setError(e); }
  }
  async function placeOrder(e) {
    e.preventDefault(); setError(null); setBusy(true);
    const f = new FormData(e.target);
    const shippingAddress = Object.fromEntries(['line1', 'line2', 'city', 'state', 'pincode', 'phone'].map((k) => [k, String(f.get(k) || '')]));
    try {
      const r = await api('/orders', { method: 'POST', body: { shippingAddress } });
      navigate(`/orders/${r.order.id}`);
    } catch (err) { setError(err); load(); } finally { setBusy(false); }
  }

  if (!cart) return <><ErrorNote error={error} /><p>Loading…</p></>;
  const blocked = cart.items.some((i) => i.problem);
  return (
    <div>
      <h1>Your cart</h1>
      <ErrorNote error={error} />
      {cart.items.length === 0 ? <p>Your cart is empty. <Link to="/">Go shopping</Link></p> : (
        <>
          <ul className="lines">
            {cart.items.map((i) => (
              <li key={i.id}>
                <div><Link to={`/product/${i.productId}`}>{i.name}</Link> {i.variantLabel && <span className="muted">({i.variantLabel})</span>}
                  <div>{money(i.price)} each</div>
                  {i.problem === 'LOW_STOCK' && <div className="out">Only {i.available} left. Lower the quantity.</div>}
                  {i.problem === 'REMOVED' && <div className="out">No longer sold. Remove it.</div>}
                </div>
                <div className="qty">
                  <button aria-label={`Fewer ${i.name}`} disabled={i.qty <= 1} onClick={() => change(i, i.qty - 1)}>−</button>
                  <span>{i.qty}</span>
                  <button aria-label={`More ${i.name}`} disabled={i.qty >= 20 || (typeof i.available === 'number' && i.qty >= i.available)} onClick={() => change(i, i.qty + 1)}>+</button>
                  <button className="link" onClick={() => remove(i)}>Remove</button>
                </div>
              </li>
            ))}
          </ul>
          <Summary summary={cart.summary} />
          <form onSubmit={placeOrder} className="stack narrow wide">
            <h2>Shipping address</h2>
            <label>Address line 1 <input name="line1" required /></label>
            <label>Address line 2 <input name="line2" /></label>
            <label>City <input name="city" required /></label>
            <label>State <input name="state" required /></label>
            <label>Pincode <input name="pincode" required pattern="\d{6}" title="6 digits" /></label>
            <label>Phone <input name="phone" /></label>
            <button disabled={busy || blocked}>{busy ? 'Placing order…' : 'Place order'}</button>
            {blocked && <p className="muted">Fix the items marked above first.</p>}
          </form>
        </>
      )}
    </div>
  );
}
