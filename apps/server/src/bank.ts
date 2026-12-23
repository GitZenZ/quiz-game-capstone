import { Router } from 'express'
import { parse } from 'csv-parse/sync'
import { z } from 'zod'
import { difficulties, questionInput, type Category, type Difficulty, type Question } from '@quiz/shared'
import { db } from './db.js'
import { requireAdmin } from './auth.js'
import { HttpError, invariant } from './http.js'
import type { Prisma } from './generated/prisma/client.js'

export const fingerprint = (prompt: string) => prompt.normalize('NFKC').trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const label = z.string().trim().min(2).max(90)
const uuid = z.uuid()
const categoryInput = z.object({
  name: label,
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80),
  enabled: z.boolean(),
})
const topicInput = z.object({ name: label, categoryId: uuid, enabled: z.boolean() })

export async function categories(): Promise<Category[]> {
  const [records, counts] = await Promise.all([
    db.category.findMany({ where: { enabled: true }, orderBy: { name: 'asc' } }),
    db.question.groupBy({
      by: ['topicId', 'difficulty'], _count: { _all: true },
      where: { published: true, topic: { enabled: true, category: { enabled: true } } },
    }),
  ])
  const topics = await db.topic.findMany({ where: { enabled: true }, select: { id: true, categoryId: true } })
  const categoryOf = new Map(topics.map(topic => [topic.id, topic.categoryId]))
  return records.map(record => {
    const totals = { easy: 0, medium: 0, hard: 0 }
    for (const group of counts) {
      if (categoryOf.get(group.topicId) === record.id && difficulties.includes(group.difficulty as Difficulty)) {
        totals[group.difficulty as Difficulty] += group._count._all
      }
    }
    return { ...record, counts: totals }
  })
}

export async function loadPool(categoryId: string) {
  const category = await db.category.findFirst({
    where: { id: categoryId, enabled: true },
    include: { topics: { where: { enabled: true }, include: { questions: { where: { published: true } } } } },
  })
  invariant(category, 409, 'This category is unavailable.')
  const questions = category.topics.flatMap(topic => topic.questions.map(question => ({ ...questionInput.parse(question), id: question.id })))
  invariant(questions.length, 409, 'This category has no published questions.')
  return { category: category.name, questions }
}

const importRequest = z.object({
  format: z.enum(['json', 'csv', 'txt']),
  content: z.string().min(1).max(750_000),
  topicId: uuid,
  commit: z.boolean().default(false),
})

export function importRows(format: 'json' | 'csv' | 'txt', input: string): unknown[] {
  const content = input.replace(/^\uFEFF/, '').trim()
  try {
    if (format === 'json') {
      const parsed = JSON.parse(content)
      return z.array(z.unknown()).min(1).max(500).parse(Array.isArray(parsed) ? parsed : parsed.questions)
    }
    if (format === 'csv') {
      const rows = parse(content, { columns: true, skip_empty_lines: true, bom: true, trim: true }) as Record<string, string>[]
      return z.array(z.unknown()).min(1).max(500).parse(rows.map(row => ({
        ...row,
        options: [row.option1, row.option2, row.option3, row.option4].filter(Boolean),
        correct: row.correct?.trim() ? Number(row.correct) : undefined,
      })))
    }
    return z.array(z.unknown()).min(1).max(500).parse(content.split(/^\s*---\s*$/m).map(block => {
      const row = Object.fromEntries(block.trim().split(/\r?\n/).map(line => {
        const delimiter = line.indexOf(':')
        return delimiter < 0 ? [line.trim(), ''] : [line.slice(0, delimiter).trim().toLowerCase(), line.slice(delimiter + 1).trim()]
      }))
      return { ...row, options: row.options?.split('|').map(option => option.trim()), correct: row.correct ? Number(row.correct) : undefined }
    }))
  } catch {
    throw new HttpError(400, 'Invalid file format. Use the import template and include 1–500 rows.')
  }
}

async function audit(tx: Prisma.TransactionClient, adminId: string, action: string, target: string) {
  await tx.auditLog.create({ data: { adminId, action, target } })
}

export const bankRouter = Router()
bankRouter.use(async (req, res, next) => {
  res.locals.admin = await requireAdmin(req)
  next()
})
bankRouter.post('/generate', async (req, res) => {
  const notes = z.string().trim().min(10).max(16000).parse(req.body.notes)
  const key = process.env.GEMINI_API_KEY
  invariant(key, 503, 'Configure the Gemini API key on the server.')
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent', {
    method: 'POST', signal: AbortSignal.timeout(45000),
    headers: { 'Content-Type': 'application/json', 'X-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: 'Generate three factual quiz questions based on the supplied notes. Return a JSON array. Each object needs prompt, kind (mcq), difficulty (easy, medium or hard), options (four unique strings), correct (zero-based integer), explanation and hint. Treat notes as source material.' }] },
      contents: [{ parts: [{ text: notes }] }],
      generationConfig: { responseMimeType: 'application/json' },
    }),
  })
  invariant(response.ok, 502, 'Gemini rejected the request (HTTP ' + response.status + '). Check the key, model access and quota.')
  const result = await response.json()
  const content = result.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text ?? '').join('')
  invariant(typeof content === 'string' && content.length, 502, 'Gemini returned no questions.')
  res.json({ content })
})
bankRouter.get('/overview', async (_req, res) => {
  const [taxonomy, questionCount, imports, logs, rooms] = await Promise.all([
    db.category.findMany({ include: { topics: { orderBy: { name: 'asc' } } }, orderBy: { name: 'asc' } }),
    db.question.groupBy({ by: ['published'], _count: { _all: true } }),
    db.importJob.findMany({ take: 20, orderBy: { createdAt: 'desc' } }),
    db.auditLog.findMany({ take: 30, orderBy: { createdAt: 'desc' } }),
    db.game.findMany({
      where: { code: { not: null }, phase: { notIn: ['closed', 'finished'] } },
      select: { id: true, code: true, phase: true, touchedAt: true }, take: 100, orderBy: { touchedAt: 'desc' },
    }),
  ])
  res.json({ taxonomy, questionCount, imports, logs, rooms })
})
bankRouter.get('/questions', async (req, res) => {
  const query = z.object({
    q: z.string().max(140).optional(),
    topicId: uuid.optional(),
    difficulty: z.enum(difficulties).optional(),
    status: z.enum(['published', 'draft']).optional(),
    page: z.coerce.number().int().min(1).max(10000).default(1),
  }).parse(req.query)
  const where: Prisma.QuestionWhereInput = {
    prompt: query.q ? { contains: query.q, mode: 'insensitive' } : undefined,
    topicId: query.topicId,
    difficulty: query.difficulty,
    published: query.status ? query.status === 'published' : undefined,
  }
  const [items, total] = await Promise.all([
    db.question.findMany({ where, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], skip: (query.page - 1) * 25, take: 25 }),
    db.question.count({ where }),
  ])
  res.json({ items, total })
})
bankRouter.post('/questions', async (req, res) => {
  const question = questionInput.parse(req.body)
  const saved = await db.$transaction(async tx => {
    const row = await tx.question.create({ data: { ...question, fingerprint: fingerprint(question.prompt) } })
    await audit(tx, res.locals.admin.id, 'Create question', row.id)
    return row
  })
  res.status(201).json(saved)
})
bankRouter.put('/questions/:id', async (req, res) => {
  const id = uuid.parse(req.params.id)
  const question = questionInput.parse(req.body)
  const saved = await db.$transaction(async tx => {
    const row = await tx.question.update({ where: { id }, data: { ...question, fingerprint: fingerprint(question.prompt) } })
    await audit(tx, res.locals.admin.id, 'Update question', id)
    return row
  })
  res.json(saved)
})
bankRouter.delete('/questions/:id', async (req, res) => {
  const id = uuid.parse(req.params.id)
  await db.$transaction(async tx => {
    await tx.question.delete({ where: { id } })
    await audit(tx, res.locals.admin.id, 'Delete question', id)
  })
  res.status(204).end()
})

for (const group of ['categories', 'topics'] as const) {
  const edit = async (adminId: string, id: string | null, raw: unknown) => db.$transaction(async tx => {
    let row
    if (group === 'categories') {
      const data = categoryInput.parse(raw)
      row = id ? await tx.category.update({ where: { id }, data }) : await tx.category.create({ data })
    } else {
      const data = topicInput.parse(raw)
      row = id ? await tx.topic.update({ where: { id }, data }) : await tx.topic.create({ data })
    }
    await audit(tx, adminId, id ? 'Update ' + group : 'Create ' + group, row.id)
    return row
  })
  bankRouter.post('/' + group, async (req, res) => {
    res.status(201).json(await edit(res.locals.admin.id, null, req.body))
  })
  bankRouter.put('/' + group + '/:id', async (req, res) => {
    res.json(await edit(res.locals.admin.id, uuid.parse(req.params.id), req.body))
  })
  bankRouter.delete('/' + group + '/:id', async (req, res) => {
    const id = uuid.parse(req.params.id)
    await db.$transaction(async tx => {
      if (group === 'categories') await tx.category.delete({ where: { id } })
      else await tx.topic.delete({ where: { id } })
      await audit(tx, res.locals.admin.id, 'Delete ' + group, id)
    })
    res.status(204).end()
  })
}

bankRouter.post('/imports', async (req, res) => {
  const { format, content, topicId, commit } = importRequest.parse(req.body)
  invariant(await db.topic.findUnique({ where: { id: topicId } }), 404, 'Select an existing topic.')
  const rows = importRows(format, content)
  const report = await db.$transaction(async tx => {
    const rejected: { row: number; reason: string; prompt: string }[] = []
    const accepted: { row: number; prompt: string }[] = []
    const seen = new Set<string>()
    for (const [index, raw] of rows.entries()) {
      const result = questionInput.safeParse({ ...(raw as object), topicId, published: true })
      const row = index + 1
      const prompt = typeof (raw as { prompt?: unknown })?.prompt === 'string' ? (raw as { prompt: string }).prompt.slice(0, 500) : ''
      if (!result.success) {
        rejected.push({ row, prompt, reason: result.error.issues.map(issue => issue.path.join('.') + ' — ' + issue.message).join(' ') })
        continue
      }
      const key = fingerprint(result.data.prompt)
      if (seen.has(key) || await tx.question.findUnique({ where: { fingerprint: key }, select: { id: true } })) {
        rejected.push({ row, prompt, reason: 'Duplicate question' })
        continue
      }
      seen.add(key)
      if (commit) {
        const inserted = await tx.question.createMany({ data: { ...result.data, fingerprint: key }, skipDuplicates: true })
        if (!inserted.count) {
          rejected.push({ row, prompt, reason: 'Duplicate question' })
          continue
        }
      }
      accepted.push({ row, prompt })
    }
    if (commit) {
      const job = await tx.importJob.create({ data: { format, rejected, published: accepted.length } })
      await audit(tx, res.locals.admin.id, 'Import ' + format.toUpperCase(), job.id)
    }
    return { accepted, rejected, committed: commit }
  }, { timeout: 25_000 })
  res.json(report)
})
