import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorNote } from '../components.jsx';
import { Bars } from './Admin.jsx';

export default function SellerDashboard() {
  const { user, loading } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { if (user && user.role === 'seller') api('/support/analytics/seller').then(setData).catch(setError); }, [user]);
  if (loading) return <p>Loading…</p>;
  if (!user || user.role !== 'seller') return <p>This page is for sellers.</p>;
  if (error) return <ErrorNote error={error} />;
  if (!data) return <p>Loading…</p>;
  const { summary, sales, topProducts } = data;
  return (
    <div>
      <h1>Your sales</h1>
      <div className="stats">
        <div><strong>{money(summary.revenue)}</strong><span>Revenue</span></div>
        <div><strong>{summary.orders}</strong><span>Orders</span></div>
        <div><strong>{summary.units}</strong><span>Units sold</span></div>
        <div><strong>{summary.fulfillmentRate}%</strong><span>Delivered</span></div>
      </div>
      <h2>Revenue, last 14 days</h2>
      <Bars rows={sales.byDay.slice(-14)} label={(r) => r.date.slice(5)} value={(r) => r.revenue} format={money} />
      <h2>Your best sellers</h2>
      {topProducts.length === 0 ? <p className="muted">No sales yet.</p> : <Bars rows={topProducts} label={(r) => r.name} value={(r) => r.units} format={(v) => `${v} sold`} />}
      <p><Link to="/seller/orders">See incoming orders</Link></p>
    </div>
  );
}
