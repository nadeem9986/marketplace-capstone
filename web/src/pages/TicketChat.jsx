import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { ErrorNote } from '../components.jsx';
import { useLive } from '../live.js';

export const statusText = { open: 'Open', in_progress: 'In progress', resolved: 'Resolved' };

// One conversation: history, live messages, and (for staff) take-it / resolve buttons.
export default function TicketChat({ id, user }) {
  const [ticket, setTicket] = useState(null);
  const [error, setError] = useState(null);
  const [text, setText] = useState('');
  const end = useRef(null);
  const staff = user.role === 'support' || user.role === 'admin';

  useEffect(() => { setTicket(null); setError(null); api(`/support/tickets/${id}`).then((r) => setTicket(r.ticket)).catch(setError); }, [id]);
  useEffect(() => { if (end.current && end.current.scrollIntoView) end.current.scrollIntoView(); }, [ticket && ticket.messages.length]);

  const { sock, connected } = useLive(true, (ev) => {
    if (ev.type === 'message' && ev.ticket.id === id) {
      setTicket((t) => (t && !t.messages.some((m) => m.id === ev.message.id) ? { ...t, ...ev.ticket, messages: [...t.messages, ev.message] } : t));
    } else if (ev.type === 'ticket' && ev.ticket.id === id) {
      setTicket((t) => (t ? { ...t, ...ev.ticket } : t));
      api(`/support/tickets/${id}`).then((r) => setTicket(r.ticket)).catch(() => {});
    } else if (ev.type === 'error') setError({ message: ev.message });
  });

  // A reply that landed while the line was down is not replayed when it comes back, so the
  // conversation is read once each time the socket opens. Without this the chat sat on the
  // messages from before the drop until the page was reloaded.
  useEffect(() => {
    if (!connected) return;
    api(`/support/tickets/${id}`)
      .then((r) => setTicket((prev) => (!prev || (r.ticket.messages || []).length !== (prev.messages || []).length ? r.ticket : prev)))
      .catch(() => {});
  }, [connected, id]);

  // No socket (a static host will not carry the upgrade), so ask for the conversation every few
  // seconds instead. Only the message list is compared: a longer list means something arrived.
  useEffect(() => {
    if (connected) return undefined;
    const tick = () => {
      api(`/support/tickets/${id}`)
        .then((r) => setTicket((prev) => (!prev || (r.ticket.messages || []).length !== (prev.messages || []).length ? r.ticket : prev)))
        .catch(() => {});
    };
    const timer = setInterval(tick, 5000);
    return () => clearInterval(timer);
  }, [connected, id]);

  async function send(e) {
    e.preventDefault();
    const value = text.trim();
    if (!value) return;
    setText(''); setError(null);
    if (sock.current.send({ type: 'send', ticketId: id, text: value })) return;
    try { const r = await api(`/support/tickets/${id}/messages`, { method: 'POST', body: { text: value } }); setTicket((t) => (t.messages.some((m) => m.id === r.message.id) ? t : { ...t, messages: [...t.messages, r.message], status: t.status === 'resolved' ? 'open' : t.status })); } catch (err) { setError(err); }
  }
  async function act(what) {
    let body;
    if (what === 'resolve' && ticket.type === 'dispute') { const note = window.prompt('Write the resolution for this dispute'); if (!note) return; body = { note }; }
    try { const r = await api(`/support/tickets/${id}/${what}`, { method: 'POST', body }); setTicket((t) => ({ ...t, ...r.ticket, messages: r.ticket.messages || t.messages })); } catch (err) { setError(err); }
  }

  if (error && !ticket) return <ErrorNote error={error} />;
  if (!ticket) return <p>Loading…</p>;
  return (
    <div className="chat">
      <h2>{ticket.number}: {ticket.subject}</h2>
      <p className="muted">
        <span className={`badge ${ticket.status}`}>{statusText[ticket.status]}</span>
        {ticket.orderId && <> · Order {ticket.orderId}</>}
        {staff && <> · Customer: {ticket.customerName}</>}
        {ticket.type === 'dispute' && <> · <span className="badge cancelled">Dispute</span></>}
        {ticket.assignedName && <> · Handled by {ticket.assignedName}</>}
      </p>
      {staff && ticket.status !== 'resolved' && (
        <p>
          {ticket.assignedTo !== user.id && <button onClick={() => act('claim')}>Take this chat</button>}{' '}
          <button onClick={() => act('resolve')}>Mark resolved</button>
        </p>
      )}
      {ticket.resolution && <p className="note-ok">Resolution: {ticket.resolution}</p>}
      <div className="messages">
        {ticket.messages.map((m) => (
          <div key={m.id} className={`msg ${m.senderRole === 'support' ? 'theirs' : 'mine'}`}>
            <div className="who">{m.senderRole === 'support' ? 'Support' : m.senderName} · {new Date(m.at).toLocaleTimeString()}</div>
            {m.text}
          </div>
        ))}
        <div ref={end} />
      </div>
      <ErrorNote error={error} />
      {(ticket.status !== 'resolved' || !staff) && (
        <form onSubmit={send} className="chat-form">
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a message" aria-label="Message" maxLength={2000} />
          <button type="submit">Send</button>
        </form>
      )}
      {ticket.status === 'resolved' && !staff && <p className="muted">This ticket is resolved. Send a message to reopen it.</p>}
    </div>
  );
}
