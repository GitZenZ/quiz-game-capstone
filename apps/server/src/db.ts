import { config } from 'dotenv'
import { fileURLToPath } from 'node:url'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from './generated/prisma/client.js'

config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)), quiet: true })
const connectionString = process.env.DATABASE_URL
if (!connectionString) throw new Error('Set DATABASE_URL in the root .env file before starting Quiz Game.')
export const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
  transactionOptions: { maxWait: 15000, timeout: 30000 },
})
