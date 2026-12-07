import { z } from 'zod'

export const difficulties = ['easy', 'medium', 'hard'] as const
export const lifelines = ['fifty', 'skip', 'hint'] as const
export const moves = ['rock', 'paper', 'scissors'] as const
export const presets = ['easy-focused', 'balanced', 'hard-focused'] as const
export const counts = [10, 15, 20, 25, 30, 50]
export const ROUND_MS = 15_000
export const REVIEW_MS = 3_000
export const BRIEFING_MS = 5_000
export const RECOVERY_MS = 20_000
export const RETENTION_MS = 7 * 86_400_000

export const avatars = [
  { id: 'atlas', type: 'Male', name: 'Atlas', portrait: '👨🏻‍🚀', color: '#a1a3ff' },
  { id: 'kai', type: 'Male', name: 'Kai', portrait: '👨🏽‍💻', color: '#76dcd3' },
  { id: 'leo', type: 'Male', name: 'Leo', portrait: '👨🏾‍🎨', color: '#ffb78c' },
  { id: 'nova', type: 'Female', name: 'Nova', portrait: '👩🏽‍🚀', color: '#c2a4ff' },
  { id: 'mira', type: 'Female', name: 'Mira', portrait: '👩🏻‍💻', color: '#90d9fb' },
  { id: 'zara', type: 'Female', name: 'Zara', portrait: '👩🏾‍🎨', color: '#ffa9c9' },
] as const

export const profileInput = z.object({
  name: z.string().trim().min(1).max(28),
  avatar: z.enum(avatars.map(a => a.id) as [AvatarId, ...AvatarId[]]),
})
export const settingsInput = z.object({
  categoryId: z.uuid(),
  count: z.number().int().min(1).max(100),
  start: z.enum(difficulties),
  preset: z.enum(presets),
  capacity: z.number().int().min(2).max(50).default(8),
})
export const questionInput = z.object({
  prompt: z.string().trim().min(5).max(500),
  kind: z.enum(['mcq', 'boolean']),
  difficulty: z.enum(difficulties),
  options: z.array(z.string().trim().min(1).max(240)).min(2).max(4),
  correct: z.number().int().min(0).max(3),
  explanation: z.string().trim().min(3).max(1000),
  hint: z.string().trim().min(3).max(500),
  topicId: z.uuid(),
  published: z.boolean().default(false),
}).superRefine((question, context) => {
  const normalized = question.options.map(option => option.toLowerCase())
  if (new Set(normalized).size !== normalized.length || question.correct >= normalized.length) {
    context.addIssue({ code: 'custom', path: ['options'], message: 'Use unique options and an answer index that exists.' })
  }
  if (question.kind === 'mcq' && normalized.length !== 4) {
    context.addIssue({ code: 'custom', path: ['options'], message: 'Multiple-choice questions need four options.' })
  }
  if (question.kind === 'boolean' && (normalized.length !== 2 || !normalized.includes('true') || !normalized.includes('false'))) {
    context.addIssue({ code: 'custom', path: ['options'], message: 'True/false questions need True and False options.' })
  }
})

export type AvatarId = typeof avatars[number]['id']
export type Profile = z.infer<typeof profileInput>
export type Settings = z.infer<typeof settingsInput>
export type Question = z.infer<typeof questionInput> & { id: string }
export type Category = { id: string; name: string; slug: string; enabled: boolean; counts: Record<Difficulty, number> }
export type Difficulty = typeof difficulties[number]
export type Lifeline = typeof lifelines[number]
export type Move = typeof moves[number]
export type GameMode = 'computer' | 'multiplayer'
export type Phase = 'lobby' | 'briefing' | 'question' | 'review' | 'recovery' | 'finished' | 'closed'
export type ChatMessage = { id: string; name: string; text: string }
export type Score = {
  id: string
  name: string
  score: number
  correct: number
  wrong: number
  unattempted: number
  recovered: number
  rank: number
  status: 'completed' | 'disconnected' | 'eliminated' | 'left'
}
export type HistoryEntry = Score & { gameId: string; mode: GameMode; category: string; finishedAt: string; hosted: boolean }
export type RpsState = { outcome: 'choose' | 'win' | 'draw' | 'loss'; tries: number; opponent?: Move; choice?: Move }
export type GameView = {
  id: string
  mode: GameMode
  code: string | null
  phase: Phase
  category: string
  isHost: boolean
  settings: Settings
  round: number
  deadline: number
  serverTime: number
  repeats: boolean
  lobby?: { members: (Profile & { id: string; connected: boolean; host: boolean })[]; chat: ChatMessage[] }
  play?: {
    question?: Pick<Question, 'id' | 'prompt' | 'kind' | 'difficulty' | 'options'>
    available: Lifeline[]
    eliminated: number[]
    hint?: string
    selected: number | null
    locked: boolean
    review?: { correct: number; explanation: string; until: number; outcome: 'correct' | 'wrong' | 'unattempted' }
    rps?: RpsState
    waiting: boolean
    ended?: Score
  }
  results?: Score[]
}

export type GameAction =
  | { type: 'answer'; round: number; option: number }
  | { type: 'lifeline'; round: number; lifeline: Lifeline }
  | { type: 'rps'; round: number; move: Move }
  | { type: 'restore'; round: number; lifeline: Lifeline }
  | { type: 'end-recovery'; round: number }
  | { type: 'start' | 'leave' | 'close' }
  | { type: 'chat'; text: string }
  | { type: 'kick'; playerId: string }
  | { type: 'settings' | 'rematch'; settings: Settings }

export function points(correct: number, wrong: number) {
  return 2 * correct - 0.25 * wrong
}

export function rpsResult(choice: Move, opponent: Move) {
  const difference = (moves.indexOf(choice) - moves.indexOf(opponent) + 3) % 3
  return difference === 0 ? 'draw' : difference === 1 ? 'win' : 'loss'
}

export function progression(settings: Pick<Settings, 'count' | 'start' | 'preset'>): Difficulty[] {
  const weights = {
    'easy-focused': [0.60, 0.25, 0.15],
    balanced: [1 / 3, 1 / 3, 1 / 3],
    'hard-focused': [0.15, 0.25, 0.60],
  }[settings.preset]
  const start = difficulties.indexOf(settings.start)
  const remaining = difficulties.slice(start)
  const selected = weights.slice(start)
  const total = selected.reduce((sum, weight) => sum + weight, 0)
  const sequence: Difficulty[] = []
  let cumulative = 0
  for (const [index, difficulty] of remaining.entries()) {
    cumulative += selected[index]
    const end = index === remaining.length - 1 ? settings.count : Math.min(settings.count, Math.max(1, Math.round(settings.count * cumulative / total)))
    while (sequence.length < end) sequence.push(difficulty)
  }
  return sequence
}

export function rankScores(scores: Omit<Score, 'rank'>[]): Score[] {
  const sorted = [...scores].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  let rank = 1
  return sorted.map((score, index) => {
    if (index && score.score !== sorted[index - 1].score) rank = index + 1
    return { ...score, rank }
  })
}
