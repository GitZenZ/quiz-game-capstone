import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { io, type Socket } from 'socket.io-client'
import type { Category, GameView } from '@quiz/shared'

const path = '/api/v1'
async function profile(page: Page, name: string) {
  const dialog = page.getByRole('dialog', { name: 'Create your guest profile' })
  await dialog.getByLabel('Display name').fill(name)
  await dialog.getByRole('button', { name: 'Nova' }).click()
  await dialog.getByRole('button', { name: 'Save profile' }).click()
  await expect(dialog).toBeHidden()
}

async function custom(page: Page, count: number) {
  await page.getByRole('combobox', { name: 'Questions', exact: true }).selectOption('custom')
  await page.getByLabel('Custom question count').fill(String(count))
}

test('mobile viewport, persisted theme and guest, computer quiz, browser Back, and history', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Think fast. Play smarter.' })).toBeVisible()
  await expect.poll(() => page.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth
  )).toBe(true)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.getByRole('button', { name: 'Switch to dark theme' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: 'Switch to light theme' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.getByRole('button', { name: 'Play against computer' }).click()
  await profile(page, 'Computer tester')
  await custom(page, 1)
  await page.getByRole('button', { name: 'Start computer quiz' }).click()
  await expect(page.getByRole('heading', { name: 'Read before you play' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Skip', exact: true })).toBeEnabled({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Switch to dark theme' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('.quiz-progress > span')).toHaveCSS('transition-duration', '0s')
  await page.evaluate(() => history.back())
  await expect(page.getByRole('heading', { name: 'Leave this quiz?' })).toBeVisible()
  await page.getByRole('button', { name: 'Stay in quiz' }).click()
  await page.getByRole('button', { name: 'Skip', exact: true }).click()
  await expect(page.getByText('Unattempted ·', { exact: false })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Quiz complete' })).toBeVisible({ timeout: 10_000 })
  await expect(page.getByRole('heading', { name: 'Final leaderboard' })).toBeVisible()
  await page.getByRole('link', { name: 'My history' }).click()
  await expect(page.getByText('General Knowledge', { exact: false }).first()).toBeVisible()
  await page.getByRole('link', { name: 'Play', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Computer tester' })).toBeVisible()
})

test('GitHub sign-in sends its provider and rejects unsupported social providers', async ({ page }) => {
  let requestedProvider: unknown
  await page.route('**/api/v1/player/sign-in/social', async route => {
    requestedProvider = route.request().postDataJSON().provider
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ url: '/account?oauth=github' }),
    })
  })
  await page.goto('/account')
  await page.getByRole('button', { name: 'Continue with GitHub' }).click()
  await page.waitForURL('**/account?oauth=github')
  expect(requestedProvider).toBe('github')

  const unsupported = await page.request.post(path + '/player/sign-in/social', { data: { provider: 'twitter' } })
  expect(unsupported.status()).toBe(400)
})

test('two independent browsers share a clock, reconnect, retain scores, and rematch with a new code', async ({ browser, baseURL }) => {
  const hostContext = await browser.newContext({ baseURL })
  const guestContext = await browser.newContext({ baseURL })
  const host = await hostContext.newPage()
  let guest = await guestContext.newPage()
  try {
    await host.goto('/')
    await host.getByRole('button', { name: /Create a room/ }).click()
    await profile(host, 'Same name')
    await custom(host, 1)
    await host.getByRole('button', { name: 'Create room', exact: true }).click()
    const code = (await host.locator('.room-code strong').textContent())!
    const route = new URL(host.url()).pathname
    const id = route.split('/').at(-1)!
    expect(code).toMatch(/^IITP[A-Z0-9]{6}$/)
    await guest.goto('/')
    await guest.getByRole('button', { name: /Join a room/ }).click()
    await profile(guest, 'Same name')
    await guest.getByLabel('Room code').fill(code)
    await guest.getByRole('button', { name: 'Join room', exact: true }).click()
    await expect(guest.getByText('Same name 2 (you)')).toBeVisible({ timeout: 9000 })
    await expect(host.getByText('Same name 2', { exact: true })).toBeVisible()
    const forbidden = await guest.request.post(path + '/games/' + id + '/actions', { data: { type: 'start' } })
    expect(forbidden.status()).toBe(403)
    await expect(guest.getByRole('heading', { name: 'Read before you play' })).toBeHidden({ timeout: 8000 })
    await guest.getByLabel('Chat message').fill('Ready for trivia!')
    await guest.getByRole('button', { name: 'Send message' }).click()
    await expect(host.getByText('Ready for trivia!')).toBeVisible()
    await host.getByRole('button', { name: 'Start quiz' }).click()
    await expect(guest.locator('.answer-option').first()).toBeEnabled({ timeout: 10_000 })
    const get = async (page: Page): Promise<GameView> => (await page.request.get(path + '/games/' + id)).json()
    const [hostView, guestView] = await Promise.all([get(host), get(guest)])
    expect(hostView.deadline).toBe(guestView.deadline)
    expect(guestView.play?.question).not.toHaveProperty('correct')
    expect(guestView.results).toBeUndefined()
    const [answerResponse] = await Promise.all([
      guest.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/games/' + id + '/actions')),
      guest.locator('.answer-option').first().click(),
    ])
    expect(answerResponse.status()).toBe(200)
    expect((await answerResponse.json() as GameView).play?.locked).toBe(true)
    await expect(guest.locator('.answer-option').first()).toBeDisabled()
    const duplicate = await guest.request.post(path + '/games/' + id + '/actions', { data: { type: 'answer', round: 0, option: 1 } })
    expect(duplicate.status()).toBe(409)
    await guest.close()
    guest = await guestContext.newPage()
    await guest.goto(route)
    await expect(guest.getByText('Question 1 / 1')).toBeVisible()
    expect((await get(guest)).play?.locked).toBe(true)
    await host.getByRole('button', { name: 'Skip', exact: true }).click()
    await expect(guest.getByRole('heading', { name: 'Final leaderboard' })).toBeVisible({ timeout: 22_000 })
    await expect(host.getByText('Same name 2', { exact: true })).toBeVisible()
    const history = await host.request.get(path + '/games/history?room=' + id)
    const participants = await history.json()
    expect(participants.length).toBe(2)
    expect([2, -0.25]).toContain(participants.find((entry: { name: string }) => entry.name === 'Same name 2').score)
    const ownOnly = await guest.request.get(path + '/games/history?room=' + id)
    expect(await ownOnly.json()).toEqual([])
    await host.getByRole('button', { name: 'Play again' }).click()
    await host.getByRole('button', { name: 'Open new lobby' }).click()
    await expect(host.locator('.room-code strong')).not.toHaveText(code)
    await expect(guest.locator('.room-code strong')).toHaveText((await host.locator('.room-code strong').textContent())!)
  } finally {
    await hostContext.close()
    await guestContext.close()
  }
})

test('admin signs in, validates and publishes JSON, CSV, and TXT, then edits and deletes a question', async ({ page }) => {
  const nonce = randomBytes(5).toString('hex')
  const username = 'qa-' + nonce
  const password = randomBytes(20).toString('hex')
  execFileSync('npm', ['run', 'admin:create'], { env: {
    ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL, QUIZ_ADMIN_USERNAME: username, QUIZ_ADMIN_PASSWORD: password,
  }, stdio: 'pipe' })
  expect((await page.request.get(path + '/admin/questions')).status()).toBe(401)
  await page.goto('/admin')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Content dashboard' })).toBeVisible()
  await page.getByRole('button', { name: 'Import questions', exact: true }).click()
  await page.getByRole('combobox', { name: 'Topic', exact: true }).selectOption({ label: 'World Facts' })
  const text = (format: string) => 'Import check ' + format + ' ' + nonce + '?'
  const rows = [
    ['json', JSON.stringify([{ prompt: text('json'), kind: 'boolean', difficulty: 'easy', options: ['True', 'False'], correct: 0, explanation: 'Valid explanation.', hint: 'Try true.' }, { prompt: 'broken' }])],
    ['csv', 'prompt,kind,difficulty,option1,option2,option3,option4,correct,explanation,hint\n' + text('csv') + ',boolean,medium,True,False,,,1,Valid explanation.,Consider false.'],
    ['txt', 'prompt: ' + text('txt') + '\nkind: boolean\ndifficulty: hard\noptions: True | False\ncorrect: 0\nexplanation: Valid explanation.\nhint: Consider true.'],
  ]
  for (const [format, content] of rows) {
    await page.getByRole('combobox', { name: 'Format', exact: true }).selectOption(format)
    await page.getByLabel('File contents').fill(content)
    await page.getByRole('button', { name: 'Validate import' }).click()
    await expect(page.getByText(format === 'json' ? '1 valid · 1 quarantined' : '1 valid · 0 quarantined', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Publish valid questions' }).click()
    await expect(page.getByText(format === 'json' ? '1 published · 1 quarantined' : '1 published · 0 quarantined', { exact: true })).toBeVisible()
  }
  await page.getByRole('button', { name: 'Question bank', exact: true }).click()
  await page.getByRole('textbox', { name: 'Search questions' }).fill(text('json'))
  await page.getByRole('button', { name: 'Edit ' + text('json') }).click()
  await page.getByLabel('Publish to the question bank').uncheck()
  await page.getByRole('button', { name: 'Save question' }).click()
  await expect(page.getByRole('cell', { name: 'Draft', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Delete ' + text('json') }).click()
  await page.getByRole('button', { name: 'Delete question', exact: true }).click()
  await expect(page.getByText('No matching questions.')).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Admin sign in' })).toBeVisible()
})

test('50 socket clients receive the synchronized round and a 51st player is rejected', async ({ request, baseURL }) => {
  const sockets: Socket[] = []
  const make = async (number: number) => {
    const result = await request.post(path + '/auth/guest', { data: { name: 'Load ' + number, avatar: 'nova', transport: 'bearer' } })
    expect(result.status()).toBe(201)
    return (await result.json()).token as string
  }
  const headers = (token: string) => ({ Authorization: 'Bearer ' + token })
  const category = (await (await request.get(path + '/categories')).json() as Category[])[0]
  const tokens = await Promise.all(Array.from({ length: 51 }, (_, index) => make(index)))
  for (const token of tokens.slice(0, 50)) sockets.push(io(baseURL!, { transports: ['websocket'], auth: { token }, forceNew: true, autoConnect: false }))
  try {
    await Promise.all(sockets.map(socket => new Promise<void>((resolve, reject) => {
      socket.once('game:current', () => resolve())
      socket.once('connect_error', reject)
      socket.connect()
    })))
    let members = 0
    sockets[0].on('game:view', (view: GameView) => { members = view.lobby?.members.length ?? members })
    const create = await request.post(path + '/games', { headers: headers(tokens[0]), data: {
      mode: 'multiplayer', settings: { categoryId: category.id, count: 1, start: 'easy', preset: 'balanced', capacity: 50 },
    } })
    expect(create.status()).toBe(201)
    const view: GameView = await create.json()
    const joined = await Promise.all(tokens.slice(1, 50).map(token => request.post(path + '/games/join', { headers: headers(token), data: { code: view.code } })))
    expect(joined.every(response => response.ok())).toBe(true)
    await expect.poll(() => members).toBe(50)
    const rejected = await request.post(path + '/games/join', { headers: headers(tokens[50]), data: { code: view.code } })
    expect(rejected.status()).toBe(409)
    const deadlines = new Map<number, number>()
    for (const [index, socket] of sockets.entries()) {
      socket.on('game:view', (state: GameView) => {
        if (state.id === view.id && state.phase === 'question' && state.play?.question) {
          deadlines.set(index, state.deadline)
        }
      })
    }
    const start = await request.post(path + '/games/' + view.id + '/actions', { headers: headers(tokens[0]), data: { type: 'start' } })
    expect(start.status()).toBe(200)
    await expect.poll(() => deadlines.size, { timeout: 9000 }).toBe(50)
    expect(new Set(deadlines.values()).size).toBe(1)
    const close = await request.post(path + '/games/' + view.id + '/actions', { headers: headers(tokens[0]), data: { type: 'close' } })
    expect(close.status()).toBe(200)
  } finally {
    for (const socket of sockets) socket.disconnect()
  }
})
