import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, BookOpen, ClipboardList, Database, FileUp, KeyRound, Layers, LogOut, Pencil, Plus, Search, Trash2, Users } from 'lucide-react'
import { difficulties, type Question } from '@quiz/shared'
import { ApiError, message, request } from '../api'
import { Busy, ErrorNotice, Header, Modal } from '../components/common'
import { Button } from '../components/button'

type Topic = { id: string; categoryId: string; name: string; enabled: boolean }
type Taxonomy = { id: string; name: string; slug: string; enabled: boolean; topics: Topic[] }
type ImportReport = { accepted: { row: number; prompt: string }[]; rejected: { row: number; prompt: string; reason: string }[]; committed: boolean }
type Overview = {
  taxonomy: Taxonomy[]
  questionCount: { published: boolean; _count: { _all: number } }[]
  imports: { id: string; format: string; published: number; rejected: ImportReport['rejected']; createdAt: string }[]
  logs: { id: string; action: string; target: string; createdAt: string }[]
  rooms: { id: string; code: string; phase: string; touchedAt: string }[]
}
type AdminTab = 'bank' | 'taxonomy' | 'import' | 'activity'
const tabs = [
  { id: 'bank', name: 'Question bank', icon: Database },
  { id: 'taxonomy', name: 'Categories', icon: Layers },
  { id: 'import', name: 'Import questions', icon: FileUp },
  { id: 'activity', name: 'Activity', icon: ClipboardList },
] as const
const date = (value: string) => new Date(value).toLocaleString()

function TopicSelect({ taxonomy, value, change, allowAll = false }: { taxonomy: Taxonomy[]; value: string; change: (value: string) => void; allowAll?: boolean }) {
  return <select aria-label="Topic" value={value} onChange={event => change(event.target.value)} required={!allowAll}>
    <option value="">{allowAll ? 'All topics' : 'Select topic'}</option>
    {taxonomy.map(category => <optgroup label={category.name} key={category.id}>
      {category.topics.map(topic => <option value={topic.id} key={topic.id}>{topic.name}</option>)}
    </optgroup>)}
  </select>
}

function QuestionEditor({ existing, taxonomy, close, refresh }: { existing?: Question; taxonomy: Taxonomy[]; close: () => void; refresh: () => void }) {
  const [kind, setKind] = useState<Question['kind']>(existing?.kind ?? 'mcq')
  const [topicId, setTopic] = useState(existing?.topicId ?? '')
  const [options, setOptions] = useState(() => existing?.kind === 'mcq' ? existing.options : ['', '', '', ''])
  const [correct, setCorrect] = useState(existing?.kind === 'boolean' ? Number(existing.options[existing.correct].toLowerCase() === 'false') : existing?.correct ?? 0)
  const values = kind === 'mcq' ? options : ['True', 'False']
  const save = useMutation({
    mutationFn: (body: unknown) => request('/admin/questions' + (existing ? '/' + existing.id : ''), existing ? 'PUT' : 'POST', body),
    onSuccess: () => { refresh(); close() },
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    save.mutate({
      prompt: data.get('prompt'), difficulty: data.get('difficulty'), kind, topicId, options: values,
      correct, explanation: data.get('explanation'), hint: data.get('hint'), published: data.has('published'),
    })
  }
  return <Modal title={existing ? 'Edit question' : 'Add a question'} onClose={close}>
    <form className="stack" onSubmit={submit}>
      <label>Question<textarea name="prompt" required minLength={5} maxLength={500} defaultValue={existing?.prompt} /></label>
      <div className="form-grid">
        <label>Topic<TopicSelect taxonomy={taxonomy} value={topicId} change={setTopic} /></label>
        <label>Difficulty<select name="difficulty" defaultValue={existing?.difficulty ?? 'easy'}>
          {difficulties.map(level => <option key={level} value={level}>{level}</option>)}
        </select></label>
      </div>
      <label>Question type<select value={kind} onChange={event => { setKind(event.target.value as Question['kind']); setCorrect(0) }}>
        <option value="mcq">Multiple choice</option><option value="boolean">True or false</option>
      </select></label>
      <fieldset><legend>Options and correct answer</legend><div className="stack compact">
        {values.map((option, index) => <div className="row" key={index}>
          <input type="radio" name="correct" aria-label={'Correct answer ' + (index + 1)} checked={correct === index} onChange={() => setCorrect(index)} />
          <input aria-label={'Option ' + (index + 1)} value={option} required maxLength={240} readOnly={kind === 'boolean'}
            onChange={event => setOptions(previous => previous.map((value, current) => index === current ? event.target.value : value))} />
        </div>)}
      </div></fieldset>
      <label>Explanation<textarea name="explanation" required minLength={3} maxLength={1000} defaultValue={existing?.explanation} /></label>
      <label>Hint<input name="hint" required minLength={3} maxLength={500} defaultValue={existing?.hint} /></label>
      <label className="check-label"><input type="checkbox" name="published" defaultChecked={existing?.published} /> Publish to the question bank</label>
      <ErrorNotice error={save.error ? message(save.error) : undefined} />
      <Button type="submit" disabled={save.isPending}>Save question</Button>
    </form>
  </Modal>
}

function Bank({ taxonomy, refresh }: { taxonomy: Taxonomy[]; refresh: () => void }) {
  const [query, setQuery] = useState('')
  const [topic, setTopic] = useState('')
  const [status, setStatus] = useState('')
  const [difficulty, setDifficulty] = useState('')
  const [page, setPage] = useState(1)
  const [editor, setEditor] = useState<Question | 'new' | null>(null)
  const [remove, setRemove] = useState<Question | null>(null)
  const params = new URLSearchParams({ page: String(page) })
  if (query) params.set('q', query)
  if (topic) params.set('topicId', topic)
  if (status) params.set('status', status)
  if (difficulty) params.set('difficulty', difficulty)
  const questions = useQuery({
    queryKey: ['admin', 'questions', params.toString()],
    queryFn: () => request<{ items: Question[]; total: number }>('/admin/questions?' + params.toString()),
  })
  const deletion = useMutation({
    mutationFn: (id: string) => request('/admin/questions/' + id, 'DELETE'),
    onSuccess: () => { setRemove(null); if (questions.data?.items.length === 1 && page > 1) setPage(page - 1); refresh() },
  })
  return <section className="panel stack">
    <div className="section-heading"><h2>Question bank</h2><Button onClick={() => setEditor('new')}><Plus size={17} /> Add question</Button></div>
    <div className="admin-filters">
      <label className="search"><Search size={17} /><input aria-label="Search questions" placeholder="Search questions…" maxLength={140} value={query}
        onChange={event => { setQuery(event.target.value); setPage(1) }} /></label>
      <TopicSelect taxonomy={taxonomy} value={topic} change={value => { setTopic(value); setPage(1) }} allowAll />
      <select aria-label="Publication status" value={status} onChange={event => { setStatus(event.target.value); setPage(1) }}>
        <option value="">All statuses</option><option value="published">Published</option><option value="draft">Draft</option>
      </select>
      <select aria-label="Filter by difficulty" value={difficulty} onChange={event => { setDifficulty(event.target.value); setPage(1) }}>
        <option value="">All difficulties</option>{difficulties.map(item => <option key={item}>{item}</option>)}
      </select>
    </div>
    {questions.isPending && <Busy />}
    {questions.isError && <ErrorNotice error={message(questions.error)} />}
    {questions.data && <><div className="table-wrap"><table>
      <thead><tr><th>Question</th><th>Difficulty</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>{questions.data.items.map(question => <tr key={question.id}><td>{question.prompt}</td><td className="capitalize">{question.difficulty}</td>
        <td><span className={'pill ' + (question.published ? 'published' : '')}>{question.published ? 'Published' : 'Draft'}</span></td>
        <td><div className="row"><Button variant="ghost" className="icon-button" aria-label={'Edit ' + question.prompt} onClick={() => setEditor(question)}><Pencil size={16} /></Button>
          <Button variant="ghost" className="icon-button" aria-label={'Delete ' + question.prompt} onClick={() => { deletion.reset(); setRemove(question) }}><Trash2 size={16} /></Button></div></td>
      </tr>)}</tbody>
    </table></div>
      {!questions.data.items.length && <p className="subtle">No matching questions.</p>}
      <div className="section-heading"><span className="subtle">{questions.data.total} questions</span><div className="row">
        <Button variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
        <span className="subtle">Page {page}</span>
        <Button variant="outline" disabled={page * 25 >= questions.data.total} onClick={() => setPage(page + 1)}>Next</Button>
      </div></div>
    </>}
    {editor && <QuestionEditor close={() => setEditor(null)} refresh={refresh} existing={editor === 'new' ? undefined : editor} taxonomy={taxonomy} />}
    {remove && <Modal title="Delete this question?" onClose={() => setRemove(null)}><div className="stack"><p>{remove.prompt}</p>
      <ErrorNotice error={deletion.error ? message(deletion.error) : undefined} />
      <Button variant="danger" disabled={deletion.isPending} onClick={() => deletion.mutate(remove.id)}>Delete question</Button></div></Modal>}
  </section>
}

function TaxonomyEditor({ kind, existing, categoryId, refresh, close }: {
  kind: 'categories' | 'topics'; existing?: Taxonomy | Topic; categoryId?: string; refresh: () => void; close: () => void
}) {
  const noun = kind === 'categories' ? 'category' : 'topic'
  const save = useMutation({
    mutationFn: (body: unknown) => request('/admin/' + kind + (existing ? '/' + existing.id : ''), existing ? 'PUT' : 'POST', body),
    onSuccess: () => { refresh(); close() },
  })
  const remove = useMutation({
    mutationFn: () => request('/admin/' + kind + '/' + existing?.id, 'DELETE'),
    onSuccess: () => { refresh(); close() },
  })
  return <Modal title={(existing ? 'Edit ' : 'New ') + noun} onClose={close}>
    <form className="stack" onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      const name = String(data.get('name'))
      const slug = ('slug' in (existing ?? {}) ? (existing as Taxonomy).slug : undefined)
        ?? name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 79).replace(/-$/, '')
      save.mutate({ name, enabled: data.has('enabled'), ...(kind === 'categories' ? { slug } : { categoryId }) })
    }}>
      <label>Name<input name="name" required minLength={2} maxLength={90} defaultValue={existing?.name} /></label>
      <label className="check-label"><input type="checkbox" name="enabled" defaultChecked={existing?.enabled ?? true} /> Enabled</label>
      <ErrorNotice error={save.error || remove.error ? message(save.error ?? remove.error) : undefined} />
      <div className="row wrap"><Button type="submit" disabled={save.isPending || remove.isPending}>Save {noun}</Button>
        {existing && <Button type="button" variant="danger" disabled={save.isPending || remove.isPending}
          onClick={() => { if (window.confirm('Delete this ' + noun + '?')) remove.mutate() }}>Delete {noun}</Button>}</div>
    </form>
  </Modal>
}

function Categories({ taxonomy, refresh }: { taxonomy: Taxonomy[]; refresh: () => void }) {
  const [editing, setEditing] = useState<{ kind: 'categories' | 'topics'; existing?: Taxonomy | Topic; categoryId?: string } | null>(null)
  return <section className="panel stack"><div className="section-heading"><h2>Categories and topics</h2>
    <Button onClick={() => setEditing({ kind: 'categories' })}><Plus size={17} /> Add category</Button></div>
    {taxonomy.map(category => <details className="taxonomy" key={category.id}>
      <summary>{category.name} <span className="subtle">{category.topics.length} topics{!category.enabled && ' · Disabled'}</span></summary>
      <div className="stack taxonomy-body">
        {category.topics.map(topic => <div className="section-heading" key={topic.id}><span>{topic.name}{!topic.enabled && ' (disabled)'}</span>
          <Button variant="ghost" className="icon-button" aria-label={'Edit ' + topic.name} onClick={() => setEditing({ kind: 'topics', existing: topic, categoryId: category.id })}><Pencil size={16} /></Button></div>)}
        <div className="row wrap"><Button variant="outline" onClick={() => setEditing({ kind: 'topics', categoryId: category.id })}><Plus size={16} /> Add topic</Button>
          <Button variant="ghost" onClick={() => setEditing({ kind: 'categories', existing: category })}>Edit category</Button></div>
      </div>
    </details>)}
    {editing && <TaxonomyEditor {...editing} refresh={refresh} close={() => setEditing(null)} />}
  </section>
}

const examples = {
  json: '[{"prompt":"Which number is prime?","kind":"mcq","difficulty":"easy","options":["11","12","14","15"],"correct":0,"explanation":"Eleven has only two positive divisors.","hint":"Check whether any smaller number divides it."}]',
  csv: 'prompt,kind,difficulty,option1,option2,option3,option4,correct,explanation,hint\nWhich number is prime?,mcq,easy,11,12,14,15,0,Eleven has only two positive divisors.,Check the smaller divisors.',
  txt: 'prompt: Which number is prime?\nkind: mcq\ndifficulty: easy\noptions: 11 | 12 | 14 | 15\ncorrect: 0\nexplanation: Eleven has only two positive divisors.\nhint: Check the smaller divisors.',
}

function Imports({ data, refresh, assistant }: { data: Overview; refresh: () => void; assistant: boolean }) {
  const [format, setFormat] = useState<keyof typeof examples>('json')
  const [topic, setTopic] = useState('')
  const [content, setContent] = useState('')
  const [fileError, setFileError] = useState('')
  const check = useMutation({
    mutationFn: (commit: boolean) => request<ImportReport>('/admin/imports', 'POST', { content, topicId: topic, format, commit }),
    onSuccess: result => { if (result.committed) refresh() },
  })
  const [notes, setNotes] = useState('')
  const generate = useMutation({
    mutationFn: () => request<{ content: string }>('/admin/generate', 'POST', { notes }),
    onSuccess: result => { setFormat('json'); setContent(result.content); check.reset() },
  })
  const report = check.data
  return <div className="stack">
    <section className="panel stack"><h2>Import questions</h2>
      <details key={String(assistant)} open={assistant}><summary><Bot size={18} aria-hidden="true" style={{ display: 'inline' }} /> Generate questions with Gemini</summary><div className="stack">
        <label>Notes to send to Google Gemini<textarea id="gemini-notes" value={notes} maxLength={16000} onChange={event => setNotes(event.target.value)} /></label>
        <Button disabled={generate.isPending || notes.trim().length < 10} onClick={() => generate.mutate()}>{generate.isPending ? 'Generating…' : 'Generate three questions'}</Button>
        <ErrorNotice error={generate.error ? message(generate.error) : undefined} />
        {generate.isSuccess && <p role="status">Review the generated JSON below, select a topic, and validate the import.</p>}
      </div></details>
      <p className="subtle">Upload or paste JSON, CSV, or structured text. The answer index starts at 0. Separate TXT questions with a line containing three hyphens.</p>
      <form className="stack" onSubmit={event => { event.preventDefault(); check.mutate(false) }}>
        <div className="form-grid">
          <label>Format<select value={format} onChange={event => { setFormat(event.target.value as keyof typeof examples); check.reset() }}>
            <option value="json">JSON</option><option value="csv">CSV</option><option value="txt">Structured TXT</option></select></label>
          <label>Destination topic<TopicSelect taxonomy={data.taxonomy} value={topic} change={value => { setTopic(value); check.reset() }} /></label>
        </div>
        <label>Question file<input type="file" accept=".json,.csv,.txt" onChange={async event => {
          const file = event.target.files?.[0]
          if (!file) return
          check.reset()
          setFileError('')
          const ext = file.name.split('.').at(-1)?.toLowerCase()
          if (file.size > 750_000 || (ext !== 'json' && ext !== 'csv' && ext !== 'txt')) {
            setFileError('Choose a JSON, CSV, or TXT file under 750 KB.')
            return
          }
          try { setContent(await file.text()); setFormat(ext) } catch { setFileError('This file could not be read.') }
        }} /></label>
        <label>File contents<textarea rows={8} value={content} maxLength={750_000} placeholder={examples[format]} onChange={event => { setContent(event.target.value); check.reset() }} /></label>
        <div className="row wrap"><Button variant="outline" type="button" onClick={() => { setContent(examples[format]); check.reset() }}>Use example</Button>
          <Button type="submit" disabled={check.isPending || !topic || !content.trim()}>Validate import</Button>
        </div>
      </form>
      <ErrorNotice error={fileError || (check.error ? message(check.error) : undefined)} />
      {report && <div className="stack import-report" role="status">
        <strong>{report.accepted.length} {report.committed ? 'published' : 'valid'} · {report.rejected.length} quarantined</strong>
        {report.accepted.length > 0 && <details><summary>Valid questions</summary><ol>{report.accepted.map(row => <li key={row.row}>Row {row.row} · {row.prompt}</li>)}</ol></details>}
        {report.rejected.length > 0 && <ul>{report.rejected.map(row => <li key={row.row}>Row {row.row} {row.prompt && '· ' + row.prompt} · {row.reason}</li>)}</ul>}
        {!report.committed && <Button disabled={check.isPending} onClick={() => check.mutate(true)}>
          {report.accepted.length ? 'Publish valid questions' : 'Record rejected rows'}
        </Button>}
      </div>}
    </section>
    <section className="panel stack"><h2>Import history</h2>
      {!data.imports.length && <p className="subtle">No imports yet.</p>}
      {data.imports.map(job => <details className="taxonomy" key={job.id}><summary>{job.format.toUpperCase()} · {job.published} published · {job.rejected.length} quarantined · {date(job.createdAt)}</summary>
        <ul className="taxonomy-body">{job.rejected.map(row => <li key={row.row}>Row {row.row} · {row.prompt || 'Untitled'} · {row.reason}</li>)}</ul>
      </details>)}
    </section>
  </div>
}

function Activity({ data }: { data: Overview }) {
  return <div className="stack">
    <section className="panel stack"><h2><Users size={18} /> Active multiplayer rooms</h2>
      {data.rooms.length ? <ul className="activity">{data.rooms.map(room => <li key={room.id}><strong>{room.code}</strong><span>{room.phase}</span><time>{date(room.touchedAt)}</time></li>)}</ul> : <p className="subtle">No active rooms.</p>}
    </section>
    <section className="panel stack"><h2>Recent admin activity</h2>
      {data.logs.length ? <ul className="activity">{data.logs.map(log => <li key={log.id}><strong>{log.action}</strong><span>{log.target}</span><time>{date(log.createdAt)}</time></li>)}</ul> : <p className="subtle">No activity yet.</p>}
    </section>
  </div>
}

export function Admin() {
  const cache = useQueryClient()
  const [assistant, setAssistant] = useState(false)
  const [tab, setTab] = useState<AdminTab>('bank')
  const session = useQuery({ queryKey: ['admin', 'session'], queryFn: () => request<{ username: string }>('/auth/admin/session'), retry: false })
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: ['admin'] })
    void cache.invalidateQueries({ queryKey: ['categories'] })
  }
  const login = useMutation({
    mutationFn: (data: FormData) => request<{ username: string }>('/auth/admin/login', 'POST', { username: data.get('username'), password: data.get('password') }),
    onSuccess: result => cache.setQueryData(['admin', 'session'], result),
  })
  const logout = useMutation({
    mutationFn: () => request('/auth/admin/logout', 'POST'),
    onSuccess: () => { cache.removeQueries({ queryKey: ['admin'] }); void session.refetch() },
  })
  const data = useQuery({
    queryKey: ['admin', 'overview'], queryFn: () => request<Overview>('/admin/overview'), enabled: !!session.data,
    refetchInterval: tab === 'activity' ? 10_000 : false,
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    login.mutate(new FormData(event.currentTarget))
  }
  return <><Header /><main className="page admin-page">
    {session.isPending ? <Busy /> : !session.data ? <section className="panel login-panel stack"><span className="mode-icon"><KeyRound size={25} /></span>
      <h1>Admin sign in</h1><p className="subtle">Sign in to manage categories and the question bank.</p>
      <form className="stack" onSubmit={submit}>
        <label>Username<input name="username" autoComplete="username" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        <ErrorNotice error={login.error ? message(login.error) : session.error instanceof ApiError && session.error.status !== 401 ? message(session.error) : undefined} />
        <Button type="submit" disabled={login.isPending}>Sign in</Button>
      </form></section> : <>
      <div className="page-heading"><div><p className="overline"><BookOpen size={16} /> Administration</p><h1>Content dashboard</h1></div>
        <Button className="admin-ai-launcher" aria-label="Open AI assistant" title="Open AI assistant" onClick={() => { setAssistant(true); setTab('import'); requestAnimationFrame(() => { const notes = document.getElementById('gemini-notes'); notes?.closest('details')?.setAttribute('open', ''); notes?.focus() }) }}><Bot size={24} aria-hidden="true" /></Button>
        <Button variant="outline" disabled={logout.isPending} onClick={() => logout.mutate()}><LogOut size={17} /> Sign out</Button></div>
      <div className="admin-tabs" role="group" aria-label="Admin sections">{tabs.map(item => <Button key={item.id} variant={tab === item.id ? 'default' : 'ghost'}
        aria-pressed={tab === item.id} onClick={() => setTab(item.id)}><item.icon size={17} />{item.name}</Button>)}</div>
      {data.isPending && <Busy />}
      {(data.isError || logout.isError) && <ErrorNotice error={message(data.error ?? logout.error)} />}
      {data.data && <>
        {tab === 'bank' && <Bank taxonomy={data.data.taxonomy} refresh={refresh} />}
        {tab === 'taxonomy' && <Categories taxonomy={data.data.taxonomy} refresh={refresh} />}
        {tab === 'import' && <Imports assistant={assistant} data={data.data} refresh={refresh} />}
        {tab === 'activity' && <Activity data={data.data} />}
      </>}
    </>}
  </main></>
}
