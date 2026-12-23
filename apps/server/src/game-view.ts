import { REVIEW_MS, type GameView } from '@quiz/shared'
import { BOT_ID, scoreFor, type Game, type Player } from './engine.js'

export function viewGame(game: Game, player: Player, now = Date.now()): GameView {
  const view: GameView = {
    id: game.id, mode: game.mode, code: game.code, phase: game.phase, category: game.category, settings: game.settings,
    isHost: player.id === game.hostId, round: game.round, deadline: game.deadline, serverTime: now, repeats: game.repeats,
  }
  if (game.phase === 'lobby') {
    view.lobby = {
      members: game.players.filter(member => member.id !== BOT_ID).map(member => ({
        id: member.id, name: member.name, avatar: member.avatar, connected: member.connected, host: member.id === game.hostId,
      })),
      chat: game.chat,
    }
  }
  if (game.phase === 'finished') view.results = game.results
  if (game.phase === 'question' || game.phase === 'review' || game.phase === 'recovery' || game.phase === 'finished' && player.rps) {
    const question = player.questions[game.round]
    const reviewUntil = (player.answer?.at ?? 0) + REVIEW_MS
    const showReview = !!player.answer && now < reviewUntil && game.phase !== 'recovery' && player.status === 'playing'
    const activeQuestion = game.phase === 'question' && !player.answer && player.status === 'playing'
    const selected = player.answer?.option ?? null
    view.play = {
      available: player.usedThisRound ? [] : player.available,
      eliminated: player.eliminated,
      hint: player.hint, selected, locked: !!player.answer,
      rps: player.rps,
      waiting: !activeQuestion && !showReview && game.phase !== 'recovery',
      ended: player.status !== 'playing' ? { ...scoreFor(game, player), rank: 0 } : undefined,
    }
    if ((activeQuestion || showReview) && question) {
      const { id, prompt, kind, difficulty, options } = question
      view.play.question = { id, prompt, kind, difficulty, options }
    }
    if (showReview && question) {
      view.play.review = {
        correct: question.correct, explanation: question.explanation, until: reviewUntil,
        outcome: selected === null ? 'unattempted' : selected === question.correct ? 'correct' : 'wrong',
      }
    }
  }
  return view
}
