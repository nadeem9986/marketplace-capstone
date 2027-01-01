import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorNote } from '../components.jsx';
import { useLive } from '../live.js';
import TicketChat, { statusText } from './TicketChat.jsx';

// Customer: list of my tickets and a form to start a new chat.
export function Support() {
  const { user, loading } = useAuth();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [tickets, setTickets] = useState(null);
  const [error, setError] = useState(null);
  const [subject, setSubject] = useState(params.get('orderId') ? 'Help with my order' : '');
  const [message, setMessage] = useState('');
  const [complaint, setComplaint] = useState(false);
  // A second tap while the first request is still out opened a second ticket: the server has
  // no reason to refuse two, so the support queue got the same problem twice. The ref holds
  // the guard for taps that arrive before React has re-rendered the disabled button.
  const [busy, setBusy] = useState(false);
  const starting = useRef(false);
  const load = () => api('/support/tickets').then((r) => setTickets(r.tickets)).catch(setError);
  useEffect(() => { if (user) load(); }, [user]);
  useLive(!!user, (ev) => { if (ev.type !== 'hello') load(); });
  if (loading) return <p>Loading…</p>;
  if (!user) return <p><Link to="/login">Log in</Link> to contact support.</p>;
  const seller = user.role === 'seller';
  async function start(e) {
    e.preventDefault();
    if (starting.current) return;
    starting.current = true; setBusy(true); setError(null);
    try { const r = await api('/support/tickets', { method: 'POST', body: { subject, message, orderId: params.get('orderId') || undefined, type: seller || complaint ? 'dispute' : 'support' } }); nav(`/support/${r.ticket.id}`); } catch (err) { setError(err); } finally { starting.current = false; setBusy(false); }
  }
  return (
    <div>
      <h1>{seller ? 'Disputes' : 'Help and support'}</h1>
      <ErrorNote error={error} />
      <form onSubmit={start} className="form">
        <h2>{seller ? 'Open a dispute' : 'Start a new chat'}</h2>
        {params.get('orderId') && <p className="muted">About order {params.get('orderId')}</p>}
        <label>Subject <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={120} required /></label>
        <label>What is the problem? <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} required rows={4} /></label>
        {!seller && <label><input type="checkbox" checked={complaint} onChange={(e) => setComplaint(e.target.checked)} /> This is a formal complaint (a dispute for the admin team)</label>}
        <button type="submit" disabled={busy}>{seller ? 'Open dispute' : 'Start chat'}</button>
      </form>
      <h2>Your chats</h2>
      {tickets && tickets.length === 0 && <p>No chats yet.</p>}
      <ul className="lines">
        {(tickets || []).map((t) => (
          <li key={t.id}><div><Link to={`/support/${t.id}`}>{t.number}: {t.subject}</Link>{t.type === 'dispute' && <> <span className="badge cancelled">Dispute</span></>}<div className="muted">{t.lastMessage}</div></div><span className={`badge ${t.status}`}>{statusText[t.status]}</span></li>
        ))}
      </ul>
    </div>
  );
}

export function TicketPage() {
  const { id } = useParams();
  const { user } = useAuth();
  if (!user) return <p><Link to="/login">Log in</Link> to see this chat.</p>;
  return <div><Link to="/support">← All chats</Link><TicketChat id={id} user={user} /></div>;
}

// Support staff: every ticket, live, several chats to choose from.
export function AgentDashboard() {
  const { user, loading } = useAuth();
  const [tickets, setTickets] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState(null);
  const [alert, setAlert] = useState('');
  const load = () => api('/support/tickets').then((r) => setTickets(r.tickets)).catch(setError);
  const staff = user && (user.role === 'support' || user.role === 'admin');
  useEffect(() => { if (staff) load(); }, [staff]);
  useLive(!!staff, (ev) => {
    if (ev.type === 'ticket:new') setAlert(`New chat: ${ev.ticket.subject}`);
    if (ev.type !== 'hello') load();
  });
  if (loading) return <p>Loading…</p>;
  if (!staff) return <p>This page is for support staff.</p>;
  const shown = (tickets || []).filter((t) => !filter || t.status === filter);
  return (
    <div>
      <h1>Support dashboard</h1>
      {alert && <p className="note-ok" role="status">{alert}</p>}
      <ErrorNote error={error} />
      <p>
        {['', 'open', 'in_progress', 'resolved'].map((f) => <button key={f} onClick={() => setFilter(f)} disabled={filter === f}>{f ? statusText[f] : 'All'}</button>)}
      </p>
      <div className="agent-grid">
        <ul className="lines">
          {shown.length === 0 && <li>No chats here.</li>}
          {shown.map((t) => (
            <li key={t.id}><button className="linkish" onClick={() => { setSelected(t.id); setAlert(''); }}>{t.number}: {t.subject}{t.type === 'dispute' && ' [DISPUTE]'}</button><span className={`badge ${t.status}`}>{statusText[t.status]}</span></li>
          ))}
        </ul>
        <div>{selected ? <TicketChat key={selected} id={selected} user={user} /> : <p className="muted">Pick a chat on the left.</p>}</div>
      </div>
    </div>
  );
}
