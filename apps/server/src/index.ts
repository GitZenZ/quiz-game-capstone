import { accountPlayer, playerRouter } from './player-account.js'
import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import express, { type ErrorRequestHandler } from 'express'
import cookieParser from 'cookie-parser'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { Server } from 'socket.io'
import { ZodError } from 'zod'
import { authRouter, bearer, guestCookie, guestFor } from './auth.js'
import { bankRouter, categories } from './bank.js'
import { db } from './db.js'
import { Games, gamesRouter } from './games.js'
import { HttpError } from './http.js'

const games = new Games()
await games.init()
const app = express()
const port = Number(process.env.PORT ?? 3001)
const origins = new Set(process.env.PUBLIC_ORIGIN ? [new URL(process.env.PUBLIC_ORIGIN).origin] : [
  'http://127.0.0.1:5173', 'http://localhost:5173', 'http://127.0.0.1:' + port, 'http://localhost:' + port,
])
const originAllowed = (origin?: string) => !origin || origins.has(origin)
if (process.env.VERCEL || process.env.RENDER) app.set('trust proxy', 1)
app.disable('x-powered-by')
app.use(helmet({ contentSecurityPolicy: {
  directives: { upgradeInsecureRequests: process.env.PUBLIC_ORIGIN?.startsWith('https:') ? [] : null, connectSrc: ["'self'"] },
} }))
app.use('/api/v1', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  next()
})
app.use('/api/v1', (req, _res, next) => {
  if (req.method !== 'GET' && !originAllowed(req.get('origin'))) return next(new HttpError(403, 'Origin is not permitted.'))
  next()
})
app.use(express.json({ limit: '850kb' }), cookieParser())
app.use('/api/v1', rateLimit({
  windowMs: 60_000,
  limit: 1800,
  message: { error: 'Too many requests. Try again in a minute.' },
  validate: { forwardedHeader: !process.env.VERCEL },
}))
app.get('/api/v1/health', async (_req, res) => {
  await db.$queryRaw`SELECT 1`
  res.json({ status: 'ok' })
})
app.get('/api/v1/categories', async (_req, res) => res.json(await categories()))
app.use('/api/v1/player', playerRouter(id => io.in(id).disconnectSockets(true)))
app.use('/api/v1/auth', authRouter((id, avatar) => games.avatar(id, avatar), id => io.in(id).disconnectSockets(true)))
app.use('/api/v1/admin', bankRouter)
app.use('/api/v1/games', gamesRouter(games))
app.use('/api', (_req, res) => res.status(404).json({ error: 'API endpoint not found.' }))

const clientDir = fileURLToPath(new URL('../../../public/', import.meta.url))
if (existsSync(clientDir + 'index.html')) {
  app.use(express.static(clientDir, { index: false }))
  app.get('/{*rest}', (_req, res) => res.sendFile(clientDir + 'index.html'))
}

const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error)
  if (error instanceof HttpError) return res.status(error.status).json({ error: error.message })
  if (error instanceof ZodError) {
    return res.status(400).json({ error: error.issues.map(issue => [issue.path.join('.'), issue.message].filter(Boolean).join(' — ')).join(' ') })
  }
  if (error.code === 'P2002') return res.status(409).json({ error: 'This item already exists.' })
  if (error.code === 'P2003') return res.status(409).json({ error: 'This item is in use or its parent no longer exists.' })
  if (error.code === 'P2025') return res.status(404).json({ error: 'Item not found.' })
  if (error.status === 400 || error.status === 413) return res.status(error.status).json({ error: 'Invalid request body or file size.' })
  console.error(error)
  res.status(500).json({ error: 'The server could not complete this request.' })
}
app.use(errorHandler)

const server = createServer(app)
const io = new Server(server, {
  maxHttpBufferSize: 8_192,
  allowRequest: (req, callback) => callback(null, originAllowed(req.headers.origin)),
})
io.use(async (socket, next) => {
  try {
    const cookies = socket.handshake.headers.cookie?.split(/;\s*/) ?? []
    const cookie = cookies.find(item => item.startsWith(guestCookie + '='))?.slice(guestCookie.length + 1)
    const guest = await accountPlayer(socket.handshake.headers.cookie) ?? await guestFor(bearer(socket.handshake.headers.authorization) ?? socket.handshake.auth.token ?? cookie)
    if (!guest) return next(new Error('Guest session required.'))
    socket.data.guestId = guest.id
    next()
  } catch {
    next(new Error('Guest session unavailable.'))
  }
})
io.on('connection', socket => {
  const id = socket.data.guestId as string
  void socket.join(id)
  const ready = games.presence(id, 1)
    .then(() => games.current(id))
    .then(view => { socket.emit('game:current', view) })
    .catch(error => console.error('Socket sync failed', error))
  socket.once('disconnect', () => {
    void ready.then(() => games.presence(id, -1)).catch(error => console.error('Socket disconnect failed', error))
  })
})
games.events.on('view', (id, view) => io.to(id).emit('game:view', view))
games.events.on('removed', (id, gameId) => io.to(id).emit('game:removed', gameId))

if (!process.env.VERCEL) {
  const host = process.env.HOST ?? (process.env.RENDER ? '0.0.0.0' : '127.0.0.1')
  server.listen(port, host, () => console.log(`Quiz Game API listening on ${host}:${port}`))
}
let stopping = false
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    if (stopping) return
    stopping = true
    games.stop()
    void io.close().then(() => db.$disconnect()).then(() => process.exit(0))
  })
}

export default app
