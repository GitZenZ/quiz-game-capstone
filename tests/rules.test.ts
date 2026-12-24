import { describe, expect, it } from 'vitest'
import { BRIEFING_MS, RECOVERY_MS, REVIEW_MS, ROUND_MS, points, progression, rankScores, rpsResult, type Question, type Settings } from '@quiz/shared'
import { drawQuestions } from '../apps/server/src/decks'
import { advance, answer, newGame, newPlayer, playRps, recover, start, useLifeline } from '../apps/server/src/engine'
import { viewGame } from '../apps/server/src/game-view'

const settings: Settings = {
  categoryId: 'edf08773-2892-45c5-82a7-6830a2606826', count: 4, start: 'easy', preset: 'balanced', capacity: 4,
}
function question(id = 'one', difficulty: Question['difficulty'] = 'easy'): Question {
  return {
    id, topicId: '73fe9878-3d79-4458-8a3a-329d9af7fbd9', kind: 'mcq', difficulty,
    prompt: 'Which is the first letter?', options: ['A', 'B', 'C', 'D'], correct: 0,
    explanation: 'A is the first letter.', hint: 'It precedes B.', published: true,
  }
}
function multiplayer() {
  const game = newGame('p1', { name: 'A', avatar: 'nova' }, 'multiplayer', settings, 'Test', 'IITPABCDE2', 0)
  game.players.push(newPlayer('p2', { name: 'B', avatar: 'atlas' }))
  game.players[1].connected = true
  start(game, [Array(4).fill(question()), Array(4).fill(question('two'))], false, 0)
  return game
}

describe('scoring and question selection', () => {
  it('applies scoring and shares rank for tied scores', () => {
    expect(points(3, 4)).toBe(5)
    expect(points(0, 1)).toBe(-0.25)
    const scores = [2, 2, 0].map((score, index) => ({
      id: String(index), name: 'Player ' + index, score, correct: 0, wrong: 0, unattempted: 0, recovered: 0, status: 'completed' as const,
    }))
    expect(rankScores(scores).map(score => score.rank)).toEqual([1, 1, 3])
  })
  it('increases difficulty and respects a higher starting tier', () => {
    expect(progression({ count: 10, start: 'easy', preset: 'balanced' })).toEqual([
      'easy', 'easy', 'easy', 'medium', 'medium', 'medium', 'medium', 'hard', 'hard', 'hard',
    ])
    expect(progression({ count: 7, start: 'medium', preset: 'hard-focused' })).toEqual([
      'medium', 'medium', 'hard', 'hard', 'hard', 'hard', 'hard',
    ])
  })
  it('uses every unique question before reusing questions', () => {
    const pool = [question('easy'), question('hard', 'hard')]
    const deck = drawQuestions(pool, { ...settings, start: 'easy', count: 5 }, () => 0)
    expect(deck.repeats).toBe(true)
    expect(new Set(deck.questions.slice(0, 2).map(item => item.id)).size).toBe(2)
    expect(new Set(deck.questions.slice(2, 4).map(item => item.id)).size).toBe(2)
  })
})

describe('authoritative game engine', () => {
  it('uses 15-second rounds and reveals a private three-second review', () => {
    const game = multiplayer()
    expect(advance(game, BRIEFING_MS - 1)).toBe(false)
    advance(game, BRIEFING_MS)
    const [host, guest] = game.players
    expect(game.deadline).toBe(BRIEFING_MS + ROUND_MS)
    expect(viewGame(game, host, BRIEFING_MS).play?.question).not.toHaveProperty('correct')
    answer(game, host, 0, BRIEFING_MS + 1)
    answer(game, host, 1, BRIEFING_MS + 2)
    expect(host.correct).toBe(1)
    expect(host.wrong).toBe(0)
    expect(viewGame(game, host, BRIEFING_MS + 2).play?.review?.correct).toBe(0)
    expect(viewGame(game, guest, BRIEFING_MS + 2).play?.review).toBeUndefined()
    expect(viewGame(game, host, BRIEFING_MS + REVIEW_MS + 1).play?.review).toBeUndefined()
    advance(game, game.deadline)
    expect(guest.answer?.option).toBeNull()
    expect(guest.wrong).toBe(0)
    expect(viewGame(game, guest, game.deadline - 1).play?.review?.outcome).toBe('unattempted')
  })
  it('supports 50:50, hint and skip without penalty and rejects 50:50 on true or false', () => {
    const game = multiplayer()
    advance(game, BRIEFING_MS)
    const [host, guest] = game.players
    useLifeline(game, host, 'fifty', BRIEFING_MS, () => 0)
    expect(host.eliminated).toEqual([2, 3])
    expect(() => useLifeline(game, host, 'hint', BRIEFING_MS)).toThrow('one lifeline')
    useLifeline(game, guest, 'hint', BRIEFING_MS)
    expect(guest.hint).toBe('It precedes B.')
    advance(game, game.deadline)
    advance(game, game.deadline)
    guest.questions[1] = { ...question('tf'), kind: 'boolean', options: ['True', 'False'] }
    expect(() => useLifeline(game, guest, 'fifty', game.deadline - 10)).toThrow('four-option')
    useLifeline(game, guest, 'skip', game.deadline - 10)
    expect(guest.answer?.option).toBeNull()
    expect(guest.wrong).toBe(0)
  })
  it('handles one draw retry and lets a winner choose a lifeline', () => {
    expect(rpsResult('rock', 'scissors')).toBe('win')
    const game = multiplayer()
    advance(game, BRIEFING_MS)
    const [host, guest] = game.players
    host.available = []
    guest.available = []
    advance(game, game.deadline)
    advance(game, game.deadline)
    expect(game.phase).toBe('recovery')
    const now = game.deadline - RECOVERY_MS
    playRps(game, host, 'rock', now, 'rock')
    expect(host.rps).toMatchObject({ outcome: 'draw', tries: 1 })
    playRps(game, host, 'rock', now + 1, 'scissors')
    recover(host, 'hint')
    expect(host.available).toEqual(['hint'])
    expect(host.recovered).toBe(1)
    playRps(game, guest, 'paper', now, 'paper')
    playRps(game, guest, 'paper', now + 1, 'paper')
    expect(guest.status).toBe('eliminated')
    expect(game.phase).toBe('recovery')
    advance(game, now + 2)
    expect(game.phase).toBe('question')
    expect(game.round).toBe(1)
  })
  it('offers lifeline recovery after every three wrong answers without replacing unused lifelines', () => {
    const game = multiplayer()
    advance(game, BRIEFING_MS)
    const [host] = game.players
    host.wrong = 2
    answer(game, host, 1, BRIEFING_MS + 1)
    advance(game, game.deadline)
    advance(game, game.deadline)
    expect(game.phase).toBe('recovery')
    expect(host.rps).toMatchObject({ outcome: 'choose', tries: 0 })

    playRps(game, host, 'rock', game.deadline - RECOVERY_MS, 'scissors')
    recover(host, 'hint')
    expect(host.available).toEqual(['fifty', 'skip', 'hint', 'hint'])
    advance(game, game.deadline - 1)
    useLifeline(game, host, 'hint', game.deadline - 2)
    expect(host.available).toEqual(['fifty', 'skip', 'hint'])
  })
  it('applies the computer response after a user answer within three seconds', () => {
    const game = newGame('p1', { name: 'A', avatar: 'nova' }, 'computer', settings, 'Test', null, 0)
    start(game, [Array(4).fill(question()), Array(4).fill(question())], false, 0)
    advance(game, BRIEFING_MS)
    answer(game, game.players[0], 0, BRIEFING_MS + 100)
    expect(game.botAt).toBeLessThanOrEqual(BRIEFING_MS + 3100)
    advance(game, game.botAt!)
    expect(game.players[1].answer?.option).not.toBeNull()
    expect(game.phase).toBe('review')
  })
})
