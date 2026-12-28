import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorNote } from '../components.jsx';
import { statusLabel } from './Orders.jsx';

const NEXT = { confirmed: 'shipped', shipped: 'delivered' };

export default function SellerOrders() {
  const { user, loading } = useAuth();
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState(null);
  const load = () => api('/orders/seller/mine').then((r) => setOrders(r.orders)).catch(setError);
  useEffect(() => { if (user && user.role === 'seller') load(); }, [user]);

  if (loading) return <p>Loading…</p>;
  if (!user || user.role !== 'seller') return <p><Link to="/login">Log in</Link> as a seller to see incoming orders.</p>;
  async function move(order, status) {
    setError(null);
    try { await api(`/orders/${order.id}/seller-status`, { method: 'PUT', body: { status } }); load(); } catch (e) { setError(e); }
  }
  return (
    <div>
      <h1>Incoming orders</h1>
      <ErrorNote error={error} />
      {orders && orders.length === 0 && <p>No paid orders yet.</p>}
      <ul className="lines">
        {(orders || []).map((o) => {
          // A refunded order has no next step: the money is back with the customer, so the
          // server refuses to ship it. The button is not offered here instead of being
          // pressed and answered with an error.
          const refunded = o.refundStatus === 'refunded';
          const next = refunded ? null : o.items.map((i) => NEXT[i.status]).find(Boolean);
          return (
            <li key={o.id}>
              <div>
                <strong>{o.number}</strong> <span className={`badge ${o.status}`}>{statusLabel[o.status]}</span>
                {refunded && <span className="badge refunded">Refunded</span>}
                <ul>{o.items.map((i) => <li key={i.id}>{i.qty} × {i.name} {i.variantLabel && `(${i.variantLabel})`} · {statusLabel[i.status]}</li>)}</ul>
                <div className="muted">Ship to {o.shippingAddress.city}, {o.shippingAddress.pincode}</div>
              </div>
              <div>{money(o.sellerTotal)} {next && <button onClick={() => move(o, next)}>Mark {next}</button>}</div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
