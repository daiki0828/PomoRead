import { useEffect, useMemo, useState } from 'react'
import type { Book, ReadingNote, Session } from '../types'
import NoteView from './NoteView'
import { createSearchIndex, searchNotes, parseQuery, groupByDay, allTags } from '../lib/noteSearch'

// すべての本の読書メモを、日付ごとに読み、言葉で探す（Issue #230）

const PAGE_SIZE = 30
const WAIT_MS = 200

type Props = {
  books: Book[]
  notes: ReadingNote[]
  sessions: Session[]
  onOpenBook: (bookId: string) => void
}

type BarFilter = { kind: 'all' } | { kind: 'starred' } | { kind: 'tag'; tag: string }

function dayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  return y === new Date().getFullYear() ? `${m}月${d}日` : `${y}年${m}月${d}日`
}

function timeLabel(iso: string): string {
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return ''
  return `${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}`
}

export default function AllNotes({ books, notes, sessions, onOpenBook }: Props) {
  const [draft, setDraft] = useState('')
  const [composing, setComposing] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<BarFilter>({ kind: 'all' })
  const [more, setMore] = useState({ key: '', count: PAGE_SIZE })
  // 下ごしらえを作る関数は 1 回だけ作り、メモや本が変わったときに呼ぶ（変わらないメモは使い回す）
  const [index] = useState(() => createSearchIndex())
  const items = useMemo(() => index(notes, books), [index, notes, books])

  // 打つ手が止まってから探す。変換中は待つ
  useEffect(() => {
    if (composing) return
    const id = setTimeout(() => setQuery(draft), WAIT_MS)
    return () => clearTimeout(id)
  }, [draft, composing])

  const tags = allTags(items)
  const active: BarFilter = filter.kind === 'tag' && !tags.includes(filter.tag) ? { kind: 'all' } : filter
  const parsed = parseQuery(query)
  const hits = searchNotes(items, parsed, active.kind === 'starred', active.kind === 'tag' ? active.tag : null)

  // 言葉や絞り込みを変えたら 30 件に戻す
  const filterKey = `${query}\u0000${active.kind}\u0000${active.kind === 'tag' ? active.tag : ''}`
  const limit = more.key === filterKey ? more.count : PAGE_SIZE
  const shown = hits.slice(0, limit)

  const endPageOf = useMemo(() => new Map(sessions.map(s => [s.id, s.endPage])), [sessions])
  const pageOf = (n: ReadingNote) => n.page ?? (n.sessionId ? endPageOf.get(n.sessionId) : undefined)

  const searching = parsed.words.length > 0 || parsed.tags.length > 0 || active.kind !== 'all'

  return (
    <div className="all-notes">
      <input
        type="search"
        className="all-notes-search"
        aria-label="メモを探す"
        placeholder="メモを探す（本の名前・#タグでも）"
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={e => { setComposing(false); setDraft((e.target as HTMLInputElement).value) }}
      />
      {items.length > 0 && (
        <div className="notebook-filters" role="group" aria-label="メモの絞り込み">
          <button type="button" aria-pressed={active.kind === 'all'} onClick={() => setFilter({ kind: 'all' })}>すべて</button>
          <button type="button" aria-pressed={active.kind === 'starred'} onClick={() => setFilter({ kind: 'starred' })}>★だけ</button>
          {tags.map(t => (
            <button key={t} type="button" className="notebook-filter-tag" aria-pressed={active.kind === 'tag' && active.tag === t} onClick={() => setFilter({ kind: 'tag', tag: t })}>#{t}</button>
          ))}
        </div>
      )}
      {items.length === 0 ? (
        <p className="all-notes-empty">まだメモがありません</p>
      ) : hits.length === 0 ? (
        <p className="all-notes-empty">見つかりませんでした</p>
      ) : (
        <>
          <p className="all-notes-count" aria-live="polite">全部で {hits.length} 件</p>
          {groupByDay(shown).map(g => (
            <section key={g.day} className="all-notes-day">
              <h3>{dayLabel(g.day)}</h3>
              {g.items.map(({ note, book }) => {
                const page = pageOf(note)
                return (
                  <article key={note.id} className="all-note">
                    <div className="all-note-head">
                      <button type="button" className="all-note-book" onClick={() => onOpenBook(book.id)}>{book.title}</button>
                      <span className="all-note-meta">
                        {timeLabel(note.createdAt)}
                        {page !== undefined && page !== null && ` ・ p.${page}`}
                        {note.starred && <span aria-label="お気に入り"> ★</span>}
                      </span>
                    </div>
                    <NoteView body={note.body} highlight={searching ? parsed.words : undefined} onTagClick={t => setFilter({ kind: 'tag', tag: t })} />
                  </article>
                )
              })}
            </section>
          ))}
          {hits.length > limit && (
            <button type="button" className="all-notes-more" onClick={() => setMore({ key: filterKey, count: limit + PAGE_SIZE })}>もっと見る</button>
          )}
        </>
      )}
    </div>
  )
}
