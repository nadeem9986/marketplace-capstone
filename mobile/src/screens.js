// All screens of the mobile app. Plain React Native components, no extra libraries.
// Logic lives in logic.js and api.js (those have tests). These screens were NOT run on a phone yet.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { validateApiBase, money, statusLabel, returnLabel, lineTotal, cartHasProblem, returnableItems, validateAddress, validateRegister, chatUrl, mergeMessage } from './logic';

export const colors = { bg: '#f7f7fb', card: '#fff', ink: '#1b1b2f', muted: '#667085', brand: '#4f46e5', bad: '#b42318', good: '#067647' };

export function Button({ title, onPress, kind = 'primary', disabled }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled} style={[s.btn, kind === 'ghost' && s.btnGhost, disabled && { opacity: 0.5 }]}>
      <Text style={[s.btnText, kind === 'ghost' && { color: colors.brand }]}>{title}</Text>
    </Pressable>
  );
}
const Field = ({ label, error, ...p }) => (
  <View style={{ marginBottom: 10 }}>
    <Text style={s.label}>{label}</Text>
    <TextInput style={[s.input, error && { borderColor: colors.bad }]} placeholderTextColor="#98a2b3" autoCapitalize="none" {...p} />
    {!!error && <Text style={s.err}>{error}</Text>}
  </View>
);
const Err = ({ error }) => (error ? <Text style={s.err}>{error.message || String(error)}</Text> : null);
const Loading = () => <ActivityIndicator style={{ margin: 24 }} color={colors.brand} />;

// ---------- sign in / sign up ----------
export function AuthScreen({ api, onUser, onServer }) {
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setF({ ...f, [k]: v });
  async function submit() {
    setError(null);
    if (mode === 'register') { const e = validateRegister(f); setErrors(e); if (Object.keys(e).length) return; }
    setBusy(true);
    try {
      if (mode === 'register') await api.register({ name: f.name, email: f.email, password: f.password });
      onUser(await api.login(f.email, f.password));
    } catch (e) { setError(e); }
    setBusy(false);
  }
  return (
    <ScrollView contentContainerStyle={s.pad}>
      <Text style={s.h1}>Marketplace</Text>
      {mode === 'register' && <Field label="Name" value={f.name} onChangeText={set('name')} error={errors.name} autoCapitalize="words" />}
      <Field label="Email" value={f.email} onChangeText={set('email')} keyboardType="email-address" error={errors.email} />
      <Field label="Password" value={f.password} onChangeText={set('password')} secureTextEntry error={errors.password} />
      <Err error={error} />
      <Button title={busy ? 'Please wait...' : mode === 'login' ? 'Log in' : 'Create account'} onPress={submit} disabled={busy} />
      <Button kind="ghost" title={mode === 'login' ? 'New here? Sign up' : 'Have an account? Log in'} onPress={() => { setMode(mode === 'login' ? 'register' : 'login'); setErrors({}); }} />
      <Text style={s.muted}>Demo customer: customer@demo.local / Demo@12345</Text>
      <Text style={s.muted}>Server: {api.baseUrl}</Text>
      <Button kind="ghost" title="Change server address" onPress={onServer} />
    </ScrollView>
  );
}

// ---------- server address ----------
// The app is installed on a phone, so it cannot use "localhost": it has to be told where the gateway is.
// The address is checked (shape first, then does anything answer) before it is saved, and it is kept on
// the phone, so a wrong address is a message on this screen rather than a blank app.
export function ServerScreen({ api, current, onSaved, onBack }) {
  const [value, setValue] = useState(current || '');
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    setError(null); setNote(null);
    const checked = validateApiBase(value);
    if (!checked.ok) { setError({ message: checked.message }); return; }
    setBusy(true);
    try {
      if (!(await api.checkServer(checked.value))) {
        throw new Error(`Nothing is answering at ${checked.value}. Check the address and that the server is running, then try again.`);
      }
      api.setBaseUrl(checked.value);
      setValue(checked.value);
      setNote(`Saved. The app now uses ${checked.value}`);
      if (onSaved) onSaved(checked.value);
    } catch (e) { setError(e); }
    setBusy(false);
  }
  return (
    <ScrollView contentContainerStyle={s.pad}>
      <Text style={s.h1}>Server address</Text>
      <Text style={s.muted}>The computer or server running the marketplace gateway. On a phone, use that computer's address on the same Wi-Fi, for example http://192.168.1.20:8080. It is saved on the phone, so it survives a restart.</Text>
      <Field label="Address" value={value} onChangeText={(t) => { setValue(t); setNote(null); }} placeholder="http://192.168.1.20:8080" keyboardType="url" autoCorrect={false} autoCapitalize="none" />
      <Err error={error} />
      {!!note && <Text style={s.ok}>{note}</Text>}
      <Button title={busy ? 'Checking...' : 'Save address'} onPress={save} disabled={busy} />
      <Button kind="ghost" title="Back" onPress={onBack} />
    </ScrollView>
  );
}

// ---------- shop ----------
export function ShopScreen({ api, onOpen }) {
  const [q, setQ] = useState('');
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback((text) => api.products({ q: text }).then((r) => { setItems(r.products); setError(null); }).catch(setError), [api]);
  useEffect(() => { load(''); }, [load]);
  return (
    <View style={{ flex: 1 }}>
      <View style={s.pad}><Field label="Search" value={q} onChangeText={(t) => { setQ(t); load(t); }} placeholder="shirt, phone, bottle..." /></View>
      <Err error={error} />
      {!items ? <Loading /> : (
        <FlatList data={items} keyExtractor={(p) => p.id} contentContainerStyle={{ padding: 12 }}
          ListEmptyComponent={<Text style={s.muted}>No products found.</Text>}
          renderItem={({ item: p }) => (
            <Pressable style={s.card} onPress={() => onOpen(p.id)}>
              <Text style={s.title}>{p.name}</Text>
              <Text>{money(p.price)}{p.ratingCount ? `   ${p.ratingAvg} stars (${p.ratingCount})` : ''}</Text>
              {p.stock === 0 && !(p.variants || []).length && <Text style={s.err}>Out of stock</Text>}
            </Pressable>
          )} />
      )}
    </View>
  );
}

export function ProductScreen({ api, id, user, onBack, onCart }) {
  const [p, setP] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [variantId, setVariantId] = useState('');
  const [note, setNote] = useState('');
  const [rating, setRating] = useState('5');
  const [comment, setComment] = useState('');
  const load = () => { api.product(id).then((r) => setP(r.product)).catch((e) => setNote(e.message)); api.reviews(id).then((r) => setReviews(r.reviews)).catch(() => {}); };
  useEffect(load, [id]);
  if (!p) return <Loading />;
  const variants = p.variants || [];
  async function add() {
    setNote('');
    try { await api.addToCart(p.id, 1, variants.length ? variantId : undefined); setNote('Added to your cart.'); } catch (e) { setNote(e.message); }
  }
  async function review() {
    try { await api.addReview(p.id, Number(rating), comment); setComment(''); setNote('Thanks for your review.'); load(); } catch (e) { setNote(e.message); }
  }
  return (
    <ScrollView contentContainerStyle={s.pad}>
      <Button kind="ghost" title="< Back" onPress={onBack} />
      <Text style={s.h1}>{p.name}</Text>
      <Text style={s.title}>{money(p.price)}</Text>
      <Text style={{ marginVertical: 8 }}>{p.description}</Text>
      {variants.length > 0 && (
        <View style={{ marginVertical: 8 }}>
          <Text style={s.label}>Choose an option</Text>
          {variants.map((v) => (
            <Pressable key={v.id} disabled={v.stock === 0} onPress={() => setVariantId(v.id)} style={[s.opt, variantId === v.id && s.optOn, v.stock === 0 && { opacity: 0.4 }]}>
              <Text>{[v.size, v.color].filter(Boolean).join(' / ')} {v.stock === 0 ? '(sold out)' : ''}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {!!note && <Text style={note.startsWith('Added') || note.startsWith('Thanks') ? s.ok : s.err}>{note}</Text>}
      {user && user.role === 'customer' ? <Button title="Add to cart" onPress={add} disabled={variants.length > 0 && !variantId} /> : <Text style={s.muted}>Log in as a customer to buy.</Text>}
      {user && <Button kind="ghost" title="Go to cart" onPress={onCart} />}
      <Text style={[s.h2, { marginTop: 16 }]}>Reviews</Text>
      {reviews.length === 0 && <Text style={s.muted}>No reviews yet.</Text>}
      {reviews.map((r) => <Text key={r.id} style={{ marginBottom: 6 }}>{r.rating}/5 {r.comment} {r.verifiedPurchase ? '(verified purchase)' : ''}</Text>)}
      {user && user.role === 'customer' && (
        <View style={{ marginTop: 10 }}>
          <Text style={s.label}>Write a review (only buyers can)</Text>
          <Field label="Stars (1-5)" value={rating} onChangeText={setRating} keyboardType="number-pad" />
          <Field label="Comment" value={comment} onChangeText={setComment} />
          <Button kind="ghost" title="Send review" onPress={review} />
        </View>
      )}
    </ScrollView>
  );
}

// ---------- cart and checkout ----------
export function CartScreen({ api, onPlaced }) {
  const [cart, setCart] = useState(null);
  const [error, setError] = useState(null);
  const [a, setA] = useState({ line1: '', city: '', state: '', pincode: '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const load = () => api.cart().then(setCart).catch(setError);
  useEffect(() => { load(); }, []);
  const act = async (fn) => { try { setCart(await fn()); } catch (e) { setError(e); } };
  async function place() {
    const e = validateAddress(a); setErrors(e); if (Object.keys(e).length) return;
    setBusy(true); setError(null);
    try { const r = await api.placeOrder(a); onPlaced(r.order.id); } catch (err) { setError(err); }
    setBusy(false);
  }
  if (!cart) return <Loading />;
  const set = (k) => (v) => setA({ ...a, [k]: v });
  return (
    <ScrollView contentContainerStyle={s.pad}>
      <Text style={s.h1}>Your cart</Text>
      <Err error={error} />
      {cart.items.length === 0 && <Text style={s.muted}>Your cart is empty.</Text>}
      {cart.items.map((i) => (
        <View key={i.id} style={s.card}>
          <Text style={s.title}>{i.name} {i.variantLabel ? `(${i.variantLabel})` : ''}</Text>
          <Text>{money(i.price)} x {i.qty} = {money(lineTotal(i))}</Text>
          {!!i.problem && <Text style={s.err}>{i.problem === 'LOW_STOCK' ? `Only ${i.available} left` : 'Not available'}</Text>}
          <View style={s.row}>
            <Button kind="ghost" title="-" onPress={() => i.qty > 1 && act(() => api.setCartQty(i.id, i.qty - 1))} />
            <Button kind="ghost" title="+" onPress={() => act(() => api.setCartQty(i.id, i.qty + 1))} />
            <Button kind="ghost" title="Remove" onPress={() => act(() => api.removeFromCart(i.id))} />
          </View>
        </View>
      ))}
      {cart.items.length > 0 && (
        <>
          <Text>Items {money(cart.summary.subtotal)}   Tax {money(cart.summary.tax)}   Shipping {cart.summary.shipping === 0 ? 'Free' : money(cart.summary.shipping)}</Text>
          <Text style={s.h2}>Total {money(cart.summary.total)}</Text>
          <Text style={[s.h2, { marginTop: 12 }]}>Delivery address</Text>
          <Field label="Address line 1" value={a.line1} onChangeText={set('line1')} error={errors.line1} />
          <Field label="City" value={a.city} onChangeText={set('city')} error={errors.city} />
          <Field label="State" value={a.state} onChangeText={set('state')} error={errors.state} />
          <Field label="Pincode" value={a.pincode} onChangeText={set('pincode')} keyboardType="number-pad" error={errors.pincode} />
          <Button title={busy ? 'Placing...' : 'Place order'} onPress={place} disabled={busy || cartHasProblem(cart.items)} />
        </>
      )}
    </ScrollView>
  );
}

// ---------- orders ----------
export function OrdersScreen({ api, onOpen }) {
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { api.orders().then((r) => setOrders(r.orders)).catch(setError); }, []);
  if (error) return <View style={s.pad}><Err error={error} /></View>;
  if (!orders) return <Loading />;
  return (
    <FlatList data={orders} keyExtractor={(o) => o.id} contentContainerStyle={{ padding: 12 }} ListEmptyComponent={<Text style={s.muted}>No orders yet.</Text>}
      renderItem={({ item: o }) => (
        <Pressable style={s.card} onPress={() => onOpen(o.id)}>
          <Text style={s.title}>{o.number}</Text>
          <Text>{statusLabel[o.status] || o.status}   {money(o.total)}   payment: {o.paymentStatus}</Text>
        </Pressable>
      )} />
  );
}

export function OrderScreen({ api, id, onBack, onHelp }) {
  const [o, setO] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [picked, setPicked] = useState({});
  const [reason, setReason] = useState('');
  const load = () => api.order(id).then((r) => setO(r.order)).catch(setError);
  useEffect(() => { load(); }, [id]);
  if (!o) return error ? <View style={s.pad}><Err error={error} /></View> : <Loading />;
  const canPay = o.status !== 'cancelled' && o.paymentStatus !== 'paid';
  const returnable = returnableItems(o);
  async function pay() { setError(null); try { await api.payPractice(o.id); setNotice('Payment received (practice mode).'); load(); } catch (e) { setError(e); } }
  async function cancel() { try { await api.cancelOrder(o.id); load(); } catch (e) { setError(e); } }
  async function ret() {
    setError(null);
    try { await api.requestReturn(o.id, Object.keys(picked).filter((k) => picked[k]), reason); setNotice('Return requested. The seller will review it.'); setPicked({}); setReason(''); load(); } catch (e) { setError(e); }
  }
  return (
    <ScrollView contentContainerStyle={s.pad}>
      <Button kind="ghost" title="< Back" onPress={onBack} />
      <Text style={s.h1}>{o.number}</Text>
      <Text>Status: {statusLabel[o.status] || o.status}   Payment: {o.paymentStatus}</Text>
      {o.refundedAmount > 0 && <Text>Refunded: {money(o.refundedAmount)}</Text>}
      {o.items.map((i) => <Text key={i.id} style={{ marginTop: 6 }}>{i.name}  {i.qty} x {money(i.price)}  ({statusLabel[i.status] || i.status})</Text>)}
      <Text style={[s.h2, { marginTop: 8 }]}>Total {money(o.total)}</Text>
      {!!notice && <Text style={s.ok}>{notice}</Text>}
      <Err error={error} />
      {canPay && <Button title={`Pay ${money(o.total)} (practice)`} onPress={pay} />}
      {['pending', 'confirmed'].includes(o.status) && <Button kind="ghost" title="Cancel order" onPress={() => Alert.alert('Cancel this order?', '', [{ text: 'No' }, { text: 'Yes, cancel', onPress: cancel }])} />}
      {returnable.length > 0 && (
        <View style={{ marginTop: 12 }}>
          <Text style={s.h2}>Return items</Text>
          {returnable.map((i) => (
            <Pressable key={i.id} onPress={() => setPicked({ ...picked, [i.id]: !picked[i.id] })} style={[s.opt, picked[i.id] && s.optOn]}><Text>{picked[i.id] ? '[x] ' : '[ ] '}{i.name}</Text></Pressable>
          ))}
          <Field label="Why are you returning it?" value={reason} onChangeText={setReason} />
          <Button title="Request return" onPress={ret} disabled={!reason.trim() || !Object.values(picked).some(Boolean)} />
        </View>
      )}
      <Button kind="ghost" title="Chat with support about this order" onPress={() => onHelp(o.id)} />
    </ScrollView>
  );
}

// ---------- support chat ----------
export function SupportScreen({ api, user, apiBase, orderId, onClearOrder }) {
  const [tickets, setTickets] = useState(null);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState(null);
  const [subject, setSubject] = useState(orderId ? 'Help with my order' : '');
  const [message, setMessage] = useState('');
  const load = () => api.tickets().then((r) => setTickets(r.tickets)).catch(setError);
  useEffect(() => { load(); }, []);
  async function start() {
    setError(null);
    try { const r = await api.openTicket(subject, message, orderId || undefined); setMessage(''); onClearOrder && onClearOrder(); setOpen(r.ticket.id); load(); } catch (e) { setError(e); }
  }
  if (open) return <ChatScreen api={api} id={open} user={user} apiBase={apiBase} onBack={() => { setOpen(null); load(); }} />;
  return (
    <ScrollView contentContainerStyle={s.pad}>
      <Text style={s.h1}>Help and support</Text>
      <Err error={error} />
      {!!orderId && <Text style={s.muted}>About your order</Text>}
      <Field label="Subject" value={subject} onChangeText={setSubject} />
      <Field label="What is the problem?" value={message} onChangeText={setMessage} multiline />
      <Button title="Start chat" onPress={start} disabled={!subject.trim() || !message.trim()} />
      <Text style={[s.h2, { marginTop: 16 }]}>Your chats</Text>
      {!tickets ? <Loading /> : tickets.length === 0 ? <Text style={s.muted}>No chats yet.</Text> : tickets.map((t) => (
        <Pressable key={t.id} style={s.card} onPress={() => setOpen(t.id)}><Text style={s.title}>{t.number}: {t.subject}</Text><Text style={s.muted}>{t.status}{t.type === 'dispute' ? ' - dispute' : ''}</Text></Pressable>
      ))}
    </ScrollView>
  );
}

// Live chat over a WebSocket (same endpoint as the web app); falls back to the normal request when sending.
function ChatScreen({ api, id, user, apiBase, onBack }) {
  const [ticket, setTicket] = useState(null);
  const [text, setText] = useState('');
  const [error, setError] = useState(null);
  const ws = useRef(null);
  useEffect(() => {
    api.ticket(id).then((r) => setTicket(r.ticket)).catch(setError);
    let stopped = false; let timer;
    const connect = () => {
      const sock = new WebSocket(chatUrl(apiBase, api.token));
      ws.current = sock;
      sock.onmessage = (e) => {
        try { const ev = JSON.parse(e.data); if (ev.type === 'message' && ev.ticket && ev.ticket.id === id && ev.message) setTicket((t) => (t ? { ...t, messages: mergeMessage(t.messages, ev.message) } : t)); } catch { /* ignore */ }
      };
      sock.onclose = () => { if (!stopped) timer = setTimeout(connect, 2000); };
    };
    connect();
    return () => { stopped = true; clearTimeout(timer); if (ws.current) ws.current.close(); };
  }, [id]);
  async function send() {
    const value = text.trim(); if (!value) return;
    setText('');
    try { const r = await api.sendMessage(id, value); setTicket((t) => ({ ...t, messages: mergeMessage(t.messages, r.message) })); } catch (e) { setError(e); }
  }
  if (!ticket) return error ? <View style={s.pad}><Err error={error} /></View> : <Loading />;
  return (
    <View style={{ flex: 1 }}>
      <View style={s.pad}><Button kind="ghost" title="< Back" onPress={onBack} /><Text style={s.h2}>{ticket.number}: {ticket.subject}</Text><Text style={s.muted}>{ticket.status}{ticket.resolution ? ` - ${ticket.resolution}` : ''}</Text></View>
      <FlatList data={ticket.messages} keyExtractor={(m) => m.id} contentContainerStyle={{ padding: 12 }}
        renderItem={({ item: m }) => (
          <View style={[s.bubble, m.senderRole === 'support' ? s.theirs : s.mine]}><Text style={s.muted}>{m.senderRole === 'support' ? 'Support' : m.senderName}</Text><Text>{m.text}</Text></View>
        )} />
      <Err error={error} />
      <View style={[s.row, { padding: 12 }]}>
        <TextInput style={[s.input, { flex: 1 }]} value={text} onChangeText={setText} placeholder="Type a message" />
        <Button title="Send" onPress={send} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  pad: { padding: 16 },
  h1: { fontSize: 26, fontWeight: '700', color: colors.ink, marginBottom: 8 },
  h2: { fontSize: 18, fontWeight: '600', color: colors.ink },
  title: { fontSize: 16, fontWeight: '600', color: colors.ink },
  label: { fontSize: 13, color: colors.muted, marginBottom: 4 },
  muted: { color: colors.muted, marginVertical: 6 },
  err: { color: colors.bad, marginVertical: 4 },
  ok: { color: colors.good, marginVertical: 4 },
  input: { borderWidth: 1, borderColor: '#d0d5dd', borderRadius: 8, padding: 10, backgroundColor: colors.card, color: colors.ink },
  btn: { backgroundColor: colors.brand, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 8, marginVertical: 4, alignItems: 'center' },
  btnGhost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.brand },
  btnText: { color: '#fff', fontWeight: '600' },
  card: { backgroundColor: colors.card, padding: 12, borderRadius: 10, marginBottom: 10 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  opt: { borderWidth: 1, borderColor: '#d0d5dd', borderRadius: 8, padding: 10, marginVertical: 3, backgroundColor: colors.card },
  optOn: { borderColor: colors.brand, backgroundColor: '#eef2ff' },
  bubble: { padding: 10, borderRadius: 10, marginBottom: 8, maxWidth: '85%' },
  mine: { backgroundColor: '#e0e7ff', alignSelf: 'flex-end' },
  theirs: { backgroundColor: '#fff', alignSelf: 'flex-start' },
});
