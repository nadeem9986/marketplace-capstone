import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, money } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorNote } from '../components.jsx';
import { statusLabel } from './Orders.jsx';
import { payForOrder } from '../pay.js';
import { ReturnForm } from './Returns.jsx';
import { useOrderEvents } from '../orderEvents.js';

const STEPS = ['pending', 'confirmed', 'shipped', 'delivered'];

export default function OrderDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);
  const [paying, setPaying] = useState(false);
  const [notice, setNotice] = useState('');
  const load = () => api(`/orders/${id}`).then((r) => setOrder(r.order)).catch(setError);
  useEffect(() => { if (user) load(); }, [user, id]);
  // The order service pushes a status change here, so the page refreshes its
  // own data instead of waiting for the user to reload.
  useOrderEvents(order && order.id, load);

  if (!user) return <p><Link to="/login">Log in</Link> to see this order.</p>;
  if (error) return <><ErrorNote error={error} /><Link to="/orders">Back to orders</Link></>;
  if (!order) return <p>Loading…</p>;

  const cancellable = order.customerId === user.id && order.items.every((i) => i.status === 'pending' || i.status === 'confirmed' || i.status === 'cancelled') && order.status !== 'cancelled';
  async function cancel() {
    if (!window.confirm('Cancel this order?')) return;
    try { const r = await api(`/orders/${id}/cancel`, { method: 'POST' }); setOrder(r.order); } catch (e) { setError(e); }
  }
  const canPay = order.customerId === user.id && order.status !== 'cancelled' && order.paymentStatus !== 'paid';
  async function pay() {
    setPaying(true); setNotice(''); setError(null);
    try { await payForOrder(order, user); setNotice('Payment received. Thank you!'); await load(); } catch (e) { if (e.message !== 'closed') setError(e); }
    setPaying(false);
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
      {order.total === undefined && order.sellerTotal !== undefined && (
        <dl className="summary">
          {/* A seller's copy of an order carries no order total - that number is the shop's.
              What it does carry is sellerTotal: what this seller is paid for the lines that
              stayed, the same figure the incoming-orders list and the seller report show. */}
          <dt><strong>Your share</strong></dt><dd><strong>{money(order.sellerTotal)}</strong></dd>
        </dl>
      )}
      {order.shippingAddress && <p>Ship to: {order.shippingAddress.line1}, {order.shippingAddress.city}, {order.shippingAddress.state} {order.shippingAddress.pincode}</p>}
      {order.refundStatus && (
        <p className="refund-line">
          {/* "Refund: refunded" is the status word read back at the customer. The line says
              what happened to the money and how much of it came back. */}
          {order.refundStatus === 'refunded'
            ? `Refunded in full: ${money(order.refundedAmount)} back to you.`
            : order.refundStatus === 'partial'
              // A seller's copy of an order has no order total in it - that number is the
              // shop's, not theirs - so there is nothing to compare against and the line
              // read "of ₹NaN".
              ? (order.total === undefined
                ? `Partly refunded: ${money(order.refundedAmount)} back so far.`
                : `Partly refunded: ${money(order.refundedAmount)} of ${money(order.total)} back so far.`)
              : order.refundStatus === 'requested'
                ? 'Refund requested. The money goes back once the shop and the platform approve it.'
                : `Refund: ${order.refundStatus}`}
        </p>
      )}
      {order.history && (<><h2>History</h2><ul>{order.history.map((h, i) => <li key={i}>{new Date(h.at).toLocaleString()}: {statusLabel[h.status]} {h.note && <span className="muted">({h.note})</span>}</li>)}</ul></>)}
      {notice && <p className="note-ok">{notice}</p>}
      {canPay && <button onClick={pay} disabled={paying}>{paying ? 'Processing…' : `Pay ${money(order.total)}`}</button>}
      {/* The invoice endpoint is the customer's (or an admin's). A seller's copy of an order has
          no order total, and offering them the link only led to a "not yours" error. */}
      {order.paymentStatus === 'paid' && order.total !== undefined && <p><Link to={`/orders/${id}/invoice`}>View invoice</Link></p>}
      {order.customerId === user.id && <p><Link to={`/support?orderId=${order.id}`}>Chat with support about this order</Link></p>}
      {order.customerId === user.id && <ReturnForm order={order} onDone={load} />}
      {cancellable && <button onClick={cancel}>Cancel order</button>}
    </div>
  );
}
