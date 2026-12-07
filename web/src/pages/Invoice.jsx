import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, money } from '../api.js';
import { ErrorNote } from '../components.jsx';

export default function Invoice() {
  const { id } = useParams();
  const [inv, setInv] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { api(`/payments/invoice/${id}`).then((r) => setInv(r.invoice)).catch(setError); }, [id]);
  if (error) return <><ErrorNote error={error} /><Link to={`/orders/${id}`}>Back to order</Link></>;
  if (!inv) return <p>Loading…</p>;
  return (
    <div className="invoice">
      <Link to={`/orders/${id}`}>← Back to order</Link>
      <h1>Invoice {inv.number}</h1>
      <p>Order {inv.orderNumber} · {new Date(inv.issuedAt).toLocaleDateString()} · Payment {inv.paymentId}</p>
      <table>
        <thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Amount</th></tr></thead>
        <tbody>{inv.lines.map((l, i) => <tr key={i}><td>{l.name} {l.variant && `(${l.variant})`}</td><td>{l.qty}</td><td>{money(l.unitPrice)}</td><td>{money(l.amount)}</td></tr>)}</tbody>
      </table>
      <dl className="summary">
        <dt>Items</dt><dd>{money(inv.subtotal)}</dd><dt>Tax</dt><dd>{money(inv.tax)}</dd>
        <dt>Shipping</dt><dd>{inv.shipping === 0 ? 'Free' : money(inv.shipping)}</dd><dt><strong>Total paid</strong></dt><dd><strong>{money(inv.total)}</strong></dd>
      </dl>
      <button onClick={() => window.print()}>Print or save as PDF</button>
    </div>
  );
}
