import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

const dataDirectory = path.resolve(process.cwd(), 'data')
mkdirSync(dataDirectory, { recursive: true })

export const db = new Database(path.join(dataDirectory, 'cosoflex.sqlite'))
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
    blocked INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    price INTEGER NOT NULL CHECK (price >= 0),
    sale_price INTEGER CHECK (sale_price >= 0),
    stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
    sizes TEXT NOT NULL,
    colors TEXT NOT NULL,
    images TEXT NOT NULL,
    flags TEXT NOT NULL DEFAULT '[]',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY,
    user_id INTEGER REFERENCES users(id),
    order_number TEXT NOT NULL UNIQUE,
    invoice_number TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    mobile TEXT NOT NULL,
    email TEXT,
    province TEXT NOT NULL,
    city TEXT NOT NULL,
    area TEXT NOT NULL,
    address TEXT NOT NULL,
    house_street TEXT NOT NULL,
    postal_code TEXT,
    notes TEXT,
    subtotal INTEGER NOT NULL,
    shipping INTEGER NOT NULL,
    discount INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL,
    payment_method TEXT NOT NULL DEFAULT 'Cash on Delivery',
    status TEXT NOT NULL DEFAULT 'placed',
    tracking_number TEXT,
    invoice_pdf BLOB,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id INTEGER REFERENCES products(id),
    product_name TEXT NOT NULL,
    image TEXT,
    size TEXT NOT NULL,
    color TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY,
    expires INTEGER NOT NULL,
    data TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS coupons (
    code TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('percent', 'fixed')),
    amount INTEGER NOT NULL,
    minimum INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT,
    active INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS newsletter_subscribers (
    email TEXT PRIMARY KEY COLLATE NOCASE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS orders_created_idx ON orders(created_at);
  CREATE INDEX IF NOT EXISTS orders_mobile_idx ON orders(mobile);
  CREATE INDEX IF NOT EXISTS order_items_product_idx ON order_items(product_id);
`)

const productCount = db.prepare('SELECT COUNT(*) AS count FROM products').get().count
if (!productCount) {
  const products = [
    ['the-form-overshirt', 'The Form Overshirt', 'A considered layer in heavyweight brushed cotton. Designed to move effortlessly from weekday to weekend.', 'Outerwear', 8900, 7490, 18, ['S', 'M', 'L', 'XL'], ['Ink', 'Stone'], ['/images/product-overshirt.svg', '/images/look-02.svg'], ['New arrival', 'Bestseller']],
    ['everyday-crew', 'Everyday Crew Knit', 'The everyday knit, refined. Soft-touch cotton with a relaxed profile and a clean, considered finish.', 'Knitwear', 6900, null, 24, ['S', 'M', 'L', 'XL', 'XXL'], ['Ecru', 'Charcoal'], ['/images/product-knit.svg'], ['Featured']],
    ['studio-trouser', 'Studio Straight Trouser', 'A modern straight-leg silhouette cut from a fluid, breathable blend. Made for all-day wear.', 'Trousers', 8200, 6990, 11, ['S', 'M', 'L', 'XL'], ['Black', 'Taupe'], ['/images/product-trouser.svg'], ['Trending']],
    ['soft-form-hoodie', 'Soft Form Hoodie', 'A familiar essential, elevated with a dense cotton fleece and an easy, sculpted fit.', 'Essentials', 7900, null, 20, ['S', 'M', 'L', 'XL', 'XXL'], ['Ash', 'Black'], ['/images/product-hoodie.svg'], ['Bestseller']],
    ['linen-weekend-shirt', 'Linen Weekend Shirt', 'Lightweight linen with a softly structured collar. An easy piece for warmer days.', 'Shirts', 6500, null, 14, ['S', 'M', 'L', 'XL'], ['White', 'Sage'], ['/images/product-linen.svg'], ['Summer']],
    ['minimal-puffer', 'Minimal Puffer Jacket', 'Warmth without the weight. A clean-lined outer layer with practical, everyday details.', 'Outerwear', 15900, 13900, 7, ['M', 'L', 'XL', 'XXL'], ['Black', 'Olive'], ['/images/product-puffer.svg'], ['Winter', 'Featured']],
    ['relaxed-poplin', 'Relaxed Poplin Shirt', 'Crisp cotton poplin with a relaxed cut. A versatile foundation for a considered wardrobe.', 'Shirts', 5900, null, 22, ['S', 'M', 'L', 'XL'], ['White', 'Blue'], ['/images/product-poplin.svg'], ['New arrival']],
    ['essential-tote', 'Everyday Canvas Tote', 'A durable, understated carryall in substantial cotton canvas. Room for the everyday.', 'Accessories', 3200, null, 32, ['One size'], ['Natural', 'Black'], ['/images/product-tote.svg'], ['Featured']],
  ]
  const insertProduct = db.prepare(`
    INSERT INTO products (slug, name, description, category, price, sale_price, stock, sizes, colors, images, flags)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  const seedProducts = db.transaction((rows) => {
    for (const [slug, name, description, category, price, salePrice, stock, sizes, colors, images, flags] of rows) {
      insertProduct.run(slug, name, description, category, price, salePrice, stock, JSON.stringify(sizes), JSON.stringify(colors), JSON.stringify(images), JSON.stringify(flags))
    }
  })
  seedProducts(products)
}

const replaceDemoImages = db.prepare(`
  UPDATE products SET images = ?
  WHERE slug = ? AND images LIKE '%images.unsplash.com%'
`)
for (const [slug, image] of [
  ['the-form-overshirt', ['/images/product-overshirt.svg', '/images/look-02.svg']],
  ['everyday-crew', ['/images/product-knit.svg']],
  ['studio-trouser', ['/images/product-trouser.svg']],
  ['soft-form-hoodie', ['/images/product-hoodie.svg']],
  ['linen-weekend-shirt', ['/images/product-linen.svg']],
  ['minimal-puffer', ['/images/product-puffer.svg']],
  ['relaxed-poplin', ['/images/product-poplin.svg']],
  ['essential-tote', ['/images/product-tote.svg']],
]) replaceDemoImages.run(JSON.stringify(image), slug)

const defaultSettings = {
  brand: { name: 'COSOFLEX WEAR', announcement: 'Complimentary delivery on orders over PKR 15,000', email: 'hello@cosoflexwear.pk', instagram: 'https://instagram.com/' },
  hero: { eyebrow: 'THE NEW STANDARD', title: 'Made for the\nin-between.', subtitle: 'Considered essentials. Made to live in.', image: '/images/editorial-hero.svg', cta: 'Explore the collection' },
  story: { title: 'Less, but better.', body: 'We believe the best wardrobe is built slowly. COSOFLEX creates considered essentials with thoughtful fits, enduring materials and a little more intention in every detail.' },
  shipping: { fee: 250, freeAbove: 15000 },
}
const upsertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)')
for (const [key, value] of Object.entries(defaultSettings)) upsertSetting.run(key, JSON.stringify(value))
db.prepare(`
  UPDATE settings SET value = json_set(value, '$.image', '/images/editorial-hero.svg')
  WHERE key = 'hero' AND json_extract(value, '$.image') LIKE 'https://images.unsplash.com/%'
`).run()

export function productFromRow(row) {
  if (!row) return null
  return {
    ...row,
    sizes: JSON.parse(row.sizes),
    colors: JSON.parse(row.colors),
    images: JSON.parse(row.images),
    flags: JSON.parse(row.flags),
    active: Boolean(row.active),
  }
}

export function settings() {
  return Object.fromEntries(
    db.prepare('SELECT key, value FROM settings').all().map(({ key, value }) => [key, JSON.parse(value)]),
  )
}
