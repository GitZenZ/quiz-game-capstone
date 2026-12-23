import { randomInt, randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { Router } from 'express'
import { z } from 'zod'
import {
  RETENTION_MS, lifelines, moves, settingsInput,
  type AvatarId, type GameAction, type GameMode, type HistoryEntry, type Profile, type Settings,
} from '@quiz/shared'
import { requireGuest } from './auth.js'
import { loadPool } from './bank.js'
import { drawQuestions } from './decks.js'
import { db } from './db.js'
import { BOT_ID, LOBBY_MS, advance, answer, eliminate, finish, newGame, newPlayer, playRps, recover, roomName, start, useLifeline, type Game } from './engine.js'
import type { Prisma } from './generated/prisma/client.js'
import { viewGame } from './game-view.js'
import { invariant } from './http.js'

type Guest = { id: string; name: string; avatar: string }
const profile = (guest: Guest): Profile => ({ name: guest.name, avatar: guest.avatar as AvatarId })
const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const idInput = z.uuid()
const codeInput = z.string().trim().toUpperCase().regex(/^IITP[2-9A-HJ-NP-Z]{6}$/)
const roundInput = z.number().int().min(0).max(99)
const actionInput: z.ZodType<GameAction> = z.discriminatedUnion('type', [
  z.object({ type: z.literal('answer'), round: roundInput, option: z.number().int().min(0).max(3) }),
  z.object({ type: z.literal('lifeline'), round: roundInput, lifeline: z.enum(lifelines) }),
  z.object({ type: z.literal('rps'), round: roundInput, move: z.enum(moves) }),
  z.object({ type: z.literal('restore'), round: roundInput, lifeline: z.enum(lifelines) }),
  z.object({ type: z.literal('end-recovery'), round: roundInput }),
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('leave') }),
  z.object({ type: z.literal('close') }),
  z.object({ type: z.literal('chat'), text: z.string().trim().min(1).max(300) }),
  z.object({ type: z.literal('kick'), playerId: idInput }),
  z.object({ type: z.literal('settings'), settings: settingsInput }),
  z.object({ type: z.literal('rematch'), settings: settingsInput }),
])

export class Games {
  readonly events = new EventEmitter()
  private rooms = new Map<string, Game>()
  private queue: Promise<unknown> = Promise.resolve()
  private sockets = new Map<string, number>()
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private chatAt = new Map<string, number>()
  private cleanupTimer?: ReturnType<typeof setInterval>

  private serial<T>(run: () => T | Promise<T>): Promise<T> {
    const operation = this.queue.then(run)
    this.queue = operation.catch(() => undefined)
    return operation
  }

  async init() {
    await this.cleanup()
    const rows = await db.game.findMany({
      where: {
        OR: [
          { phase: { notIn: ['closed', 'finished'] } },
          { phase: 'finished', finishedAt: { gt: new Date(Date.now() - LOBBY_MS) } },
        ],
      },
    })
    for (const row of rows) {
      const game = row.snapshot as unknown as Game
      if (game.phase !== 'finished') {
        for (const player of game.players) player.connected = player.id === BOT_ID
        // Persisted deadlines remain authoritative after a restart.
        await this.commit(game)
      } else this.remember(game)
    }
    this.cleanupTimer = setInterval(() => {
      void this.serial(() => this.cleanup()).catch(error => console.error('History cleanup failed', error))
    }, 15 * 60_000).unref()
  }

  stop() {
    clearInterval(this.cleanupTimer)
    for (const timer of this.timers.values()) clearTimeout(timer)
  }

  private async cleanup() {
    const now = new Date()
    const cutoff = new Date(now.getTime() - RETENTION_MS)
    await db.$transaction([
      db.game.deleteMany({ where: { OR: [
        { finishedAt: { lt: cutoff } },
        { phase: 'closed', finishedAt: null, touchedAt: { lt: cutoff } },
      ] } }),
      db.adminSession.deleteMany({ where: { expiresAt: { lte: now } } }),
      db.guest.deleteMany({ where: { accountId: null, expiresAt: { lt: cutoff } } }),
    ])
  }

  private remember(game: Game) {
    clearTimeout(this.timers.get(game.id))
    this.timers.delete(game.id)
    if (game.phase === 'closed') {
      this.rooms.delete(game.id)
      return
    }
    this.rooms.set(game.id, game)
    let at = game.deadline
    if (game.phase === 'lobby') at = game.touchedAt + LOBBY_MS
    if (game.phase === 'finished') at = game.finishedAt! + LOBBY_MS
    if (game.phase === 'question' && game.botAt) at = game.botAt
    this.timers.set(game.id, setTimeout(() => {
      void this.serial(async () => {
        const latest = this.rooms.get(game.id)
        if (!latest) return
        if (latest.phase === 'finished') {
          this.rooms.delete(game.id)
          this.timers.delete(game.id)
          return
        }
        await this.tick(latest)
      }).catch(error => {
        console.error('Quiz timer failed', error)
        // Keep the last committed state and retry after a transient database failure.
        const latest = this.rooms.get(game.id)
        if (latest) this.timers.set(game.id, setTimeout(() => this.remember(latest), 1000).unref())
      })
    }, Math.max(1, at - Date.now())).unref())
  }

  private async tick(game: Game) {
    const updated = structuredClone(game)
    const now = Date.now()
    if (advance(updated, now)) {
      if (updated.phase === 'closed') updated.touchedAt = now
      await this.commit(updated)
      return updated
    }
    this.remember(game)
    return game
  }

  private record(game: Game) {
    return {
      code: game.code, hostId: game.hostId, phase: game.phase,
      snapshot: JSON.parse(JSON.stringify(game)) as Prisma.InputJsonValue,
      touchedAt: new Date(game.touchedAt), finishedAt: game.finishedAt ? new Date(game.finishedAt) : null,
    }
  }

  private async write(tx: Prisma.TransactionClient, game: Game) {
    const data = this.record(game)
    await tx.game.upsert({ where: { id: game.id }, create: { id: game.id, ...data }, update: data })
    if (game.phase === 'finished' && game.results) {
      await tx.result.createMany({
        skipDuplicates: true,
        data: game.results.filter(score => score.id !== BOT_ID).map(({ id, ...score }) => ({
          ...score, guestId: id, gameId: game.id, finishedAt: data.finishedAt!,
        })),
      })
    }
  }

  private publish(game: Game) {
    this.remember(game)
    for (const player of game.players) {
      if (player.id !== BOT_ID) this.events.emit('view', player.id, viewGame(game, player))
    }
  }

  private async commit(game: Game) {
    await db.$transaction(tx => this.write(tx, game))
    this.publish(game)
  }

  private async code() {
    for (let retry = 0; retry < 10; retry++) {
      const code = 'IITP' + Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('')
      if (!(await db.game.findUnique({ where: { code }, select: { id: true } }))) return code
    }
    throw new Error('Could not allocate a room code.')
  }

  private active(id: string) {
    return [...this.rooms.values()].find(game => game.phase !== 'finished' && game.players.some(player => player.id === id && player.status !== 'left'))
  }

  private configure(game: Game, pool: Awaited<ReturnType<typeof loadPool>>) {
    const picks = game.players.map(() => drawQuestions(pool.questions, game.settings))
    start(game, picks.map(pick => pick.questions), picks.some(pick => pick.repeats), Date.now())
  }

  create(guest: Guest, mode: GameMode, settings: Settings) {
    return this.serial(async () => {
      invariant(!this.active(guest.id), 409, 'Leave your current game before starting another.')
      const pool = await loadPool(settings.categoryId)
      const game = newGame(guest.id, profile(guest), mode, settings, pool.category, mode === 'multiplayer' ? await this.code() : null, Date.now())
      game.players[0].connected = !!this.sockets.get(guest.id)
      if (mode === 'computer') this.configure(game, pool)
      await this.commit(game)
      return viewGame(game, game.players[0])
    })
  }

  join(guest: Guest, code: string) {
    return this.serial(async () => {
      const found = [...this.rooms.values()].find(room => room.code === code)
      invariant(found, 404, 'Room code is invalid or expired.')
      const current = await this.tick(found)
      const member = current.players.find(player => player.id === guest.id)
      if (member && member.status !== 'left' && current.phase !== 'closed') {
        if (current.phase === 'finished' || member.connected || !this.sockets.get(guest.id)) return viewGame(current, member)
        const resumed = structuredClone(current)
        const player = resumed.players.find(value => value.id === guest.id)!
        player.connected = true
        await this.commit(resumed)
        return viewGame(resumed, player)
      }
      invariant(current.phase === 'lobby', 409, 'This room has already started or closed.')
      invariant(!this.active(guest.id), 409, 'Leave your current game before joining another.')
      invariant(current.players.length < current.settings.capacity, 409, 'This room is full.')
      const game = structuredClone(current)
      const player = newPlayer(guest.id, { ...profile(guest), name: roomName(game, guest.name) })
      player.connected = !!this.sockets.get(guest.id)
      game.players.push(player)
      game.touchedAt = Date.now()
      await this.commit(game)
      return viewGame(game, player)
    })
  }

  current(id: string) {
    return this.serial(async () => {
      const game = this.active(id) ?? [...this.rooms.values()].reverse().find(room =>
        Date.now() - (room.finishedAt ?? 0) < LOBBY_MS && room.players.some(player => player.id === id && player.status !== 'left'),
      )
      if (!game) return null
      const updated = await this.tick(game)
      const member = updated.players.find(player => player.id === id)!
      return viewGame(updated, member)
    })
  }

  get(id: string, gameId: string) {
    return this.serial(async () => {
      const room = this.rooms.get(gameId)
      invariant(room && room.players.some(player => player.id === id), 404, 'Game not found.')
      const game = await this.tick(room)
      const player = game.players.find(member => member.id === id)!
      if (game.phase === 'finished' || game.phase === 'closed' || player.connected || !this.sockets.get(id)) return viewGame(game, player)
      const resumed = structuredClone(game)
      const member = resumed.players.find(value => value.id === id)!
      member.connected = true
      await this.commit(resumed)
      return viewGame(resumed, member)
    })
  }

  presence(id: string, delta: 1 | -1) {
    return this.serial(async () => {
      const before = this.sockets.get(id) ?? 0
      const count = Math.max(0, before + delta)
      if (count) this.sockets.set(id, count)
      else {
        this.sockets.delete(id)
        this.chatAt.delete(id)
      }
      if (!!before === !!count) return
      const active = this.active(id)
      if (!active) return
      const game = structuredClone(active)
      game.players.find(player => player.id === id)!.connected = !!count
      if (game.phase === 'lobby') game.touchedAt = Date.now()
      await this.commit(game)
    })
  }

  avatar(id: string, avatar: string) {
    return this.serial(async () => {
      const current = this.active(id)
      if (current?.phase !== 'lobby') return
      const game = structuredClone(current)
      game.players.find(player => player.id === id)!.avatar = avatar as AvatarId
      await this.commit(game)
    })
  }

  run(id: string, gameId: string, action: GameAction) {
    return this.serial(async () => {
      const found = this.rooms.get(gameId)
      invariant(found && found.players.some(player => player.id === id), 404, 'Game not found.')
      const game = structuredClone(await this.tick(found))
      const player = game.players.find(member => member.id === id)!
      const host = id === game.hostId
      const now = Date.now()
      if ('round' in action) invariant(action.round === game.round, 409, 'This question has ended.')
      let removed: string | undefined

      switch (action.type) {
        case 'start': {
          invariant(host && game.phase === 'lobby', 403, 'Only the host can start from the lobby.')
          invariant(game.players.length >= 2, 409, 'Invite at least one other player.')
          this.configure(game, await loadPool(game.settings.categoryId))
          break
        }
        case 'settings': {
          invariant(host && game.phase === 'lobby', 403, 'Only the host can change lobby settings.')
          invariant(game.players.length <= action.settings.capacity, 409, 'Capacity cannot be below the current player count.')
          const pool = await loadPool(action.settings.categoryId)
          game.settings = action.settings
          game.category = pool.category
          break
        }
        case 'chat': {
          invariant(game.phase === 'lobby', 409, 'Chat is available in the lobby.')
          invariant(now - (this.chatAt.get(id) ?? 0) >= 600, 429, 'Wait before sending another message.')
          this.chatAt.set(id, now)
          game.chat = [...game.chat, { id: randomUUID(), name: player.name, text: action.text }].slice(-100)
          break
        }
        case 'kick': {
          invariant(host && game.phase === 'lobby' && action.playerId !== id, 403, 'Only the host can remove guests in the lobby.')
          invariant(game.players.some(member => member.id === action.playerId), 404, 'Player not found.')
          removed = action.playerId
          game.players = game.players.filter(member => member.id !== removed)
          break
        }
        case 'leave': {
          if (game.phase === 'lobby') {
            if (host) {
              player.connected = false
              // Leaving the page preserves the original host and their privileges.
            } else {
              removed = id
              game.players = game.players.filter(member => member.id !== id)
            }
          } else if (!['finished', 'closed'].includes(game.phase) && player.status === 'playing') {
            if (game.mode === 'multiplayer') player.connected = false
            else eliminate(game, player, now, 'left')
          }
          break
        }
        case 'close': {
          invariant(host && game.phase !== 'closed', 403, 'Only the host can close the room.')
          if (!['lobby', 'finished'].includes(game.phase)) {
            finish(game, now)
            await this.commit(game)
          }
          game.phase = 'closed'
          break
        }
        case 'rematch': {
          invariant(host && game.phase === 'finished' && game.mode === 'multiplayer', 403, 'Only the host can create a multiplayer rematch after the game.')
          invariant(!this.active(id), 409, 'Leave your active game first.')
          const members = game.players.filter(member => member.status !== 'left' && !this.active(member.id))
          invariant(members.length <= action.settings.capacity, 409, 'Capacity cannot be below the current player count.')
          const pool = await loadPool(action.settings.categoryId)
          const next = newGame(id, player, 'multiplayer', action.settings, pool.category, await this.code(), now)
          next.players = members.map(member => ({ ...newPlayer(member.id, member), connected: !!this.sockets.get(member.id) }))
          game.phase = 'closed'
          game.touchedAt = now
          await db.$transaction(async tx => {
            await this.write(tx, game)
            await this.write(tx, next)
          })
          this.publish(game)
          this.publish(next)
          return viewGame(next, next.players.find(member => member.id === id)!)
        }
        case 'answer':
        case 'lifeline': {
          invariant(game.phase === 'question' && now < game.deadline && player.status === 'playing' && !player.answer, 409, 'This answer is already locked or the timer ended.')
          if (action.type === 'answer') {
            invariant(action.option < player.questions[game.round].options.length && !player.eliminated.includes(action.option), 400, 'Select an available answer.')
            answer(game, player, action.option, now)
          } else useLifeline(game, player, action.lifeline, now)
          break
        }
        case 'rps':
        case 'restore':
        case 'end-recovery': {
          invariant(game.phase === 'recovery' && now < game.deadline && player.status === 'playing' && player.rps, 409, 'The recovery break has ended.')
          if (action.type === 'rps') playRps(game, player, action.move, now)
          if (action.type === 'restore') recover(player, action.lifeline)
          if (action.type === 'end-recovery') {
            invariant(player.rps.outcome !== 'win', 409, 'Choose a lifeline to recover.')
            eliminate(game, player, now)
          }
          break
        }
      }
      game.touchedAt = now
      await this.commit(game)
      if (removed) this.events.emit('removed', removed, gameId)
      const latest = game.phase === 'recovery' ? await this.tick(game) : game
      return viewGame(latest, latest.players.find(member => member.id === id) ?? player)
    })
  }

  async history(id: string, gameId?: string): Promise<HistoryEntry[]> {
    const cutoff = new Date(Date.now() - RETENTION_MS)
    const results = await db.result.findMany({
      where: {
        finishedAt: { gte: cutoff },
        ...(gameId ? { gameId, game: { hostId: id, code: { not: null } } } : { guestId: id }),
      },
      include: { game: { select: { snapshot: true } } },
      orderBy: gameId ? [{ rank: 'asc' }, { name: 'asc' }] : [{ finishedAt: 'desc' }],
    })
    return results.map(({ guestId, game, ...row }) => {
      const snapshot = game.snapshot as unknown as Game
      return { ...row, id: guestId, status: row.status as HistoryEntry['status'], mode: snapshot.mode, category: snapshot.category, hosted: snapshot.hostId === id, finishedAt: row.finishedAt.toISOString() }
    })
  }
}

export function gamesRouter(games: Games) {
  const router = Router()
  router.get('/current', async (req, res) => {
    res.json(await games.current((await requireGuest(req)).id))
  })
  router.get('/history', async (req, res) => {
    const guest = await requireGuest(req)
    res.json(await games.history(guest.id, req.query.room ? idInput.parse(req.query.room) : undefined))
  })
  router.post('/', async (req, res) => {
    const guest = await requireGuest(req)
    const { mode, settings } = z.object({ mode: z.enum(['computer', 'multiplayer']), settings: settingsInput }).parse(req.body)
    res.status(201).json(await games.create(guest, mode, settings))
  })
  router.post('/join', async (req, res) => {
    const guest = await requireGuest(req)
    res.json(await games.join(guest, codeInput.parse(req.body.code)))
  })
  router.get('/:id', async (req, res) => {
    res.json(await games.get((await requireGuest(req)).id, idInput.parse(req.params.id)))
  })
  router.post('/:id/actions', async (req, res) => {
    res.json(await games.run((await requireGuest(req)).id, idInput.parse(req.params.id), actionInput.parse(req.body)))
  })
  return router
}
