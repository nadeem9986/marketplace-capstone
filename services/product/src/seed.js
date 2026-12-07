'use strict';
// Demo catalogue for local development (SEED_DEMO=true). Never used in production.
async function seedDemo(productService) {
  const cat = async (name, parentId) => (await productService.createCategory({ name, parentId })).id;
  const fashion = await cat('Fashion');
  const men = await cat('Men', fashion);
  const women = await cat('Women', fashion);
  const tech = await cat('Electronics');
  const phones = await cat('Phones', tech);
  const home = await cat('Home & Kitchen');
  const seller = 'demo-seller';
  const items = [
    ['Classic Cotton Shirt', 'Soft cotton shirt for everyday wear.', 899, men, { variants: [{ size: 'M', color: 'Blue', stock: 12 }, { size: 'L', color: 'Blue', stock: 8 }, { size: 'M', color: 'White', stock: 5 }] }],
    ['Slim Fit Jeans', 'Stretch denim, mid rise.', 1799, men, { stock: 25 }],
    ['Floral Summer Dress', 'Light dress with a floral print.', 1499, women, { variants: [{ size: 'S', color: 'Red', stock: 6 }, { size: 'M', color: 'Red', stock: 4 }] }],
    ['Smartphone X1', '6.5 inch display, 128 GB.', 18999, phones, { stock: 15 }],
    ['Budget Phone B2', 'Reliable basics, two-day battery.', 8999, phones, { stock: 0 }],
    ['Wireless Earbuds', 'Bluetooth 5.3, 24 hour case.', 2499, tech, { stock: 40 }],
    ['Steel Water Bottle', 'Keeps drinks cold for 24 hours.', 599, home, { stock: 60 }],
    ['Non-stick Frying Pan', '26 cm, induction ready.', 1299, home, { stock: 18 }],
  ];
  for (const [name, description, price, categoryId, extra] of items) {
    await productService.createProduct(seller, { name, description, price, categoryId, ...extra });
  }
  return items.length;
}
module.exports = { seedDemo };
