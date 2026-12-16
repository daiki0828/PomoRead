import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { IconShare } from '@tabler/icons-react'
import type { Book, ReadingNote, Session } from '../types'
import NoteView, { type BookLinks } from './NoteView'
import ExportSheet from './ExportSheet'
import NoteShareSheet from './NoteShareSheet'
import { createSearchIndex, searchNotes, parseQuery, groupByDay, allTags } from '../lib/noteSearch'
import { normalize } from '../../supabase/functions/_shared/ndlBook'

// すべての本の読書メモを、日付ごとに読み、言葉で探す（Issue #230）

const PAGE_SIZE = 30
const WAIT_MS = 200

export type BarFilter = { kind: 'all' } | { kind: 'starred' } | { kind: 'tag'; tag: string }

/** 本の詳しい画面から戻ったときに元に戻すための、探した言葉・絞り込み・出した数・スクロールの位置 */
export type AllNotesMemory = { draft: string; filter: BarFilter; more: { key: string; count: number }; scrollTop?: number }

/** 画面全体をスクロールする場所（index.css の #root） */
const scroller = (): HTMLElement | null => document.getElementById('root')

type Props = {
  books: Book[]
  notes: ReadingNote[]
  sessions: Session[]
  /** 本の名前を押したとき。戻ってきたときに元に戻すための状態もいっしょに渡す */
  onOpenBook: (bookId: string, memory: AllNotesMemory) => void
  initial?: AllNotesMemory
}

type CardProps = {
  note: ReadingNote
  book: Book
  page: number | undefined
  highlight: string[] | undefined
  onOpenBook: (bookId: string) => void
  onTagClick: (tag: string) => void
  onShare: (note: ReadingNote, book: Book) => void
  /** メモの [[本の名前]] を押せるようにする（Issue #232） */
  bookLinks: BookLinks
}

// 1 件のメモ。打っている間に作り直さないよう、中身が変わらないときは描き直さない
const NoteCard = memo(function NoteCard({ note, book, page, highlight, onOpenBook, onTagClick, onShare, bookLinks }: CardProps) {
  return (
    <article className="all-note">
      <div className="all-note-head">
        <button type="button" className="all-note-book" onClick={() => onOpenBook(book.id)}>{book.title}</button>
        <span className="all-note-meta">
          {timeLabel(note.createdAt)}
          {page !== undefined && page !== null && ` ・ p.${page}`}
          {note.starred && <span aria-label="お気に入り"> ★</span>}
        </span>
        <button type="button" className="btn-ghost all-note-share" aria-label={`『${book.title}』のメモを共有`} onClick={() => onShare(note, book)}><IconShare size={16} /></button>
      </div>
      <NoteView body={note.body} highlight={highlight} onTagClick={onTagClick} bookLinks={bookLinks} />
    </article>
  )
})

function dayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  return y === new Date().getFullYear() ? `${m}月${d}日` : `${y}年${m}月${d}日`
}

function timeLabel(iso: string): string {
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return ''
  return `${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}`
}

export default function AllNotes({ books, notes, sessions, onOpenBook, initial }: Props) {
  const [draft, setDraft] = useState(initial?.draft ?? '')
  const [composing, setComposing] = useState(false)
  const [query, setQuery] = useState(initial?.draft ?? '')
  const [filter, setFilter] = useState<BarFilter>(initial?.filter ?? { kind: 'all' })
  const [exporting, setExporting] = useState(false)
  // 共有するメモと、そのカードの本（探し直さない。#280）
  const [sharing, setSharing] = useState<{ note: ReadingNote; book: Book } | null>(null)
  const handleShare = useCallback((note: ReadingNote, book: Book) => setSharing({ note, book }), [])
  const [more, setMore] = useState(initial?.more ?? { key: '', count: PAGE_SIZE })
  // 下ごしらえを作る関数は 1 回だけ作り、メモや本が変わったときに呼ぶ（変わらないメモは使い回す）
  const [index] = useState(() => createSearchIndex())
  const items = useMemo(() => index(notes, books), [index, notes, books])

  // 打つ手が止まってから探す。変換中は待つ
  useEffect(() => {
    if (composing) return
    const id = setTimeout(() => setQuery(draft), WAIT_MS)
    return () => clearTimeout(id)
  }, [draft, composing])

  // 詳しい画面から戻ったときのために、いまの状態を覚えておく（打つたびに描き直さないよう ref に置く）
  const memoryRef = useRef<AllNotesMemory>({ draft, filter, more })
  useEffect(() => { memoryRef.current = { draft, filter, more } }, [draft, filter, more])
  const openBook = useCallback((bookId: string) => onOpenBook(bookId, { ...memoryRef.current, scrollTop: scroller()?.scrollTop ?? 0 }), [onOpenBook])
  // 戻ってきたときは、スクロールの位置も戻す（#272）
  const initialScroll = useRef(initial?.scrollTop)
  useLayoutEffect(() => {
    const top = initialScroll.current
    const el = scroller()
    if (top !== undefined && el) el.scrollTop = top
  }, [])
  const bookLinks = useMemo<BookLinks>(() => ({ books, onOpen: openBook }), [books, openBook])

  // 打っている間（draft だけが変わる間）は、探し直しも描き直しもしない
  const tags = useMemo(() => allTags(items), [items])
  // 帯のタグは、そろえた形で比べる（メモの中の #ａｉ を押しても、帯の #AI が選ばれるように。#272）
  const tagOf = (t: string) => tags.find(x => normalize(x) === normalize(t)) ?? null
  const filterTag = filter.kind === 'tag' ? tagOf(filter.tag) : null
  // 絞っていたタグがなくなったら、絞り込みも外す（同じタグがまた出たときに、ひとりでに効かないように。#272）
  if (filter.kind === 'tag' && filterTag === null && items.length > 0) setFilter({ kind: 'all' })
  const active: BarFilter = filter.kind === 'tag' ? (filterTag === null ? { kind: 'all' } : { kind: 'tag', tag: filterTag }) : filter
  const activeTag = active.kind === 'tag' ? active.tag : null
  const parsed = useMemo(() => parseQuery(query), [query])
  const hits = useMemo(() => searchNotes(items, parsed, active.kind === 'starred', activeTag), [items, parsed, active.kind, activeTag])
  const onTagClick = useCallback((t: string) => setFilter({ kind: 'tag', tag: t }), [])

  // 言葉や絞り込みを変えたら 30 件に戻す。打った文字ではなく分けた言葉で比べる（空白を足しただけでは戻さない。#272）
  const filterKey = JSON.stringify([parsed.words, parsed.tags, active.kind, activeTag === null ? '' : normalize(activeTag)])
  // 前の言葉に戻したときに、前に出した数がよみがえらないよう、変わったら覚えていた数を捨てる
  if (more.key !== filterKey && more.count !== PAGE_SIZE) setMore({ key: filterKey, count: PAGE_SIZE })
  const limit = more.key === filterKey ? more.count : PAGE_SIZE
  const shown = hits.slice(0, limit)

  const endPageOf = useMemo(() => new Map(sessions.map(s => [s.id, s.endPage])), [sessions])
  const pageOf = (n: ReadingNote) => n.page ?? (n.sessionId ? endPageOf.get(n.sessionId) : undefined)

  const highlight = parsed.words.length > 0 ? parsed.words : undefined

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
        onCompositionEnd={e => { setComposing(false); setDraft(e.currentTarget.value) }}
      />
      <div className="all-notes-tools">
        <button type="button" className="notebook-export" disabled={hits.length === 0} onClick={() => setExporting(true)}>書き出す</button>
      </div>
      {exporting && <ExportSheet books={books} notes={hits.map(h => h.note)} sessions={sessions} onClose={() => setExporting(false)} />}
      {sharing && <NoteShareSheet note={sharing.note} book={sharing.book} onClose={() => setSharing(null)} />}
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
              {g.items.map(({ note, book }) => (
                <NoteCard key={note.id} note={note} book={book} page={pageOf(note)} highlight={highlight} onOpenBook={openBook} onTagClick={onTagClick} onShare={handleShare} bookLinks={bookLinks} />
              ))}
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
