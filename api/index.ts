import type { Request, Response } from 'express'
import quizApp from '../apps/server/src/index.js'

export default function handler(req: Request, res: Response) {
  const requestUrl = new URL(req.url, 'http://vercel.local')
  const path = requestUrl.searchParams.get('vercelPath')
  if (path) {
    requestUrl.searchParams.delete('vercelPath')
    req.url = `/api/${path}${requestUrl.search}`
  }
  return quizApp(req, res)
}
