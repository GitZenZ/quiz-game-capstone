import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useBlocker, useNavigate } from 'react-router'
import { motion, useReducedMotion } from 'motion/react'
import { ArrowLeft, Check, ChevronRight, CircleHelp, Clock3, Copy, DoorOpen, Flag, Lightbulb, Play, RotateCcw, Scissors, Send, Settings2, SkipForward, Trophy, Users, Volume2, VolumeX, WifiOff, X, Zap } from 'lucide-react'
import { lifelines, moves, type Lifeline, type GameAction, type GameView, type Score } from '@quiz/shared'
import type { Guest } from '../api'
import { Avatar, BrandMark, ThemeToggle, ErrorNotice, Header, Modal } from '../components/common'
import { Button } from '../components/button'
import { SetupForm } from './setup'
import { usePreferences } from '../state'
import { answerTone, enableAudio, perfectScoreTone } from '../sound'

type Action = (action: GameAction) => Promise<GameView | undefined>
const lifelineLabel = { fifty: '50:50', skip: 'Skip', hint: 'Hint' }
const lifelineIcon = { fifty: Scissors, skip: SkipForward, hint: Lightbulb }
const gestureIcon = { rock: '✊', paper: '✋', scissors: '✌️' }

function useGameClock(serverTime: number) {
  const offset = useMemo(() => serverTime - Date.now(), [serverTime])
  const [clock, setClock] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 120)
    return () => window.clearInterval(timer)
  }, [])
  return clock + offset
}

function Timer({ deadline, now }: { deadline: number; now: number }) {
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000))
  return <span className={'timer' + (seconds < 6 ? ' urgent' : '')}><Clock3 size={18} /><span>{seconds}s</span></span>
}

function Caution({ remaining }: { remaining?: number }) {
  return <Modal title="Read before you play">
    <div className="stack caution">
      <p><strong>Your first selection is final.</strong> Each question allows one answer, and it locks immediately when selected.</p>
      <div className="rule-grid">
        <div><strong>+2</strong><small>Correct</small></div><div><strong>−0.25</strong><small>Wrong</small></div><div><strong>0</strong><small>Unattempted</small></div>
      </div>
      <p className="subtle">{remaining === undefined ? 'This message closes automatically.' : 'Quiz starts in ' + remaining + 's'}</p>
    </div>
  </Modal>
}

export function ScoreGrid({ score }: { score: Score }) {
  const attempted = score.correct + score.wrong
  return <dl className="score-grid">
    {[
      ['Total score', score.score], ['Rank', score.rank || 'Pending'],
      ['Attempted', attempted], ['Unattempted', score.unattempted],
      ['Correct', score.correct], ['Wrong', score.wrong],
      ['Accuracy', attempted ? Math.round(score.correct * 100 / attempted) + '%' : '0%'], ['Lifelines recovered', score.recovered],
    ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>
}

export function Leaderboard({ scores, guestId }: { scores: Score[]; guestId?: string }) {
  return <ol className="leaderboard">
    {scores.map(score => <li className={score.id === guestId ? 'your-score' : ''} key={score.id}>
      <span className="score-rank">{score.rank}</span><div><strong>{score.name}{score.id === guestId && ' (you)'}</strong>
        {score.status !== 'completed' && <small>{score.status}</small>}</div>
      <span className="score-value">{score.score} <small>pts</small></span>
    </li>)}
  </ol>
}

function Lobby({ view, guest, act, pending, openProfile, error }: { view: GameView; guest: Guest; act: Action; pending: boolean; openProfile: () => void; error?: string }) {
  const lobby = view.lobby!
  const navigate = useNavigate()
  const [caution, setCaution] = useState(true)
  const [edit, setEdit] = useState(false)
  const [message, setMessage] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setCaution(false), 5000)
    return () => window.clearTimeout(timer)
  }, [view.id])
  async function copy() {
    try {
      await navigator.clipboard.writeText(view.code ?? '')
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  async function send(event: FormEvent) {
    event.preventDefault()
    if (message.trim() && await act({ type: 'chat', text: message })) setMessage('')
  }
  return <>
    <Header guest={guest} profile={openProfile} />
    <main className="page">
      <div className="page-heading"><div><p className="overline"><Users size={15} /> Multiplayer lobby</p><h1>Your quiz room</h1><p className="subtle">{view.category} · {view.settings.count} questions</p></div>
        <Button variant="outline" disabled={pending} onClick={async () => {
          if (await act({ type: 'leave' })) navigate('/')
          else if (!view.isHost) navigate('/')
        }}><DoorOpen size={17} /> Leave lobby</Button></div>
      <ErrorNotice error={error} />
      <div className="lobby-grid">
        <div className="stack">
          <section className="panel stack"><div className="section-heading"><h2>Room code</h2><span className="pill">{lobby.members.length} / {view.settings.capacity} players</span></div>
            <div className="room-code"><strong>{view.code}</strong><Button variant="outline" onClick={() => void copy()}><Copy size={17} /> {copied ? 'Copied' : 'Copy code'}</Button></div>
          </section>
          <section className="panel stack"><h2>Players</h2><ul className="members">{lobby.members.map(member => <li key={member.id}>
            <Avatar id={member.avatar} /><span><strong>{member.name}{member.id === guest.id ? ' (you)' : ''}</strong><small>{member.host ? 'Host' : 'Player'}{!member.connected && ' · Disconnected'}</small></span>
            {view.isHost && !member.host && <Button variant="ghost" className="icon-button" onClick={() => void act({ type: 'kick', playerId: member.id })} aria-label={'Remove ' + member.name} disabled={pending}><X size={17} /></Button>}
          </li>)}</ul>
            {view.isHost ? <div className="row wrap">
              <Button disabled={pending || lobby.members.length < 2} onClick={() => void act({ type: 'start' })}><Play size={17} /> Start quiz</Button>
              <Button variant="outline" disabled={pending} onClick={() => setEdit(true)}><Settings2 size={17} /> Settings</Button>
              <Button variant="ghost" disabled={pending} onClick={() => { if (window.confirm('Close this room for all players?')) void act({ type: 'close' }) }}>Close room</Button>
            </div> : <p className="subtle">Waiting for the host to start the quiz.</p>}
          </section>
        </div>
        <section className="panel chat-panel"><h2>Lobby chat</h2><div className="chat-log" role="log">
          {!lobby.chat.length && <p className="subtle">No messages yet.</p>}
          {lobby.chat.map(item => <p key={item.id}><strong>{item.name}</strong><span>{item.text}</span></p>)}
        </div><form className="row" onSubmit={send}>
          <input aria-label="Chat message" placeholder="Message the lobby…" value={message} maxLength={300} onChange={event => setMessage(event.target.value)} />
          <Button type="submit" className="icon-button" aria-label="Send message" disabled={pending || !message.trim()}><Send size={18} /></Button>
        </form></section>
      </div>
      {caution && <Caution />}
      {edit && <Modal title="Room settings" onClose={() => setEdit(false)}>
        <SetupForm mode="multiplayer" initial={view.settings} pending={pending} minimumCapacity={Math.max(2, lobby.members.length)} buttonLabel="Save room settings"
          submit={async settings => { if (await act({ type: 'settings', settings })) setEdit(false) }} />
        <ErrorNotice error={error} />
      </Modal>}
    </main>
  </>
}

function Results({ view, guest, act, pending, connected, error }: { view: GameView; guest: Guest; act: Action; pending: boolean; connected: boolean; error?: string }) {
  const navigate = useNavigate()
  const [rematch, setRematch] = useState(false)
  const scores = view.results ?? []
  const score = scores.find(item => item.id === guest.id)
  const perfect = score?.correct === view.settings.count
  const sound = usePreferences(state => state.sound)
  useEffect(() => {
    const key = 'quiz-celebrated-' + view.id
    if (perfect && sound && !sessionStorage.getItem(key)) {
      perfectScoreTone()
      sessionStorage.setItem(key, '1')
    }
  }, [perfect, sound, view.id])
  return <><Header minimal /><main className="page">
    <div className="page-heading"><div><p className="overline"><Trophy size={16} /> Results</p><h1>Quiz complete</h1>{perfect && <p className="perfect-score"><Trophy size={22} aria-hidden="true" /> Perfect score · {score.correct}/{view.settings.count}</p>}<p className="subtle">{view.category} · {view.settings.count} questions</p></div></div>
    {!connected && view.mode === 'multiplayer' && <p className="connection"><WifiOff size={16} /> Reconnecting…</p>}
    <ErrorNotice error={error} />
    <div className="lobby-grid">
      <section className="panel stack"><h2>Your scorecard</h2>{score && <ScoreGrid score={score} />}
        {view.play?.rps && <p className="subtle">Your recovery ended with {view.play.rps.outcome === 'loss' ? 'a loss' : 'a draw'}.</p>}
      </section>
      <section className="panel stack"><h2>Final leaderboard</h2><Leaderboard scores={scores} guestId={guest.id} /></section>
    </div>
    <div className="row wrap result-actions">
      <Button asChild variant="outline"><Link to="/"><ArrowLeft size={16} /> Home</Link></Button>
      <Button asChild variant="ghost"><Link to="/history">My history <ChevronRight size={16} /></Link></Button>
      {view.mode === 'computer' && <Button asChild><Link to="/?mode=computer"><RotateCcw size={16} /> Play again</Link></Button>}
      {view.mode === 'multiplayer' && view.isHost && <>
        <Button onClick={() => setRematch(true)}><RotateCcw size={16} /> Play again</Button>
        <Button asChild variant="outline"><Link to={'/history?room=' + view.id}>Participant results</Link></Button>
        <Button variant="ghost" disabled={pending} onClick={() => { if (window.confirm('Close this room for all players?')) void act({ type: 'close' }) }}>Close room</Button>
      </>}
    </div>
    {rematch && <Modal title="Set up a rematch" onClose={() => setRematch(false)}><SetupForm mode="multiplayer" initial={view.settings} pending={pending}
      minimumCapacity={Math.max(2, scores.filter(item => item.status !== 'left').length)} buttonLabel="Open new lobby"
      submit={async settings => {
        const next = await act({ type: 'rematch', settings })
        if (next) navigate('/game/' + next.id, { replace: true })
      }} /><ErrorNotice error={error} /></Modal>}
  </main></>
}

export function GameScreen({ view, guest, act, pending, connected, error, openProfile }: {
  view: GameView; guest: Guest; act: Action; pending: boolean; connected: boolean; error?: string; openProfile: () => void
}) {
  const navigate = useNavigate()
  const reduceMotion = useReducedMotion()
  const [restored, setRestored] = useState<{ lifeline: Lifeline; origin: DOMRect } | null>(null)
  const token = useRef<HTMLSpanElement>(null)
  const slots = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!restored) return
    const slot = slots.current?.querySelector('[data-slot="' + restored.lifeline + '"]')
    const target = slot?.getBoundingClientRect()
    let flight: Animation | undefined
    if (target && token.current && !reduceMotion) {
      const dx = restored.origin.left + restored.origin.width / 2 - target.left - target.width / 2
      const dy = restored.origin.top + restored.origin.height / 2 - target.top - target.height / 2
      flight = token.current.animate([
        { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(1.15)', opacity: 1 },
        { transform: 'translate(0,0) scale(1)', opacity: 1, offset: .85 },
        { transform: 'scale(.9)', opacity: 0 },
      ], { duration: 620, easing: 'cubic-bezier(.22,.75,.2,1)' })
    }
    const timer = window.setTimeout(() => setRestored(null), 1800)
    return () => { clearTimeout(timer); flight?.cancel() }
  }, [restored, reduceMotion])
  const sound = usePreferences(state => state.sound)
  const toggleSound = usePreferences(state => state.toggleSound)
  const reviewOutcome = view.play?.review?.outcome
  useEffect(() => {
    if (sound && reviewOutcome) answerTone(reviewOutcome)
  }, [sound, reviewOutcome, view.round])
  const [leave, setLeave] = useState(false)
  const [closeRoom, setCloseRoom] = useState(false)
  const now = useGameClock(view.serverTime)
  const active = ['briefing', 'question', 'review', 'recovery'].includes(view.phase)
  const blocker = useBlocker(({ currentLocation, nextLocation, historyAction }) =>
    active && historyAction === 'POP' && currentLocation.pathname !== nextLocation.pathname)
  const leaving = leave || blocker.state === 'blocked'
  function cancelLeave() {
    setLeave(false)
    if (blocker.state === 'blocked') blocker.reset()
  }
  useEffect(() => {
    if (!active) return
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [active])
  if (view.phase === 'lobby') return <Lobby view={view} guest={guest} act={act} pending={pending} openProfile={openProfile} error={error} />
  if (view.phase === 'finished') return <Results view={view} guest={guest} act={act} pending={pending} connected={connected} error={error} />

  const play = view.play
  const question = play?.question
  const review = play?.review && now < play.review.until ? play.review : undefined
  const canAnswer = view.phase === 'question' && !play?.locked && !play?.ended && now < view.deadline
  return <main className="page quiz-page">
    <div className="quiz-toolbar">
      <div className="row"><BrandMark /><span><strong>{view.category}</strong><small>{view.mode === 'computer' ? 'Computer match' : 'Multiplayer match'}</small></span></div>
      <div className="row wrap"><ThemeToggle compact /><Button variant="ghost" className="icon-button" aria-label={sound ? 'Mute quiz sounds' : 'Enable quiz sounds'}
        onClick={() => { if (!sound) enableAudio(); toggleSound() }}>{sound ? <Volume2 size={17} /> : <VolumeX size={17} />}</Button>
        <Button variant="ghost" disabled={pending} onClick={() => setLeave(true)}><DoorOpen size={17} /> Exit quiz</Button>
        {view.isHost && view.mode === 'multiplayer' && <Button variant="ghost" disabled={pending} onClick={() => setCloseRoom(true)}>Close room</Button>}
      </div>
    </div>
    {!connected && view.mode === 'multiplayer' && <p className="connection"><WifiOff size={16} /> Reconnecting to the room…</p>}
    <div className="quiz-progress"><span style={{ width: ((view.round + 1) / view.settings.count * 100) + '%' }} /></div>
    <div className="round-meta"><span>Question {view.round + 1} / {view.settings.count}</span>
      {view.phase === 'question' && canAnswer && <Timer deadline={view.deadline} now={now} />}
      {view.phase === 'recovery' && <Timer deadline={view.deadline} now={now} />}
    </div>
    <ErrorNotice error={error} />
    {view.phase === 'briefing' && !leaving && !closeRoom && <Caution remaining={Math.max(0, Math.ceil((view.deadline - now) / 1000))} />}
    {play && !play.ended && <div className="lifeline-tray" ref={slots}>
      <div className="row wrap">{lifelines.map(lifeline => {
        const Icon = lifelineIcon[lifeline]
        const returning = restored?.lifeline === lifeline
        return <span key={lifeline} className="lifeline-slot" data-slot={lifeline} data-restored={returning}>
          <Button variant="outline" disabled={!canAnswer || pending || !play.available.includes(lifeline) || lifeline === 'fifty' && question?.kind !== 'mcq'}
            onClick={() => { if (sound) enableAudio(); void act({ type: 'lifeline', round: view.round, lifeline }) }}>
            <Icon size={17} /> {lifelineLabel[lifeline]}
          </Button>
          {returning && !reduceMotion && <span className="returning-token" ref={token} aria-hidden="true"><Icon size={20} /></span>}
        </span>
      })}</div>
      <span role="status" className="restored-status">{restored && lifelineLabel[restored.lifeline] + ' restored'}</span>
    </div>}
    {play?.ended && <section className="panel stack"><h2>Your run has ended</h2>
      {play.rps?.outcome === 'loss' && <p>{'The computer played ' + play.rps.opponent + ' and won recovery.'}</p>}
      {play.rps?.outcome === 'draw' && <p>Two draws ended your recovery.</p>}
      <ScoreGrid score={play.ended} /><p className="subtle">The final leaderboard will appear when the room finishes.</p></section>}
    {!play?.ended && question && (canAnswer || review) && <motion.section
      className="panel question-panel stack" key={view.round} initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.16 }}>
      <span className="pill difficulty">{question.difficulty} · {question.kind === 'mcq' ? 'Multiple choice' : 'True or false'}</span>
      <h1>{question.prompt}</h1>
      <div className="answer-grid">{question.options.map((option, index) => {
        const right = review?.correct === index
        const wrong = !!review && !right && play?.selected === index
        return <button key={option} className={'answer-option' + (right ? ' right' : '') + (wrong ? ' wrong' : '')}
          disabled={!canAnswer || pending || play?.eliminated.includes(index)}
          onClick={() => { if (sound) enableAudio(); void act({ type: 'answer', round: view.round, option: index }) }}>
          <span className="answer-letter">{String.fromCharCode(65 + index)}</span><span>{option}</span>{right && <Check size={18} />}{wrong && <X size={18} />}
        </button>
      })}</div>
      {review ? <div className="info-note answer-feedback" role="status"><CircleHelp size={18} /><span>
        <strong>{review.outcome === 'correct' ? 'Correct' : review.outcome === 'wrong' ? 'Wrong answer' : 'Unattempted'}</strong> · {review.explanation}
      </span></div> : <>
        {play?.hint && <div className="info-note"><Lightbulb size={18} />{play.hint}</div>}

      </>}
    </motion.section>}
    {!play?.ended && view.phase === 'recovery' && <section className="panel stack recovery">
      <p className="overline"><Zap size={16} /> Lifeline recovery</p>
      <h1>{play?.rps ? 'Rock. Paper. Scissors.' : 'Recovery break'}</h1>
      {play?.rps ? <>
        {play.rps.outcome === 'choose' && <p>Win against the computer to get one lifeline back.</p>}
        {play.rps.opponent && <p>You picked <strong>{play.rps.choice}</strong>. The computer picked <strong>{play.rps.opponent}</strong>.</p>}
        {play.rps.outcome === 'win' ? <div className="stack"><h2>You won. Choose a lifeline to recover.</h2><div className="row wrap">{lifelines.map(lifeline =>
          <Button key={lifeline} disabled={pending} onClick={async event => {
            const origin = event.currentTarget.getBoundingClientRect()
            if (await act({ type: 'restore', round: view.round, lifeline })) setRestored({ lifeline, origin })
          }}>{lifelineLabel[lifeline]}</Button>)}</div></div> : <>
          {play.rps.outcome === 'draw' && <p>Draw. Try once more or end your run.</p>}
          <div className="gesture-grid">{moves.map(move => <button className="gesture" key={move} disabled={pending} onClick={() => void act({ type: 'rps', round: view.round, move })}>
            <span aria-hidden="true">{gestureIcon[move]}</span>{move}
          </button>)}</div>
          {play.rps.outcome === 'draw' && <Button variant="outline" disabled={pending} onClick={() => void act({ type: 'end-recovery', round: view.round })}><Flag size={16} /> End my run</Button>}
        </>}
      </> : <p className="subtle">The next question will open when the recovery break ends.</p>}
    </section>}
    {!play?.ended && view.phase !== 'briefing' && view.phase !== 'recovery' && (!question || !canAnswer && !review) &&
      <section className="panel stack waiting"><Clock3 size={30} /><h2>{view.mode === 'multiplayer' ? 'Waiting for the next round' : 'Getting your next question ready'}</h2>
        <p className="subtle">Your answer has been recorded.</p></section>}
    {leaving && <Modal title="Leave this quiz?" onClose={cancelLeave}>
      <div className="stack"><p>Your current score is saved. {view.mode === 'multiplayer' ? 'You can return before the room finishes.' : 'Leaving ends your computer match.'}</p>
        <div className="row wrap"><Button variant="outline" onClick={cancelLeave}>Stay in quiz</Button><Button variant="danger" disabled={pending} onClick={async () => {
          if (await act({ type: 'leave' })) {
            if (blocker.state === 'blocked') blocker.proceed()
            else navigate('/', { replace: true })
          }
        }}>Leave quiz</Button></div></div>
    </Modal>}
    {closeRoom && <Modal title="Close the room?" onClose={() => setCloseRoom(false)}><div className="stack">
      <p>Closing ends the quiz for everyone and saves scores recorded so far.</p><Button variant="danger" disabled={pending} onClick={() => void act({ type: 'close' })}>Close room</Button>
    </div></Modal>}
  </main>
}
