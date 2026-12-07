import { AccountPage } from './account'
import { useState, type FormEvent } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { avatars, type AvatarId, type Profile } from '@quiz/shared'
import { type Guest } from '../api'
import { Avatar, ErrorNotice, Modal } from '../components/common'
import { Button } from '../components/button'

export function ProfileDialog({ guest, save, close, locked, pending, error }: {
  guest?: Guest | null; save: (profile: Profile) => void; close?: () => void; locked?: boolean; pending: boolean; error?: string
}) {
  const [account, setAccount] = useState(false)
  const initial = avatars.find(avatar => avatar.id === guest?.avatar)
  const [name, setName] = useState(guest?.name ?? '')
  const [type, setType] = useState<(typeof avatars)[number]['type']>(initial?.type ?? 'Female')
  const [selected, setSelected] = useState<AvatarId | undefined>(initial?.id)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (name.trim() && selected) save({ name: name.trim(), avatar: selected })
  }
  return <Modal title={account ? 'Player account' : guest ? 'Edit profile' : 'Create your guest profile'} onClose={close}>
    {account ? <AccountPage embedded /> : <form className="stack" onSubmit={submit}>
      <label>Display name<input required maxLength={28} value={name} onChange={event => setName(event.target.value)} disabled={locked} placeholder="Your player name" /></label>
      {locked && <p className="subtle">Leave the room to change the name shown in that lobby.</p>}
      <fieldset><legend>Character type</legend>
        <div className="segmented">
          {(['Female', 'Male'] as const).map(value => <Button type="button" variant={type === value ? 'default' : 'outline'} key={value} aria-pressed={type === value}
            onClick={() => { setType(value); if (type !== value) setSelected(undefined) }}>{value}</Button>)}
        </div>
      </fieldset>
      <fieldset><legend>Choose a character</legend>
        <div className="avatar-grid">{avatars.filter(avatar => avatar.type === type).map(avatar =>
          <button type="button" className="avatar-tile" key={avatar.id} aria-pressed={selected === avatar.id} onClick={() => setSelected(avatar.id)}>
            <Avatar id={avatar.id} size={58} /><span>{avatar.name}</span>{selected === avatar.id && <Check size={15} className="avatar-check" />}
          </button>)}</div>
      </fieldset>
      <ErrorNotice error={error} />
      <Button type="submit" disabled={pending || !selected || !name.trim()}>{pending ? 'Saving…' : 'Save profile'} <ChevronRight size={17} /></Button>
    </form>}
    <Button variant="outline" className="profile-account-toggle" onClick={() => setAccount(!account)}>
      {account ? 'Back to profile' : guest?.signedIn ? 'Manage account' : 'Sign in or create an account'}
    </Button>
  </Modal>
}
