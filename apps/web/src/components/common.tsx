import { useEffect, useRef, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router'
import { ChevronDown, Moon, Sun, X } from 'lucide-react'
import { avatars, type AvatarId } from '@quiz/shared'
import { usePreferences } from '../state'
import { Button } from './button'
import type { Guest } from '../api'

export function Avatar({ id, size = 38 }: { id: AvatarId; size?: number }) {
  const avatar = avatars.find(item => item.id === id) ?? avatars[0]
  return <span className="avatar" aria-hidden="true" style={{ width: size, height: size, fontSize: size * .64 }}>{avatar.portrait}</span>
}

export function BrandMark() {
  return <img className="brand-mark" src="/quiz-recovery.svg" alt="" width="64" height="64" />
}

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const theme = usePreferences(state => state.theme)
  const toggleTheme = usePreferences(state => state.toggleTheme)
  return <Button variant="outline" className={compact ? 'icon-button theme-toggle' : 'theme-toggle'} onClick={toggleTheme}
    aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
    {theme === 'dark' ? <Moon size={17} aria-hidden="true" /> : <Sun size={17} aria-hidden="true" />}
    {!compact && <span>{theme === 'dark' ? 'Night' : 'Day'}</span>}
  </Button>
}

export function Header({ guest, profile, minimal = false }: { guest?: Guest | null; profile?: () => void; minimal?: boolean }) {
  return <header className="topbar">
    <div className="topbar-inner swiss-grid">
      <Link className="brand" to="/" aria-label="Quiz Game home" title="Quiz Game with Lifeline Recovery and Score Tracking"><BrandMark /><span className="brand-wordmark">Quiz Game</span></Link>
      {!minimal && <nav aria-label="Main navigation">
        <NavLink to="/" end>Play</NavLink>
        <NavLink to="/history">History</NavLink>
        <NavLink to="/admin">Admin</NavLink>
      </nav>}
      <div className="topbar-actions">
        <ThemeToggle />
        {!minimal && profile && <Button variant="outline" className="profile-button" onClick={profile}>
          {guest ? <><Avatar id={guest.avatar} size={27} /><span>{guest.name}</span><ChevronDown size={14} /></> : 'Set up profile'}
        </Button>}
      </div>
    </div>
  </header>
}

export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement
    dialog?.showModal()
    return () => {
      dialog?.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  return <dialog ref={ref} className="modal" aria-labelledby="dialog-title" onCancel={event => {
    event.preventDefault()
    onClose?.()
  }}>
    <div className="modal-title"><h2 id="dialog-title">{title}</h2>
      {onClose && <Button variant="ghost" className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={18} /></Button>}
    </div>
    {children}
  </dialog>
}

export function ErrorNotice({ error }: { error?: string }) {
  return error ? <p className="error-note" role="alert">{error}</p> : null
}

export function Busy({ children = 'Loading…' }: { children?: ReactNode }) {
  return <p className="subtle status" role="status">{children}</p>
}
