import type { Category, GameAction, GameMode, GameView, HistoryEntry, Profile, Settings } from '@quiz/shared'

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch('/api/v1' + path, {
    method, credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (response.status === 204) return undefined as T
  const data = await response.json()
  if (!response.ok) throw new ApiError(response.status, data.error ?? 'The request failed.')
  return data
}

export type Guest = Profile & { id: string; signedIn?: boolean }
export const api = {
  categories: () => request<Category[]>('/categories'),
  guest: () => request<Guest | null>('/auth/guest'),
  saveGuest: (profile: Profile) => request<Guest>('/auth/guest', 'POST', profile),
  game: (id: string) => request<GameView>('/games/' + id),
  current: () => request<GameView | null>('/games/current'),
  history: (gameId?: string) => request<HistoryEntry[]>('/games/history' + (gameId ? '?room=' + gameId : '')),
  create: (mode: GameMode, settings: Settings) => request<GameView>('/games', 'POST', { mode, settings }),
  join: (code: string) => request<GameView>('/games/join', 'POST', { code }),
  act: (id: string, action: GameAction) => request<GameView>('/games/' + id + '/actions', 'POST', action),
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}
