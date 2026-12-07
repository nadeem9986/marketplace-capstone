import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { ErrorNote } from '../components.jsx';

export default function Register() {
  const { register } = useAuth();
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);

  async function submit(e) {
    e.preventDefault(); setError(null);
    const f = new FormData(e.target);
    try {
      const user = await register({ name: f.get('name'), email: f.get('email'), password: f.get('password'), role: f.get('role') });
      setDone(user);
    } catch (err) { setError(err); }
  }
  if (done) {
    return (
      <div className="narrow">
        <h1>Account created</h1>
        {done.role === 'seller' ? <p>Your seller account must be approved by an admin before you can log in.</p> : <p>You can log in now.</p>}
        <Link to="/login">Go to log in</Link>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="stack narrow">
      <h1>Sign up</h1>
      <ErrorNote error={error} />
      <label>Name <input name="name" required minLength="2" /></label>
      <label>Email <input name="email" type="email" required /></label>
      <label>Password <input name="password" type="password" required minLength="8" /></label>
      <label>I want to <select name="role"><option value="customer">Buy</option><option value="seller">Sell</option></select></label>
      <button>Create account</button>
    </form>
  );
}
