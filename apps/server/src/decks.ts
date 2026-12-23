import { difficulties, progression, type Question, type Settings } from '@quiz/shared'
import { invariant } from './http.js'

export function drawQuestions(pool: Question[], settings: Settings, random = Math.random) {
  invariant(pool.length, 409, 'This category has no published questions.')
  let available = [...pool]
  let repeats = false
  const questions = progression(settings).map(difficulty => {
    if (!available.length) {
      repeats = true
      available = [...pool]
    }
    const index = difficulties.indexOf(difficulty)
    const nearest = Math.min(...available.map(question => Math.abs(difficulties.indexOf(question.difficulty) - index)))
    const candidates = available.filter(question => Math.abs(difficulties.indexOf(question.difficulty) - index) === nearest)
    const question = candidates[Math.floor(random() * candidates.length)]
    available.splice(available.indexOf(question), 1)
    return question
  })
  return { questions, repeats }
}
