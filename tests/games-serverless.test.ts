import { expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { Games } from '../apps/server/src/games.js'
import type { PrismaClient } from '@prisma/client'

const configuredDatabase = process.env.TEST_DATABASE_URL
const testDatabase = configuredDatabase ? new URL(configuredDatabase) : undefined
if (testDatabase && (
  !testDatabase.pathname.endsWith('_test') ||
  !['127.0.0.1', '::1', 'localhost'].includes(testDatabase.hostname)
)) {
  throw new Error('Games integration tests require a local TEST_DATABASE_URL ending in _test.')
}

let client: PrismaClient | undefined
let gameId: string | undefined
let originalDatabaseUrl: string | undefined
let originalVercel: string | undefined

const databaseTest = testDatabase ? it : it.skip

databaseTest('separate serverless instances read and update the same room', async () => {
  originalDatabaseUrl = process.env.DATABASE_URL
  originalVercel = process.env.VERCEL
  process.env.DATABASE_URL = testDatabase!.href
  process.env.VERCEL = '1'

  try {
    const [{ Games }, { db }, { categories }] = await Promise.all([
      import('../apps/server/src/games.js'),
      import('../apps/server/src/db.js'),
      import('../apps/server/src/bank.js'),
    ])
    client = db
    const category = (await categories()).find(item => Object.values(item.counts).some(count => count > 0))
    if (!category) throw new Error('The test database has no enabled category with published questions.')

    const host = { id: randomUUID(), name: 'Room host', avatar: 'nova' }
    const guest = { id: randomUUID(), name: 'Room guest', avatar: 'atlas' }
    const settings = { categoryId: category.id, count: 1, start: 'easy' as const, preset: 'balanced' as const, capacity: 4 }
    const hostInstance: Games = new Games()
    const guestInstance: Games = new Games()
    const created = await hostInstance.create(host, 'multiplayer', settings)
    gameId = created.id

    await guestInstance.join(guest, created.code!)

    const hostView = await hostInstance.get(host.id, created.id)
    expect(hostView.lobby?.members).toHaveLength(2)
    expect((await guestInstance.current(guest.id))?.id).toBe(created.id)

    await hostInstance.run(host.id, created.id, {
      type: 'settings',
      settings: { ...settings, capacity: 3 },
    })
    expect((await hostInstance.get(guest.id, created.id)).settings.capacity).toBe(3)
  } finally {
    if (client && gameId) await client.game.deleteMany({ where: { id: gameId } })
    if (client) await client.$disconnect()
    if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = originalDatabaseUrl
    if (originalVercel === undefined) delete process.env.VERCEL
    else process.env.VERCEL = originalVercel
  }
})
