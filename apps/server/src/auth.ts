import { identity, accountPlayer } from './player-account.js'
import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { Router, type Request, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { profileInput } from '@quiz/shared'
import { db } from './db.js'
import { invariant } from './http.js'

const scrypt = promisify(scryptCallback)
const DAY = 86_400_000
const GUEST_TTL = 30 * DAY
const ADMIN_TTL = 8 * 60 * 60 * 1000
export const guestCookie = 'quiz_guest'
const adminCookie = 'quiz_admin'
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const token = () => randomBytes(32).toString('base64url')
const dummyHash = '0'.repeat(32) + ':' + '0'.repeat(128)
const cookieOptions = () => ({
  httpOnly: true, secure: process.env.PUBLIC_ORIGIN?.startsWith('https:') ?? false,
  sameSite: 'lax' as const, path: '/',
})

export const credentials = z.object({
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9_.-]{3,40}$/),
  password: z.string().min(12).max(128),
})

export function bearer(value?: string) {
  return /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(value ?? '')?.[1]
}

export function readGuestToken(req: Request) {
  return bearer(req.get('authorization')) ?? req.cookies[guestCookie]
}

export async function guestFor(raw: unknown) {
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(raw)) return null
  return db.guest.findFirst({ where: { accountId: null, tokenHash: digest(raw), expiresAt: { gt: new Date() } } })
}

export async function requireGuest(req: Request) {
  const guest = await accountPlayer(req.headers.cookie) ?? await guestFor(readGuestToken(req))
  invariant(guest, 401, 'Create a guest profile to continue.')
  return guest
}

export async function requireAdmin(req: Request) {
  const raw = bearer(req.get('authorization')) ?? req.cookies[adminCookie]
  invariant(typeof raw === 'string' && /^[A-Za-z0-9_-]{43}$/.test(raw), 401, 'Admin sign-in required.')
  const session = await db.adminSession.findFirst({
    where: { tokenHash: digest(raw), expiresAt: { gt: new Date() } }, include: { admin: true },
  })
  invariant(session, 401, 'Admin sign-in required.')
  return session.admin
}

function profile(guest: { id: string; name: string; avatar: string; accountId?: string | null }) {
  return { signedIn: !!guest.accountId, id: guest.id, name: guest.name, avatar: guest.avatar }
}

function setToken(req: Request, res: Response, name: string, raw: string, maxAge: number) {
  if (req.body?.transport === 'bearer') return { token: raw }
  res.cookie(name, raw, { ...cookieOptions(), maxAge })
  return {}
}

export async function passwordHash(password: string) {
  const salt = randomBytes(16).toString('hex')
  const derived = await scrypt(password, salt, 64) as Buffer
  return salt + ':' + derived.toString('hex')
}

async function matches(password: string, stored: string) {
  const [salt, expected] = stored.split(':')
  return timingSafeEqual(await scrypt(password, salt, 64) as Buffer, Buffer.from(expected, 'hex'))
}

export function authRouter(onProfile: (id: string, avatar: string) => Promise<void>, disconnect: (id: string) => void) {
  const router = Router()
  router.post('/link', async (req, res) => {
    const user = await identity(req.headers.cookie)
    invariant(user, 401, 'Verify your email or sign in to continue.')
    const previous = await guestFor(readGuestToken(req))
    const existing = await db.guest.findUnique({ where: { accountId: user.id } })
    if (!existing && previous) {
      await db.guest.update({ where: { id: previous.id, tokenHash: previous.tokenHash }, data: { accountId: user.id, tokenHash: digest(token()) } })
      disconnect(previous.id)
    } else if (!existing) {
      await db.guest.upsert({ where: { accountId: user.id }, update: {}, create: {
        accountId: user.id, name: user.name.slice(0, 28), avatar: 'nova', tokenHash: digest(token()), expiresAt: new Date(Date.now() + GUEST_TTL),
      } })
    }
    res.clearCookie(guestCookie, cookieOptions()).status(204).end()
  })
  router.get('/guest', async (req, res) => {
    const guest = await accountPlayer(req.headers.cookie) ?? await guestFor(readGuestToken(req))
    if (guest && !guest.accountId && guest.expiresAt.getTime() - Date.now() < 15 * DAY) {
      await db.guest.update({ where: { id: guest.id }, data: { expiresAt: new Date(Date.now() + GUEST_TTL) } })
      if (!bearer(req.get('authorization'))) res.cookie(guestCookie, req.cookies[guestCookie], { ...cookieOptions(), maxAge: GUEST_TTL })
    }
    res.json(guest ? profile(guest) : null)
  })
  router.post('/guest', rateLimit({ windowMs: 60_000, limit: 100, validate: { forwardedHeader: !process.env.VERCEL } }), async (req, res) => {
    const data = profileInput.parse(req.body)
    const existing = await accountPlayer(req.headers.cookie) ?? await guestFor(readGuestToken(req))
    const expiresAt = new Date(Date.now() + GUEST_TTL)
    if (existing) {
      const updated = await db.guest.update({ where: { id: existing.id }, data: { ...data, expiresAt } })
      await onProfile(updated.id, updated.avatar)
      if (!existing.accountId && !bearer(req.get('authorization'))) res.cookie(guestCookie, req.cookies[guestCookie], { ...cookieOptions(), maxAge: GUEST_TTL })
      res.json(profile(updated))
      return
    }
    const raw = token()
    const guest = await db.guest.create({ data: { ...data, tokenHash: digest(raw), expiresAt } })
    res.status(201).json({ ...profile(guest), ...setToken(req, res, guestCookie, raw, GUEST_TTL) })
  })
  router.post('/admin/login', rateLimit({ windowMs: 15 * 60_000, limit: 12, validate: { forwardedHeader: !process.env.VERCEL } }), async (req, res) => {
    const { username, password } = credentials.parse(req.body)
    const admin = await db.admin.findUnique({ where: { username } })
    const valid = await matches(password, admin?.passwordHash ?? dummyHash)
    invariant(valid && admin, 401, 'Invalid username or password.')
    const raw = token()
    await db.adminSession.create({
      data: { tokenHash: digest(raw), adminId: admin.id, expiresAt: new Date(Date.now() + ADMIN_TTL) },
    })
    res.json({ username: admin.username, ...setToken(req, res, adminCookie, raw, ADMIN_TTL) })
  })
  router.get('/admin/session', async (req, res) => {
    const admin = await requireAdmin(req)
    res.json({ username: admin.username })
  })
  router.post('/admin/logout', async (req, res) => {
    const raw = bearer(req.get('authorization')) ?? req.cookies[adminCookie]
    if (typeof raw === 'string') await db.adminSession.deleteMany({ where: { tokenHash: digest(raw) } })
    res.clearCookie(adminCookie, cookieOptions()).status(204).end()
  })
  return router
}
