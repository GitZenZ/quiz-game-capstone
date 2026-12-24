import { randomInt, randomUUID } from 'node:crypto'
import {
  BRIEFING_MS, RECOVERY_MS, REVIEW_MS, ROUND_MS, lifelines, moves, points, rankScores, rpsResult,
  type ChatMessage, type GameMode, type Lifeline, type Move, type Phase, type Profile,
  type Question, type RpsState, type Score, type Settings,
} from '@quiz/shared'
import { invariant } from './http.js'

export const BOT_ID = 'computer'
export const LOBBY_MS = 30 * 60_000
const BOT_LIFELINE_ROUNDS = { 5: 'fifty', 10: 'hint', 15: 'skip' } as const
const botAccuracy = { easy: 0.5, medium: 0.7, hard: 0.9 }

export type Player = Profile & {
  id: string
  connected: boolean
  status: 'playing' | 'eliminated' | 'left'
  questions: Question[]
  available: Lifeline[]
  usedThisRound: boolean
  eliminated: number[]
  hint?: string
  answer?: { option: number | null; at: number }
  rps?: RpsState
  correct: number
  wrong: number
  recovered: number
}
export type Game = {
  id: string
  hostId: string
  code: string | null
  mode: GameMode
  settings: Settings
  category: string
  phase: Phase
  round: number
  deadline: number
  touchedAt: number
  finishedAt?: number
  botAt?: number
  repeats: boolean
  players: Player[]
  chat: ChatMessage[]
  results?: Score[]
}

export function newPlayer(id: string, profile: Profile): Player {
  return {
    id, name: profile.name, avatar: profile.avatar, connected: false, status: 'playing',
    questions: [], available: [...lifelines], usedThisRound: false, eliminated: [],
    correct: 0, wrong: 0, recovered: 0,
  }
}

export function roomName(game: Game, input: string) {
  const names = new Set(game.players.map(player => player.name.toLowerCase()))
  let name = input
  for (let suffix = 2; names.has(name.toLowerCase()); suffix++) name = input + ' ' + suffix
  return name
}

export function newGame(hostId: string, profile: Profile, mode: GameMode, settings: Settings, category: string, code: string | null, now: number): Game {
  const host = newPlayer(hostId, profile)
  host.connected = true
  const players = [host]
  if (mode === 'computer') {
    const computer = newPlayer(BOT_ID, { name: 'Computer', avatar: 'atlas' })
    computer.connected = true
    players.push(computer)
  }
  return {
    id: randomUUID(), hostId, mode, settings, category, code, players, chat: [],
    phase: 'lobby', round: 0, deadline: 0, repeats: false, touchedAt: now,
  }
}

export function scoreFor(game: Game, player: Player): Omit<Score, 'rank'> {
  return {
    id: player.id,
    name: player.name,
    correct: player.correct,
    wrong: player.wrong,
    score: points(player.correct, player.wrong),
    unattempted: game.settings.count - player.correct - player.wrong,
    recovered: player.recovered,
    status: player.status === 'playing' ? player.connected ? 'completed' : 'disconnected' : player.status,
  }
}

export function start(game: Game, decks: Question[][], repeats: boolean, now: number) {
  game.repeats = repeats
  game.phase = 'briefing'
  game.deadline = now + BRIEFING_MS
  for (const [index, player] of game.players.entries()) player.questions = decks[index]
}

export function answer(game: Game, player: Player, option: number | null, now: number) {
  if (player.answer || player.status !== 'playing') return
  player.answer = { option, at: now }
  if (option !== null) {
    if (option === player.questions[game.round].correct) player.correct++
    else player.wrong++
  }
  if (game.mode === 'computer' && player.id !== BOT_ID) game.botAt = now + 500 + randomInt(2001)
}

export function useLifeline(game: Game, player: Player, lifeline: Lifeline, now: number, random = randomInt) {
  invariant(!player.usedThisRound, 409, 'You can use one lifeline per question.')
  invariant(player.available.includes(lifeline), 409, 'That lifeline has been used.')
  const question = player.questions[game.round]
  invariant(lifeline !== 'fifty' || question.kind === 'mcq', 409, '50:50 is available on four-option questions.')
  player.available.splice(player.available.indexOf(lifeline), 1)
  player.usedThisRound = true
  if (lifeline === 'hint') player.hint = question.hint
  if (lifeline === 'skip') answer(game, player, null, now)
  if (lifeline === 'fifty') {
    const wrong = question.options.map((_, index) => index).filter(index => index !== question.correct)
    wrong.splice(random(wrong.length), 1)
    player.eliminated = wrong
  }
}

function computerAnswer(game: Game, now: number) {
  const bot = game.players.find(player => player.id === BOT_ID)!
  const question = bot.questions[game.round]
  const round = game.round + 1
  const scheduled = BOT_LIFELINE_ROUNDS[round as keyof typeof BOT_LIFELINE_ROUNDS]
    ?? (round > 5 && question.kind === 'mcq' ? 'fifty' : undefined)
  if (scheduled && bot.available.includes(scheduled)) {
    if (scheduled !== 'fifty' || question.kind === 'mcq') useLifeline(game, bot, scheduled, now)
  }
  const accuracy = Math.min(0.98, botAccuracy[game.settings.start] + (bot.hint ? 0.15 : 0))
  const wrong = question.options.map((_, option) => option).filter(option => option !== question.correct && !bot.eliminated.includes(option))
  const selected = Math.random() < accuracy ? question.correct : wrong[randomInt(wrong.length)]
  answer(game, bot, selected, now)
  game.botAt = undefined
}

function playing(game: Game) {
  return game.players.filter(player => player.status === 'playing' && player.id !== BOT_ID)
}

export function finish(game: Game, now: number) {
  game.phase = 'finished'
  game.deadline = 0
  game.finishedAt = now
  game.results = rankScores(game.players.map(player => scoreFor(game, player)))
}

function nextRound(game: Game, now: number) {
  if (game.round + 1 >= game.settings.count || !playing(game).length) {
    finish(game, now)
    return
  }
  game.round++
  openQuestion(game, now)
}

function openQuestion(game: Game, now: number) {
  game.phase = 'question'
  game.deadline = now + ROUND_MS
  game.botAt = undefined
  for (const player of game.players) {
    player.answer = undefined
    player.rps = undefined
    player.usedThisRound = false
    player.eliminated = []
    player.hint = undefined
  }
}

export function advance(game: Game, now: number): boolean {
  if (game.phase === 'lobby' && now - game.touchedAt >= LOBBY_MS) {
    game.phase = 'closed'
    return true
  }
  if (game.phase === 'briefing' && now >= game.deadline) {
    openQuestion(game, now)
    return true
  }
  if (game.phase === 'question') {
    if (game.mode === 'computer' && game.botAt && now >= game.botAt) {
      computerAnswer(game, now)
      game.phase = 'review'
      game.deadline = Math.max(now, game.players[0].answer!.at + REVIEW_MS)
      return true
    }
    if (now < game.deadline || game.mode === 'computer' && game.players[0].answer) return false
    const deadline = game.deadline
    for (const player of game.players) {
      if (player.id !== BOT_ID) answer(game, player, null, deadline)
    }
    if (game.mode === 'computer') return true
    game.phase = 'review'
    game.deadline = deadline + REVIEW_MS
    return true
  }
  if (game.phase === 'review' && now >= game.deadline) {
    const eligible = playing(game).filter(player => !player.available.length || player.wrong > 0 && player.wrong % 3 === 0)
    if (eligible.length && game.round + 1 < game.settings.count) {
      for (const player of eligible) player.rps = { outcome: 'choose', tries: 0 }
      game.phase = 'recovery'
      game.deadline = now + RECOVERY_MS
    } else nextRound(game, now)
    return true
  }
  if (game.phase === 'recovery') {
    const pending = playing(game).filter(player => player.rps)
    if (pending.length && now < game.deadline) return false
    for (const player of pending) eliminate(game, player, now)
    if (game.phase === 'recovery') nextRound(game, now)
    return true
  }
  return false
}

export function eliminate(game: Game, player: Player, now: number, status: 'left' | 'eliminated' = 'eliminated') {
  player.status = status
  if (!playing(game).length) finish(game, now)
}

export function playRps(game: Game, player: Player, choice: Move, now: number, opponent = moves[randomInt(moves.length)]) {
  const state = player.rps
  invariant(state && (state.outcome === 'choose' || state.outcome === 'draw' && state.tries === 1), 409, 'Recovery is unavailable.')
  const tries = state.tries + 1
  const outcome = rpsResult(choice, opponent)
  player.rps = { outcome, tries, opponent, choice }
  if (outcome === 'loss' || outcome === 'draw' && tries === 2) eliminate(game, player, now)
}

export function recover(player: Player, lifeline: Lifeline) {
  invariant(player.rps?.outcome === 'win', 409, 'Win recovery to restore a lifeline.')
  player.available.push(lifeline)
  player.recovered++
  player.rps = undefined
}
