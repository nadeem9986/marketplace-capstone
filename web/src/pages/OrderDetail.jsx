import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, money } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorNote } from '../components.jsx';
import { statusLabel } from './Orders.jsx';

const STEPS = ['pending', 'confirmed', 'shipped', 'delivered'];

export default function OrderDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);
  const load = () => api(`/orders/${id}`).then((r) => setOrder(r.order)).catch(setError);
  useEffect(() => { if (user) load(); }, [user, id]);

  if (!user) return <p><Link to="/login">Log in</Link> to see this order.</p>;
  if (error) return <><ErrorNote error={error} /><Link to="/orders">Back to orders</Link></>;
  if (!order) return <p>Loading…</p>;

  const cancellable = order.customerId === user.id && order.items.every((i) => i.status === 'pending' || i.status === 'confirmed' || i.status === 'cancelled') && order.status !== 'cancelled';
  async function cancel() {
    if (!window.confirm('Cancel this order?')) return;
    try { const r = await api(`/orders/${id}/cancel`, { method: 'POST' }); setOrder(r.order); } catch (e) { setError(e); }
  }
  const stepIndex = STEPS.indexOf(order.status);
  return (
    <div>
      <Link to="/orders">← All orders</Link>
      <h1>{order.number}</h1>
      <p>Status: <span className={`badge ${order.status}`}>{statusLabel[order.status]}</span> · Payment: {order.paymentStatus}</p>
      {order.status !== 'cancelled' && (
        <ol className="steps">{STEPS.map((s, i) => <li key={s} className={i <= stepIndex ? 'done' : ''}>{statusLabel[s]}</li>)}</ol>
      )}
      <ul className="lines">
        {order.items.map((i) => (
          <li key={i.id}><div>{i.name} {i.variantLabel && <span className="muted">({i.variantLabel})</span>}<div className="muted">{i.qty} × {money(i.price)} · {statusLabel[i.status]}</div></div><div>{money(i.price * i.qty)}</div></li>
        ))}
      </ul>
      {order.total !== undefined && (
        <dl className="summary">
          <dt>Items</dt><dd>{money(order.subtotal)}</dd><dt>Tax</dt><dd>{money(order.tax)}</dd>
          <dt>Shipping</dt><dd>{order.shipping === 0 ? 'Free' : money(order.shipping)}</dd><dt><strong>Total</strong></dt><dd><strong>{money(order.total)}</strong></dd>
        </dl>
      )}
      {order.shippingAddress && <p>Ship to: {order.shippingAddress.line1}, {order.shippingAddress.city}, {order.shippingAddress.state} {order.shippingAddress.pincode}</p>}
      {order.refundStatus && <p>Refund: {order.refundStatus}</p>}
      {order.history && (<><h2>History</h2><ul>{order.history.map((h, i) => <li key={i}>{new Date(h.at).toLocaleString()}: {statusLabel[h.status]} {h.note && <span className="muted">({h.note})</span>}</li>)}</ul></>)}
      {cancellable && <button onClick={cancel}>Cancel order</button>}
    </div>
  );
}
