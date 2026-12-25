import React, { useEffect, useMemo, useState } from 'react';
import { SafeAreaView, View, Text, Pressable, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createApi } from './src/api';
import { DEFAULT_API_BASE } from './src/config';
import { AuthScreen, ServerScreen, ShopScreen, ProductScreen, CartScreen, OrdersScreen, OrderScreen, SupportScreen, Button, colors } from './src/screens';

// Simple navigation: a "tab" (shop, cart, orders, help) and an optional detail page on top.
export default function App() {
  // The gateway address lives on the phone (Server screen). A build-time default is the fallback, so an
  // app with nothing saved still starts, and a wrong address can be corrected without reinstalling.
  const api = useMemo(() => createApi({ baseUrl: DEFAULT_API_BASE, storage: AsyncStorage }), []);
  const [base, setBase] = useState(DEFAULT_API_BASE);
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState(null);
  const [tab, setTab] = useState('shop');
  const [detail, setDetail] = useState(null); // { type: 'product' | 'order', id }
  const [helpOrder, setHelpOrder] = useState(null);

  useEffect(() => {
    (async () => {
      const saved = await AsyncStorage.getItem('apiBase').catch(() => null);
      if (saved) { api.setBaseUrl(saved); setBase(api.baseUrl); }
      setUser(await api.restore());
      setReady(true);
    })();
  }, [api]);
  async function useServer(address) {
    await AsyncStorage.setItem('apiBase', address).catch(() => {});
    setBase(address);
    setUser(null); // a token from the old server means nothing here
    setTab('shop'); setDetail(null);
  }
  if (!ready) return <SafeAreaView style={s.page}><Text style={{ margin: 24 }}>Loading...</Text></SafeAreaView>;
  if (!user) {
    return (
      <SafeAreaView style={s.page}><StatusBar style="dark" />
        {tab === 'server'
          ? <ServerScreen api={api} current={base} onSaved={useServer} onBack={() => setTab('shop')} />
          : <AuthScreen api={api} onUser={setUser} onServer={() => setTab('server')} />}
      </SafeAreaView>
    );
  }
  if (user.role !== 'customer') {
    return <SafeAreaView style={s.page}><View style={{ padding: 16 }}><Text style={s.h}>This app is for customers.</Text><Text>Sellers, admins and support staff use the web app.</Text><Button title="Log out" onPress={async () => { await api.logout(); setUser(null); }} /></View></SafeAreaView>;
  }
  const go = (t) => { setTab(t); setDetail(null); };
  let body;
  if (detail && detail.type === 'product') body = <ProductScreen api={api} id={detail.id} user={user} onBack={() => setDetail(null)} onCart={() => go('cart')} />;
  else if (detail && detail.type === 'order') body = <OrderScreen api={api} id={detail.id} onBack={() => setDetail(null)} onHelp={(id) => { setHelpOrder(id); go('help'); }} />;
  else if (tab === 'shop') body = <ShopScreen api={api} onOpen={(id) => setDetail({ type: 'product', id })} />;
  else if (tab === 'cart') body = <CartScreen api={api} onPlaced={(id) => { setTab('orders'); setDetail({ type: 'order', id }); }} />;
  else if (tab === 'orders') body = <OrdersScreen api={api} onOpen={(id) => setDetail({ type: 'order', id })} />;
  else if (tab === 'server') body = <ServerScreen api={api} current={base} onSaved={useServer} onBack={() => go('shop')} />;
  else body = <SupportScreen api={api} user={user} apiBase={base} orderId={helpOrder} onClearOrder={() => setHelpOrder(null)} />;
  return (
    <SafeAreaView style={s.page}>
      <StatusBar style="dark" />
      <View style={{ flex: 1 }}>{body}</View>
      <View style={s.tabs}>
        {[['shop', 'Shop'], ['cart', 'Cart'], ['orders', 'Orders'], ['help', 'Help'], ['server', 'Server']].map(([k, label]) => (
          <Pressable key={k} style={s.tab} onPress={() => go(k)}><Text style={[s.tabText, tab === k && !detail && { color: colors.brand, fontWeight: '700' }]}>{label}</Text></Pressable>
        ))}
        <Pressable style={s.tab} onPress={async () => { await api.logout(); setUser(null); }}><Text style={s.tabText}>Log out</Text></Pressable>
      </View>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  h: { fontSize: 20, fontWeight: '700', marginBottom: 8 },
  tabs: { flexDirection: 'row', borderTopWidth: 1, borderColor: '#e4e7ec', backgroundColor: '#fff' },
  tab: { flex: 1, paddingVertical: 14, alignItems: 'center' },
  tabText: { color: colors.muted },
});
