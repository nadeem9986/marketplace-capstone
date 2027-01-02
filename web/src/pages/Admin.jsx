import { AdminReturns } from './Returns.jsx';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorNote } from '../components.jsx';

// A simple bar chart made from plain boxes. No chart library needed.
export function Bars({ rows, label, value, format = (v) => v }) {
  const max = Math.max(1, ...rows.map((r) => value(r)));
  return (
    <div className="bars" role="img" aria-label="bar chart">
      {rows.map((r, i) => (
        <div key={i} className="bar-row" title={`${label(r)}: ${format(value(r))}`}>
          <span className="bar-label">{label(r)}</span>
          <span className="bar-track"><span className="bar-fill" style={{ width: `${(value(r) / max) * 100}%` }} /></span>
          <span className="bar-value">{format(value(r))}</span>
        </div>
      ))}
    </div>
  );
}

function Dashboard() {
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { api('/support/analytics/report').then((r) => setReport(r.report)).catch(setError); }, []);
  if (error) return <ErrorNote error={error} />;
  if (!report) return <p>Loading…</p>;
  const { sales, orders, sellers, products, customers } = report;
  const week = sales.byDay.slice(-14);
  return (
    <div>
      <div className="stats">
        <div><strong>{money(sales.totalRevenue)}</strong><span>Revenue</span></div>
        <div><strong>{sales.paidOrders}</strong><span>Paid orders</span></div>
        <div><strong>{money(sales.averageOrderValue)}</strong><span>Average order</span></div>
        <div><strong>{orders.fulfillmentRate}%</strong><span>Delivered</span></div>
        <div><strong>{money(sales.platformCommission)}</strong><span>Commission ({sales.commissionPercent}%)</span></div>
      </div>
      <h2>Revenue, last 14 days</h2>
      <Bars rows={week} label={(r) => r.date.slice(5)} value={(r) => r.revenue} format={money} />
      <h2>Orders by status</h2>
      <Bars rows={Object.entries(orders.byStatus)} label={(r) => r[0]} value={(r) => r[1]} />
      <h2>Best-selling products</h2>
      {products.topProducts.length === 0 ? <p className="muted">No sales yet.</p> : <Bars rows={products.topProducts} label={(r) => r.name} value={(r) => r.units} format={(v) => `${v} sold`} />}
      <h2>Category performance</h2>
      {products.byCategory.length === 0 ? <p className="muted">No sales yet.</p> : <Bars rows={products.byCategory} label={(r) => r.category} value={(r) => r.revenue} format={money} />}
      <h2>Sellers</h2>
      <table><thead><tr><th>Seller</th><th>Revenue</th><th>Units</th><th>Delivered</th></tr></thead>
        <tbody>{sellers.map((s) => <tr key={s.sellerId}><td>{s.sellerId}</td><td>{money(s.revenue)}</td><td>{s.units}</td><td>{s.fulfillmentRate}%</td></tr>)}{sellers.length === 0 && <tr><td colSpan="4">No sales yet.</td></tr>}</tbody></table>
      <h2>Low stock</h2>
      <ul>{products.lowStock.map((p) => <li key={p.id}>{p.name}: {p.stock} left</li>)}{products.lowStock.length === 0 && <li>Nothing is running low.</li>}</ul>
      <h2>Customers</h2>
      <p>{customers.totalUsers} accounts ({customers.byRole.customer} customers, {customers.byRole.seller} sellers). Sellers waiting for approval: {customers.pendingSellers}.</p>
      <h3>New sign-ups, last 14 days</h3>
      <Bars rows={customers.registrationsByDay.slice(-14)} label={(r) => r.date.slice(5)} value={(r) => r.registrations} />
      <h3>Most active customers</h3>
      <ul>{customers.mostActive.map((c) => <li key={c.customerId}>{c.name}: {c.orders} orders, {money(c.spent)}</li>)}{customers.mostActive.length === 0 && <li>No orders yet.</li>}</ul>
    </div>
  );
}

function Users() {
  // The server refuses to let an admin change their own status, so the button on their own row
  // could only ever produce an error. It is not offered there.
  const { user: me } = useAuth();
  const [users, setUsers] = useState(null);
  const [error, setError] = useState(null);
  const load = () => api('/users/users').then((r) => setUsers(r.users)).catch(setError);
  useEffect(() => { load(); }, []);
  async function run(path, method, body) { setError(null); try { await api(path, { method, body }); await load(); } catch (e) { setError(e); } }
  if (!users) return <><ErrorNote error={error} /><p>Loading…</p></>;
  return (
    <div>
      <ErrorNote error={error} />
      <table>
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th /></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td>{u.name}</td><td>{u.email}</td><td>{u.role}</td><td>{u.status}</td>
              <td>
                {u.role === 'seller' && u.status === 'pending_approval' && <button onClick={() => run(`/users/sellers/${u.id}/approve`, 'POST')}>Approve seller</button>}
                {u.status === 'active' && u.id !== (me && me.id) && <button onClick={() => run(`/users/users/${u.id}/status`, 'PATCH', { status: 'deactivated' })}>Deactivate</button>}
                {u.status === 'deactivated' && u.id !== (me && me.id) && <button onClick={() => run(`/users/users/${u.id}/status`, 'PATCH', { status: 'active' })}>Activate</button>}
                {u.id === (me && me.id) && <span className="muted">This is you</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const SETTING_FIELDS = [['taxPercent', 'Tax (%)'], ['shippingFlat', 'Shipping charge (Rs)'], ['freeShippingOver', 'Free shipping over (Rs)'], ['commissionPercent', 'Platform commission (%)'], ['returnWindowDays', 'Return window (days)']];
// The same ranges the order service enforces. A blank field used to be sent as 0 and the
// service accepts 0 for every one of these, so clearing the tax box quietly set tax to
// nothing on every order after it, and clearing the free-shipping box made shipping free
// for everyone.
const SETTING_RULES = { taxPercent: [0, 50], shippingFlat: [0, 5000], freeShippingOver: [0, 1e7], commissionPercent: [0, 60], returnWindowDays: [0, 90] };
function Settings() {
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => { api('/orders/settings').then((r) => setForm(r.settings)).catch(setError); }, []);
  async function save(e) {
    e.preventDefault(); setError(null); setSaved(false);
    const body = {};
    for (const [k, label] of SETTING_FIELDS) {
      const raw = String(form[k] ?? '').trim();
      const n = Number(raw);
      const [lo, hi] = SETTING_RULES[k];
      if (raw === '' || !Number.isFinite(n) || n < lo || n > hi) {
        setError({ message: `${label} must be a number from ${lo} to ${hi}. Nothing was saved.` });
        return;
      }
      body[k] = n;
    }
    try { const r = await api('/orders/settings', { method: 'PUT', body }); setForm(r.settings); setSaved(true); } catch (err) { setError(err); }
  }
  if (!form) return <><ErrorNote error={error} /><p>Loading…</p></>;
  return (
    <form onSubmit={save} className="form">
      <ErrorNote error={error} />
      {SETTING_FIELDS.map(([k, label]) => <label key={k}>{label} <input type="number" step="any" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></label>)}
      <button type="submit">Save settings</button>
      {saved && <p className="note-ok">Saved. New orders use these settings.</p>}
    </form>
  );
}

function Catalogue() {
  const [products, setProducts] = useState(null);
  const [categories, setCategories] = useState([]);
  const [name, setName] = useState('');
  const [error, setError] = useState(null);
  const load = () => Promise.all([api('/products?limit=50'), api('/products/categories')]).then(([p, c]) => { setProducts(p.products); setCategories(c.categories); }).catch(setError);
  useEffect(() => { load(); }, []);
  async function run(fn) { setError(null); try { await fn(); await load(); } catch (e) { setError(e); } }
  if (!products) return <><ErrorNote error={error} /><p>Loading…</p></>;
  return (
    <div>
      <ErrorNote error={error} />
      <h2>Categories</h2>
      <ul>{categories.map((c) => <li key={c.id}>{c.name} <button onClick={() => run(() => api(`/products/categories/${c.id}`, { method: 'DELETE' }))}>Delete</button></li>)}</ul>
      <form onSubmit={(e) => { e.preventDefault(); run(() => api('/products/categories', { method: 'POST', body: { name } }).then(() => setName(''))); }} className="chat-form">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New category name" aria-label="New category name" />
        <button type="submit">Add category</button>
      </form>
      <h2>Product moderation</h2>
      <p className="muted">Remove listings that break the rules.</p>
      <ul className="lines">{products.map((p) => <li key={p.id}><div><Link to={`/product/${p.id}`}>{p.name}</Link><div className="muted">{money(p.price)}</div></div><button onClick={() => window.confirm(`Remove ${p.name}?`) && run(() => api(`/products/${p.id}`, { method: 'DELETE' }))}>Remove</button></li>)}</ul>
    </div>
  );
}

const TABS = { dashboard: ['Dashboard', Dashboard], users: ['Users and sellers', Users], settings: ['Platform settings', Settings], catalogue: ['Catalogue', Catalogue], returns: ['Returns', AdminReturns] };

export default function Admin() {
  const { user, loading } = useAuth();
  const [tab, setTab] = useState('dashboard');
  if (loading) return <p>Loading…</p>;
  if (!user || user.role !== 'admin') return <p>This page is for administrators.</p>;
  const Tab = TABS[tab][1];
  return (
    <div>
      <h1>Admin</h1>
      <p>{Object.entries(TABS).map(([k, [label]]) => <button key={k} onClick={() => setTab(k)} disabled={tab === k}>{label}</button>)}</p>
      <Tab />
    </div>
  );
}
