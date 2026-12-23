import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Github } from 'lucide-react'
import { api, message, request } from '../api'
import { Button } from '../components/button'
import { ErrorNotice } from '../components/common'

type Mode = 'Sign in' | 'Create account' | 'Verify email' | 'Forgot password' | 'Reset password'
type SocialProvider = 'google' | 'github'
export function AccountPage({ embedded = false }: { embedded?: boolean } = {}) {
  const [mode, setMode] = useState<Mode>('Sign in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [signed, setSigned] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const finish = async () => { await request('/auth/link', 'POST', {}); location.replace('/') }
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    if (params.has('complete')) void finish().catch(e => setError(message(e)))
    else if (params.has('failed')) setError('Social sign-in could not finish. Please try again.')
    else void api.guest().then(player => setSigned(!!player?.signedIn)).catch(e => setError(message(e)))
  }, [])
  async function run(action: () => Promise<void>) {
    setBusy(true); setError('')
    try { await action() } catch (e) { setError(message(e)) } finally { setBusy(false) }
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    void run(async () => {
      const path = { 'Sign in': 'sign-in/email', 'Create account': 'sign-up/email', 'Verify email': 'email-otp/verify-email',
        'Forgot password': 'email-otp/request-password-reset', 'Reset password': 'email-otp/reset-password' }[mode]
      const body = mode === 'Create account' ? { name: email.split('@')[0], email, password } : mode === 'Forgot password' ? { email } :
        mode === 'Verify email' ? { email, otp: code } : mode === 'Reset password' ? { email, otp: code, password } : { email, password }
      await request('/player/' + path, 'POST', body)
      if (mode === 'Sign in' || mode === 'Verify email') return finish()
      setPassword(''); setCode('')
      if (mode === 'Reset password') { setMode('Sign in'); setNotice('Password updated. Sign in to play.') }
      else { setMode(mode === 'Forgot password' ? 'Reset password' : 'Verify email'); setNotice('Check your inbox for the code.') }
    })
  }
  function signInSocial(provider: SocialProvider) {
    void run(async () => {
      const data = await request<{ url: string }>('/player/sign-in/social', 'POST', { provider })
      location.assign(data.url)
    })
  }
  const Container = embedded ? 'div' : 'main'
  const Heading = embedded ? 'h3' : 'h1'
  return <Container className={embedded ? undefined : "page"}><section className={embedded ? "stack" : "panel stack"}>{!embedded && <Link to="/">Back to Quiz Game</Link>}
    <Heading>{signed ? 'Player account' : mode}</Heading>
    {signed ? <Button disabled={busy} onClick={() => void run(async () => { await request('/player/sign-out', 'POST', {}); location.replace('/') })}>Sign out</Button> : <>
    <form onSubmit={submit} className="stack">
      <label>Email<input autoComplete="email" type="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
      {(mode === 'Verify email' || mode === 'Reset password') && <label>Email code<input autoComplete="one-time-code" required value={code} onChange={e => setCode(e.target.value)} /></label>}
      {mode !== 'Verify email' && mode !== 'Forgot password' && <label>{mode === 'Reset password' ? 'New password' : 'Password'}<input required type="password" autoComplete={mode === 'Sign in' ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} /></label>}
      <Button disabled={busy}>{mode === 'Forgot password' ? 'Send reset code' : mode}</Button>
    </form>
    <Button variant="outline" disabled={busy} onClick={() => signInSocial('google')}>Continue with Google</Button>
    <Button variant="outline" disabled={busy} onClick={() => signInSocial('github')}><Github size={17} /> Continue with GitHub</Button>
    <div className="segmented">{(['Sign in', 'Create account', 'Forgot password', 'Verify email'] as const).filter(m => m !== mode).map(m =>
      <Button variant="outline" disabled={busy} key={m} onClick={() => { setMode(m); setPassword(''); setNotice(''); setError('') }}>{m}</Button>)}</div></>}
    {notice && <p role="status">{notice}</p>}<ErrorNotice error={error} /></section></Container>
}
