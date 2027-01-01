import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorNote } from '../components.jsx';

// The profile screen the brief asks for: details, preferences and saved addresses.
// The user service has had these endpoints all along (GET/PUT /users/me, POST and DELETE
// /users/me/addresses); until now only the checkout form ever sent an address.
const blankAddress = { label: 'Home', line1: '', line2: '', city: '', state: '', pincode: '' };

export default function Account() {
  const { user, loading } = useAuth();
  const [me, setMe] = useState(null);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [prefs, setPrefs] = useState({ orderEmails: false, offers: false });
  const [address, setAddress] = useState(blankAddress);

  useEffect(() => {
    if (!user) return;
    api('/users/me')
      .then((r) => {
        setMe(r.user);
        setName(r.user.name || '');
        setPhone(r.user.phone || '');
        setPrefs({ orderEmails: false, offers: false, ...(r.user.preferences || {}) });
      })
      .catch(setError);
  }, [user]);

  if (loading) return <p>Loading…</p>;
  if (!user) return <p><Link to="/login">Log in</Link> to see your account.</p>;

  async function saveDetails(e) {
    e.preventDefault();
    setError(null); setSaved('');
    try {
      const r = await api('/users/me', { method: 'PUT', body: { name, phone, preferences: prefs } });
      setMe(r.user);
      setSaved('Saved.');
    } catch (err) { setError(err); }
  }

  async function addAddress(e) {
    e.preventDefault();
    setError(null); setSaved('');
    try {
      const r = await api('/users/me/addresses', { method: 'POST', body: address });
      // The user service answers with the address it already holds when the same one is saved
      // twice, so appending blindly put the same row on the page twice.
      setMe((m) => {
        const list = m.addresses || [];
        return { ...m, addresses: list.some((a) => a.id === r.address.id) ? list : [...list, r.address] };
      });
      setAddress(blankAddress);
      setSaved('Address added.');
    } catch (err) { setError(err); }
  }

  async function removeAddress(id) {
    setError(null); setSaved('');
    try {
      await api(`/users/me/addresses/${id}`, { method: 'DELETE' });
      setMe((m) => ({ ...m, addresses: (m.addresses || []).filter((a) => a.id !== id) }));
      setSaved('Address removed.');
    } catch (err) { setError(err); }
  }

  const addresses = (me && me.addresses) || [];
  return (
    <div>
      <h1>Your account</h1>
      <ErrorNote error={error} />
      {saved && <p role="status">{saved}</p>}

      <h2>Details</h2>
      <p className="muted">{me ? `${me.email} · ${me.role}` : 'Loading your details…'}</p>
      <form className="form" onSubmit={saveDetails}>
        <label>Name <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Name" /></label>
        <label>Phone <input value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Phone" /></label>
        <fieldset>
          <legend>Preferences</legend>
          <label><input type="checkbox" checked={Boolean(prefs.orderEmails)} onChange={(e) => setPrefs({ ...prefs, orderEmails: e.target.checked })} /> Email me about my orders</label>
          <label><input type="checkbox" checked={Boolean(prefs.offers)} onChange={(e) => setPrefs({ ...prefs, offers: e.target.checked })} /> Send me offers and new arrivals</label>
        </fieldset>
        <button type="submit">Save changes</button>
      </form>

      <h2>Addresses</h2>
      {addresses.length === 0 && <p>No saved addresses yet.</p>}
      <ul>
        {addresses.map((a) => (
          <li key={a.id}>
            <strong>{a.label}</strong>: {a.line1}{a.line2 ? `, ${a.line2}` : ''}, {a.city}, {a.state} {a.pincode}
            {' '}<button onClick={() => removeAddress(a.id)} aria-label={`Remove ${a.label} address`}>Remove</button>
          </li>
        ))}
      </ul>
      <form className="form" onSubmit={addAddress}>
        <label>Label <input value={address.label} onChange={(e) => setAddress({ ...address, label: e.target.value })} aria-label="Address label" /></label>
        <label>Address line 1 <input value={address.line1} onChange={(e) => setAddress({ ...address, line1: e.target.value })} aria-label="Address line 1" /></label>
        <label>Address line 2 <input value={address.line2} onChange={(e) => setAddress({ ...address, line2: e.target.value })} aria-label="Address line 2" /></label>
        <label>City <input value={address.city} onChange={(e) => setAddress({ ...address, city: e.target.value })} aria-label="City" /></label>
        <label>State <input value={address.state} onChange={(e) => setAddress({ ...address, state: e.target.value })} aria-label="State" /></label>
        <label>Pincode <input value={address.pincode} onChange={(e) => setAddress({ ...address, pincode: e.target.value })} aria-label="Pincode" /></label>
        <button type="submit">Add address</button>
      </form>
    </div>
  );
}
