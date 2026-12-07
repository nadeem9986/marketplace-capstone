import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { ErrorNote } from '../components.jsx';

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault(); setError(null); setBusy(true);
    const f = new FormData(e.target);
    try { await login(f.get('email'), f.get('password')); navigate('/'); }
    catch (err) { setError(err); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="stack narrow">
      <h1>Log in</h1>
      <ErrorNote error={error} />
      <label>Email <input name="email" type="email" required autoComplete="email" /></label>
      <label>Password <input name="password" type="password" required autoComplete="current-password" /></label>
      <button disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
      <p>New here? <Link to="/register">Create an account</Link></p>
    </form>
  );
}
