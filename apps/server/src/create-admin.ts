import { db } from './db.js'
import { credentials, passwordHash } from './auth.js'

const input = credentials.parse({
  username: process.env.QUIZ_ADMIN_USERNAME,
  password: process.env.QUIZ_ADMIN_PASSWORD,
})
try {
  await db.admin.create({ data: { username: input.username, passwordHash: await passwordHash(input.password) } })
  console.log('Admin account created.')
} finally {
  await db.$disconnect()
}
