import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity, ArrowDownToLine, ArrowRight, BookOpen, ChevronRight,
  Code2, Database, FileCode, FolderGit2, GitFork, LayoutGrid, ListChecks, LockKeyhole,
  LogOut, Menu, Moon, Network, Plus, Radio, Search, Shield, ShieldCheck, Sparkles, Sun,
  Upload, Wifi, WifiOff, X,
} from 'lucide-react'
import './style.css'

const publicDemo = import.meta.env.MODE === 'pages'
const hostedWorkspace = import.meta.env.VITE_RR_WORKSPACE_URL

const sections = [
  ['overview', 'Overview', LayoutGrid],
  ['source', 'Source explorer', FolderGit2],
  ['architecture', 'Architecture', Network],
  ['search', 'Source search', Search],
  ['continuity', 'Continuity lab', ShieldCheck],
  ['evidence', 'Evidence ledger', ListChecks],
]

async function api(path, options = {}) {
  if (publicDemo) {
    const { unlockedState } = await import('./browser-vault.js')
    if (unlockedState()) {
      const { localWorkspaceApi } = await import('./browser-workspace.js')
      return localWorkspaceApi(path, options)
    }
    const { pagesApi } = await import('./pages-demo.js')
    return pagesApi(path, options)
  }
  const headers = { 'X-RepoResilience': '1', ...options.headers }
  const response = await fetch('/api' + path, { ...options, headers })
  if (response.status === 204) return null
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('The Cloud preview returned a page instead of a workspace response. Open the preview in Chrome while signed in to the ChatGPT account that owns this environment.')
  }
  const data = await response.json()
  if (!response.ok) {
    const detail = Array.isArray(data.detail) ? data.detail.map(item => item.msg).join(' · ') : data.detail
    throw Object.assign(new Error(detail || 'The request failed.'), { status: response.status })
  }
  return data
}

function post(path, data) {
  return api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
}

function Brand() {
  return <div className="brand"><span className="brand-mark"><ShieldCheck size={23} /></span>
    <span>RepoResilience <b>AI</b><small>ENGINEERING CONTINUITY</small></span></div>
}

function Banner({ children }) {
  return children && <p className="error" role="alert">{children}</p>
}

function Dialog({ title, children, onClose }) {
  const ref = useRef(null)
  useEffect(() => { ref.current.showModal() }, [])
  return <dialog ref={ref} onCancel={onClose}>
    <div className="dialog-head"><h2>{title}</h2><button className="icon-button" aria-label="Close" onClick={onClose}><X size={19} /></button></div>
    {children}
  </dialog>
}

function LocalWorkspaceAccess({ onSession, busy, setBusy }) {
  const [exists, setExists] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    import('./browser-vault.js').then(module => module.vaultExists())
      .then(value => { if (active) setExists(value) })
      .catch(() => { if (active) setError('Chrome could not open local storage. Use a regular Chrome window with site storage enabled.') })
    return () => { active = false }
  }, [])

  async function submit(event) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const passphrase = fields.get('passphrase')
    if (!exists && passphrase !== fields.get('confirm')) {
      setError('The two passphrases must match.')
      return
    }
    setError('')
    setBusy(true)
    try {
      const [{ openVault }, { pagesApi }] = await Promise.all([
        import('./browser-vault.js'), import('./pages-demo.js'),
      ])
      const user = await openVault(passphrase, !exists)
      await pagesApi('/auth/logout', { method: 'POST' })
      onSession(user)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return <section className="auth panel">
    <span className="square-icon"><LockKeyhole size={22} /></span>
    <h2>{exists === false ? 'Create a local workspace' : 'Unlock your local workspace'}</h2>
    <p>Import repository ZIPs. Chrome indexes and encrypts the files in this browser profile.</p>
    {exists !== null ? <form onSubmit={submit}>
      <label>Workspace passphrase<input name="passphrase" type="password" autoComplete={exists ? 'current-password' : 'new-password'}
        minLength="12" maxLength="128" required /></label>
      {!exists && <label>Confirm passphrase<input name="confirm" type="password" autoComplete="new-password"
        minLength="12" maxLength="128" required /></label>}
      <Banner>{error}</Banner>
      <button className="button primary full" disabled={busy}>{busy ? 'Opening workspace…' : exists ? 'Unlock workspace' : 'Create workspace'}<ArrowRight size={17} /></button>
    </form> : error ? <Banner>{error}</Banner> : <p role="status">Checking Chrome storage…</p>}
    <small className="storage-note">Keep your passphrase. Clearing this site’s data removes the workspace. It stays in this profile and does not sync.</small>
    {hostedWorkspace && <a className="text-button" href={hostedWorkspace}>Open hosted private workspace <ArrowRight size={17} /></a>}
  </section>
}

function Landing({ onSession, theme, toggleTheme, install }) {
  const [mode, setMode] = useState('login')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event, demo = false) {
    event?.preventDefault()
    setError('')
    setBusy(true)
    try {
      const form = demo ? undefined : Object.fromEntries(new FormData(event.currentTarget))
      onSession(await post('/auth/' + (demo ? 'demo' : mode), form))
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }
  return <div className="landing">
    <header className="landing-header"><Brand /><div className="row">
      {!publicDemo && <button className="button quiet" onClick={install}><ArrowDownToLine size={17} /><span>Install app</span></button>}
      <button className="icon-button" aria-label="Toggle theme" onClick={toggleTheme}>{theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}</button>
    </div></header>
    <main className="landing-main">
      <div className="intro">
        <div className="eyebrow"><span className="signal" /> REPOSITORY INTELLIGENCE</div>
        <h1>Can your team<br />recover <em>without<br className="wide-only" /> the maintainer?</em></h1>
        <p>Map what your team knows, verify who can maintain critical code, and rehearse recovery before a real incident.</p>
        <button className="button primary" onClick={() => submit(null, true)} disabled={busy}><Sparkles size={18} /> Open Continuity Lab <ArrowRight size={18} /></button>
        <small>{publicDemo ? "No account required. This demo uses synthetic data." : "Explore a private demo with synthetic data."}</small>
        {publicDemo && <Banner>{error}</Banner>}
        <div className="intro-flow" aria-label="Workflow"><span><Code2 size={17} /> Understand</span><ChevronRight size={14} /><span><ShieldCheck size={17} /> Verify</span><ChevronRight size={14} /><span><Activity size={17} /> Recover</span></div>
      </div>
      {publicDemo ? <LocalWorkspaceAccess onSession={onSession} busy={busy} setBusy={setBusy}/> : <section className="auth panel">
        <span className="square-icon"><LockKeyhole size={22} /></span>
        <h2>{mode === 'login' ? 'Sign in' : 'Create an account'}</h2>
        <p>Access your private repository workspace.</p>
        <form onSubmit={submit}>
          {mode === 'register' && <label>Name<input name="name" autoComplete="name" required maxLength="60" /></label>}
          <label>Email<input name="email" type="email" placeholder="you@example.com" autoComplete="email" maxLength="254" required /></label>
          <label>Password<input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength="10" maxLength="128" required /></label>
          <Banner>{error}</Banner>
          <button className="button primary full" disabled={busy}>{busy ? 'Opening workspace…' : mode === 'login' ? 'Sign in' : 'Create account'}<ArrowRight size={17} /></button>
        </form>
        <button className="text-button" disabled={busy} onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError('') }}>
          {mode === 'login' ? 'Create an account' : 'Back to sign in'}
        </button>
      </section>}
    </main>
    <footer>Build. Understand. Verify. Recover. Continue. <span>CHETKURI INDU</span></footer>
  </div>
}

function Metric({ icon: Icon, name, value, detail, tone }) {
  return <div className="metric panel"><div className="row"><span className={'square-icon ' + tone}><Icon size={18} /></span>{name}</div>
    <strong>{value}</strong><small>{detail}</small></div>
}

function Overview({ repo, go, onUpdate }) {
  const verified = repo.credentials.filter(item => item.status === 'Verified')
  const codeFiles = repo.files.filter(file => !['Markdown', 'Configuration'].includes(file.language))
  const testCount = codeFiles.filter(file => /(^|\/)(tests?\/|test_)|[._](test|spec)\./.test(file.path)).length
  const modules = new Set(verified.map(item => item.module))
  return <>
    <section className="hero panel">
      <div className="eyebrow"><span className="signal" /> {repo.demo ? 'SYNTHETIC DEMO REPOSITORY' : 'PRIVATE REPOSITORY'} </div>
      <h1>{repo.name}</h1>
      <p>{repo.demo ? 'Explore checkout source, rehearse a maintainer blackout, and verify a replacement maintainer.' : 'Inspect the indexed snapshot, trace dependencies, and search for evidence in your source.'}</p>
      <div className="row wrap">
        <button className="button primary" onClick={() => go(repo.demo ? 'continuity' : 'source')}>{repo.demo ? <Radio size={17} /> : <FolderGit2 size={17} />}{repo.demo ? 'Run a continuity exercise' : 'Browse source'} <ArrowRight size={17} /></button>
        <button className="button" onClick={() => go('architecture')}><Network size={17} /> View architecture</button>
      </div>
      <div className="hero-rings" aria-hidden="true"><i/><i/><i/><ShieldCheck size={104} strokeWidth={1.1} /></div>
    </section>
    <div className="section-heading"><div><h2>Repository snapshot</h2><p>{repo.git_sha ? 'Git commit' : 'Snapshot fingerprint'} <code>{(repo.git_sha || repo.snapshot).slice(0, 12)}</code></p></div>
      {!repo.demo && <button className="button" onClick={onUpdate}><Upload size={16} /> Update snapshot</button>}</div>
    <div className="metrics">
      <Metric icon={FileCode} name="Indexed files" value={repo.files.length} detail={Object.keys(repo.languages).length + ' file categories'} tone="violet" />
      <Metric icon={GitFork} name="Declared imports" value={repo.files.reduce((count, file) => count + file.imports.length, 0)} detail="Python, JavaScript and TypeScript" tone="cyan" />
      <Metric icon={ListChecks} name="Test files" value={testCount} detail="Identified by path" tone="amber" />
      <Metric icon={ShieldCheck} name="Verified modules" value={modules.size || '—'} detail={modules.size ? verified.length + ' maintainer records' : 'No verified evidence yet'} tone="green" />
    </div>
    <div className="overview-grid">
      <section className="panel block"><div className="section-heading"><div><h2>Technology inventory</h2><p>Indexed files by type</p></div><Code2 size={21} /></div>
        {Object.entries(repo.languages).map(([language, count]) => <div className="bar-row" key={language}><div className="row between"><span>{language}</span><code>{count}</code></div><progress value={count} max={repo.files.length} /></div>)}
      </section>
      <section className="panel block"><div className="section-heading"><div><h2>Continuity coverage</h2><p>Evidence tied to this snapshot</p></div><Shield size={21} /></div>
        {verified.length ? verified.map(person => <div className="table-line" key={person.module + person.maintainer}>
          <span><strong>{person.module}</strong><small>{person.maintainer} · {person.kind}</small></span><span className="status good">Verified</span></div>)
          : <p className="muted">No maintainer verification has been recorded for this snapshot.</p>}
        <button className="text-button" onClick={() => go('continuity')}>Review continuity <ArrowRight size={16} /></button>
      </section>
    </div>
  </>
}

function Source({ repo, selection, select }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const active = selection?.path || repo.files[0]?.path
  useEffect(() => {
    if (!active) return
    let current = true
    setData(null)
    setError('')
    api('/repositories/' + repo.id + '/source?path=' + encodeURIComponent(active))
      .then(result => { if (current) setData(result) })
      .catch(failure => { if (current) setError(failure.message) })
    return () => { current = false }
  }, [repo.id, active])
  useEffect(() => {
    if (data && selection?.line) {
      document.getElementById('line-' + selection.line)?.scrollIntoView({ block: 'center' })
    }
  }, [data, selection])
  return <div className="source-layout">
    <section className="panel file-list" aria-label="Repository files">
      <h2>Files <small>{repo.files.length}</small></h2>
      {repo.files.map(file => <button key={file.path} className={active === file.path ? 'selected' : ''} onClick={() => select({ path: file.path })}><FileCode size={16} /><span>{file.path}</span></button>)}
    </section>
    <section className="panel code-view"><h2><Code2 size={17} /> {active}</h2><Banner>{error}</Banner>
      {data ? <div className="code-lines">{data.source.split('\n').map((line, index) =>
        <div id={'line-' + (index + 1)} key={index} className={selection?.line === index + 1 ? 'highlight' : ''}>
          <span>{index + 1}</span><code>{line || ' '}</code></div>)}</div> : !error && <p className="muted block">Loading source…</p>}
    </section>
  </div>
}

function Architecture({ repo, open }) {
  const importing = repo.files.filter(file => file.imports.length)
  return <section className="panel block">
    <div className="section-heading"><div><h2>Import map</h2><p>Declared imports from the indexed source. Dependencies are displayed as written.</p></div><Network size={23} /></div>
    {importing.length ? importing.map(file => <div className="graph-row" key={file.path}>
      <button className="node" onClick={() => open(file.path)}><FileCode size={17} />{file.path}</button><ArrowRight size={18} className="graph-arrow" />
      <div className="row wrap">{file.imports.map(item => <span className="node dependency" key={item}>{item}</span>)}</div>
    </div>) : <p className="muted">No supported import statements were found.</p>}
  </section>
}

function SearchPanel({ repo, open }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try { setResults(await api('/repositories/' + repo.id + '/search?q=' + encodeURIComponent(q))) }
    catch (failure) { setError(failure.message) }
    finally { setBusy(false) }
  }
  return <section className="panel block">
    <div className="section-heading"><div><h2>Search repository source</h2><p>Keyword retrieval with file and line citations.</p></div><Search size={22} /></div>
    <form className="inline-form" onSubmit={submit}><label className="sr-only" htmlFor="source-query">Search terms</label>
      <input id="source-query" value={q} onChange={event => setQ(event.target.value)} minLength="2" maxLength="250" placeholder={repo.demo ? 'Try “checkout rounding”' : 'Search for a symbol or concept'} required />
      <button className="button primary" disabled={busy}><Search size={17} />{busy ? 'Searching…' : 'Search'}</button>
    </form>
    <Banner>{error}</Banner>
    {results && <div className="results"><h3>{results.citations.length} cited excerpts</h3>
      {results.citations.map(item => <button className="citation" onClick={() => open(item.path, item.line)} key={item.path + ':' + item.line}>
        <strong>{item.path}:{item.line}</strong><code>{item.text}</code><ArrowRight size={17} /></button>)}
      {!results.citations.length && <p className="muted">Try a file name, function name, or term used in the code.</p>}
    </div>}
  </section>
}

function Continuity({ repo, refresh }) {
  const names = [...new Set(repo.credentials.filter(item => item.status === 'Verified').map(item => item.maintainer))]
  const [simulation, setSimulation] = useState(null)
  const [assessment, setAssessment] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event, type) {
    event.preventDefault()
    setError('')
    setBusy(true)
    const body = Object.fromEntries(new FormData(event.currentTarget))
    try {
      const path = '/repositories/' + repo.id + '/'
      if (type === 'blackout') {
        const result = await post(path + 'blackout?maintainer=' + encodeURIComponent(body.maintainer))
        setSimulation(previous => ({ current: result, previous: previous?.current?.maintainer === result.maintainer ? previous.current : null }))
      } else {
        setAssessment(await post(path + 'recovery', body))
        await refresh(repo.id)
      }
    } catch (failure) { setError(failure.message) }
    finally { setBusy(false) }
  }
  async function revise() {
    setError('')
    setBusy(true)
    try {
      await post('/repositories/' + repo.id + '/demo-revision')
      setAssessment(null)
      setSimulation(null)
      await refresh(repo.id)
    } catch (failure) { setError(failure.message) }
    finally { setBusy(false) }
  }
  return <>
    <Banner>{error}</Banner>
    <div className="overview-grid">
      <section className="panel block"><div className="section-heading"><div><h2>Maintainer blackout</h2><p>Model the loss of an available maintainer.</p></div><Radio size={23} /></div>
        {names.length ? <form onSubmit={event => submit(event, 'blackout')}><label>Unavailable maintainer<select name="maintainer">{names.map(name => <option key={name}>{name}</option>)}</select></label>
          <button className="button primary" disabled={busy}><Activity size={17} /> Run simulation</button></form>
          : <p className="muted">No verified maintainer evidence is available for simulation.</p>}
        {simulation && <div className="outcome" role="status"><strong>{simulation.current.gaps.length} uncovered of {simulation.current.modules_evaluated} evaluated</strong>
          {simulation.previous && <p>Previous run: {simulation.previous.gaps.length} uncovered</p>}
          <p>{simulation.current.gaps.length ? simulation.current.gaps.join(', ') : 'All evaluated modules retain a verified maintainer.'}</p></div>}
      </section>
      <section className="panel block"><div className="section-heading"><div><h2>Recovery exercise</h2><p>{repo.demo_revised ? "Reverify checkout after a tax exemption change" : "Synthetic checkout rounding regression"}</p></div><Activity size={23} /></div>
        {repo.demo ? <form onSubmit={event => submit(event, 'recovery')}>
          <label>Replacement maintainer<input name="maintainer" minLength="2" maxLength="60" placeholder="e.g. Alex Rivera" required /></label>
          <label>Source path for invoice calculation<input name="path" placeholder="Locate the file in Source explorer" required maxLength="512" /></label>
          <label>Rounding treatment<select name="repair"><option value="truncate">Truncate to cents</option><option value="half-up">Round half up to cents</option></select></label>
          <button className="button primary" disabled={busy}><ListChecks size={17} /> Verify recovery</button>
        </form> : <p className="muted">Controlled recovery exercises currently run in Continuity Lab.</p>}
        {assessment && <div className="outcome" role="status"><strong>{assessment.passed ? 'Synthetic credential recorded' : 'Recovery assessment did not pass'}</strong>
          {publicDemo && <p>Results are selected from the bundled, precomputed synthetic checks.</p>}
          <p>Source location {assessment.source_identified ? 'verified' : 'did not match the exercise'}.</p>
          {assessment.recovery.map((test, index) => <p key={test.name}>{test.name} · {assessment.baseline[index].actual} → {test.actual}, expected {test.expected} <span className={'status ' + (test.passed ? 'good' : 'warn')}>{test.passed ? 'Passed' : 'Failed'}</span></p>)}
        </div>}
      </section>
    </div>
    <section className="panel block"><div className="section-heading"><div><h2>Maintainer evidence</h2><p>Each record references a module fingerprint.</p></div><ShieldCheck size={23} /></div>
      {repo.demo && <div className="revision-action">
        {repo.demo_revised ? <p className="muted">A new billing rule exempts invoices under five dollars from tax. Older billing credentials require reverification.</p>
          : <button className="button" onClick={revise} disabled={busy}><GitFork size={16} /> Apply demo billing rule change</button>}
      </div>}
      {!repo.credentials.length && <p className="muted">No credentials have been issued.</p>}
      {repo.credentials.map(item => <div className="table-line" key={item.module + item.maintainer}>
        <span><strong>{item.maintainer}</strong><small>{item.module} · {item.kind}</small></span>
        <span className={'status ' + (item.status === 'Verified' ? 'good' : 'warn')}>{item.status}</span>
      </div>)}
    </section>
  </>
}

function Evidence({ repo, local }) {
  const [ledger, setLedger] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    api('/evidence').then(setLedger).catch(failure => setError(failure.message))
  }, [])
  return <section className="panel block">
    <div className="section-heading"><div><h2>Continuity evidence ledger</h2><p>{local ? "Import activity stored in your encrypted Chrome workspace" : publicDemo ? "Hash-chained activity in this browser session" : "Hash-chained activity for this private workspace"}</p></div>
      {ledger && <span className={'status ' + (ledger.verified ? 'good' : 'warn')}>{ledger.verified ? 'Chain verified' : 'Integrity check failed'}</span>}</div>
    <Banner>{error}</Banner>
    {!ledger && !error && <p className="muted">Loading evidence…</p>}
    {ledger && [...ledger.events].reverse().map(event => <details key={event.id} className="table-line">
      <summary><strong>{event.action}</strong><small>{new Date(event.time).toLocaleString()} · {event.digest.slice(0, 12)}</small></summary>
      <pre>{JSON.stringify(JSON.parse(event.payload), null, 2)}</pre>
    </details>)}
    {ledger?.events.length === 0 && <p className="muted">Run a workflow to record its evidence.</p>}
    {repo && !publicDemo && <a className="button" href={'/api/repositories/' + repo.id + '/capsule'} download><ArrowDownToLine size={17} /> Download emergency inventory</a>}
  </section>
}

function ImportDialog({ repo, local, onClose, onImported }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setError('')
    setBusy(true)
    try {
      const path = '/repositories' + (repo ? '/' + repo.id : '?name=' + encodeURIComponent(fields.get('name')))
      const result = await api(path, { method: repo ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/zip' }, body: fields.get('archive') })
      await onImported(result.id)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }
  return <Dialog title={repo ? 'Update ' + repo.name : 'Import repository'} onClose={onClose}>
    <p className="muted">Upload a ZIP of source files, up to 8 MiB. For a local Git repository, export its tracked snapshot with <code>git archive --format=zip -o repository.zip HEAD</code>.</p>
    {local && <p className="muted">Chrome reads this ZIP on your device. Your source is never sent to an upload server.</p>}
    <form onSubmit={submit}>
      {!repo && <label>Repository name<input name="name" required maxLength="80" placeholder="e.g. payments-service" /></label>}
      <label>ZIP archive<input name="archive" type="file" accept=".zip,application/zip" required /></label>
      <Banner>{error}</Banner>
      <button className="button primary" disabled={busy}><Upload size={17} />{busy ? 'Indexing source…' : 'Index snapshot'}</button>
    </form>
  </Dialog>
}

function Workspace({ user, onSignOut, theme, toggleTheme, online, install }) {
  const [repositories, setRepositories] = useState(null)
  const [repoId, setRepoId] = useState(null)
  const [repo, setRepo] = useState(null)
  const [section, setSection] = useState('overview')
  const [selection, setSelection] = useState(null)
  const [importMode, setImportMode] = useState('')
  const [error, setError] = useState('')
  const [menu, setMenu] = useState(false)
  const [help, setHelp] = useState(false)

  async function refreshList(preferred) {
    const list = await api('/repositories')
    setRepositories(list)
    setRepoId(preferred ?? list[0]?.id ?? null)
  }

  async function refreshRepo(id) {
    setRepo(await api('/repositories/' + id))
  }

  useEffect(() => {
    refreshList().catch(failure => setError(failure.message))
  }, [])
  useEffect(() => {
    if (repoId === null) return
    let active = true
    setRepo(null)
    setError('')
    api('/repositories/' + repoId).then(data => { if (active) setRepo(data) })
      .catch(failure => { if (active) setError(failure.message) })
    return () => { active = false }
  }, [repoId])
  useEffect(() => {
    const shortcut = event => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'k' && repo) {
        event.preventDefault()
        setSection('search')
        requestAnimationFrame(() => document.getElementById('source-query')?.focus())
      }
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [repo])

  function go(key) {
    setSection(key)
    setMenu(false)
  }

  function open(path, line) {
    setSelection({ path, line })
    go('source')
  }

  async function onImported(id) {
    await refreshList(id)
    if (id === repoId) await refreshRepo(id)
    setSelection(null)
    go('overview')
    setImportMode('')
  }

  return <div className="app-shell">
    <a className="skip" href="#main">Skip to content</a>
    <aside className={menu ? 'sidebar open' : 'sidebar'}>
      <Brand />
      <div className="workspace-identity"><div className="workspace-avatar"><Database size={17} /></div><div><strong>{user.name}</strong><small>{user.local ? "Stored in this Chrome profile" : publicDemo ? "Synthetic workspace" : "Private workspace"}</small></div></div>
      <nav aria-label="Workspace navigation"><span className="nav-label">WORKSPACE</span>
        {sections.map(([key, label, Icon]) => <button key={key} className={section === key ? 'active' : ''} aria-current={section === key ? 'page' : undefined}
          disabled={!repo && !['overview', 'evidence'].includes(key)} onClick={() => go(key)}>
          <Icon size={18} />{label}{section === key && <ChevronRight size={14} className="nav-arrow" />}</button>)}</nav>
      <div className="sidebar-bottom"><button onClick={() => { setMenu(false); setHelp(true) }}><BookOpen size={18} /> Workspace guide</button>
        {!publicDemo && <button onClick={install}><ArrowDownToLine size={18} /> Install app</button>}
        <button onClick={() => post('/auth/logout').then(onSignOut).catch(failure => setError(failure.message))}><LogOut size={18} /> {user.local ? "Lock workspace" : publicDemo ? "Exit demo" : "Sign out"}</button></div>
    </aside>
    <div className="workspace-content">
      <header className="topbar">
        <div className="row"><button className="icon-button mobile-menu" aria-label={menu ? 'Close navigation' : 'Open navigation'} aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X size={20} /> : <Menu size={20} />}</button>
          <FolderGit2 size={18} className="branch-icon"/>
          {repositories?.length ? <label className="repository-switch"><span className="sr-only">Current repository</span>
            <select value={repoId ?? ''} onChange={event => { setRepoId(Number(event.target.value)); setSelection(null); go('overview') }}>
              {repositories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select></label> : <span>Workspace</span>}</div>
        <div className="row top-actions"><span className="connection" title={online ? 'Network available' : 'Browser offline'}>{online ? <Wifi size={15} /> : <WifiOff size={15} />}<span>{online ? 'Network available' : 'Offline'}</span></span>
          <button className="icon-button" aria-label="Toggle theme" onClick={toggleTheme}>{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
          {(!publicDemo || user.local) && <button className="button primary compact" onClick={() => setImportMode('new')}><Plus size={18} /><span>Import</span></button>}</div>
      </header>
      <main className="workspace-main" id="main" tabIndex="-1">
        <Banner>{error}</Banner>
        {section !== 'overview' && <div className="page-title"><div className="eyebrow">{repo?.name || 'PRIVATE WORKSPACE'}</div><h1>{sections.find(item => item[0] === section)?.[1]}</h1></div>}
        {!repositories && !error && <p className="muted">Loading workspace…</p>}
        {repositories?.length === 0 && section === 'overview' && <section className="hero panel">
          <div className="eyebrow"><span className="signal" /> PRIVATE WORKSPACE</div><h1>Import your first repository</h1><p>Index a source ZIP to browse files, find citations, and inspect declared dependencies.</p>
          <button className="button primary" onClick={() => setImportMode('new')}><Plus size={18} /> Import repository</button>
        </section>}
        {repoId && !repo && !error && <p className="muted">Loading repository snapshot…</p>}
        {repo && section === 'overview' && <Overview repo={repo} go={go} onUpdate={() => setImportMode('update')} />}
        {repo && section === 'source' && <Source repo={repo} selection={selection} select={setSelection} />}
        {repo && section === 'architecture' && <Architecture repo={repo} open={open} />}
        {repo && section === 'search' && <SearchPanel repo={repo} open={open} />}
        {repo && section === 'continuity' && <Continuity repo={repo} refresh={refreshRepo} />}
        {section === 'evidence' && <Evidence repo={repo} local={user.local}/>}
      </main>
      <footer className="workspace-footer"><span>RepoResilience AI</span><span>Built by CHETKURI INDU</span></footer>
    </div>
    {importMode && <ImportDialog repo={importMode === 'update' ? repo : null} local={user.local} onClose={() => setImportMode('')} onImported={onImported} />}
    {help && <Dialog title="Workspace guide" onClose={() => setHelp(false)}>
      <ol className="guide"><li>Import a source ZIP or open the synthetic Continuity Lab from the sign-in screen.</li><li>Use Source explorer and Architecture to locate code and inspect imports.</li><li>In Continuity Lab, run a blackout for Maya Chen, verify a replacement's checkout recovery, and then repeat the blackout.</li><li>Review outcomes in Evidence ledger and download the recovery inventory.</li></ol>
      {!publicDemo && <p><a className="text-button" href="/api/docs" target="_blank" rel="noreferrer">Open API documentation <ArrowRight size={16} /></a></p>}
    </Dialog>}
  </div>
}

function App() {
  const [user, setUser] = useState(undefined)
  const [theme, setTheme] = useState(() => localStorage.getItem('rr-theme') || 'dark')
  const [online, setOnline] = useState(navigator.onLine)
  const [prompt, setPrompt] = useState(null)
  const [installHelp, setInstallHelp] = useState(false)
  const [loadError, setLoadError] = useState('')
  function loadSession() {
    setLoadError('')
    api('/auth/me').then(setUser).catch(failure => {
      if (failure.status !== 401) {
        setLoadError(failure instanceof TypeError
          ? 'The workspace server is unreachable. Start the local server or reconnect to the hosted app.'
          : failure.message)
      }
      setUser(null)
    })
  }
  useEffect(loadSession, [])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('rr-theme', theme)
  }, [theme])
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    const offered = event => { event.preventDefault(); setPrompt(event) }
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    window.addEventListener('beforeinstallprompt', offered)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
      window.removeEventListener('beforeinstallprompt', offered)
    }
  }, [])
  async function install() {
    if (prompt) {
      try { await prompt.prompt() }
      catch { setInstallHelp(true) }
      finally { setPrompt(null) }
    } else {
      setInstallHelp(true)
    }
  }
  const preferences = { theme, toggleTheme: () => setTheme(theme === 'dark' ? 'light' : 'dark'), install }
  return <>
    {user === undefined ? <div className="loading"><Brand /><p>Opening workspace…</p></div>
      : user ? <Workspace user={user} onSignOut={() => setUser(null)} online={online} {...preferences} />
        : loadError ? <div className="loading"><Brand /><p role="alert">{loadError}</p><button className="button" onClick={loadSession}>Retry connection</button></div>
          : <Landing onSession={setUser} {...preferences} />}
    {installHelp && <Dialog title="Install RepoResilience AI" onClose={() => setInstallHelp(false)}>
      <div className="install-option"><strong>Android</strong><p>Open this app in Chrome. In the browser menu, choose Install app or Add to home screen.</p></div>
      <div className="install-option"><strong>Laptop</strong><p>Open this app in Chrome or Edge and use the install icon in the address bar, or the install option in the browser menu.</p></div>
      <p className="muted">Installed clients need to reach their workspace server. A laptop can run the server locally without internet.</p>
    </Dialog>}
  </>
}

createRoot(document.getElementById('root')).render(<App />)
if (!publicDemo && import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}
