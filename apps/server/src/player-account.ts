import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { db } from './db.js'
import { HttpError } from './http.js'

const sessionName = '__Secure-neon-auth.session_token'
const methods = new Set(['sign-up/email', 'sign-in/email', 'sign-in/social', 'sign-out', 'email-otp/verify-email', 'email-otp/request-password-reset', 'email-otp/reset-password'])
const socialLoginInput = z.object({ provider: z.enum(['google', 'github']) })
function cookies(header = '') {
  return header.split(/;\s*/).filter(part => /^__Secure-neon-auth\.[\w.-]+=/.test(part)).join('; ')
}
function base() {
  if (!process.env.NEON_AUTH_BASE_URL) throw new HttpError(503, 'Player accounts are unavailable.')
  return process.env.NEON_AUTH_BASE_URL
}
export async function identity(header?: string) {
  const cookie = cookies(header)
  if (!cookie.split('; ').some(c => c.startsWith(sessionName + '='))) return null
  const response = await fetch(base() + '/get-session', { headers: { cookie }, signal: AbortSignal.timeout(8000) })
  if (response.status === 401) return null
  if (!response.ok) throw new HttpError(503, 'Could not check your account. Try again.')
  const data = await response.json()
  return data?.user?.emailVerified && typeof data.user.id === 'string' ? { id: data.user.id as string, name: String(data.user.name || 'Player') } : null
}
export async function accountPlayer(header?: string) {
  const user = await identity(header)
  return user ? db.guest.findUnique({ where: { accountId: user.id } }) : null
}
export function playerRouter(disconnect: (id: string) => void) {
  const router = Router()
  router.use(rateLimit({ windowMs: 60000, limit: 40, validate: { forwardedHeader: !process.env.VERCEL } }))
  router.all('/{*method}', async (req, res) => {
    const method = req.path.slice(1)
    const callback = method === 'callback' && req.method === 'GET'
    if (!callback && (req.method !== 'POST' || !methods.has(method))) throw new HttpError(404, 'Unknown account action.')
    const origin = process.env.PUBLIC_ORIGIN || req.get('origin') || 'http://localhost:3001'
    const body = method === 'sign-in/social'
      ? { ...socialLoginInput.parse(req.body), callbackURL: origin + '/api/v1/player/callback', disableRedirect: true }
      : req.body
    const url = new URL(base() + '/' + (callback ? 'get-session' : method))
    if (callback) url.searchParams.set('neon_auth_session_verifier', z.string().min(1).parse(req.query.neon_auth_session_verifier))
    const player = method === 'sign-out' ? await accountPlayer(req.headers.cookie) : null
    const response = await fetch(url, { method: req.method, redirect: 'manual', signal: AbortSignal.timeout(15000),
      headers: { cookie: cookies(req.headers.cookie), origin, 'content-type': 'application/json', 'x-neon-auth-middleware': 'true' },
      body: callback ? undefined : JSON.stringify(body),
    })
    for (const value of response.headers.getSetCookie()) {
      if (value.startsWith('__Secure-neon-auth.')) res.append('Set-Cookie', value.replace(/;\s*Domain=[^;]*/ig, '').replace(/;\s*Path=[^;]*/ig, '') + '; Path=/')
    }
    if (callback) return res.redirect(response.ok ? '/account?complete=1' : '/account?failed=1')
    const data = await response.json().catch(() => null)
    if (!response.ok) throw new HttpError(response.status, data?.message || 'Account request failed.')
    if (player) disconnect(player.id)
    if (method === 'sign-in/social') {
      if (typeof data?.url !== 'string') throw new HttpError(502, 'The identity provider did not return a sign-in URL.')
      return res.json({ url: data.url })
    }
    res.json({ ok: true })
  })
  return router
}
