import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, money } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ProductCard, Stars, ErrorNote } from '../components.jsx';

export default function ProductPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [product, setProduct] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [related, setRelated] = useState([]);
  const [error, setError] = useState(null);
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState(false);
  const [variantId, setVariantId] = useState('');
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');

  function load() {
    setError(null);
    api(`/products/${id}`, { auth: false }).then((r) => { setProduct(r.product); setVariantId(r.product.variants?.[0]?.id || ''); }).catch(setError);
    api(`/products/${id}/reviews`, { auth: false }).then((r) => setReviews(r.reviews)).catch(() => {});
    api(`/products/${id}/related`, { auth: false }).then((r) => setRelated(r.products)).catch(() => {});
  }
  useEffect(load, [id]);
  // Is this already in the wishlist? Without asking, the page offers to save it again and never says it
  // is saved, which reads as if the first save did nothing. Depends on the user too, because the auth
  // check finishes after the first render.
  useEffect(() => {
    if (user?.role !== 'customer') { setSaved(false); return; }
    api('/products/wishlist').then((r) => setSaved(r.products.some((p) => p.id === id))).catch(() => setSaved(false));
  }, [id, user]);

  async function wish() {
    setNote('');
    try {
      if (saved) { await api(`/products/wishlist/${id}`, { method: 'DELETE' }); setSaved(false); setNote('Removed from your wishlist.'); }
      else { await api(`/products/wishlist/${id}`, { method: 'PUT' }); setSaved(true); setNote('Saved to your wishlist.'); }
    } catch (e) { setNote(e.message); }
  }
  async function addToCart() {
    setNote('');
    try { await api('/orders/cart/items', { method: 'POST', body: { productId: id, variantId: variantId || undefined, qty: 1 } }); setNote('Added to your cart.'); } catch (e) { setNote(e.message); }
  }
  async function review(e) {
    e.preventDefault(); setNote('');
    try { await api(`/products/${id}/reviews`, { method: 'POST', body: { rating: Number(rating), comment } }); setComment(''); setNote('Thanks for your review.'); load(); }
    catch (err) { setNote(err.message); }
  }

  if (error) return <><ErrorNote error={error} /><Link to="/">Back to shop</Link></>;
  if (!product) return <p>Loading…</p>;
  const variant = product.variants?.find((v) => v.id === variantId);
  const stock = variant ? variant.stock : product.stock;

  return (
    <div>
      <Link to="/">← Back to shop</Link>
      <div className="detail">
        <div className="thumb big">{product.images?.[0] ? <img src={product.images[0]} alt={product.name} /> : <span>No image</span>}</div>
        <div>
          <h1>{product.name}</h1>
          <Stars value={product.ratingAvg} count={product.ratingCount} />
          <p className="price">{money(product.price)}</p>
          <p>{product.description}</p>
          {product.variants?.length > 0 && (
            <label>Option
              <select value={variantId} onChange={(e) => setVariantId(e.target.value)}>
                {product.variants.map((v) => <option key={v.id} value={v.id}>{[v.size, v.color].filter(Boolean).join(' / ') || 'Standard'} ({v.stock} left)</option>)}
              </select>
            </label>
          )}
          <p className={stock > 0 ? 'ok' : 'out'}>{stock > 0 ? `${stock} in stock` : 'Out of stock'}</p>
          {user?.role === 'customer' && <><button onClick={addToCart} disabled={stock <= 0}>Add to cart</button> <button onClick={wish}>{saved ? 'Remove from wishlist' : 'Add to wishlist'}</button></>}
          {!user && <p className="muted"><Link to="/login">Log in</Link> to save this to your wishlist or write a review.</p>}
          {note && <p role="status">{note}</p>}
        </div>
      </div>
      <h2>Reviews</h2>
      {reviews.length === 0 && <p>No reviews yet.</p>}
      <ul className="reviews">{reviews.map((r) => <li key={r.id}><Stars value={r.rating} count={1} /> {r.comment} {r.verifiedPurchase && <span className="badge delivered">Verified purchase</span>}</li>)}</ul>
      {user?.role === 'customer' && (
        <form onSubmit={review} className="stack">
          <h3>Write a review</h3>
          <label>Stars <select value={rating} onChange={(e) => setRating(e.target.value)}>{[5, 4, 3, 2, 1].map((n) => <option key={n}>{n}</option>)}</select></label>
          <textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="What did you think?" />
          <button>Submit review</button>
        </form>
      )}
      {related.length > 0 && <><h2>You may also like</h2><div className="grid">{related.map((p) => <ProductCard key={p.id} product={p} />)}</div></>}
    </div>
  );
}
