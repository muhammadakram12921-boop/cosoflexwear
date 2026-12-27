import 'dotenv/config'
import express from 'express'
import session from 'express-session'
import rateLimit from 'express-rate-limit'
import helmet from 'helmet'
import bcrypt from 'bcryptjs'
import PDFDocument from 'pdfkit'
import multer from 'multer'
import { z } from 'zod'
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, unlink } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { db, productFromRow, settings } from './db.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const production = process.env.NODE_ENV === 'production'
const port = Number(process.env.PORT || 3001)
const app = express()
const sessionSecret = process.env.SESSION_SECRET || (production ? '' : randomBytes(32).toString('hex'))

if (production && sessionSecret.length < 32) {
  throw new Error('SESSION_SECRET must be set to at least 32 characters in production.')
}

app.disable('x-powered-by')
app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false)
app.use(helmet({
  contentSecurityPolicy: production ? {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https://images.unsplash.com'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      scriptSrc: ["'self'"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: [],
    },
  } : false,
}))
app.use(express.json({ limit: '100kb' }))
app.use(express.urlencoded({ extended: false, limit: '20kb' }))

class SQLiteSessionStore extends session.Store {
  constructor() {
    super()
    this.find = db.prepare('SELECT data, expires FROM sessions WHERE sid = ?')
    this.save = db.prepare('INSERT INTO sessions (sid, expires, data) VALUES (?, ?, ?) ON CONFLICT(sid) DO UPDATE SET expires = excluded.expires, data = excluded.data')
    this.remove = db.prepare('DELETE FROM sessions WHERE sid = ?')
    this.cleanup = db.prepare('DELETE FROM sessions WHERE expires <= ?')
    setInterval(() => this.cleanup.run(Date.now()), 60 * 60 * 1000).unref()
  }
  get(sid, callback) {
    try {
      const row = this.find.get(sid)
      if (!row || row.expires <= Date.now()) {
        this.remove.run(sid)
        callback(null, null)
        return
      }
      callback(null, JSON.parse(row.data))
    } catch (error) { callback(error) }
  }
  set(sid, value, callback = () => {}) {
    try {
      const expires = value.cookie?.expires ? new Date(value.cookie.expires).getTime() : Date.now() + 86400000 * 7
      this.save.run(sid, expires, JSON.stringify(value))
      callback(null)
    } catch (error) { callback(error) }
  }
  destroy(sid, callback = () => {}) {
    try { this.remove.run(sid); callback(null) } catch (error) { callback(error) }
  }
  touch(sid, value, callback = () => {}) { this.set(sid, value, callback) }
}

app.use(session({
  name: 'cosoflex.sid',
  secret: sessionSecret,
  store: new SQLiteSessionStore(),
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { httpOnly: true, sameSite: 'lax', secure: production, maxAge: 7 * 86400000 },
}))

app.use('/api', (req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next()
  const origin = req.get('origin')
  if (!origin) return next()
  let originHost
  try { originHost = new URL(origin).host } catch { return res.status(403).json({ error: 'Request origin was rejected.' }) }
  const allowed = new Set([req.get('host'), process.env.APP_ORIGIN && new URL(process.env.APP_ORIGIN).host])
  if (!production) {
    allowed.add('localhost:5173')
    allowed.add('127.0.0.1:5173')
  }
  if (!allowed.has(originHost)) return res.status(403).json({ error: 'Request origin was rejected.' })
  next()
})

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false })
const orderLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false })
const imageSchema = z.string().trim().max(2000).refine((value) => {
  if (value.startsWith('/uploads/') || value.startsWith('/images/')) return true
  try { return ['http:', 'https:'].includes(new URL(value).protocol) } catch { return false }
}, 'Use an HTTPS image URL or a store image path.')
const loginSchema = z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(128) })
const productSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(140).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().trim().min(5).max(3000),
  category: z.string().trim().min(2).max(60),
  price: z.number().int().positive().max(10000000),
  sale_price: z.number().int().positive().max(10000000).nullable().optional(),
  stock: z.number().int().min(0).max(100000),
  sizes: z.array(z.string().trim().min(1).max(20)).min(1).max(20),
  colors: z.array(z.string().trim().min(1).max(40)).min(1).max(20),
  images: z.array(imageSchema).min(1).max(8),
  flags: z.array(z.string().trim().max(30)).max(8).default([]),
  active: z.boolean().default(true),
}).superRefine((product, context) => {
  if (product.sale_price !== undefined && product.sale_price !== null && product.sale_price >= product.price) {
    context.addIssue({ code: 'custom', path: ['sale_price'], message: 'Sale price must be lower than the original price.' })
  }
})
const orderStatuses = ['placed', 'confirmed', 'processing', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled']
const orderSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  mobile: z.string().trim().regex(/^(?:\+?92|0)?3\d{9}$/, 'Enter a valid Pakistani mobile number.'),
  email: z.union([z.string().trim().email().max(254), z.literal('')]).optional(),
  province: z.string().trim().min(2).max(60),
  city: z.string().trim().min(2).max(80),
  area: z.string().trim().min(2).max(120),
  address: z.string().trim().min(5).max(500),
  houseStreet: z.string().trim().min(3).max(200),
  postalCode: z.string().trim().max(20).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
  couponCode: z.string().trim().max(40).optional().default(''),
  items: z.array(z.object({
    productId: z.number().int().positive(),
    size: z.string().trim().min(1).max(20),
    color: z.string().trim().min(1).max(40),
    quantity: z.number().int().min(1).max(20),
  })).min(1).max(30),
}).superRefine((order, context) => {
  const variants = new Set()
  order.items.forEach((item, index) => {
    const key = `${item.productId}:${item.size}:${item.color}`
    if (variants.has(key)) context.addIssue({ code: 'custom', path: ['items', index], message: 'Combine duplicate product variants into one cart line.' })
    variants.add(key)
  })
})

function validate(schema, body, res) {
  const result = schema.safeParse(body)
  if (!result.success) {
    res.status(400).json({ error: 'Please check the information and try again.', details: result.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })) })
    return null
  }
  return result.data
}
function authenticated(req, res, next) {
  const user = req.session.user
  if (!user) return res.status(401).json({ error: 'Please sign in to continue.' })
  const current = db.prepare('SELECT role, blocked FROM users WHERE id = ?').get(user.id)
  if (!current || current.blocked) {
    req.session.destroy(() => {})
    return res.status(401).json({ error: 'Please sign in to continue.' })
  }
  user.role = current.role
  next()
}
function administrator(req, res, next) {
  const current = req.session.user && db.prepare('SELECT role, blocked FROM users WHERE id = ?').get(req.session.user.id)
  if (!current || current.blocked || current.role !== 'admin') return res.status(403).json({ error: 'Administrator access is required.' })
  req.session.user.role = current.role
  next()
}
function publicUser(user) {
  return user ? { id: user.id, name: user.name, email: user.email, role: user.role } : null
}
function makeReference(prefix) {
  const stamp = new Date().toISOString().slice(2, 10).replaceAll('-', '')
  return `${prefix}-${stamp}-${randomBytes(6).toString('hex').toUpperCase()}`
}
function money(value) { return `PKR ${Number(value).toLocaleString('en-PK')}` }
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character])
}

async function createInvoicePdf(order, items) {
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `COSOFLEX invoice ${order.invoice_number}`, Author: 'COSOFLEX WEAR' } })
  const chunks = []
  doc.on('data', (chunk) => chunks.push(chunk))
  const finished = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
  doc.fillColor('#131313').font('Helvetica-Bold').fontSize(21).text('COSOFLEX WEAR')
  doc.moveDown(0.3).fillColor('#777777').font('Helvetica').fontSize(9).text('CONSIDERED ESSENTIALS · MADE TO LIVE IN')
  doc.moveDown(2).fillColor('#111111').font('Helvetica-Bold').fontSize(19).text('INVOICE')
  doc.moveDown(0.4).font('Helvetica').fontSize(10).fillColor('#444444')
  doc.text(`Invoice ${order.invoice_number}`)
  doc.text(`Order ${order.order_number}`)
  doc.text(`Date ${new Date(order.created_at).toLocaleDateString('en-PK')}`)
  doc.moveDown()
  doc.font('Helvetica-Bold').fillColor('#111111').text('DELIVER TO')
  doc.font('Helvetica').fillColor('#444444').text(order.full_name)
  doc.text(`${order.house_street}, ${order.address}`)
  doc.text(`${order.area}, ${order.city}, ${order.province}${order.postal_code ? ` ${order.postal_code}` : ''}`)
  doc.text(order.mobile)
  doc.moveDown(1.5)
  doc.font('Helvetica-Bold').fillColor('#111111').text('ITEM', 48, doc.y, { continued: true, width: 250 })
  doc.text('SIZE / COLOUR', 300, doc.y, { continued: true, width: 100 })
  doc.text('QTY', 405, doc.y, { continued: true, width: 35, align: 'right' })
  doc.text('TOTAL', 450, doc.y, { width: 95, align: 'right' })
  doc.moveTo(48, doc.y + 7).lineTo(547, doc.y + 7).strokeColor('#dddddd').stroke()
  doc.moveDown(0.8)
  for (const item of items) {
    const y = doc.y
    doc.font('Helvetica').fontSize(10).fillColor('#222222').text(item.product_name, 48, y, { width: 240 })
    doc.fillColor('#666666').text(`${item.size} · ${item.color}`, 300, y, { width: 100 })
    doc.fillColor('#222222').text(String(item.quantity), 405, y, { width: 35, align: 'right' })
    doc.text(money(item.unit_price * item.quantity), 450, y, { width: 95, align: 'right' })
    doc.moveDown(1.5)
  }
  doc.moveDown(1)
  const right = 370
  const line = (label, amount, bold = false) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 12 : 10).fillColor('#222222')
    doc.text(label, right, doc.y, { continued: true, width: 100 })
    doc.text(money(amount), 465, doc.y, { width: 80, align: 'right' })
    doc.moveDown(0.7)
  }
  line('Subtotal', order.subtotal)
  line('Delivery', order.shipping)
  if (order.discount) line('Discount', -order.discount)
  line('Total due · Cash on Delivery', order.total, true)
  doc.moveDown(3).font('Helvetica').fontSize(9).fillColor('#777777').text('Thank you for choosing COSOFLEX WEAR. We hope you love every wear.', { align: 'center' })
  doc.end()
  return finished
}

async function deliverEmail({ to, subject, html }) {
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
    console.warn(`Email not sent to ${to || '(unconfigured recipient)'}: RESEND_API_KEY and EMAIL_FROM are required.`)
    return false
  }
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, html }),
    })
    if (!response.ok) {
      console.error(`Email provider rejected message (${response.status}): ${await response.text()}`)
      return false
    }
    return true
  } catch (error) {
    console.error(`Email provider request failed: ${error.message}`)
    return false
  }
}

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }))
const sitemapOrigin = process.env.APP_ORIGIN?.replace(/\/$/, '') || (production ? '' : 'http://localhost:5173')
app.get('/robots.txt', (_req, res) => {
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin\n${sitemapOrigin ? `Sitemap: ${sitemapOrigin}/sitemap.xml\n` : ''}`)
})
app.get('/sitemap.xml', (_req, res) => {
  if (!sitemapOrigin) return res.status(503).type('text/plain').send('Set APP_ORIGIN to publish the sitemap.')
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${escapeHtml(sitemapOrigin)}/</loc></url></urlset>`)
})

app.get('/api/site', (_req, res) => res.json({ settings: settings() }))
app.post('/api/newsletter', orderLimiter, (req, res) => {
  const parsed = validate(z.object({ email: z.string().trim().email().max(254) }), req.body, res)
  if (!parsed) return
  db.prepare('INSERT OR IGNORE INTO newsletter_subscribers (email) VALUES (?)').run(parsed.email)
  res.status(201).json({ message: 'You are subscribed.' })
})
app.get('/api/products', (req, res) => {
  const { q = '', category, flag, sort = 'featured', min, max } = req.query
  const query = String(q).trim().slice(0, 100).toLowerCase()
  let products = db.prepare('SELECT * FROM products WHERE active = 1').all().map(productFromRow)
  if (query) products = products.filter((p) => `${p.name} ${p.description} ${p.category}`.toLowerCase().includes(query))
  if (category) products = products.filter((p) => p.category.toLowerCase() === String(category).toLowerCase())
  if (flag) products = products.filter((p) => p.flags.some((f) => f.toLowerCase() === String(flag).toLowerCase()))
  if (min !== undefined && Number.isFinite(Number(min))) products = products.filter((p) => (p.sale_price || p.price) >= Number(min))
  if (max !== undefined && Number.isFinite(Number(max))) products = products.filter((p) => (p.sale_price || p.price) <= Number(max))
  if (sort === 'newest') products.reverse()
  else if (sort === 'price-low') products.sort((a, b) => (a.sale_price || a.price) - (b.sale_price || b.price))
  else if (sort === 'price-high') products.sort((a, b) => (b.sale_price || b.price) - (a.sale_price || a.price))
  res.json({ products })
})
app.get('/api/products/:slug', (req, res) => {
  const product = productFromRow(db.prepare('SELECT * FROM products WHERE slug = ? AND active = 1').get(req.params.slug))
  if (!product) return res.status(404).json({ error: 'Product not found.' })
  res.json({ product })
})

app.post('/api/auth/register', authLimiter, async (req, res, next) => {
  const parsed = validate(z.object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(254),
    password: z.string().min(10).max(128),
  }), req.body, res)
  if (!parsed) return
  try {
    const hash = await bcrypt.hash(parsed.password, 12)
    const result = db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)').run(parsed.name, parsed.email, hash)
    req.session.regenerate((error) => {
      if (error) return next(error)
      req.session.user = { id: Number(result.lastInsertRowid), name: parsed.name, email: parsed.email, role: 'customer', blocked: 0 }
      res.status(201).json({ user: publicUser(req.session.user) })
    })
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'An account already exists for that email.' })
    next(error)
  }
})
app.post('/api/auth/login', authLimiter, async (req, res, next) => {
  const parsed = validate(loginSchema, req.body, res)
  if (!parsed) return
  try {
    const user = db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(parsed.email)
    if (!user || !(await bcrypt.compare(parsed.password, user.password_hash))) return res.status(401).json({ error: 'Email or password is incorrect.' })
    if (user.blocked) return res.status(403).json({ error: 'This account has been disabled. Contact customer support.' })
    req.session.regenerate((error) => {
      if (error) return next(error)
      req.session.user = { id: user.id, name: user.name, email: user.email, role: user.role, blocked: user.blocked }
      res.json({ user: publicUser(req.session.user) })
    })
  } catch (error) { next(error) }
})
app.get('/api/auth/me', (req, res) => res.json({ user: publicUser(req.session.user) }))
app.post('/api/auth/logout', (req, res, next) => req.session.destroy((error) => {
  if (error) return next(error)
  res.clearCookie('cosoflex.sid', { httpOnly: true, sameSite: 'lax', secure: production })
  res.status(204).end()
}))
app.post('/api/auth/forgot-password', authLimiter, async (req, res) => {
  const parsed = validate(z.object({ email: z.string().trim().email().max(254) }), req.body, res)
  if (!parsed) return
  const user = db.prepare('SELECT id, email FROM users WHERE email = ? COLLATE NOCASE').get(parsed.email)
  if (user) {
    const token = randomBytes(32).toString('hex')
    const hashed = createHash('sha256').update(token).digest('hex')
    db.prepare('CREATE TABLE IF NOT EXISTS password_resets (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, token_hash TEXT NOT NULL, expires INTEGER NOT NULL)').run()
    db.prepare('INSERT INTO password_resets (user_id, token_hash, expires) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET token_hash = excluded.token_hash, expires = excluded.expires')
      .run(user.id, hashed, Date.now() + 30 * 60 * 1000)
    const resetUrl = `${process.env.APP_ORIGIN || `http://localhost:${port}`}/reset-password?token=${token}`
    await deliverEmail({ to: user.email, subject: 'Reset your COSOFLEX WEAR password',     html: `<p>Use this link to reset your password. It expires in 30 minutes.</p><p><a href="${escapeHtml(resetUrl)}">Reset password</a></p>` })
  }
  res.json({ message: 'If that email is registered, password reset instructions will be sent.' })
})
app.post('/api/auth/reset-password', authLimiter, async (req, res, next) => {
  const parsed = validate(z.object({ token: z.string().length(64), password: z.string().min(10).max(128) }), req.body, res)
  if (!parsed) return
  try {
    const hashedToken = createHash('sha256').update(parsed.token).digest('hex')
    const reset = db.prepare('SELECT user_id FROM password_resets WHERE token_hash = ? AND expires > ?').get(hashedToken, Date.now())
    if (!reset) return res.status(400).json({ error: 'This reset link has expired or is invalid.' })
    const passwordHash = await bcrypt.hash(parsed.password, 12)
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, reset.user_id)
    db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(reset.user_id)
    res.json({ message: 'Password updated. You can now sign in.' })
  } catch (error) { next(error) }
})
app.patch('/api/account/profile', authenticated, (req, res) => {
  const parsed = validate(z.object({ name: z.string().trim().min(2).max(120) }), req.body, res)
  if (!parsed) return
  db.prepare('UPDATE users SET name = ? WHERE id = ?').run(parsed.name, req.session.user.id)
  req.session.user.name = parsed.name
  res.json({ user: publicUser(req.session.user) })
})
app.patch('/api/account/password', authenticated, async (req, res) => {
  const parsed = validate(z.object({ currentPassword: z.string().min(1).max(128), newPassword: z.string().min(10).max(128) }), req.body, res)
  if (!parsed) return
  const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.session.user.id)
  if (!await bcrypt.compare(parsed.currentPassword, user.password_hash)) return res.status(400).json({ error: 'Current password is incorrect.' })
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await bcrypt.hash(parsed.newPassword, 12), req.session.user.id)
  res.json({ message: 'Password changed.' })
})

app.post('/api/coupons/check', (req, res) => {
  const parsed = validate(z.object({ code: z.string().trim().min(1).max(40), subtotal: z.number().int().nonnegative() }), req.body, res)
  if (!parsed) return
  const coupon = db.prepare('SELECT * FROM coupons WHERE code = ? COLLATE NOCASE AND active = 1').get(parsed.code)
  if (!coupon || (coupon.expires_at && new Date(coupon.expires_at).getTime() < Date.now()) || parsed.subtotal < coupon.minimum) {
    return res.status(400).json({ error: 'This discount code is not valid for this order.' })
  }
  const discount = coupon.kind === 'percent' ? Math.floor(parsed.subtotal * coupon.amount / 100) : Math.min(coupon.amount, parsed.subtotal)
  res.json({ code: coupon.code, discount })
})

app.post('/api/orders', orderLimiter, async (req, res, next) => {
  const parsed = validate(orderSchema, req.body, res)
  if (!parsed) return
  try {
    const order = db.transaction(() => {
      const requestedStock = new Map()
      for (const item of parsed.items) requestedStock.set(item.productId, (requestedStock.get(item.productId) || 0) + item.quantity)
      const items = parsed.items.map((requested) => {
        const product = productFromRow(db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(requested.productId))
        if (!product) throw Object.assign(new Error('A product in your cart is no longer available.'), { status: 400 })
        if (!product.sizes.includes(requested.size) || !product.colors.includes(requested.color)) throw Object.assign(new Error(`${product.name} is not available in that size or colour.`), { status: 400 })
        if (product.stock < requestedStock.get(product.id)) throw Object.assign(new Error(`${product.name} has only ${product.stock} left in stock.`), { status: 409 })
        const unitPrice = product.sale_price || product.price
        return { ...requested, product, unitPrice }
      })
      const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
      const shippingConfig = settings().shipping || { fee: 250, freeAbove: 15000 }
      const shipping = subtotal >= shippingConfig.freeAbove ? 0 : shippingConfig.fee
      let discount = 0
      if (parsed.couponCode) {
        const coupon = db.prepare('SELECT * FROM coupons WHERE code = ? COLLATE NOCASE AND active = 1').get(parsed.couponCode)
        if (!coupon || (coupon.expires_at && new Date(coupon.expires_at).getTime() < Date.now()) || subtotal < coupon.minimum) {
          throw Object.assign(new Error('This discount code is not valid for this order.'), { status: 400 })
        }
        discount = coupon.kind === 'percent' ? Math.floor(subtotal * coupon.amount / 100) : Math.min(coupon.amount, subtotal)
      }
      const orderNumber = makeReference('CF')
      const invoiceNumber = makeReference('INV')
      const mobile = parsed.mobile.replace(/[\s()-]/g, '')
      const orderData = {
        user_id: req.session.user?.id || null, order_number: orderNumber, invoice_number: invoiceNumber,
        full_name: parsed.fullName, mobile, email: parsed.email || null, province: parsed.province, city: parsed.city,
        area: parsed.area, address: parsed.address, house_street: parsed.houseStreet, postal_code: parsed.postalCode || null,
        notes: parsed.notes || null, subtotal, shipping, discount, total: subtotal + shipping - discount, status: 'placed',
        created_at: new Date().toISOString(),
      }
      const inserted = db.prepare(`
        INSERT INTO orders (user_id, order_number, invoice_number, full_name, mobile, email, province, city, area, address, house_street, postal_code, notes, subtotal, shipping, discount, total, status, created_at)
        VALUES (@user_id, @order_number, @invoice_number, @full_name, @mobile, @email, @province, @city, @area, @address, @house_street, @postal_code, @notes, @subtotal, @shipping, @discount, @total, @status, @created_at)
      `).run(orderData)
      const orderId = Number(inserted.lastInsertRowid)
      const insertItem = db.prepare('INSERT INTO order_items (order_id, product_id, product_name, image, size, color, quantity, unit_price) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      const decrement = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?')
      const savedItems = items.map((item) => {
        insertItem.run(orderId, item.product.id, item.product.name, item.product.images[0] || null, item.size, item.color, item.quantity, item.unitPrice)
        decrement.run(item.quantity, item.product.id)
        return { product_name: item.product.name, image: item.product.images[0] || null, size: item.size, color: item.color, quantity: item.quantity, unit_price: item.unitPrice }
      })
      return { id: orderId, ...orderData, items: savedItems }
    })()
    const invoice = await createInvoicePdf(order, order.items)
    db.prepare('UPDATE orders SET invoice_pdf = ? WHERE id = ?').run(invoice, order.id)
    const emailSent = order.email ? await deliverEmail({
      to: order.email,
      subject: `Order ${order.order_number} received`,
      html: `<p>Thank you, ${escapeHtml(order.full_name)}. Your order <strong>${escapeHtml(order.order_number)}</strong> has been received.</p><p>Total due on delivery: ${money(order.total)}.</p>`,
    }) : false
    const adminNotified = process.env.ADMIN_NOTIFICATION_EMAIL ? await deliverEmail({
      to: process.env.ADMIN_NOTIFICATION_EMAIL,
      subject: `New COSOFLEX order ${order.order_number}`,
      html: `<p>New COD order from ${escapeHtml(order.full_name)} for ${money(order.total)}.</p>`,
    }) : false
    res.status(201).json({
      order: { id: order.id, orderNumber: order.order_number, invoiceNumber: order.invoice_number, total: order.total, status: order.status, mobile: order.mobile },
      notifications: { customerEmail: order.email ? (emailSent ? 'sent' : 'not_sent') : 'not_provided', adminEmail: process.env.ADMIN_NOTIFICATION_EMAIL ? (adminNotified ? 'sent' : 'not_sent') : 'not_configured' },
    })
  } catch (error) { next(error) }
})
app.get('/api/orders/track', orderLimiter, (req, res) => {
  const parsed = validate(z.object({
    orderNumber: z.string().trim().min(5).max(40),
    mobile: z.string().trim().regex(/^(?:\+?92|0)?3\d{9}$/),
  }), req.query, res)
  if (!parsed) return
  const order = db.prepare('SELECT order_number, invoice_number, full_name, city, status, tracking_number, created_at FROM orders WHERE order_number = ? AND mobile = ?')
    .get(parsed.orderNumber, parsed.mobile.replace(/[\s()-]/g, ''))
  if (!order) return res.status(404).json({ error: 'We could not find an order matching those details.' })
  const items = db.prepare('SELECT product_name, size, color, quantity FROM order_items WHERE order_id = (SELECT id FROM orders WHERE order_number = ?)').all(order.order_number)
  res.json({ order: { ...order, items } })
})
app.get('/api/orders', authenticated, (req, res) => {
  const orders = db.prepare('SELECT id, order_number, invoice_number, total, status, created_at FROM orders WHERE user_id = ? ORDER BY created_at DESC').all(req.session.user.id)
  res.json({ orders })
})
app.get('/api/orders/:orderNumber/invoice', async (req, res, next) => {
  const order = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(req.params.orderNumber)
  if (!order) return res.status(404).json({ error: 'Invoice not found.' })
  const sessionUser = req.session.user
  const mobile = String(req.query.mobile || '').replace(/[\s()-]/g, '')
  if (!(sessionUser?.role === 'admin' || (sessionUser?.id && sessionUser.id === order.user_id) || (mobile && mobile === order.mobile))) {
    return res.status(403).json({ error: 'Provide the order mobile number or sign in to download this invoice.' })
  }
  try {
    const pdf = order.invoice_pdf || await createInvoicePdf(order, db.prepare('SELECT product_name, size, color, quantity, unit_price FROM order_items WHERE order_id = ?').all(order.id))
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${order.invoice_number}.pdf"`, 'Cache-Control': 'private, no-store' })
    res.send(pdf)
  } catch (error) { next(error) }
})

app.get('/api/admin/summary', administrator, (_req, res) => {
  const totals = db.prepare(`
    SELECT COUNT(*) AS order_count,
      COALESCE(SUM(CASE WHEN status = 'delivered' THEN total ELSE 0 END), 0) AS delivered_sales,
      COALESCE(SUM(CASE WHEN status = 'placed' THEN 1 ELSE 0 END), 0) AS pending_count,
      COALESCE(SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END), 0) AS delivered_count,
      COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled_count
    FROM orders
  `).get()
  const customers = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'customer'").get().count
  const products = db.prepare('SELECT COUNT(*) AS count FROM products').get().count
  const topProducts = db.prepare(`
    SELECT product_name AS name, SUM(quantity) AS units
    FROM order_items JOIN orders ON orders.id = order_items.order_id
    WHERE orders.status != 'cancelled' GROUP BY product_id ORDER BY units DESC LIMIT 5
  `).all()
  res.json({ totals: { ...totals, customer_count: customers, product_count: products }, topProducts })
})
app.get('/api/admin/orders', administrator, (req, res) => {
  const query = String(req.query.q || '').trim().slice(0, 100)
  const orders = db.prepare(`
    SELECT id, order_number, invoice_number, full_name, mobile, city, total, status, tracking_number, created_at
    FROM orders
    WHERE (? = '' OR order_number LIKE ? OR full_name LIKE ? OR mobile LIKE ?)
    ORDER BY created_at DESC LIMIT 200
  `).all(query, `%${query}%`, `%${query}%`, `%${query}%`)
  res.json({ orders })
})
app.patch('/api/admin/orders/:id', administrator, (req, res) => {
  const parsed = validate(z.object({ status: z.enum(orderStatuses), trackingNumber: z.string().trim().max(100).optional() }), req.body, res)
  if (!parsed) return
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(req.params.id))
  if (!order) return res.status(404).json({ error: 'Order not found.' })
  try {
    db.transaction(() => {
      if (parsed.status === 'cancelled' && order.status !== 'cancelled') {
        const items = db.prepare('SELECT product_id, SUM(quantity) AS quantity FROM order_items WHERE order_id = ? AND product_id IS NOT NULL GROUP BY product_id').all(order.id)
        for (const item of items) db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(item.quantity, item.product_id)
      } else if (order.status === 'cancelled' && parsed.status !== 'cancelled') {
        const items = db.prepare('SELECT product_id, SUM(quantity) AS quantity FROM order_items WHERE order_id = ? AND product_id IS NOT NULL GROUP BY product_id').all(order.id)
        for (const item of items) {
          const product = db.prepare('SELECT stock FROM products WHERE id = ?').get(item.product_id)
          if (!product || product.stock < item.quantity) throw Object.assign(new Error('There is not enough stock to reopen this order.'), { status: 409 })
          db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(item.quantity, item.product_id)
        }
      }
      db.prepare('UPDATE orders SET status = ?, tracking_number = ? WHERE id = ?').run(parsed.status, parsed.trackingNumber || order.tracking_number, order.id)
    })()
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message })
    throw error
  }
  if (order.email && order.status !== parsed.status) {
    void deliverEmail({ to: order.email, subject: `Order ${order.order_number} update`, html: `<p>Your COSOFLEX WEAR order ${order.order_number} is now ${parsed.status.replaceAll('_', ' ')}.</p>` })
  }
  res.json({ message: 'Order updated.' })
})
app.get('/api/admin/products', administrator, (_req, res) => {
  res.json({ products: db.prepare('SELECT * FROM products ORDER BY created_at DESC').all().map(productFromRow) })
})
app.post('/api/admin/products', administrator, (req, res) => {
  const parsed = validate(productSchema, req.body, res)
  if (!parsed) return
  try {
    const result = db.prepare(`
      INSERT INTO products (slug, name, description, category, price, sale_price, stock, sizes, colors, images, flags, active)
      VALUES (@slug, @name, @description, @category, @price, @sale_price, @stock, @sizes, @colors, @images, @flags, @active)
    `).run({ ...parsed, sale_price: parsed.sale_price ?? null, sizes: JSON.stringify(parsed.sizes), colors: JSON.stringify(parsed.colors), images: JSON.stringify(parsed.images), flags: JSON.stringify(parsed.flags), active: Number(parsed.active) })
    res.status(201).json({ product: productFromRow(db.prepare('SELECT * FROM products WHERE id = ?').get(result.lastInsertRowid)) })
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'A product already uses that URL slug.' })
    throw error
  }
})
app.patch('/api/admin/products/:id', administrator, (req, res) => {
  const parsed = validate(productSchema, req.body, res)
  if (!parsed) return
  const result = db.prepare(`
    UPDATE products SET slug=@slug, name=@name, description=@description, category=@category,
      price=@price, sale_price=@sale_price, stock=@stock, sizes=@sizes, colors=@colors,
      images=@images, flags=@flags, active=@active WHERE id=@id
  `).run({ ...parsed, id: Number(req.params.id), sale_price: parsed.sale_price ?? null, sizes: JSON.stringify(parsed.sizes), colors: JSON.stringify(parsed.colors), images: JSON.stringify(parsed.images), flags: JSON.stringify(parsed.flags), active: Number(parsed.active) })
  if (!result.changes) return res.status(404).json({ error: 'Product not found.' })
  res.json({ product: productFromRow(db.prepare('SELECT * FROM products WHERE id = ?').get(Number(req.params.id))) })
})
app.delete('/api/admin/products/:id', administrator, (req, res) => {
  const result = db.prepare('UPDATE products SET active = 0 WHERE id = ?').run(Number(req.params.id))
  if (!result.changes) return res.status(404).json({ error: 'Product not found.' })
  res.status(204).end()
})
app.get('/api/admin/customers', administrator, (_req, res) => {
  const customers = db.prepare(`
    SELECT u.id, u.name, u.email, u.blocked, u.created_at, COUNT(o.id) AS orders, COALESCE(SUM(CASE WHEN o.status != 'cancelled' THEN o.total ELSE 0 END), 0) AS lifetime_value
    FROM users u LEFT JOIN orders o ON o.user_id = u.id
    WHERE u.role = 'customer' GROUP BY u.id ORDER BY u.created_at DESC LIMIT 500
  `).all()
  res.json({ customers })
})
app.patch('/api/admin/customers/:id', administrator, (req, res) => {
  const parsed = validate(z.object({ blocked: z.boolean() }), req.body, res)
  if (!parsed) return
  const result = db.prepare("UPDATE users SET blocked = ? WHERE id = ? AND role = 'customer'").run(Number(parsed.blocked), Number(req.params.id))
  if (!result.changes) return res.status(404).json({ error: 'Customer not found.' })
  res.json({ message: 'Customer account updated.' })
})
app.put('/api/admin/settings/:key', administrator, (req, res) => {
  const schemas = {
    brand: z.object({ name: z.string().trim().min(2).max(80), announcement: z.string().trim().max(200), email: z.string().trim().email().max(254), instagram: z.string().url().max(500) }),
    hero: z.object({ eyebrow: z.string().trim().max(80), title: z.string().trim().min(2).max(120), subtitle: z.string().trim().max(240), image: imageSchema, cta: z.string().trim().min(2).max(80) }),
    story: z.object({ title: z.string().trim().min(2).max(120), body: z.string().trim().min(2).max(2000) }),
    shipping: z.object({ fee: z.number().int().nonnegative().max(100000), freeAbove: z.number().int().nonnegative().max(10000000) }),
  }
  const schema = schemas[req.params.key]
  if (!schema) return res.status(404).json({ error: 'Site setting not found.' })
  const parsed = validate(schema, req.body, res)
  if (!parsed) return
  const maximum = req.params.key === 'hero' ? 7000 : 5000
  if (JSON.stringify(parsed).length > maximum) return res.status(400).json({ error: 'This setting exceeds the allowed size.' })
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(req.params.key, JSON.stringify(parsed))
  res.json({ settings: settings() })
})
app.get('/api/admin/coupons', administrator, (_req, res) => res.json({ coupons: db.prepare('SELECT * FROM coupons ORDER BY code').all() }))
app.post('/api/admin/coupons', administrator, (req, res) => {
  const parsed = validate(z.object({
    code: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9_-]+$/),
    kind: z.enum(['percent', 'fixed']),
    amount: z.number().int().positive().max(1000000),
    minimum: z.number().int().nonnegative().max(10000000).default(0),
    expiresAt: z.string().datetime().nullable().optional(),
    active: z.boolean().default(true),
  }), req.body, res)
  if (!parsed) return
  if (parsed.kind === 'percent' && parsed.amount > 100) return res.status(400).json({ error: 'Percentage discount cannot exceed 100%.' })
  try {
    db.prepare('INSERT INTO coupons (code, kind, amount, minimum, expires_at, active) VALUES (?, ?, ?, ?, ?, ?)')
      .run(parsed.code.toUpperCase(), parsed.kind, parsed.amount, parsed.minimum, parsed.expiresAt || null, Number(parsed.active))
    res.status(201).json({ message: 'Coupon created.' })
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_PRIMARYKEY') return res.status(409).json({ error: 'That coupon code already exists.' })
    throw error
  }
})
app.patch('/api/admin/coupons/:code', administrator, (req, res) => {
  const parsed = validate(z.object({ active: z.boolean() }), req.body, res)
  if (!parsed) return
  const result = db.prepare('UPDATE coupons SET active = ? WHERE code = ? COLLATE NOCASE').run(Number(parsed.active), req.params.code)
  if (!result.changes) return res.status(404).json({ error: 'Coupon not found.' })
  res.json({ message: 'Coupon updated.' })
})

const uploadDirectory = path.resolve(process.cwd(), 'uploads')
await mkdir(uploadDirectory, { recursive: true })
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, uploadDirectory),
    filename: (_req, file, callback) => callback(null, `${randomBytes(16).toString('hex')}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 8 },
  fileFilter: (_req, file, callback) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      const error = new Error('Only JPEG, PNG, and WebP images are allowed.')
      error.status = 400
      return callback(error)
    }
    callback(null, true)
  },
})
app.post('/api/admin/uploads', administrator, upload.array('images', 8), async (req, res) => {
  const allowedSignatures = {
    '.jpg': (buffer) => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
    '.jpeg': (buffer) => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
    '.png': (buffer) => buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    '.webp': (buffer) => buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP',
  }
  const files = req.files || []
  if (!files.length) return res.status(400).json({ error: 'Choose at least one image to upload.' })
  for (const file of files) {
    const bytes = await readFile(file.path)
    const verify = allowedSignatures[path.extname(file.filename)]
    if (!verify?.(bytes)) {
      await Promise.all(files.map((item) => unlink(item.path).catch(() => {})))
      return res.status(400).json({ error: 'An uploaded file is not a valid supported image.' })
    }
  }
  res.status(201).json({ images: files.map((file) => `/uploads/${file.filename}`) })
})
app.use('/uploads', express.static(uploadDirectory, { fallthrough: false, maxAge: production ? '30d' : 0, immutable: production }))

if (production) {
  const clientDirectory = path.resolve(here, '../dist')
  app.use(express.static(clientDirectory, { index: false, maxAge: '1d' }))
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) return next()
    res.sendFile(path.join(clientDirectory, 'index.html'))
  })
}

app.use((error, _req, res, _next) => {
  if (res.headersSent) return
  if (error.status) return res.status(error.status).json({ error: error.message })
  if (error instanceof multer.MulterError) return res.status(400).json({ error: error.message })
  console.error(error)
  res.status(500).json({ error: 'Something went wrong. Please try again.' })
})

const server = app.listen(port, () => {
  console.log(`COSOFLEX WEAR API listening on http://localhost:${port}`)
  if (!process.env.SESSION_SECRET) console.warn('SESSION_SECRET is ephemeral; set it in .env to persist sessions across restarts.')
})

async function shutdown() {
  server.close(() => {
    db.close()
    process.exit(0)
  })
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
