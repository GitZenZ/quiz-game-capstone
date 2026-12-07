import { Link } from 'react-router'
import { ArrowRight, ArrowUpRight, Bot, Hash, Users } from 'lucide-react'
import type { Category, GameView } from '@quiz/shared'
import type { Guest } from '../api'
import { Button } from '../components/button'
import { BrandMark } from '../components/common'

const modes = [
  { id: 'computer', title: 'Play computer', description: 'Go head-to-head with a computer opponent.', icon: Bot },
  { id: 'create', title: 'Create a room', description: 'Host a live quiz for up to 50 players.', icon: Users },
  { id: 'join', title: 'Join a room', description: 'Enter the code shared by your host.', icon: Hash },
] as const

export function Home({ guest, current, action, categories }: {
  guest?: Guest | null; current?: GameView | null; action: (mode: 'computer' | 'create' | 'join') => void; categories?: Category[]
}) {
  const canResume = current && current.phase !== 'finished' && current.phase !== 'closed'

  return <main className="page home-page">
    <section className="hero swiss-grid" aria-labelledby="hero-title">
      <div className="hero-content">
        <p className="eyebrow">The quiz arena</p>
        <h1 id="hero-title">Think fast.<br /><em>Play smarter.</em></h1>
        <p className="lead">Race the clock, challenge your friends, and win back a lifeline with Rock–Paper–Scissors.</p>
        {canResume
          ? <Button asChild><Link to={'/game/' + current.id}>Resume {current.phase === 'lobby' ? 'room' : 'quiz'} <ArrowRight size={18} /></Link></Button>
          : <Button onClick={() => action('computer')}>Play against computer <ArrowRight size={18} /></Button>}
      </div>
      <aside className="hero-aside" aria-label="Quiz rules at a glance">
        <div className="hero-mark"><BrandMark /></div>
        <dl className="hero-rules">
          <div><dt>Time per question</dt><dd>15 seconds</dd></div>
          <div><dt>Correct answer</dt><dd>+2 points</dd></div>
        </dl>
      </aside>
    </section>

    <section className="home-section" aria-labelledby="choose-mode">
      <div className="section-heading">
        <h2 id="choose-mode">Choose your mode</h2>
        {guest && <span className="subtle">Welcome, {guest.name}</span>}
      </div>
      <div className="swiss-grid mode-grid">
        {modes.map(({ id, title, description, icon: Icon }) =>
          <button className="mode-card" type="button" key={id} onClick={() => action(id)}>
            <span className="mode-card-header" aria-hidden="true"><Icon size={24} strokeWidth={1.65} /><ArrowUpRight size={22} /></span>
            <span><strong>{title}</strong><small>{description}</small></span>
          </button>)}
      </div>
    </section>

    {categories?.length ? <section className="home-section" aria-labelledby="category-title">
      <div className="section-heading"><h2 id="category-title">Question categories</h2></div>
      <ul className="swiss-grid category-grid">
        {categories.map(category => {
          const count = Object.values(category.counts).reduce((sum, value) => sum + value, 0)
          return <li key={category.id} className="category-card">
            <span>{category.name}</span><span className="category-count" aria-label={count + ' questions'}>{count}</span>
          </li>
        })}
      </ul>
    </section> : null}
  </main>
}
