import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorNote } from '../components.jsx';

export const statusLabel = { pending: 'Pending', confirmed: 'Confirmed', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled', returned: 'Returned' };
// The detail page explains where a refund has got to; the list said nothing, so a customer
// whose order was cancelled after paying, or whose return went through, saw the price and no
// sign that any of it was coming back.
const refundText = { requested: 'Refund requested', partial: 'Partly refunded', refunded: 'Refunded' };

export default function Orders() {
  const { user, loading } = useAuth();
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { if (user) api('/orders').then((r) => setOrders(r.orders)).catch(setError); }, [user]);
  if (loading) return <p>Loading…</p>;
  if (!user) return <p><Link to="/login">Log in</Link> to see your orders.</p>;
  return (
    <div>
      <h1>Your orders</h1>
      <ErrorNote error={error} />
      {orders && orders.length === 0 && <p>No orders yet. <Link to="/">Start shopping</Link></p>}
      <ul className="lines">
        {(orders || []).map((o) => (
          <li key={o.id}>
            <div><Link to={`/orders/${o.id}`}>{o.number}</Link><div className="muted">{new Date(o.createdAt).toLocaleDateString()} · {o.items.length} item(s)</div></div>
            <div><span className={`badge ${o.status}`}>{statusLabel[o.status]}</span> {money(o.total)}{o.refundStatus && <span className="muted"> · {refundText[o.refundStatus] || 'Refund'}</span>}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}
