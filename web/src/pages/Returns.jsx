import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorNote } from '../components.jsx';

export const returnLabel = {
  requested: 'Waiting for the seller', seller_approved: 'Seller agreed, waiting for admin', seller_rejected: 'Seller said no, waiting for admin',
  approved: 'Approved, refund pending', rejected: 'Rejected', refunded: 'Refunded',
};

function ReturnRow({ r, children }) {
  return (
    <li className="return-row">
      <div>
        <strong>{r.number}</strong> · order <Link to={`/orders/${r.orderId}`}>{r.orderNumber || r.orderId}</Link> · {money(r.amount)}
        <div className="muted">{r.items.map((i) => `${i.qty} × ${i.name}`).join(', ')}</div>
        <div>Reason: {r.reason}</div>
        {r.images && r.images.length > 0 && <div className="muted">Photos: {r.images.map((u, n) => <a key={u} href={u} target="_blank" rel="noreferrer">{n + 1} </a>)}</div>}
        {r.sellerNote && <div className="muted">Seller note: {r.sellerNote}</div>}
        {r.adminNote && <div className="muted">Admin note: {r.adminNote}</div>}
      </div>
      <div><span className={`badge ${r.status}`}>{returnLabel[r.status] || r.status}</span>{children}</div>
    </li>
  );
}

// On the order page: pick delivered items, choose how many of each to send back, say why, add up to 3 photo links.
export function ReturnForm({ order, onDone }) {
  const [picked, setPicked] = useState({});
  const [howMany, setHowMany] = useState({});
  const [reason, setReason] = useState('');
  const [images, setImages] = useState('');
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  // A second tap while the request was out asked for the same return twice. The server refuses
  // the second with "a return was already requested", so the person saw an error after a
  // return that had in fact gone through. The ref holds the guard for taps that land before
  // React has re-rendered the disabled button.
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const left = (i) => i.qty - (i.returnedQty || 0);
  const eligible = order.items.filter((i) => i.status === 'delivered' && left(i) > 0);
  if (eligible.length === 0) return null;
  const qtyOf = (i) => {
    const wanted = Number(howMany[i.id] === undefined ? left(i) : howMany[i.id]);
    return Number.isInteger(wanted) && wanted >= 1 && wanted <= left(i) ? wanted : left(i);
  };
  // The server refunds the goods and the tax that was charged on them, so the figure shown here
  // has to include that tax or the page promises less than the customer will get.
  const taxRate = order.subtotal > 0 ? order.tax / order.subtotal : 0;
  const refundFor = (item, qty) => item.price * qty * (1 + taxRate);
  async function submit(e) {
    e.preventDefault();
    if (sending.current) return;
    setError(null); setNotice('');
    const items = eligible.filter((i) => picked[i.id]).map((i) => ({ itemId: i.id, qty: qtyOf(i) }));
    if (items.length === 0) { setError({ message: 'Pick at least one item to send back.' }); return; }
    const links = images.split(/\s+/).filter(Boolean);
    sending.current = true; setBusy(true);
    try {
      await api(`/orders/${order.id}/returns`, { method: 'POST', body: { items, reason, images: links } });
      setNotice('Return requested. The seller will review it.'); setPicked({}); setHowMany({}); setReason(''); setImages(''); if (onDone) onDone();
    } catch (err) { setError(err); } finally { sending.current = false; setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="form">
      <h2>Return items</h2>
      <p className="muted">Pick what you want to send back, and how many. Items can be returned for a few days after delivery.</p>
      {eligible.map((i) => (
        <div key={i.id}>
          <label>
            <input type="checkbox" checked={!!picked[i.id]} onChange={(e) => setPicked({ ...picked, [i.id]: e.target.checked })} /> {i.name} ({i.qty} × {money(i.price)})
          </label>
          {picked[i.id] && left(i) > 1 && (
            <label>How many <input type="number" min="1" max={left(i)} value={howMany[i.id] === undefined ? left(i) : howMany[i.id]} onChange={(e) => setHowMany({ ...howMany, [i.id]: e.target.value })} aria-label={`How many ${i.name}`} /> of {left(i)}</label>
          )}
          {picked[i.id] && <div className="muted">Refund {money(refundFor(i, qtyOf(i)))} <span>(includes tax)</span></div>}
        </div>
      ))}
      <label>Why are you returning it? <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} required /></label>
      <label>Photo links (optional, up to 3, separated by spaces) <input value={images} onChange={(e) => setImages(e.target.value)} placeholder="https://..." /></label>
      <ErrorNote error={error} />
      {notice && <p className="note-ok">{notice}</p>}
      <button type="submit" disabled={busy}>Request return</button>
    </form>
  );
}

// Customer: all my return requests.
export function MyReturns() {
  const { user, loading } = useAuth();
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { if (user) api('/orders/returns/mine').then((r) => setList(r.returns)).catch(setError); }, [user]);
  if (loading) return <p>Loading…</p>;
  if (!user) return <p><Link to="/login">Log in</Link> to see your returns.</p>;
  return (
    <div>
      <h1>My returns</h1>
      <ErrorNote error={error} />
      {list && list.length === 0 && <p>You have no return requests. Start one from a delivered order.</p>}
      <ul className="lines">{(list || []).map((r) => <ReturnRow key={r.id} r={r} />)}</ul>
    </div>
  );
}

// Seller: review returns for my products.
export function SellerReturns() {
  const { user, loading } = useAuth();
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  const [notes, setNotes] = useState({});
  const load = () => api('/orders/returns/mine').then((r) => setList(r.returns)).catch(setError);
  useEffect(() => { if (user) load(); }, [user]);
  if (loading) return <p>Loading…</p>;
  if (!user || user.role !== 'seller') return <p>This page is for sellers.</p>;
  async function decide(r, decision) {
    setError(null);
    try { await api(`/orders/returns/${r.id}/seller`, { method: 'PUT', body: { decision, note: notes[r.id] || '' } }); await load(); } catch (e) { setError(e); }
  }
  return (
    <div>
      <h1>Return requests</h1>
      <p className="muted">Say yes or no. The admin makes the final decision and sends the refund.</p>
      <ErrorNote error={error} />
      {list && list.length === 0 && <p>No return requests for your products.</p>}
      <ul className="lines">
        {(list || []).map((r) => {
          // A return can hold items from more than one seller, and it stays open until all of
          // them answer. The seller who already agreed was shown the buttons again and got
          // "You already reviewed this return" for pressing one.
          const mine = r.sellerDecisions && r.sellerDecisions[user.id];
          return (
            <ReturnRow key={r.id} r={r}>
              {!mine && r.status === 'requested' && (
                <div>
                  <input aria-label={`Note for ${r.number}`} placeholder="Note (optional)" value={notes[r.id] || ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
                  <button onClick={() => decide(r, 'approve')}>Approve</button> <button onClick={() => decide(r, 'reject')}>Reject</button>
                </div>
              )}
              {mine && r.status === 'requested' && <p className="muted">You agreed. Waiting for the other seller.</p>}
            </ReturnRow>
          );
        })}
      </ul>
    </div>
  );
}

// Admin tab: final decision, then the refund.
export function AdminReturns() {
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const load = () => api('/orders/returns/all').then((r) => setList(r.returns)).catch(setError);
  useEffect(() => { load(); }, []);
  async function refund(r) {
    await api('/payments/refund', { method: 'POST', body: { orderId: r.orderId, returnId: r.id, reason: `Return ${r.number}` } });
  }
  async function approve(r) {
    setError(null); setNotice('');
    try {
      await api(`/orders/returns/${r.id}/admin`, { method: 'PUT', body: { decision: 'approve' } });
      await refund(r); setNotice(`${r.number} approved and refunded.`);
    } catch (e) { setError(e); }
    load();
  }
  async function retry(r) {
    setError(null); setNotice('');
    try { await refund(r); setNotice(`${r.number} refunded.`); } catch (e) { setError(e); }
    load();
  }
  async function reject(r) {
    setError(null);
    try { await api(`/orders/returns/${r.id}/admin`, { method: 'PUT', body: { decision: 'reject', note: window.prompt('Why are you rejecting it?') || '' } }); } catch (e) { setError(e); }
    load();
  }
  return (
    <div>
      <h2>Returns</h2>
      <ErrorNote error={error} />
      {notice && <p className="note-ok">{notice}</p>}
      {list && list.length === 0 && <p>No returns yet.</p>}
      <ul className="lines">
        {(list || []).map((r) => (
          <ReturnRow key={r.id} r={r}>
            {['seller_approved', 'seller_rejected', 'requested'].includes(r.status) && <div><button onClick={() => approve(r)}>Approve and refund</button> <button onClick={() => reject(r)}>Reject</button></div>}
            {r.status === 'approved' && <div><button onClick={() => retry(r)}>Retry refund</button></div>}
          </ReturnRow>
        ))}
      </ul>
    </div>
  );
}
