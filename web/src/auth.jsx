import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api, tokenStore, SESSION_ENDED } from './api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(tokenStore.get()));

  useEffect(() => {
    if (!tokenStore.get()) return;
    api('/users/me').then((r) => setUser(r.user)).catch(() => tokenStore.clear()).finally(() => setLoading(false));
  }, []);

  // A 401 anywhere means the token the page was using is gone. The header has to say so, or
  // the person sees their own name while every page answers "not signed in".
  useEffect(() => {
    const end = () => setUser(null);
    window.addEventListener(SESSION_ENDED, end);
    return () => window.removeEventListener(SESSION_ENDED, end);
  }, []);

  const login = useCallback(async (email, password) => {
    const r = await api('/users/login', { method: 'POST', body: { email, password }, auth: false });
    tokenStore.set(r.token);
    setUser(r.user || (await api('/users/me')).user);
  }, []);

  const register = useCallback(async (fields) => {
    const r = await api('/users/register', { method: 'POST', body: fields, auth: false });
    return r.user;
  }, []);

  const logout = useCallback(() => { tokenStore.clear(); setUser(null); }, []);

  return <AuthContext.Provider value={{ user, loading, login, register, logout }}>{children}</AuthContext.Provider>;
}
