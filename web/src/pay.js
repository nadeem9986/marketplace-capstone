// Pays for an order. Practice mode needs no keys; Razorpay test mode opens Razorpay's checkout window.
import { api } from './api.js';

function loadCheckout() {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve();
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load Razorpay checkout. Check your internet.'));
    document.body.appendChild(s);
  });
}

export async function payForOrder(order, user) {
  const c = await api('/payments/create', { method: 'POST', body: { orderId: order.id } });
  if (c.mode === 'mock') {
    return api('/payments/mock-pay', { method: 'POST', body: { orderId: order.id } });
  }
  await loadCheckout();
  return new Promise((resolve, reject) => {
    const rz = new window.Razorpay({
      key: c.keyId, amount: c.amountPaise, currency: c.currency, order_id: c.razorpayOrderId,
      name: 'Marketplace', description: order.number, prefill: { name: user.name, email: user.email },
      handler: (r) => api('/payments/verify', { method: 'POST', body: { orderId: order.id, ...r } }).then(resolve, reject),
      modal: { ondismiss: () => reject(new Error('closed')) },
    });
    rz.on('payment.failed', () => reject(new Error('Payment failed. You can try again.')));
    rz.open();
  });
}
