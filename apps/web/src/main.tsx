import { AccountPage } from './features/account'
import './styles.css'
import { Suspense, lazy, createContext, useContext, useEffect, useRef, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Link, Outlet, RouterProvider, useNavigate, useParams, useSearchParams } from 'react-router'
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { io } from 'socket.io-client'
import { ArrowLeft, ArrowRight, Clock3, Trophy } from 'lucide-react'
import type { GameAction, GameView, Profile, Settings } from '@quiz/shared'
import { api, message, type Guest } from './api'
import { Button } from './components/button'
import { Busy, ErrorNotice, Header, Modal } from './components/common'
import { ProfileDialog } from './features/profile'
import { Home } from './features/home'
import { SetupForm } from './features/setup'
import { GameScreen, ScoreGrid } from './features/game'
import { usePreferences } from './state'

const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })
const guestKey = ['guest'] as const
const currentKey = ['games', 'current'] as const
const gameKey = (id: string) => ['game', id] as const
const historyKey = ['history'] as const

function cacheGame(view: GameView, current = true) {
  client.setQueryData<GameView>(gameKey(view.id), old => !old || view.serverTime >= old.serverTime ? view : old)
  if (!current) return
  client.setQueryData<GameView | null>(currentKey, old => {
    if (view.phase === 'closed') return old?.id === view.id ? null : old ?? null
    return old?.id === view.id && old.serverTime > view.serverTime ? old : view
  })
  if (view.phase === 'finished') void client.invalidateQueries({ queryKey: historyKey })
}

const Session = createContext<{
  guest?: Guest | null
  loading: boolean
  error?: string
  connected: boolean
  removed?: string
  profile: (options?: { locked?: boolean; after?: () => void }) => void
}>({ loading: true, connected: false, profile: () => undefined })

function Root() {
  const theme = usePreferences(state => state.theme)
  const [connected, setConnected] = useState(false)
  const [removed, setRemoved] = useState<string>()
  const [dialog, setDialog] = useState<{ locked?: boolean; after?: () => void } | null>(null)
  const guest = useQuery({ queryKey: guestKey, queryFn: api.guest, staleTime: Infinity })
  const save = useMutation({
    mutationFn: (profile: Profile) => api.saveGuest(profile),
    onSuccess: value => {
      client.setQueryData(guestKey, value)
      dialog?.after?.()
      setDialog(null)
    },
  })
  const guestId = guest.data?.id
  useEffect(() => {
    if (!guestId) return
    const socket = io({ reconnection: true })
    socket.on('connect', () => setConnected(true))
    socket.on('disconnect', () => setConnected(false))
    socket.on('connect_error', () => setConnected(false))
    socket.on('game:current', (view: GameView | null) => {
      if (view) cacheGame(view)
      else void client.invalidateQueries({ queryKey: currentKey })
    })
    socket.on('game:view', (view: GameView) => {
      setRemoved(previous => previous === view.id ? undefined : previous)
      cacheGame(view)
    })
    socket.on('game:removed', (id: string) => {
      client.setQueryData<GameView | null>(currentKey, old => old?.id === id ? null : old ?? null)
      setRemoved(id)
    })
    return () => { socket.disconnect() }
  }, [guestId])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#000000' : '#ffffff')
  }, [theme])
  return <Session.Provider value={{
    guest: guest.data, loading: guest.isPending, error: guest.error ? message(guest.error) : undefined, connected, removed,
    profile: (options = {}) => { save.reset(); setDialog(options) },
  }}>
    <Outlet />
    {dialog && <ProfileDialog guest={guest.data} locked={dialog.locked} close={() => setDialog(null)}
      pending={save.isPending} error={save.error ? message(save.error) : undefined} save={save.mutate} />}
  </Session.Provider>
}

function HomePage() {
  const { guest, profile, loading, error } = useContext(Session)
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [mode, setMode] = useState<'computer' | 'create' | 'join' | null>(null)
  const [code, setCode] = useState('')
  const current = useQuery({ queryKey: currentKey, queryFn: api.current, enabled: !!guest })
  const categories = useQuery({ queryKey: ['categories'], queryFn: api.categories })
  const enter = useMutation({
    mutationFn: (input: { code: string } | { mode: 'computer' | 'multiplayer'; settings: Settings }) =>
      'code' in input ? api.join(input.code) : api.create(input.mode, input.settings),
    onSuccess: view => {
      cacheGame(view)
      setMode(null)
      navigate('/game/' + view.id)
    },
  })
  const paramsHandled = useRef(false)
  useEffect(() => {
    if (loading || paramsHandled.current || params.get('mode') !== 'computer') return
    paramsHandled.current = true
    setParams({}, { replace: true })
    if (guest) setMode('computer')
    else profile({ after: () => setMode('computer') })
  }, [guest, loading, params, profile, setParams])

  function open(target: typeof mode) {
    if (loading) return
    enter.reset()
    if (current.data && current.data.phase !== 'finished' && current.data.phase !== 'closed') {
      navigate('/game/' + current.data.id)
      return
    }
    if (!guest) profile({ after: () => setMode(target) })
    else setMode(target)
  }

  function join(event: FormEvent) {
    event.preventDefault()
    enter.mutate({ code })
  }
  return <>
    <Header guest={guest} profile={() => profile()} />
    {error && <div className="page page-error"><ErrorNotice error={error} /></div>}
    <Home guest={guest} current={current.data} action={open} categories={categories.data} />
    {mode && <Modal title={mode === 'computer' ? 'Play against computer' : mode === 'create' ? 'Create a room' : 'Join a room'} onClose={() => setMode(null)}>
      {mode === 'join' ? <form className="stack" onSubmit={join} aria-label="Join multiplayer room">
        <label>Room code<input className="code-input" value={code} onChange={event => setCode(event.target.value.toUpperCase())}
          required pattern="IITP[2-9A-HJ-NP-Z]{6}" placeholder="IITPXXXXXX" maxLength={10} autoComplete="off" /></label>
        <Button type="submit" disabled={enter.isPending}>Join room <ArrowRight size={17} /></Button>
      </form> : <SetupForm mode={mode === 'computer' ? 'computer' : 'multiplayer'} pending={enter.isPending}
        buttonLabel={mode === 'computer' ? 'Start computer quiz' : 'Create room'}
        submit={settings => enter.mutate({ mode: mode === 'computer' ? 'computer' : 'multiplayer', settings })} />}
      <ErrorNotice error={enter.error ? message(enter.error) : undefined} />
    </Modal>}
  </>
}

function GamePage() {
  const { id = '' } = useParams()
  const { guest, loading, connected, removed, profile } = useContext(Session)
  const cache = useQueryClient()
  const navigate = useNavigate()
  const game = useQuery({
    queryKey: gameKey(id), queryFn: () => api.game(id), enabled: !!guest,
    refetchInterval: connected ? false : 2500,
  })
  const selection = useMutation({
    mutationFn: (action: GameAction) => api.act(id, action),
    onSuccess: (view, action) => {
      if (action.type === 'leave' && view.phase === 'lobby' && !view.isHost) {
        cache.setQueryData<GameView | null>(currentKey, null)
      } else cacheGame(view)
    },
  })
  const view = game.data
  const current = cache.getQueryData<GameView>(currentKey)
  useEffect(() => {
    if (view?.phase !== 'closed') return
    const timer = setTimeout(() => {
      const latest = cache.getQueryData<GameView>(currentKey)
      navigate(latest?.id && latest.id !== id && latest.phase === 'lobby' ? '/game/' + latest.id : '/', { replace: true })
    }, 550)
    return () => clearTimeout(timer)
  }, [view?.phase, id, cache, navigate])
  if (loading || game.isLoading) return <main className="page"><Busy>Restoring your quiz…</Busy></main>
  if (removed === id) return <GameUnavailable title="You left the room" detail="You can rejoin from the home screen if the lobby is still open." />
  if (!guest || (!view && game.error)) return <GameUnavailable title="Quiz unavailable" detail={game.error ? message(game.error) : 'Create a guest profile to open a room.'} />
  if (!view) return <GameUnavailable title="Quiz unavailable" detail={current ? 'Open the current game from the home screen.' : 'This game may have expired.'} />
  if (view.phase === 'closed') return <main className="page"><Busy>Room closed. Returning to the lobby or home…</Busy></main>
  return <GameScreen key={id} view={view} guest={guest} pending={selection.isPending} connected={connected}
    openProfile={() => profile({ locked: true })} error={selection.error ? message(selection.error) : undefined}
    act={async action => {
      try { return await selection.mutateAsync(action) } catch { return undefined }
    }} />
}

function GameUnavailable({ title, detail }: { title: string; detail: string }) {
  return <><Header minimal /><main className="page"><section className="panel stack"><h1>{title}</h1><p className="subtle">{detail}</p>
    <div><Button asChild variant="outline"><Link to="/"><ArrowLeft size={17} /> Home</Link></Button></div></section></main></>
}

function HistoryPage() {
  const { guest, loading, profile } = useContext(Session)
  const [params] = useSearchParams()
  const room = params.get('room') || undefined
  const history = useQuery({ queryKey: [...historyKey, room], queryFn: () => api.history(room), enabled: !!guest })
  return <><Header /><main className="page">
    <div className="page-heading"><div><p className="overline"><Clock3 size={15} /> Last seven days</p><h1>{room ? 'Participant results' : 'Quiz history'}</h1></div>
      {room && <Button variant="outline" asChild><Link to="/history">My history</Link></Button>}</div>
    {loading || history.isLoading ? <Busy /> : !guest ? <section className="panel stack"><p>Create a guest profile to keep track of your results.</p>
      <div><Button onClick={() => profile()}>Set up profile</Button></div></section> : history.isError ? <ErrorNotice error={message(history.error)} /> :
      !history.data?.length ? <section className="panel stack"><Trophy size={30} /><h2>No recent results</h2>
        <p className="subtle">{room ? 'No participant results are available for this room.' : 'Complete a quiz to start your history.'}</p>
        {!room && <div><Button asChild><Link to="/">Choose a game <ArrowRight size={16} /></Link></Button></div>}</section> :
        <section className="panel stack">{history.data.map(item => <details className="taxonomy" key={item.gameId + item.id}>
          <summary>{room ? item.name : item.category} <span className="subtle">{item.score} pts · {room ? item.status : new Date(item.finishedAt).toLocaleDateString()}</span></summary>
          <div className="taxonomy-body stack"><p className="subtle">{item.mode === 'computer' ? 'Computer' : 'Multiplayer'} · {item.status}</p><ScoreGrid score={item} />
            {!room && item.mode === 'multiplayer' && item.hosted && <div><Button variant="outline" asChild><Link to={'/history?room=' + item.gameId}>Participant results</Link></Button></div>}</div>
        </details>)}</section>}
  </main></>
}

const Admin = lazy(() => import('./features/admin').then(module => ({ default: module.Admin })))

const router = createBrowserRouter([{
  element: <Root />,
  errorElement: <GameUnavailable title="This page is unavailable" detail="Return to the home screen to continue." />,
  children: [
    { index: true, element: <HomePage /> },
    { path: 'game/:id', element: <GamePage /> },
    { path: 'account', element: <AccountPage /> },
    { path: 'history', element: <HistoryPage /> },
    { path: 'admin', element: <Suspense fallback={<main className="page"><Busy /></main>}><Admin /></Suspense> },
    { path: '*', element: <GameUnavailable title="Page not found" detail="Return to the home screen to continue." /> },
  ],
}])
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>)
