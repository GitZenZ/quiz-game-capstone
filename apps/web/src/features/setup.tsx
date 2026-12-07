import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Info } from 'lucide-react'
import { counts, difficulties, presets, progression, settingsInput, type GameMode, type Settings } from '@quiz/shared'
import { api, message } from '../api'
import { Busy, ErrorNotice } from '../components/common'
import { Button } from '../components/button'

const pretty = (input: string) => input[0].toUpperCase() + input.slice(1).replace('-', ' ')

export function SetupForm({ mode, initial, minimumCapacity = 2, pending, submit, buttonLabel }: {
  mode: GameMode; initial?: Settings; minimumCapacity?: number; pending: boolean; submit: (settings: Settings) => void; buttonLabel: string
}) {
  const categories = useQuery({ queryKey: ['categories'], queryFn: api.categories })
  const [categoryId, setCategory] = useState(initial?.categoryId ?? '')
  const [countOption, setCountOption] = useState(initial && !counts.includes(initial.count) ? 'custom' : String(initial?.count ?? 10))
  const [custom, setCustom] = useState(initial?.count ?? 10)
  const [start, setStart] = useState<Settings['start']>(initial?.start ?? 'easy')
  const [preset, setPreset] = useState<Settings['preset']>(initial?.preset ?? 'balanced')
  const [capacity, setCapacity] = useState(initial?.capacity ?? 8)
  if (categories.isPending) return <Busy>Loading categories…</Busy>
  if (categories.isError) return <ErrorNotice error={message(categories.error)} />
  const playable = categories.data.filter(category => Object.values(category.counts).some(Boolean))
  const category = playable.find(item => item.id === categoryId) ?? playable.find(item => item.slug === 'general-knowledge') ?? playable[0]
  const count = countOption === 'custom' ? custom : Number(countOption)
  const settings = { categoryId: category?.id, count, start, preset, capacity }
  const parsed = settingsInput.safeParse(settings)
  const total = category ? Object.values(category.counts).reduce((sum, value) => sum + value, 0) : 0
  const steps = parsed.success ? progression(parsed.data) : []
  const shortages = category && difficulties.some(difficulty => steps.filter(item => item === difficulty).length > category.counts[difficulty])
  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (parsed.success && capacity >= minimumCapacity) submit(parsed.data)
  }
  return <form className="stack" onSubmit={handleSubmit}>
    <label>Category <select value={category?.id ?? ''} onChange={event => setCategory(event.target.value)} required>
      {!category && <option value="">No published questions</option>}
      {playable.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <div className="form-grid">
      <label>Questions <select value={countOption} onChange={event => setCountOption(event.target.value)}>
        {counts.map(value => <option key={value} value={value}>{value} questions</option>)}
        <option value="custom">Custom</option>
      </select></label>
      <label>Starting difficulty <select value={start} onChange={event => setStart(event.target.value as Settings['start'])}>
        {difficulties.map(value => <option key={value} value={value}>{pretty(value)}</option>)}
      </select></label>
      {countOption === 'custom' && <label>Custom question count<input type="number" min={1} max={100} required value={custom || ''} onChange={event => setCustom(Number(event.target.value))} /></label>}
      <label>Difficulty progression <select value={preset} onChange={event => setPreset(event.target.value as Settings['preset'])}>
        {presets.map(value => <option key={value} value={value}>{pretty(value)}</option>)}
      </select></label>
      {mode === 'multiplayer' && <label>Room capacity<input type="number" min={minimumCapacity} max={50} required value={capacity || ''} onChange={event => setCapacity(Number(event.target.value))} /></label>}
    </div>
    {category && (count > total || shortages) && <div className="info-note"><Info size={17} /><span>{count > total
      ? `This category has ${total} unique questions. Questions will repeat after the unique pool is used.`
      : 'This category has limited questions at some difficulties. Available questions may fill those rounds.'}</span></div>}
    <Button type="submit" disabled={pending || !parsed.success || capacity < minimumCapacity}>{pending ? 'Please wait…' : buttonLabel}<ArrowRight size={17} /></Button>
  </form>
}
