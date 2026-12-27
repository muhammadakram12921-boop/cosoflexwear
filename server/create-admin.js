import 'dotenv/config'
import bcrypt from 'bcryptjs'
import { db } from './db.js'

const email = process.env.ADMIN_EMAIL?.trim()
const password = process.env.ADMIN_PASSWORD

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Set ADMIN_EMAIL to a valid email address before creating an administrator.')
  process.exit(1)
}
if (!password || password.length < 14 || password.length > 128) {
  console.error('Set ADMIN_PASSWORD to a unique password of at least 14 characters (maximum 128).')
  process.exit(1)
}

const passwordHash = await bcrypt.hash(password, 12)
db.prepare(`
  INSERT INTO users (email, name, password_hash, role)
  VALUES (?, ?, ?, 'admin')
  ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, role = 'admin', blocked = 0
`).run(email, process.env.ADMIN_NAME?.trim() || 'COSOFLEX Administrator', passwordHash)
db.close()
console.log(`Administrator account ready for ${email}.`)
