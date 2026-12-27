import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDownRight, ArrowRight, Check, ChevronDown, ChevronRight,
  Heart, Menu, Minus, Plus, Search, ShieldCheck, ShoppingBag, Sparkles,
  UserRound, X,
} from 'lucide-react'
import './App.css'

const cash = (value) => `PKR ${Number(value || 0).toLocaleString('en-PK')}`
const currentYear = new Date().getFullYear()
const loadStored = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) || fallback } catch { return fallback }
}
async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
  })
  if (response.status === 204) return null
  const contentType = response.headers.get('content-type') || ''
  const result = contentType.includes('application/json') ? await response.json() : null
  if (!response.ok) throw new Error(result?.error || 'Something went wrong. Please try again.')
  return result
}

function Wordmark({ inverse = false }) {
  return <a className={`wordmark ${inverse ? 'wordmark-inverse' : ''}`} href="/" aria-label="COSOFLEX WEAR home">
    <span className="brand-mark">C<span>.</span></span>
    <span className="wordmark-name">COSOFLEX <b>WEAR</b></span>
  </a>
}

function ProductCard({ product, onOpen, isFavorite, onFavorite }) {
  return <article className="product-card">
    <div className="product-image-wrap" onClick={() => onOpen(product)} role="button" tabIndex={0} onKeyDown={(event) => event.key === 'Enter' && onOpen(product)}>
      <img className="product-image" src={product.images?.[0]} alt={product.name} loading="lazy" />
      {product.flags?.[0] && <span className="product-tag">{product.flags[0]}</span>}
      <button className={`favorite-button ${isFavorite ? 'is-favorite' : ''}`} onClick={(event) => { event.stopPropagation(); onFavorite(product.id) }} aria-label={isFavorite ? 'Remove from wishlist' : 'Add to wishlist'}>
        <Heart size={17} fill={isFavorite ? 'currentColor' : 'none'} />
      </button>
      <button className="quick-add" onClick={(event) => { event.stopPropagation(); onOpen(product) }}>Quick add <Plus size={14} /></button>
    </div>
    <button className="product-card-info" onClick={() => onOpen(product)}>
      <span className="product-name">{product.name}</span>
      <span className="product-price">
        {product.sale_price && <s>{cash(product.price)}</s>}
        {cash(product.sale_price || product.price)}
      </span>
    </button>
    <div className="swatch-row" aria-label="Available colours">
      {product.colors?.slice(0, 4).map((color) => <span className="swatch" title={color} key={color} style={{ background: color.toLowerCase() === 'ecru' || color.toLowerCase() === 'white' || color.toLowerCase() === 'natural' ? '#eee8dc' : color.toLowerCase() }} />)}
      <span className="swatch-caption">{product.colors?.length || 0} colours</span>
    </div>
  </article>
}

function ProductSection({ eyebrow, title, products, onOpen, favorites, onFavorite, link, onLink }) {
  if (!products.length) return null
  return <section className="section collection-section">
    <div className="section-heading">
      <div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2></div>
      <button className="text-link" onClick={onLink}>{link || 'Shop all'} <ArrowRight size={15} /></button>
    </div>
    <div className="product-grid">
      {products.slice(0, 4).map((product) => <ProductCard key={product.id} product={product} onOpen={onOpen} isFavorite={favorites.includes(product.id)} onFavorite={onFavorite} />)}
    </div>
  </section>
}

function LoadingScreen({ visible }) {
  return <div className={`loading-screen ${visible ? '' : 'loading-screen-hidden'}`} aria-hidden={!visible}>
    <div className="loading-mark"><span>C</span></div>
    <span className="loading-wordmark">COSOFLEX WEAR</span>
  </div>
}

function ProductDialog({ product, onClose, onAdd, onBuy }) {
  const [size, setSize] = useState(product.sizes?.[0] || '')
  const [color, setColor] = useState(product.colors?.[0] || '')
  const [quantity, setQuantity] = useState(1)
  const [imageIndex, setImageIndex] = useState(0)
  const [showSizeGuide, setShowSizeGuide] = useState(false)
  return <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className="product-dialog" role="dialog" aria-modal="true" aria-label={product.name}>
      <button className="icon-button dialog-close" onClick={onClose} aria-label="Close"><X /></button>
      <div className="dialog-image"><img src={product.images?.[imageIndex] || product.images?.[0]} alt={product.name} />
        {product.images?.length > 1 && <div className="image-switches">{product.images.map((image, index) => <button key={image} className={index === imageIndex ? 'selected' : ''} onClick={() => setImageIndex(index)} aria-label={`View image ${index + 1}`} />)}</div>}
      </div>
      <div className="dialog-details">
        <span className="eyebrow">{product.category}</span><h2>{product.name}</h2>
        <p className="dialog-price">{product.sale_price && <s>{cash(product.price)}</s>}{cash(product.sale_price || product.price)}</p>
        <p className="dialog-description">{product.description}</p>
        <div className="selector-label">Colour <strong>{color}</strong></div>
        <div className="option-row">{product.colors?.map((item) => <button key={item} className={`option-chip ${color === item ? 'selected' : ''}`} onClick={() => setColor(item)}>{item}</button>)}</div>
        <div className="selector-label size-label">Select size <span><button className="size-guide-link" type="button" onClick={() => setShowSizeGuide((open) => !open)}>Size guide</button></span></div>
        <div className="option-row">{product.sizes?.map((item) => <button key={item} className={`option-chip size-chip ${size === item ? 'selected' : ''}`} onClick={() => setSize(item)}>{item}</button>)}</div>
        {showSizeGuide && <p className="size-guide-note">Our pieces are designed for an easy, relaxed fit. Choose your usual size; size up for a roomier feel.</p>}
        <div className="availability"><span className={`stock-dot ${product.stock < 5 ? 'stock-low' : ''}`} />{product.stock > 0 ? `${product.stock} in stock` : 'Out of stock'}</div>
        <div className="dialog-actions">
          <div className="quantity-control"><button onClick={() => setQuantity(Math.max(1, quantity - 1))} aria-label="Decrease quantity"><Minus size={14} /></button><span>{quantity}</span><button onClick={() => setQuantity(Math.min(product.stock || 1, quantity + 1))} aria-label="Increase quantity"><Plus size={14} /></button></div>
          <button className="button button-dark add-button" disabled={!product.stock} onClick={() => onAdd({ product, size, color, quantity })}>Add to bag <ArrowRight size={15} /></button>
        </div>
        <button className="button button-outline buy-now-button" disabled={!product.stock} onClick={() => onBuy({ product, size, color, quantity })}>Buy now</button>
        <div className="shipping-note"><ShieldCheck size={17} /> Cash on delivery available nationwide in Pakistan.</div>
      </div>
    </section>
  </div>
}

function Drawer({ title, children, onClose, wide = false }) {
  return <div className="overlay drawer-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <aside className={`drawer ${wide ? 'drawer-wide' : ''}`} role="dialog" aria-modal="true">
      <div className="drawer-heading"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close"><X /></button></div>
      {children}
    </aside>
  </div>
}

function AuthForm({ onSuccess, initialMode = 'login' }) {
  const [mode, setMode] = useState(initialMode)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    const form = Object.fromEntries(new FormData(event.currentTarget))
    try {
      if (mode === 'forgot') {
        const result = await api('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email: form.email }) })
        setError(result.message)
      } else {
        const result = await api(`/api/auth/${mode}`, { method: 'POST', body: JSON.stringify(form) })
        onSuccess(result.user)
      }
    } catch (issue) { setError(issue.message) } finally { setBusy(false) }
  }
  return <form className="form-stack" onSubmit={submit}>
    {mode === 'register' && <label>Full name<input name="name" autoComplete="name" required minLength="2" maxLength="120" /></label>}
    <label>Email address<input name="email" type="email" autoComplete="email" required /></label>
    {mode !== 'forgot' && <label>Password<input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={mode === 'register' ? 10 : 1} maxLength="128" /></label>}
    {error && <p className={mode === 'forgot' ? 'form-notice' : 'form-error'}>{error}</p>}
    <button className="button button-dark form-submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : 'Send reset link'}</button>
    <div className="auth-switch">
      {mode === 'login' && <button type="button" onClick={() => { setMode('forgot'); setError('') }}>Forgot password?</button>}
      {mode !== 'forgot' && <button type="button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError('') }}>{mode === 'login' ? 'Create an account' : 'Already have an account? Sign in'}</button>}
      {mode === 'forgot' && <button type="button" onClick={() => { setMode('login'); setError('') }}>Back to sign in</button>}
    </div>
  </form>
}

function CheckoutForm({ cart, user, settings, onSuccess }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const shipping = settings.shipping || { fee: 250, freeAbove: 15000 }
  const subtotal = cart.reduce((sum, item) => sum + (item.product.sale_price || item.product.price) * item.quantity, 0)
  const delivery = subtotal >= shipping.freeAbove ? 0 : shipping.fee
  async function submit(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    const data = Object.fromEntries(new FormData(event.currentTarget))
    const payload = {
      fullName: data.fullName, mobile: data.mobile, email: data.email || '',
      province: data.province, city: data.city, area: data.area,
      address: data.address, houseStreet: data.houseStreet, postalCode: data.postalCode, notes: data.notes,
      items: cart.map((item) => ({ productId: item.product.id, size: item.size, color: item.color, quantity: item.quantity })),
    }
    try {
      const result = await api('/api/orders', { method: 'POST', body: JSON.stringify(payload) })
      onSuccess(result)
    } catch (issue) { setError(issue.message) } finally { setBusy(false) }
  }
  return <form className="checkout-form" onSubmit={submit}>
    <p className="form-intro">Delivery details <span>All fields marked * are required</span></p>
    <div className="form-grid">
      <label className="field-full">Full name *<input name="fullName" required autoComplete="name" defaultValue={user?.name || ''} /></label>
      <label>Mobile number *<input name="mobile" required inputMode="tel" placeholder="03XX XXXXXXX" autoComplete="tel" /></label>
      <label>Email <input name="email" type="email" autoComplete="email" defaultValue={user?.email || ''} /></label>
      <label>Province *<select name="province" required defaultValue=""><option value="" disabled>Select province</option>{['Punjab', 'Sindh', 'Khyber Pakhtunkhwa', 'Balochistan', 'Islamabad Capital Territory', 'Azad Jammu and Kashmir', 'Gilgit-Baltistan'].map((province) => <option key={province}>{province}</option>)}</select></label>
      <label>City *<input name="city" required placeholder="e.g. Lahore" /></label>
      <label>Area / locality *<input name="area" required placeholder="e.g. Gulberg III" /></label>
      <label>House number & street *<input name="houseStreet" required placeholder="House 14, Street 8" /></label>
      <label className="field-full">Complete delivery address *<textarea name="address" required rows="2" placeholder="Apartment, building, landmarks…" /></label>
      <label>Postal code <input name="postalCode" inputMode="numeric" /></label>
      <label className="field-full">Order notes <textarea name="notes" rows="2" placeholder="Anything our delivery partner should know?" /></label>
    </div>
    <div className="payment-method"><span className="payment-radio" /><div><strong>Cash on Delivery</strong><small>Pay in cash when your order arrives.</small></div><span className="cod-label">COD</span></div>
    <div className="checkout-totals"><div><span>Subtotal</span><strong>{cash(subtotal)}</strong></div><div><span>Delivery</span><strong>{delivery === 0 ? 'Complimentary' : cash(delivery)}</strong></div><div className="checkout-total"><span>Total due</span><strong>{cash(subtotal + delivery)}</strong></div></div>
    {error && <p className="form-error">{error}</p>}
    <button className="button button-dark form-submit" disabled={busy}>{busy ? 'Placing your order…' : 'Place COD order · ' + cash(subtotal + delivery)}</button>
    <p className="secure-note"><ShieldCheck size={14} /> Your delivery details are securely processed.</p>
  </form>
}

function TrackForm() {
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault(); setError(''); setResult(null)
    const data = new FormData(event.currentTarget)
    try {
      const response = await api(`/api/orders/track?orderNumber=${encodeURIComponent(data.get('orderNumber'))}&mobile=${encodeURIComponent(data.get('mobile'))}`)
      setResult(response.order)
    } catch (issue) { setError(issue.message) }
  }
  return <div><p className="drawer-copy">Enter your order reference and the mobile number used at checkout.</p>
    <form className="form-stack" onSubmit={submit}>
      <label>Order number<input name="orderNumber" required placeholder="CF-YYMMDD-123456" /></label>
      <label>Mobile number<input name="mobile" required inputMode="tel" placeholder="03XX XXXXXXX" /></label>
      {error && <p className="form-error">{error}</p>}
      <button className="button button-dark form-submit">Track order</button>
    </form>
    {result && <div className="tracking-result"><span className="eyebrow">ORDER {result.order_number}</span><h3>{result.status.replaceAll('_', ' ')}</h3><p>For {result.full_name} · {result.city}</p><div className="tracking-steps">{['placed', 'confirmed', 'processing', 'packed', 'shipped', 'out_for_delivery', 'delivered'].map((step) => <span key={step} className={result.status === step ? 'active' : ''}><i />{step.replaceAll('_', ' ')}</span>)}</div>{result.tracking_number && <p>Courier reference: {result.tracking_number}</p>}</div>}
  </div>
}

function AccountPanel({ user, onClose, onLogout }) {
  const [orders, setOrders] = useState([])
  const [notice, setNotice] = useState('')
  useEffect(() => { api('/api/orders').then((result) => setOrders(result.orders)).catch((error) => setNotice(error.message)) }, [])
  async function downloadInvoice(orderNumber) {
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderNumber)}/invoice`, { credentials: 'same-origin' })
      if (!response.ok) throw new Error('Invoice could not be downloaded.')
      const blob = await response.blob()
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob); link.download = `${orderNumber}.pdf`; link.click()
      URL.revokeObjectURL(link.href)
    } catch (error) { setNotice(error.message) }
  }
  return <Drawer title={`Hello, ${user.name.split(' ')[0]}`} onClose={onClose}>
    <p className="drawer-copy">{user.email}</p><span className="eyebrow account-eyebrow">YOUR ORDERS</span>
    {orders.length ? <div className="account-orders">{orders.map((order) => <article key={order.id}><div><strong>{order.order_number}</strong><span>{new Date(order.created_at).toLocaleDateString('en-PK')}</span></div><div><span className="status-pill">{order.status.replaceAll('_', ' ')}</span><strong>{cash(order.total)}</strong></div><button className="text-link" onClick={() => downloadInvoice(order.order_number)}>Download invoice <ArrowDownRight size={14} /></button></article>)}</div> : <p className="empty-note">{notice || 'Your order history will appear here.'}</p>}
    <button className="button button-outline form-submit logout-button" onClick={onLogout}>Sign out</button>
  </Drawer>
}

function AdminPortal({ user, onLogin }) {
  const [activeTab, setActiveTab] = useState('overview')
  const [summary, setSummary] = useState(null)
  const [orders, setOrders] = useState([])
  const [products, setProducts] = useState([])
  const [customers, setCustomers] = useState([])
  const [coupons, setCoupons] = useState([])
  const [settings, setSettings] = useState(null)
  const [editingProduct, setEditingProduct] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    if (!user || user.role !== 'admin') return
    try {
      const [overview, orderData, productData, customerData, site, couponData] = await Promise.all([
        api('/api/admin/summary'), api('/api/admin/orders'), api('/api/admin/products'), api('/api/admin/customers'), api('/api/site'), api('/api/admin/coupons'),
      ])
      setSummary(overview); setOrders(orderData.orders); setProducts(productData.products); setCustomers(customerData.customers); setSettings(site.settings); setCoupons(couponData.coupons)
    } catch (issue) { setError(issue.message) }
  }, [user])
  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh() }, 0)
    return () => window.clearTimeout(timer)
  }, [refresh])

  async function updateOrder(id, status, trackingNumber) {
    setError(''); setMessage('')
    try {
      await api(`/api/admin/orders/${id}`, { method: 'PATCH', body: JSON.stringify({ status, trackingNumber }) })
      setMessage('Order status saved.'); await refresh()
    } catch (issue) { setError(issue.message) }
  }
  async function saveSetting(key, value) {
    setError(''); setMessage('')
    try {
      const response = await api(`/api/admin/settings/${key}`, { method: 'PUT', body: JSON.stringify(value) })
      setSettings(response.settings); setMessage('Website content published.')
    } catch (issue) { setError(issue.message) }
  }
  async function saveProduct(event) {
    event.preventDefault(); setError(''); setMessage(''); setBusy(true)
    const formElement = event.currentTarget
    const form = Object.fromEntries(new FormData(formElement))
    try {
      await api(editingProduct ? `/api/admin/products/${editingProduct.id}` : '/api/admin/products', { method: editingProduct ? 'PATCH' : 'POST', body: JSON.stringify({
        ...form, price: Number(form.price), sale_price: form.sale_price ? Number(form.sale_price) : null,
        stock: Number(form.stock), sizes: form.sizes.split(',').map((x) => x.trim()).filter(Boolean),
        colors: form.colors.split(',').map((x) => x.trim()).filter(Boolean),
        images: [form.image], flags: form.flags.split(',').map((x) => x.trim()).filter(Boolean), active: true,
      }) })
      formElement.reset(); setMessage(editingProduct ? 'Product changes saved.' : 'Product added to the catalog.'); setEditingProduct(null); await refresh()
    } catch (issue) { setError(issue.message) } finally { setBusy(false) }
  }
  async function saveCoupon(event) {
    event.preventDefault(); setError(''); setMessage(''); setBusy(true)
    const formElement = event.currentTarget
    const form = Object.fromEntries(new FormData(formElement))
    try {
      await api('/api/admin/coupons', { method: 'POST', body: JSON.stringify({
        code: form.code, kind: form.kind, amount: Number(form.amount), minimum: Number(form.minimum || 0),
        expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null, active: true,
      }) })
      formElement.reset(); setMessage('Discount code created.'); await refresh()
    } catch (issue) { setError(issue.message) } finally { setBusy(false) }
  }
  async function setBlocked(id, blocked) {
    try { await api(`/api/admin/customers/${id}`, { method: 'PATCH', body: JSON.stringify({ blocked: !blocked }) }); await refresh() }
    catch (issue) { setError(issue.message) }
  }

  if (!user) return <main className="admin-login-page"><Wordmark /><div className="admin-login-card"><span className="eyebrow">PRIVATE ACCESS</span><h1>Administrator sign in</h1><p>Only authorized COSOFLEX team members can access this workspace.</p><AuthForm initialMode="login" onSuccess={onLogin} /></div><a className="text-link back-store" href="/">← Back to the store</a></main>
  if (user.role !== 'admin') return <main className="admin-login-page"><Wordmark /><div className="admin-login-card"><h1>Access restricted</h1><p>This account does not have administrator permissions.</p><a className="text-link" href="/">Return to the store <ArrowRight size={15} /></a></div></main>

  const tabs = [['overview', 'Overview'], ['orders', 'Orders'], ['products', 'Products'], ['discounts', 'Discounts'], ['customers', 'Customers'], ['content', 'Store content']]
  return <main className="admin-shell">
    <aside className="admin-sidebar"><Wordmark inverse /><div className="admin-sidebar-label">WORKSPACE</div>
      {tabs.map(([tab, label]) => <button key={tab} className={`admin-nav-item ${activeTab === tab ? 'active' : ''}`} onClick={() => { setActiveTab(tab); setError(''); setMessage('') }}><span className="admin-nav-dot" />{label}{tab === 'orders' && summary?.totals?.pending_count > 0 && <span className="nav-count">{summary.totals.pending_count}</span>}</button>)}
      <a className="admin-preview-link" href="/">← View storefront</a>
      <div className="admin-profile"><span className="admin-avatar">{user.name[0]}</span><div><strong>{user.name}</strong><span>Administrator</span></div><button className="admin-logout" onClick={async () => { await api('/api/auth/logout', { method: 'POST' }); location.reload() }}>Sign out</button></div>
    </aside>
    <section className="admin-main">
      <header className="admin-topbar"><div><span className="eyebrow">COSOFLEX / ADMIN</span><h1>{tabs.find(([tab]) => tab === activeTab)?.[1]}</h1></div><button className="admin-refresh" onClick={refresh}>Refresh data</button></header>
      <div className="admin-content">
        {message && <div className="admin-success"><Check size={16} />{message}</div>}{error && <div className="admin-error">{error}</div>}
        {activeTab === 'overview' && <><div className="metric-grid">{[
          ['Gross delivered sales', cash(summary?.totals?.delivered_sales)], ['All orders', summary?.totals?.order_count ?? '—'],
          ['Awaiting confirmation', summary?.totals?.pending_count ?? '—'], ['Customers', summary?.totals?.customer_count ?? '—'],
        ].map(([label, value]) => <article className="metric-card" key={label}><span>{label}</span><strong>{value}</strong><small>Lifetime</small></article>)}</div>
        <div className="admin-panel"><div className="admin-panel-heading"><div><span className="eyebrow">LATEST ACTIVITY</span><h2>Recent orders</h2></div><button className="text-link" onClick={() => setActiveTab('orders')}>All orders <ArrowRight size={14} /></button></div><OrderTable orders={orders.slice(0, 6)} onUpdate={updateOrder} /></div>
        <div className="admin-panel"><span className="eyebrow">BEST SELLERS</span><h2>Product performance</h2><div className="top-products">{summary?.topProducts?.length ? summary.topProducts.map((item) => <div key={item.name}><span>{item.name}</span><strong>{item.units} sold</strong></div>) : <p className="empty-note">Sales insights will appear after your first orders.</p>}</div></div></>}
        {activeTab === 'orders' && <div className="admin-panel"><div className="admin-panel-heading"><div><span className="eyebrow">FULFILMENT</span><h2>Order management</h2></div><span className="table-count">{orders.length} orders</span></div><OrderTable orders={orders} onUpdate={updateOrder} /></div>}
        {activeTab === 'products' && <div className="admin-two-column"><div className="admin-panel"><span className="eyebrow">CATALOGUE</span><h2>Products</h2><div className="admin-product-list">{products.map((product) => <div className="admin-product-row" key={product.id}><img src={product.images?.[0]} alt="" /><div><strong>{product.name}</strong><span>{cash(product.sale_price || product.price)} · {product.stock} in stock</span></div><span className={`stock-badge ${product.active ? '' : 'inactive'}`}>{product.active ? 'Live' : 'Hidden'}</span><button className="admin-small-button" onClick={() => setEditingProduct(product)}>Edit</button><button className="admin-small-button" onClick={async () => { try { await api(`/api/admin/products/${product.id}`, { method: 'DELETE' }); await refresh() } catch (issue) { setError(issue.message) } }}>Hide</button></div>)}</div></div>
          <div className="admin-panel"><span className="eyebrow">{editingProduct ? 'EDIT CATALOGUE ITEM' : 'ADD TO COLLECTION'}</span><h2>{editingProduct ? editingProduct.name : 'New product'}</h2><form key={editingProduct?.id || 'new-product'} className="admin-form" onSubmit={saveProduct}>
            <label>Product name<input name="name" required defaultValue={editingProduct?.name || ''} /></label><label>URL slug<input name="slug" required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" defaultValue={editingProduct?.slug || ''} /></label>
            <label>Description<textarea name="description" rows="3" required defaultValue={editingProduct?.description || ''} /></label><div className="admin-form-row"><label>Category<input name="category" required defaultValue={editingProduct?.category || ''} /></label><label>Price (PKR)<input name="price" type="number" min="1" required defaultValue={editingProduct?.price || ''} /></label></div>
            <div className="admin-form-row"><label>Sale price<input name="sale_price" type="number" min="1" defaultValue={editingProduct?.sale_price || ''} /></label><label>Stock<input name="stock" type="number" min="0" required defaultValue={editingProduct?.stock ?? ''} /></label></div>
            <label>Image URL or store path<input name="image" required defaultValue={editingProduct?.images?.[0] || ''} placeholder="/images/product-hoodie.svg or https://…" /></label>
            <label>Sizes <small>comma separated</small><input name="sizes" defaultValue={editingProduct?.sizes?.join(', ') || 'S, M, L, XL'} required /></label>
            <label>Colours <small>comma separated</small><input name="colors" defaultValue={editingProduct?.colors?.join(', ') || 'Black, Ecru'} required /></label>
            <label>Tags <small>comma separated</small><input name="flags" defaultValue={editingProduct?.flags?.join(', ') || ''} placeholder="New arrival, Featured" /></label>
            <button className="button button-dark" disabled={busy}>{busy ? 'Saving…' : editingProduct ? 'Save changes' : 'Save product'}</button>
            {editingProduct && <button type="button" className="admin-small-button" onClick={() => setEditingProduct(null)}>Cancel editing</button>}
          </form></div></div>}
        {activeTab === 'discounts' && <div className="admin-two-column"><div className="admin-panel"><span className="eyebrow">PROMOTIONS</span><h2>Discount codes</h2><div className="coupon-list">{coupons.map((coupon) => <article key={coupon.code}><div><strong>{coupon.code}</strong><span>{coupon.kind === 'percent' ? `${coupon.amount}% off` : `${cash(coupon.amount)} off`} · min. {cash(coupon.minimum)}</span></div><span className={`stock-badge ${coupon.active ? '' : 'inactive'}`}>{coupon.active ? 'Active' : 'Paused'}</span><button className="admin-small-button" onClick={async () => { try { await api(`/api/admin/coupons/${encodeURIComponent(coupon.code)}`, { method: 'PATCH', body: JSON.stringify({ active: !coupon.active }) }); await refresh() } catch (issue) { setError(issue.message) } }}>{coupon.active ? 'Pause' : 'Activate'}</button></article>)}{!coupons.length && <p className="empty-note">Create your first customer discount.</p>}</div></div>
          <div className="admin-panel"><span className="eyebrow">NEW PROMOTION</span><h2>Create a discount</h2><form className="admin-form" onSubmit={saveCoupon}><label>Code<input name="code" required pattern="[a-zA-Z0-9_-]+" /></label><label>Discount type<select name="kind"><option value="percent">Percentage</option><option value="fixed">Fixed PKR amount</option></select></label><div className="admin-form-row"><label>Amount<input name="amount" type="number" min="1" required /></label><label>Minimum order (PKR)<input name="minimum" type="number" min="0" defaultValue="0" /></label></div><label>Expires at <small>optional</small><input name="expiresAt" type="datetime-local" /></label><button className="button button-dark" disabled={busy}>Create code</button></form></div></div>}
        {activeTab === 'customers' && <div className="admin-panel"><span className="eyebrow">COMMUNITY</span><h2>Customers</h2><div className="customer-list">{customers.map((customer) => <article key={customer.id}><div className="customer-initial">{customer.name[0]}</div><div className="customer-main"><strong>{customer.name}</strong><span>{customer.email}</span></div><span>{customer.orders} orders</span><strong>{cash(customer.lifetime_value)}</strong><button className="admin-small-button" onClick={() => setBlocked(customer.id, customer.blocked)}>{customer.blocked ? 'Unblock' : 'Block'}</button></article>)}</div></div>}
        {activeTab === 'content' && settings && <div className="admin-two-column"><div className="admin-panel"><span className="eyebrow">HOMEPAGE</span><h2>Hero campaign</h2><form className="admin-form" onSubmit={(event) => { event.preventDefault(); const f = Object.fromEntries(new FormData(event.currentTarget)); saveSetting('hero', f) }}>
          <label>Eyebrow<input name="eyebrow" defaultValue={settings.hero?.eyebrow} /></label><label>Headline<input name="title" defaultValue={settings.hero?.title} /></label><label>Supporting text<textarea name="subtitle" defaultValue={settings.hero?.subtitle} rows="2" /></label><label>Hero image URL or store path<input name="image" defaultValue={settings.hero?.image} /></label><label>Button label<input name="cta" defaultValue={settings.hero?.cta} /></label><button className="button button-dark">Publish homepage</button>
        </form></div><div className="admin-panel"><span className="eyebrow">OUR STORY</span><h2>Brand story</h2><form className="admin-form" onSubmit={(event) => { event.preventDefault(); saveSetting('story', Object.fromEntries(new FormData(event.currentTarget))) }}>
          <label>Heading<input name="title" defaultValue={settings.story?.title} /></label><label>Story<textarea name="body" rows="5" defaultValue={settings.story?.body} /></label><button className="button button-dark">Publish story</button>
        </form></div><div className="admin-panel"><span className="eyebrow">DELIVERY</span><h2>Shipping settings</h2><form className="admin-form" onSubmit={(event) => { event.preventDefault(); const f = new FormData(event.currentTarget); saveSetting('shipping', { fee: Number(f.get('fee')), freeAbove: Number(f.get('freeAbove')) }) }}>
          <label>Delivery charge (PKR)<input name="fee" type="number" min="0" defaultValue={settings.shipping?.fee} /></label><label>Free delivery from (PKR)<input name="freeAbove" type="number" min="0" defaultValue={settings.shipping?.freeAbove} /></label><button className="button button-dark">Save delivery settings</button>
        </form><div className="admin-note"><ShieldCheck size={17} /> COD only · no courier API is connected.</div></div>
        <div className="admin-panel"><span className="eyebrow">BRAND</span><h2>Store identity</h2><form className="admin-form" onSubmit={(event) => { event.preventDefault(); saveSetting('brand', Object.fromEntries(new FormData(event.currentTarget))) }}>
          <label>Brand name<input name="name" defaultValue={settings.brand?.name} /></label><label>Announcement bar<input name="announcement" defaultValue={settings.brand?.announcement} /></label><label>Contact email<input name="email" type="email" defaultValue={settings.brand?.email} /></label><label>Instagram URL<input name="instagram" type="url" defaultValue={settings.brand?.instagram} /></label><button className="button button-dark">Save brand details</button>
        </form></div><div className="admin-panel"><span className="eyebrow">LIVE PREVIEW</span><h2>{settings.hero?.title}</h2><p className="admin-preview-copy">{settings.hero?.subtitle}</p><img className="admin-hero-preview" src={settings.hero?.image} alt="Current homepage hero" /></div></div>}
      </div>
    </section>
  </main>
}

function PasswordResetPage() {
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event) {
    event.preventDefault()
    setBusy(true); setError(''); setMessage('')
    const form = Object.fromEntries(new FormData(event.currentTarget))
    try {
      const result = await api('/api/auth/reset-password', { method: 'POST', body: JSON.stringify({ token: new URLSearchParams(location.search).get('token'), password: form.password }) })
      setMessage(result.message)
    } catch (issue) { setError(issue.message) } finally { setBusy(false) }
  }
  return <main className="admin-login-page"><Wordmark /><div className="admin-login-card"><span className="eyebrow">ACCOUNT SECURITY</span><h1>Choose a new password</h1><p>Use at least 10 characters for your new password.</p><form className="form-stack" onSubmit={submit}><label>New password<input type="password" name="password" minLength="10" maxLength="128" required autoComplete="new-password" /></label>{error && <p className="form-error">{error}</p>}{message && <p className="form-notice">{message}</p>}<button className="button button-dark form-submit" disabled={busy}>{busy ? 'Saving…' : 'Update password'}</button></form></div><a className="text-link back-store" href="/">← Back to the store</a></main>
}

function OrderTable({ orders, onUpdate }) {
  const statuses = ['placed', 'confirmed', 'processing', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled']
  return <div className="table-scroll"><table className="admin-table"><thead><tr><th>ORDER</th><th>CUSTOMER</th><th>DESTINATION</th><th>TOTAL</th><th>STATUS</th></tr></thead><tbody>
    {orders.map((order) => <tr key={order.id}><td><strong>{order.order_number}</strong><small>{new Date(order.created_at).toLocaleDateString('en-PK')}</small><a className="admin-invoice-link" href={`/api/orders/${encodeURIComponent(order.order_number)}/invoice`}>Invoice PDF</a></td><td>{order.full_name}<small>{order.mobile}</small></td><td>{order.city}</td><td>{cash(order.total)}</td><td><select value={order.status} onChange={(event) => onUpdate(order.id, event.target.value, order.tracking_number || '')}>{statuses.map((status) => <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>)}</select>{['shipped', 'out_for_delivery'].includes(order.status) && <input className="tracking-input" aria-label="Courier tracking number" placeholder="Tracking number" defaultValue={order.tracking_number || ''} onBlur={(event) => event.target.value && onUpdate(order.id, order.status, event.target.value)} />}</td></tr>)}
    {!orders.length && <tr><td colSpan="5" className="empty-row">Orders appear here when customers check out.</td></tr>}
  </tbody></table></div>
}

function Footer({ settings, onTrack }) {
  return <footer className="site-footer">
    <div className="footer-main"><div className="footer-brand"><Wordmark inverse /><p>Thoughtful essentials.<br />A little more intention in every detail.</p><a className="footer-social" href={settings.brand?.instagram || 'https://instagram.com/'} target="_blank" rel="noreferrer">Instagram <ArrowUpRightIcon /></a></div>
      <div className="footer-column"><span className="eyebrow">EXPLORE</span><a href="#new">New arrivals</a><a href="#collection">Shop all</a><a href="#story">Our story</a><button onClick={onTrack}>Track an order</button></div>
      <div className="footer-column"><span className="eyebrow">CUSTOMER CARE</span><a href="mailto:hello@cosoflexwear.pk">Contact us</a><a href="mailto:hello@cosoflexwear.pk">Shipping & returns</a><a href="mailto:hello@cosoflexwear.pk">FAQs</a><a href="mailto:hello@cosoflexwear.pk">Privacy policy</a></div>
      <div className="footer-newsletter"><span className="eyebrow">A NOTE FROM US</span><h3>Good things,<br />occasionally.</h3><p>New collections, thoughtful stories, and first access to what’s next.</p><Newsletter /></div>
    </div>
    <div className="footer-bottom"><span>© {currentYear} COSOFLEX WEAR</span><span>Made with intention · Pakistan</span><span>Cash on Delivery available nationwide</span></div>
  </footer>
}
function ArrowUpRightIcon() { return <ArrowRight size={14} /> }
function Newsletter() {
  const [message, setMessage] = useState('')
  async function submit(event) {
    event.preventDefault()
    const formElement = event.currentTarget
    const email = new FormData(event.currentTarget).get('email')
    try { await api('/api/newsletter', { method: 'POST', body: JSON.stringify({ email }) }); setMessage('You’re on the list. Thank you.'); formElement.reset() }
    catch (error) { setMessage(error.message) }
  }
  return <form className="newsletter-form" onSubmit={submit}><label className="sr-only" htmlFor="newsletter-email">Email address</label><input id="newsletter-email" name="email" type="email" required placeholder="Your email address" /><button aria-label="Subscribe"><ArrowRight size={17} /></button>{message && <span className="newsletter-message">{message}</span>}</form>
}

function Storefront({ initial }) {
  const products = initial.products
  const settings = initial.settings
  const [user, setUser] = useState(initial.user)
  const [cart, setCart] = useState(() => loadStored('cosoflex-cart', []))
  const [favorites, setFavorites] = useState(() => loadStored('cosoflex-wishlist', []))
  const [recent, setRecent] = useState(() => loadStored('cosoflex-recent', []))
  const [dialog, setDialog] = useState(null)
  const [selectedProduct, setSelectedProduct] = useState(null)
  const [receipt, setReceipt] = useState(null)
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [sort, setSort] = useState('featured')
  const [category, setCategory] = useState('All')
  const [sortMenu, setSortMenu] = useState(false)

  useEffect(() => { localStorage.setItem('cosoflex-cart', JSON.stringify(cart)) }, [cart])
  useEffect(() => { localStorage.setItem('cosoflex-wishlist', JSON.stringify(favorites)) }, [favorites])
  useEffect(() => { localStorage.setItem('cosoflex-recent', JSON.stringify(recent)) }, [recent])

  const filtered = useMemo(() => {
    let list = products.filter((p) => `${p.name} ${p.description} ${p.category}`.toLowerCase().includes(query.toLowerCase()))
    if (category !== 'All') list = list.filter((p) => p.category.toLowerCase() === category.toLowerCase())
    if (sort === 'price-low') list = [...list].sort((a, b) => (a.sale_price || a.price) - (b.sale_price || b.price))
    if (sort === 'price-high') list = [...list].sort((a, b) => (b.sale_price || b.price) - (a.sale_price || a.price))
    if (sort === 'newest') list = [...list].reverse()
    return list
  }, [products, query, category, sort])
  const bagCount = cart.reduce((sum, item) => sum + item.quantity, 0)
  const subtotal = cart.reduce((sum, item) => sum + (item.product.sale_price || item.product.price) * item.quantity, 0)
  const featured = products.filter((p) => p.flags.some((f) => f.toLowerCase() === 'featured' || f.toLowerCase() === 'bestseller')).slice(0, 4)
  const arrivals = products.filter((p) => p.flags.some((f) => f.toLowerCase() === 'new arrival')).slice(0, 4)
  const winter = products.filter((p) => p.flags.some((f) => f.toLowerCase() === 'winter')).slice(0, 4)
  const summer = products.filter((p) => p.flags.some((f) => f.toLowerCase() === 'summer')).slice(0, 4)
  const closeDialog = () => { setDialog(null); setReceipt(null) }
  function openProduct(product) {
    setSelectedProduct(product)
    setRecent((items) => [product.id, ...items.filter((id) => id !== product.id)].slice(0, 8))
    setDialog('product')
  }
  function addToCart(item, buyNow = false) {
    setCart((items) => {
      const existing = items.find((entry) => entry.product.id === item.product.id && entry.size === item.size && entry.color === item.color)
      if (existing) return items.map((entry) => entry === existing ? { ...entry, quantity: Math.min(entry.quantity + item.quantity, item.product.stock) } : entry)
      return [...items, item]
    })
    setDialog(buyNow ? 'checkout' : 'cart')
    setNotice(`${item.product.name} added to your bag`)
    window.setTimeout(() => setNotice(''), 2600)
  }
  function toggleFavorite(id) { setFavorites((items) => items.includes(id) ? items.filter((item) => item !== id) : [...items, id]) }
  function updateQuantity(item, amount) {
    setCart((items) => items.map((entry) => entry === item ? { ...entry, quantity: Math.max(1, Math.min(entry.product.stock, entry.quantity + amount)) } : entry))
  }
  async function signOut() {
    await api('/api/auth/logout', { method: 'POST' }); setUser(null); setDialog(null)
  }
  async function orderPlaced(result) {
    setCart([]); setReceipt(result); setDialog('receipt')
    if (user) {
      const updated = await api('/api/auth/me').catch(() => null)
      if (updated?.user) setUser(updated.user)
    }
  }
  const categoryList = ['All', ...new Set(products.map((p) => p.category))]

  return <>
    <header className="site-header">
      <button className="mobile-menu icon-button" onClick={() => setMenuOpen((open) => !open)} aria-label="Open menu"><Menu size={20} /></button>
      <Wordmark />
      <nav className={`main-nav ${menuOpen ? 'main-nav-open' : ''}`} aria-label="Main navigation">
        <a href="#collection" onClick={() => setMenuOpen(false)}>Shop</a><a href="#new" onClick={() => setMenuOpen(false)}>New arrivals</a><a href="#story" onClick={() => setMenuOpen(false)}>Our story</a><button onClick={() => { setDialog('track'); setMenuOpen(false) }}>Order tracking</button>
      </nav>
      <div className="header-actions">
        <button className="icon-button search-trigger" onClick={() => { setSearchOpen((open) => !open); document.querySelector('.search-input')?.focus() }} aria-label="Search"><Search size={19} /></button>
        <button className="icon-button account-trigger" onClick={() => setDialog(user ? 'account' : 'auth')} aria-label="My account"><UserRound size={19} /></button>
        <button className="icon-button bag-trigger" onClick={() => setDialog('cart')} aria-label={`Shopping bag, ${bagCount} items`}><ShoppingBag size={19} /><span className="bag-count">{bagCount}</span></button>
      </div>
    </header>
    <div className="announcement-bar"><Sparkles size={12} />{settings.brand?.announcement || 'Considered essentials, made to live in'}<span>·</span><button onClick={() => document.querySelector('#collection')?.scrollIntoView({ behavior: 'smooth' })}>Discover the collection</button></div>

    {searchOpen && <div className="search-bar"><Search size={18} /><input className="search-input" autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search the collection…" aria-label="Search products" /><button className="icon-button" onClick={() => { setSearchOpen(false); setQuery('') }} aria-label="Close search"><X size={18} /></button></div>}

    <main>
      <section className="hero" style={{ backgroundImage: `linear-gradient(90deg, rgba(17,17,17,.59), rgba(17,17,17,.05)), url("${settings.hero?.image}")` }}>
        <div className="hero-copy"><span className="hero-eyebrow">{settings.hero?.eyebrow || 'THE NEW STANDARD'}</span><h1>{settings.hero?.title || 'Made for the\nin-between.'}</h1><p>{settings.hero?.subtitle || 'Considered essentials. Made to live in.'}</p><button className="button button-light" onClick={() => document.querySelector('#collection')?.scrollIntoView({ behavior: 'smooth' })}>{settings.hero?.cta || 'Explore the collection'}<ArrowRight size={15} /></button></div>
        <div className="hero-bottom"><span>01 — 03</span><span>NEW SEASON · 2025</span><a href="#collection">SCROLL TO EXPLORE <ArrowDownRight size={13} /></a></div>
      </section>

      <div className="service-strip"><span>Thoughtful design, always</span><i /><span>Nationwide delivery in Pakistan</span><i /><span>Secure Cash on Delivery</span><i /><span>Complimentary shipping over {cash(settings.shipping?.freeAbove || 15000)}</span></div>

      <section className="section category-section">
        <div className="section-heading"><div><span className="eyebrow">FIND YOUR FORM</span><h2>Considered, for every day.</h2></div><span className="section-aside">A wardrobe, thoughtfully edited.</span></div>
        <div className="category-grid">
          <button className="category-card category-men" onClick={() => { setCategory('All'); document.querySelector('#collection')?.scrollIntoView({ behavior: 'smooth' }) }}><img src="/images/look-02.svg" alt="Model in a considered everyday look" loading="lazy" /><span>01 / THE EDIT</span><strong>Everyday forms</strong><i>Explore the edit <ArrowRight size={14} /></i></button>
          <button className="category-card category-women" onClick={() => { setCategory('Outerwear'); document.querySelector('#collection')?.scrollIntoView({ behavior: 'smooth' }) }}><img src="/images/look-03.svg" alt="Contemporary seasonal styling" loading="lazy" /><span>02 / THE LAYERS</span><strong>Made to layer</strong><i>Explore the edit <ArrowRight size={14} /></i></button>
          <button className="category-card category-detail" onClick={() => { setCategory('Accessories'); document.querySelector('#collection')?.scrollIntoView({ behavior: 'smooth' }) }}><img src="/images/product-tote.svg" alt="Minimal modern wardrobe" loading="lazy" /><span>03 / THE DETAILS</span><strong>Finishing touches</strong><i>Explore the edit <ArrowRight size={14} /></i></button>
        </div>
      </section>

      <div id="new"><ProductSection eyebrow="JUST ARRIVED" title="New, with intention." products={arrivals} onOpen={openProduct} favorites={favorites} onFavorite={toggleFavorite} onLink={() => { setCategory('All'); document.querySelector('#collection')?.scrollIntoView({ behavior: 'smooth' }) }} /></div>
      {featured.length > 0 && <ProductSection eyebrow="THE MOST LOVED" title="Familiar favourites." products={featured} onOpen={openProduct} favorites={favorites} onFavorite={toggleFavorite} onLink={() => { setCategory('All'); document.querySelector('#collection')?.scrollIntoView({ behavior: 'smooth' }) }} />}

      <section className="story-banner" id="story"><div className="story-image"><img src="/images/look-03.svg" alt="Thoughtfully crafted clothing in a considered wardrobe" loading="lazy" /></div><div className="story-copy"><span className="eyebrow">A LITTLE MORE INTENTION</span><h2>{settings.story?.title || 'Less, but better.'}</h2><p>{settings.story?.body || 'We believe the best wardrobe is built slowly. COSOFLEX creates considered essentials with thoughtful fits, enduring materials and a little more intention in every detail.'}</p><button className="text-link" onClick={() => document.querySelector('#collection')?.scrollIntoView({ behavior: 'smooth' })}>A note on how we make things <ArrowRight size={15} /></button><span className="story-number">C / 01</span></div></section>

      {winter.length > 0 && <ProductSection eyebrow="A SOFTER LAYER" title="The winter edit." products={winter} onOpen={openProduct} favorites={favorites} onFavorite={toggleFavorite} onLink={() => { setCategory('Outerwear'); document.querySelector('#collection')?.scrollIntoView({ behavior: 'smooth' }) }} />}
      {summer.length > 0 && <ProductSection eyebrow="LIGHTER DAYS AHEAD" title="An easy summer." products={summer} onOpen={openProduct} favorites={favorites} onFavorite={toggleFavorite} onLink={() => { setCategory('Shirts'); document.querySelector('#collection')?.scrollIntoView({ behavior: 'smooth' }) }} />}

      <section className="quote-section"><span className="eyebrow">GOOD COMPANY</span><div className="quote-stars">★★★★★</div><blockquote>“The kind of pieces you reach for again and again. Beautiful quality, easy fit, no fuss.”</blockquote><span className="quote-author">A COSOFLEX CUSTOMER · LAHORE</span><div className="quote-controls"><span className="quote-dot active" /><span className="quote-dot" /><span className="quote-dot" /></div></section>

      <section className="instagram-section"><div className="section-heading"><div><span className="eyebrow">IN GOOD COMPANY</span><h2>Wear it your way.</h2></div><a href={settings.brand?.instagram || 'https://instagram.com/'} className="text-link" target="_blank" rel="noreferrer">@cosoflexwear <ArrowRight size={15} /></a></div><div className="instagram-grid">{[
        ['photo-1529139574466-a303027c1d8b', 'The everyday edit'], ['photo-1539109136881-3be0616acf4b', 'A little more intention'], ['photo-1523381210434-271e8be1f52b', 'Made to move'], ['photo-1515886657613-9f3515b0c78f', 'Considered, always'],
      ].map(([, alt], index) => <a href={settings.brand?.instagram || 'https://instagram.com/'} target="_blank" rel="noreferrer" key={alt}><img src={['/images/look-02.svg', '/images/look-03.svg', '/images/product-overshirt.svg', '/images/product-linen.svg'][index]} alt={alt} loading="lazy" /><span>↗</span></a>)}</div></section>

      <section className="shop-section" id="collection"><div className="section-heading"><div><span className="eyebrow">THE FULL COLLECTION</span><h2>Find your new favourite.</h2></div><div className="sort-wrap"><button className="sort-button" onClick={() => setSortMenu((open) => !open)}>Sort: {sort === 'featured' ? 'Featured' : sort.replace('price-', 'Price ').replace('newest', 'Newest')} <ChevronDown size={14} /></button>{sortMenu && <div className="sort-menu">{[['featured', 'Featured'], ['newest', 'Newest'], ['price-low', 'Price: low to high'], ['price-high', 'Price: high to low']].map(([value, label]) => <button key={value} onClick={() => { setSort(value); setSortMenu(false) }}>{label}</button>)}</div>}</div></div>
        <div className="filter-row">{categoryList.map((item) => <button key={item} className={`filter-chip ${category === item ? 'selected' : ''}`} onClick={() => setCategory(item)}>{item}</button>)}</div>
        {filtered.length ? <div className="product-grid shop-grid">{filtered.map((product) => <ProductCard key={product.id} product={product} onOpen={openProduct} isFavorite={favorites.includes(product.id)} onFavorite={toggleFavorite} />)}</div> : <div className="empty-products"><p>No pieces found for “{query}”.</p><button className="text-link" onClick={() => { setQuery(''); setCategory('All') }}>Clear filters <X size={14} /></button></div>}
      </section>

      {favorites.length > 0 && <section className="section wishlist-section"><div className="section-heading"><div><span className="eyebrow">SAVED FOR LATER</span><h2>Your wishlist.</h2></div><span className="section-aside">{favorites.length} saved pieces</span></div><div className="product-grid">{products.filter((p) => favorites.includes(p.id)).slice(0, 4).map((product) => <ProductCard key={product.id} product={product} onOpen={openProduct} isFavorite onFavorite={toggleFavorite} />)}</div></section>}

      {recent.length > 0 && <section className="recent-section"><span className="eyebrow">BACK ON YOUR MIND</span><div className="recent-list">{products.filter((p) => recent.includes(p.id)).slice(0, 4).map((product) => <button key={product.id} onClick={() => openProduct(product)}><img src={product.images?.[0]} alt="" /><span>{product.name}</span><ChevronRight size={14} /></button>)}</div></section>}
    </main>

    <Footer settings={settings} onTrack={() => setDialog('track')} />
    {notice && <div className="toast"><Check size={16} />{notice}</div>}

    {dialog === 'product' && selectedProduct && <ProductDialog product={selectedProduct} onClose={closeDialog} onAdd={addToCart} onBuy={(item) => addToCart(item, true)} />}
    {dialog === 'cart' && <Drawer title={`Your bag · ${bagCount}`} onClose={closeDialog}>
      {cart.length ? <><div className="cart-items">{cart.map((item) => <article className="cart-item" key={`${item.product.id}-${item.size}-${item.color}`}><img src={item.product.images?.[0]} alt="" /><div className="cart-item-info"><strong>{item.product.name}</strong><span>{item.size} · {item.color}</span><span>{cash(item.product.sale_price || item.product.price)}</span><div className="quantity-control cart-quantity"><button onClick={() => item.quantity === 1 ? setCart((items) => items.filter((entry) => entry !== item)) : updateQuantity(item, -1)} aria-label="Decrease quantity"><Minus size={12} /></button><span>{item.quantity}</span><button onClick={() => updateQuantity(item, 1)} aria-label="Increase quantity"><Plus size={12} /></button></div></div><button className="cart-remove" onClick={() => setCart((items) => items.filter((entry) => entry !== item))}>Remove</button></article>)}</div><div className="cart-summary"><div><span>Subtotal</span><strong>{cash(subtotal)}</strong></div><p>Delivery is calculated at checkout. COD available nationwide.</p><button className="button button-dark form-submit" onClick={() => setDialog('checkout')}>Continue to checkout <ArrowRight size={15} /></button><button className="text-link continue-shopping" onClick={closeDialog}>Continue shopping</button></div></> : <div className="empty-bag"><ShoppingBag size={25} /><h3>Your bag is taking a moment.</h3><p>Find something considered for every day.</p><button className="button button-dark" onClick={closeDialog}>Explore the collection</button></div>}
    </Drawer>}
    {dialog === 'checkout' && <Drawer title="Delivery & payment" onClose={closeDialog} wide><CheckoutForm cart={cart} user={user} settings={settings} onSuccess={orderPlaced} /></Drawer>}
    {dialog === 'receipt' && receipt && <Drawer title="Order placed" onClose={closeDialog}><div className="receipt"><div className="receipt-check"><Check size={24} /></div><span className="eyebrow">THANK YOU FOR CHOOSING US</span><h3>Your order is in good hands.</h3><p>We’ve received your Cash on Delivery order. Keep your order reference to follow its journey.</p><div className="receipt-number"><span>ORDER REFERENCE</span><strong>{receipt.order.orderNumber}</strong></div><div className="receipt-number"><span>INVOICE</span><strong>{receipt.order.invoiceNumber}</strong></div><div className="receipt-total"><span>Payable on delivery</span><strong>{cash(receipt.order.total)}</strong></div>
      {receipt.order.orderNumber && <button className="button button-outline form-submit" onClick={async () => { try { const response = await fetch(`/api/orders/${receipt.order.orderNumber}/invoice?mobile=${encodeURIComponent(receipt.order.mobile)}`, { credentials: 'same-origin' }); if (!response.ok) throw new Error('Invoice could not be downloaded.'); const blob = await response.blob(); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `${receipt.order.invoiceNumber}.pdf`; link.click(); URL.revokeObjectURL(link.href) } catch (error) { setNotice(error.message) } }}>Download your invoice <ArrowDownRight size={15} /></button>}
      <button className="button button-dark form-submit" onClick={closeDialog}>Continue browsing</button><small className="email-status">Email notification: {receipt.notifications?.customerEmail || 'not configured'}</small></div></Drawer>}
    {dialog === 'auth' && <Drawer title="Your account" onClose={closeDialog}><p className="drawer-copy">Sign in to see your orders, or create an account to make the next visit easier.</p><AuthForm onSuccess={(nextUser) => { setUser(nextUser); setDialog(nextUser.role === 'admin' && location.pathname === '/admin' ? null : 'account') }} onClose={closeDialog} /></Drawer>}
    {dialog === 'track' && <Drawer title="Follow your order" onClose={closeDialog}><TrackForm /></Drawer>}
    {dialog === 'account' && user && <AccountPanel user={user} onClose={closeDialog} onLogout={signOut} />}
  </>
}

function App() {
  const [initial, setInitial] = useState(null)
  const [loadError, setLoadError] = useState('')
  const isAdminPath = window.location.pathname.startsWith('/admin')
  const isResetPath = window.location.pathname.startsWith('/reset-password')
  const [adminUser, setAdminUser] = useState(null)
  const [adminLoaded, setAdminLoaded] = useState(false)

  useEffect(() => {
    let cancelled = false
    const timeout = window.setTimeout(() => {
      if (!cancelled) setInitial((current) => current || { products: [], settings: {}, user: null })
    }, 8500)
    Promise.all([api('/api/products'), api('/api/site'), api('/api/auth/me')])
      .then(([catalog, site, account]) => { if (!cancelled) setInitial({ products: catalog.products, settings: site.settings, user: account.user }) })
      .catch((error) => { if (!cancelled) { setLoadError(error.message); setInitial({ products: [], settings: {}, user: null }) } })
      .finally(() => window.clearTimeout(timeout))
    return () => { cancelled = true; window.clearTimeout(timeout) }
  }, [])
  useEffect(() => {
    if (!isAdminPath) return
    api('/api/auth/me').then((result) => setAdminUser(result.user)).catch(() => setAdminUser(null)).finally(() => setAdminLoaded(true))
  }, [isAdminPath])
  const ready = initial !== null && (!isAdminPath || adminLoaded)

  if (isResetPath) return <PasswordResetPage />
  return <><LoadingScreen visible={!ready} />
    {ready && (isAdminPath
      ? <AdminPortal user={adminUser} onLogin={setAdminUser} />
      : <>{loadError && <div className="api-warning">Store connection unavailable: {loadError}. Start the API server and refresh to load live products.</div>}<Storefront initial={initial} /></>)}
  </>
}

export default App
