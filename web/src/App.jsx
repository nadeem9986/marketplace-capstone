import { Support, TicketPage, AgentDashboard } from './pages/Support.jsx';
import Admin from './pages/Admin.jsx';
import SellerDashboard from './pages/SellerDashboard.jsx';
import Invoice from './pages/Invoice.jsx';
import { Link, NavLink, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Home from './pages/Home.jsx';
import ProductPage from './pages/ProductPage.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import Wishlist from './pages/Wishlist.jsx';
import Cart from './pages/Cart.jsx';
import Orders from './pages/Orders.jsx';
import OrderDetail from './pages/OrderDetail.jsx';
import { MyReturns, SellerReturns } from './pages/Returns.jsx';
import SellerOrders from './pages/SellerOrders.jsx';
import SellerProducts from './pages/SellerProducts.jsx';
import Account from './pages/Account.jsx';

export default function App() {
  const { user, logout } = useAuth();
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="bar">
        <Link to="/" className="brand">Marketplace</Link>
        <nav>
          <NavLink to="/">Shop</NavLink>
          {user && user.role === 'customer' && <><NavLink to="/wishlist">Wishlist</NavLink><NavLink to="/cart">Cart</NavLink><NavLink to="/orders">Orders</NavLink><NavLink to="/returns">Returns</NavLink><NavLink to="/support">Help</NavLink></>}
          {user && (user.role === 'support' || user.role === 'admin') && <NavLink to="/agent">Support dashboard</NavLink>}
          {user && user.role === 'seller' && <><NavLink to="/seller/products">My products</NavLink><NavLink to="/seller/orders">Incoming orders</NavLink><NavLink to="/seller/dashboard">My sales</NavLink><NavLink to="/seller/returns">Returns</NavLink><NavLink to="/support">Disputes</NavLink></>}
          {user && user.role === 'admin' && <NavLink to="/admin">Admin</NavLink>}
          {user ? (
            <>
              <NavLink to="/account">Account</NavLink>
              <span className="who">{user.name} ({user.role})</span>
              <button onClick={logout}>Log out</button>
            </>
          ) : (
            <>
              <NavLink to="/login">Log in</NavLink>
              <NavLink to="/register">Sign up</NavLink>
            </>
          )}
        </nav>
      </header>
      <main id="main" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/product/:id" element={<ProductPage />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/wishlist" element={<Wishlist />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/orders/:id" element={<OrderDetail />} />
          <Route path="/account" element={<Account />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/seller/dashboard" element={<SellerDashboard />} />
          <Route path="/support" element={<Support />} />
          <Route path="/support/:id" element={<TicketPage />} />
          <Route path="/agent" element={<AgentDashboard />} />
          <Route path="/orders/:id/invoice" element={<Invoice />} />
          <Route path="/returns" element={<MyReturns />} />
          <Route path="/seller/returns" element={<SellerReturns />} />
          <Route path="/seller/orders" element={<SellerOrders />} />
          <Route path="/seller/products" element={<SellerProducts />} />
          <Route path="*" element={<p>Page not found. <Link to="/">Back to shop</Link></p>} />
        </Routes>
      </main>
    </>
  );
}
