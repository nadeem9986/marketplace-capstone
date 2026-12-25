import { Link } from 'react-router-dom';
import { money } from './api.js';

export function Stars({ value, count }) {
  if (!count) return <span className="muted">No reviews yet</span>;
  return <span title={`${value} out of 5`}>{'★'.repeat(Math.round(value))}{'☆'.repeat(5 - Math.round(value))} <span className="muted">({count})</span></span>;
}

export function ProductCard({ product, saved }) {
  return (
    <Link to={`/product/${product.id}`} className="card">
      <div className="thumb">{product.images && product.images[0] ? <img src={product.images[0]} alt={product.name} /> : <span>No image</span>}</div>
      <h3>{product.name}</h3>
      <div>{money(product.price)}</div>
      <Stars value={product.ratingAvg} count={product.ratingCount} />
      {!product.inStock && <div className="out">Out of stock</div>}
      {saved && <div className="saved" title="In your wishlist">♥ Saved</div>}
    </Link>
  );
}

export function ErrorNote({ error }) {
  return error ? <p role="alert" className="error">{error.message || String(error)}</p> : null;
}
