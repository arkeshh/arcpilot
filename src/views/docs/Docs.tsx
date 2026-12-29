import { useMemo, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Search } from 'lucide-react'
import { usePending } from '@/nav'
import { PageHeader } from '@/ui/primitives'
import { DOC_BODIES } from './content'
import { DOC_TOPICS } from './topics'

const textOf = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, ' ').trim()

export default function Docs() {
  const [topic, setTopic] = useState(DOC_TOPICS[0].id)
  const [q, setQ] = useState('')
  usePending('docs', (id) => DOC_BODIES[id] && setTopic(id))

  // The index is built from the rendered guides themselves, so search can only ever find what the documentation actually says.
  const index = useMemo(() => DOC_TOPICS.map((t) => ({ ...t, text: textOf(renderToStaticMarkup(<>{DOC_BODIES[t.id]()}</>)) })), [])
  const needle = q.trim().toLowerCase()
  const results = needle.length < 2 ? [] : index.flatMap((t) => {
    const hay = `${t.title}. ${t.text}`
    const at = hay.toLowerCase().indexOf(needle)
    if (at < 0) return []
    const count = hay.toLowerCase().split(needle).length - 1
    return [{ id: t.id, title: t.title, count, snippet: `${at > 60 ? '…' : ''}${hay.slice(Math.max(0, at - 60), at + needle.length + 90)}…` }]
  })
  const topicMeta = DOC_TOPICS.find((t) => t.id === topic) ?? DOC_TOPICS[0]

  return (
    <div>
      <PageHeader title="Documentation" subtitle="How ArcPilot works, what it can and cannot tell you, and where the standard and its implementations disagree." />
      <div className="grid gap-5 lg:grid-cols-[250px_minmax(0,1fr)]">
        <aside className="grid gap-3 content-start lg:sticky lg:top-20 self-start" aria-label="Guides">
          <div className="relative"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-subtle" /><input className="input !pl-8" type="search" placeholder="Search the guides" aria-label="Search the documentation" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <nav className="grid gap-0.5" aria-label="Topics">
            {DOC_TOPICS.map((t) => (
              <button key={t.id} type="button" className="nav-item" aria-current={!needle && topic === t.id ? 'page' : undefined} onClick={() => { setTopic(t.id); setQ('') }}>{t.title}</button>
            ))}
          </nav>
        </aside>
        <div className="grid gap-5 content-start min-w-0">
          {needle.length >= 2 ? (
            <section className="card p-5 grid gap-3" aria-live="polite">
              <h2 className="display text-lg font-semibold">{results.length} guide{results.length === 1 ? '' : 's'} mention “{q.trim()}”</h2>
              {results.length === 0 && <p className="text-sm text-muted">Nothing in the documentation matches. Try a shorter word, such as “hash” or “expiry”.</p>}
              <ul className="grid gap-2">
                {results.map((r) => (
                  <li key={r.id}>
                    <button type="button" className="card-inner p-3 w-full text-left hover:border-[var(--border-strong)]" onClick={() => { setTopic(r.id); setQ('') }}>
                      <div className="font-medium text-ink flex items-center gap-2">{r.title}<span className="badge">{r.count} match{r.count > 1 ? 'es' : ''}</span></div>
                      <div className="text-xs text-muted mt-1 text-pretty">{r.snippet}</div>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <>
              <div><h2 className="display text-xl font-semibold">{topicMeta.title}</h2><p className="text-sm text-muted mt-0.5">{topicMeta.summary}</p></div>
              {DOC_BODIES[topic]()}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
