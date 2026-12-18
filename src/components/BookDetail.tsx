import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { IconChevronLeft, IconPencil, IconTrash, IconPlus, IconStar, IconStarFilled } from '@tabler/icons-react'
import type { Book, ReadingNote, Session } from '../types'
import { buildNotebook, filterNotebook, bookTags, groupByChapter, type NotebookEntry, type NotebookFilter } from '../lib/readingNotebook'
import { pickNotePrompt } from '../lib/notePrompts'
import { sessionNoteId } from '../lib/progress'
import { formatAuthor } from '../lib/format'
import { cleanChapter, NOTE_CHAPTER_MAX } from '../lib/noteChapter'
import NoteView from './NoteView'
import { backlinks, linkTitles } from '../lib/bookLinks'
import { notePreviewLine } from '../lib/noteShare'
import NoteEditor from './NoteEditor'
import StatusPicker from './StatusPicker'
import ConfirmDialog from './ConfirmDialog'
import ExportSheet from './ExportSheet'
import NoteShareSheet from './NoteShareSheet'
import BookReflection from './BookReflection'

interface Props {
  book: Book
  sessions: Session[]
  notes: ReadingNote[]
  onBack: () => void
  onUpdate: (book: Book) => void
  /** 「削除」を押したとき。確認は親が出す */
  onDelete: () => void
  /** 「編集」を押したとき */
  onEdit: () => void
  /** 編集中は、本の情報の代わりにこれを出す（入力欄は本棚が持つ） */
  editSlot?: ReactNode
  onSaveNote: (note: ReadingNote) => void
  onDeleteNote: (id: string) => void
  /** 回の「何ページまで」を入れた・直したとき（Issue #235） */
  onSetPage?: (sessionId: string, endPage: number) => void
  /** 本棚の本（メモの [[本の名前]] を押せるようにし、この本に触れているメモを探すのに使う。Issue #232） */
  books?: Book[]
  /** 本へのつながりや、触れているメモを押したとき */
  onOpenBook?: (bookId: string) => void
}

// 回の「何ページまで」を入れる・直す小さな欄
function PageForm({ sessionId, initial, totalPages, onSave, onCancel }: {
  sessionId: string
  initial: number | undefined
  totalPages: number
  onSave: (page: number) => void
  onCancel: () => void
}) {
  const [text, setText] = useState(initial === undefined ? '' : String(initial))
  const page = text.trim() === '' ? NaN : Number(text)
  const reason = Number.isNaN(page)
    ? '何ページまでか入れてください'
    : !Number.isInteger(page) || page < 0
      ? '0 以上の整数を入れてください'
      : totalPages > 0 && page > totalPages
        ? `${totalPages} ページまでの数を入れてください`
        : null
  const id = `page-${sessionId}`
  return (
    <form
      className="notebook-page-form"
      onSubmit={e => { e.preventDefault(); if (reason === null) onSave(page) }}
    >
      <label htmlFor={id}>何ページまで</label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={0}
        max={totalPages > 0 ? totalPages : undefined}
        value={text}
        onChange={e => setText(e.target.value)}
        aria-invalid={reason !== null}
        aria-describedby={reason ? `${id}-hint` : undefined}
        autoFocus
      />
      {totalPages > 0 && <span className="after-focus-total">/ {totalPages}</span>}
      <button type="button" className="btn-ghost" onClick={onCancel}>やめる</button>
      <button type="submit" className="btn-primary" disabled={reason !== null}>保存</button>
      {reason && <p className="hint" id={`${id}-hint`}>{reason}</p>}
    </form>
  )
}

// 書いている途中のメモ。noteId があれば書きかえ、なければ新しく作る
interface Editing {
  key: string
  noteId?: string
  sessionId?: string
  page?: number
}

const pad = (n: number) => String(n).padStart(2, '0')
function monthDay(d: Date): string {
  return `${d.getMonth() + 1}/${d.getDate()}`
}
function dateTime(iso: string): string {
  const d = new Date(iso)
  return `${monthDay(d)} ${d.getHours()}:${pad(d.getMinutes())}`
}
function sessionHeading(s: Session): string {
  if (s.endedAt && !Number.isNaN(Date.parse(s.endedAt))) return dateTime(s.endedAt)
  const [, m, d] = s.date.split('-').map(Number)
  return `${m}/${d}`
}
function pagesText(e: Extract<NotebookEntry, { kind: 'session' }>): string | null {
  const end = e.session.endPage
  if (end === undefined || end === null) return null
  if (e.fromPage !== undefined && e.pagesRead !== undefined) return `p.${e.fromPage} → ${end}（${e.pagesRead}ページ）`
  return `p.${end}`
}

// 本の詳しい画面（Issue #223）。本の情報・進み具合・本のメモ・読書ノート
/** 星のボタンの名前に入れる、メモを書いた日時（M/D H:MM）。メモごとに読み上げで区別できるように（#271） */
function noteWhen(note: ReadingNote): string {
  const d = new Date(note.createdAt)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

export default function BookDetail({ book, sessions, notes, onBack, onUpdate, onDelete, onEdit, editSlot, onSaveNote, onDeleteNote, onSetPage, books, onOpenBook }: Props) {
  // この本に触れているメモ（Issue #232）。メモが多いと重いので、本・メモ・本の名前が変わったときだけ数え直す
  const linked = useMemo(() => (books ? backlinks(books, notes, book) : []), [books, notes, book])
  // 本のメモは、書いている間だけ手元の値を使い、それ以外は本の値をそのまま出す（ほかで書きかわっても古い値で上書きしない）
  const [memoDraft, setMemoDraft] = useState<string | null>(null)
  const memo = memoDraft ?? book.memo ?? ''
  // 書いている途中で画面を離れた（本棚に戻った・タブを変えた）ときも、書いた分を保存する
  const latest = useRef({ memoDraft, book, onUpdate })
  useEffect(() => {
    latest.current = { memoDraft, book, onUpdate }
  })
  useEffect(() => () => {
    const { memoDraft: draft, book: b, onUpdate: update } = latest.current
    if (draft !== null && draft !== (b.memo ?? '')) update({ ...b, memo: draft })
  }, [])
  // 読書ノートの編集中か（Issue #309）。はじめは読むだけで、メモのあるものだけを並べる
  const [notebookEditing, setNotebookEditing] = useState(false)
  // ページを入れている回の id
  const [pageEditing, setPageEditing] = useState<string | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  // 書きかけは入力欄ごとに覚える（別のメモを開いても消えない。保存か「やめる」で消す）
  const [bodies, setBodies] = useState<Record<string, string>>({})
  const editBody = editing ? (bodies[editing.key] ?? '') : ''
  const setEditBody = (v: string) => {
    if (!editing) return
    const key = editing.key
    setBodies(prev => ({ ...prev, [key]: v }))
  }
  const dropBody = (key: string) => setBodies(prev => {
    const next = { ...prev }
    delete next[key]
    return next
  })
  const [deletingNote, setDeletingNote] = useState<ReadingNote | null>(null)
  // 書きかけのメモがある間は、ほかの本へ移れないようにする（移ると書いた分が消えるため。Issue #232 の見直し）
  const canLeave = Object.keys(bodies).length === 0
  const bookLinks = books && onOpenBook && canLeave ? { books, onOpen: onOpenBook } : undefined
  const [prompt] = useState(() => pickNotePrompt(Date.now()))

  // 絞り込みと章ごとのまとまり（Issue #229）
  const [filter, setFilter] = useState<NotebookFilter>({ kind: 'all' })
  const [exporting, setExporting] = useState(false)
  const [sharing, setSharing] = useState<ReadingNote | null>(null)
  // 読み終えたあとの感想の画面（Issue #275）
  // 開いたときの本のメモ（null は閉じている）。書きかけの本のメモを保存して引き継ぐ
  const [reflectMemo, setReflectMemo] = useState<string | null>(null)
  const openReflection = () => {
    const current = memoDraft ?? book.memo ?? ''
    if (memoDraft !== null && memoDraft !== (book.memo ?? '')) onUpdate({ ...book, memo: memoDraft })
    setMemoDraft(null)
    setReflectMemo(current)
  }
  const [byChapter, setByChapter] = useState(false)
  const allEntries = buildNotebook(book.id, sessions, notes, !notebookEditing)
  const tags = bookTags(notes, book.id)
  // 絞っていたタグがメモから消えたら「すべて」として扱う
  const activeFilter: NotebookFilter = filter.kind === 'tag' && !tags.includes(filter.tag) ? { kind: 'all' } : filter
  const entries = filterNotebook(allEntries, activeFilter)
  // 書き出すのは、いま帯で絞った分のメモ（Issue #273）
  const exportNotesList = entries.flatMap(e => (e.kind === 'note' ? [e.note] : e.note ? [e.note] : []))
  const progress = book.totalPages > 0 ? Math.min(100, (book.currentPage / book.totalPages) * 100) : 0

  const startEdit = (e: Editing, body: string) => {
    setEditing(e)
    setBodies(prev => (e.key in prev ? prev : { ...prev, [e.key]: body }))
  }
  const cancelEdit = () => {
    if (editing) dropBody(editing.key)
    setEditing(null)
  }

  const saveEdit = () => {
    if (!editing || !editBody.trim()) return
    const now = new Date().toISOString()
    const before = editing.noteId ? notes.find(n => n.id === editing.noteId) : undefined
    const note: ReadingNote = before
      ? { ...before, body: editBody, updatedAt: now }
      : {
          // 直している間にほかで消えたメモは、同じ id のまま書き戻す。
          // 回のメモは回ごとに決まった id（ほかの端末で書いても同じ行になる）。集中と関係のないメモは新しい id
          id: editing.noteId ?? (editing.sessionId ? sessionNoteId(editing.sessionId) : crypto.randomUUID()),
          bookId: book.id,
          ...(editing.sessionId ? { sessionId: editing.sessionId } : {}),
          ...(editing.page !== undefined ? { page: editing.page } : {}),
          body: editBody,
          createdAt: now,
          updatedAt: now,
        }
    onSaveNote(note)
    dropBody(editing.key)
    setEditing(null)
  }

  const editor = (
    <div className="book-note-editor">
      <NoteEditor value={editBody} onChange={setEditBody} placeholder={prompt} autoFocus label="メモ" bookTitles={books ? linkTitles(books, book.id) : undefined} />
      <div className="book-note-editor-actions">
        <button type="button" className="btn-ghost" onClick={cancelEdit}>やめる</button>
        <button type="button" className="btn-primary" onClick={saveEdit} disabled={!editBody.trim()}>保存</button>
      </div>
    </div>
  )

  // 星と章（Issue #229）。章は書いている間だけ手元の値を使い、欄を離れたら保存する
  const [chapterDrafts, setChapterDrafts] = useState<Record<string, string>>({})
  const bookChapters = [...new Set(notes.filter(n => n.bookId === book.id && n.chapter).map(n => n.chapter as string))]
  const chapterListId = `chapters-${book.id}`
  const toggleStar = (note: ReadingNote) => {
    const { starred: _starred, ...rest } = note
    onSaveNote({ ...rest, ...(note.starred ? {} : { starred: true }), updatedAt: new Date().toISOString() })
  }
  const saveChapter = (note: ReadingNote) => {
    const draft = chapterDrafts[note.id]
    setChapterDrafts(prev => {
      const next = { ...prev }
      delete next[note.id]
      return next
    })
    if (draft === undefined) return
    const chapter = cleanChapter(draft)
    if (chapter === (note.chapter ?? null)) return
    const { chapter: _chapter, ...rest } = note
    onSaveNote({ ...rest, ...(chapter ? { chapter } : {}), updatedAt: new Date().toISOString() })
  }

  const noteBlock = (note: ReadingNote) => editing?.noteId === note.id ? editor : (
    <div className="book-note">
      <div className="book-note-meta">
        <button
          type="button"
          className={`btn-ghost note-star${note.starred ? ' on' : ''}`}
          aria-label={`お気に入り（${noteWhen(note)} のメモ）`}
          aria-pressed={!!note.starred}
          onClick={() => toggleStar(note)}
        >
          {note.starred ? <IconStarFilled size={18} /> : <IconStar size={18} />}
        </button>
        {notebookEditing ? (
          <input
            type="text"
            className="note-chapter"
            aria-label="章"
            placeholder="章（例: 第3章）"
            list={chapterListId}
            maxLength={NOTE_CHAPTER_MAX * 2}
            value={chapterDrafts[note.id] ?? note.chapter ?? ''}
            onChange={e => setChapterDrafts(prev => ({ ...prev, [note.id]: e.target.value }))}
            onBlur={() => saveChapter(note)}
          />
        ) : note.chapter ? <span className="note-chapter-label">{note.chapter}</span> : null}
      </div>
      <NoteView
        body={note.body}
        onToggleCheck={next => onSaveNote({ ...note, body: next, updatedAt: new Date().toISOString() })}
        onTagClick={tag => setFilter({ kind: 'tag', tag })}
        bookLinks={bookLinks}
      />
      <div className="book-note-actions">
        {notebookEditing && <>
        <button type="button" className="btn-ghost" onClick={() => startEdit({
          key: note.id,
          noteId: note.id,
          ...(note.sessionId ? { sessionId: note.sessionId } : {}),
          ...(note.page !== undefined && note.page !== null ? { page: note.page } : {}),
        }, note.body)}>直す</button>
        <button type="button" className="btn-ghost" onClick={() => setDeletingNote(note)}>消す</button>
        </>}
        <button type="button" className="btn-ghost" onClick={() => setSharing(note)}>共有</button>
      </div>
    </div>
  )

  const renderEntry = (e: NotebookEntry) => e.kind === 'session' ? (
          <article key={e.session.id} className="notebook-entry">
            <header className="notebook-entry-head">
              <span>{sessionHeading(e.session)}</span>
              {pagesText(e) && <span>{pagesText(e)}</span>}
              <span>{e.session.duration}分</span>
              {notebookEditing && onSetPage && pageEditing !== e.session.id && (
                <button type="button" className="btn-ghost notebook-page-btn" onClick={() => setPageEditing(e.session.id)}>
                  {e.session.endPage === undefined || e.session.endPage === null ? 'ページを入れる' : 'ページを直す'}
                </button>
              )}
            </header>
            {notebookEditing && onSetPage && pageEditing === e.session.id && (
              <PageForm
                sessionId={e.session.id}
                initial={e.session.endPage ?? undefined}
                totalPages={book.totalPages}
                onCancel={() => setPageEditing(null)}
                onSave={page => { onSetPage(e.session.id, page); setPageEditing(null) }}
              />
            )}
            {e.note ? noteBlock(e.note) : (editing?.key === e.session.id || editing?.sessionId === e.session.id) ? editor : (
              <button type="button" className="btn-ghost notebook-add"
                onClick={() => startEdit({ key: e.session.id, sessionId: e.session.id, page: e.session.endPage ?? undefined }, '')}>
                <IconPlus size={14} />メモを足す
              </button>
            )}
          </article>
        ) : (
          <article key={e.note.id} className="notebook-entry free">
            <header className="notebook-entry-head">
              <span>{dateTime(e.note.createdAt)}</span>
              <span>メモ</span>
            </header>
            {noteBlock(e.note)}
          </article>
        )

  return (
    <div className="book-detail">
      {deletingNote && (
        <ConfirmDialog
          message="このメモを削除しますか？"
          confirmLabel="削除"
          danger
          onConfirm={() => { onDeleteNote(deletingNote.id); setDeletingNote(null) }}
          onCancel={() => setDeletingNote(null)}
        />
      )}
      <button type="button" className="book-detail-back" onClick={onBack}>
        <IconChevronLeft size={16} />本棚
      </button>

      {editSlot ?? (
        <div className="book-detail-head">
          <div className="book-detail-info">
            <h2>{book.title}</h2>
            {book.author && <p className="author">{formatAuthor(book.author)}{book.publisher ? ` / ${book.publisher}` : ''}</p>}
            <span className="genre-tag">{book.genre}</span>
          </div>
          <div className="book-actions">
            <button type="button" className="btn-icon-ghost" onClick={onEdit} aria-label="編集" title="編集">
              <IconPencil size={15} />
            </button>
            <button type="button" className="btn-danger-ghost" onClick={onDelete} aria-label="削除" title="削除">
              <IconTrash size={16} />
            </button>
          </div>
        </div>
      )}

      {book.totalPages > 0 && (
        <div className="book-detail-progress">
          <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: `${progress}%` }} /></div>
          <span>{book.currentPage} / {book.totalPages} ページ</span>
        </div>
      )}
      <StatusPicker value={book.status} onChange={status => onUpdate({ ...book, status })} />

      <label className="book-detail-label" htmlFor="book-detail-memo">本のメモ</label>
      <textarea
        id="book-detail-memo"
        className="book-memo-inline"
        value={memo}
        onFocus={() => setMemoDraft(book.memo ?? '')}
        onChange={e => setMemoDraft(e.target.value)}
        onBlur={() => {
          if (memoDraft !== null && memoDraft !== (book.memo ?? '')) onUpdate({ ...book, memo: memoDraft })
          setMemoDraft(null)
        }}
        placeholder="本全体の感想・まとめなど..."
      />
      {book.status === 'done' && (
        <button type="button" className="btn-ghost book-reflection-open" onClick={openReflection}>感想を書く</button>
      )}
      {reflectMemo !== null && (
        <BookReflection
          book={{ ...book, memo: reflectMemo }}
          sessions={sessions}
          notes={notes}
          onSave={m => onUpdate({ ...book, memo: m })}
          onClose={() => setReflectMemo(null)}
        />
      )}

      {exporting && <ExportSheet books={[book]} notes={exportNotesList} sessions={sessions} onClose={() => setExporting(false)} />}
      {sharing && <NoteShareSheet note={sharing} book={book} onClose={() => setSharing(null)} />}
      <div className="notebook-head">
        <h3>読書ノート</h3>
        <button type="button" className="notebook-export" disabled={exportNotesList.length === 0} onClick={() => setExporting(true)}>書き出す</button>
        <button
          type="button"
          className="notebook-edit"
          aria-label={notebookEditing ? '読書ノートの編集を終える' : '読書ノートを編集'}
          aria-pressed={notebookEditing}
          onClick={() => {
            // 「完了」は、書いているメモも保存してから読むに戻る（Issue #349。何も書いていなければ閉じるだけ）。
            // 「この本のメモを足す」の欄は読むのときも出ているので、そのまま残す
            if (notebookEditing && editing && editing.key !== 'new') {
              if (editBody.trim()) saveEdit()
              else cancelEdit()
            }
            setNotebookEditing(v => !v)
            setPageEditing(null)
          }}
        >
          {notebookEditing ? '完了' : '編集'}
        </button>
      </div>
      {allEntries.length > 0 && (
        <div className="notebook-filters" role="group" aria-label="読書ノートの絞り込み">
          <button type="button" aria-pressed={activeFilter.kind === 'all'} onClick={() => setFilter({ kind: 'all' })}>すべて</button>
          <button type="button" aria-pressed={activeFilter.kind === 'starred'} onClick={() => setFilter({ kind: 'starred' })}>★だけ</button>
          <button type="button" aria-pressed={byChapter} onClick={() => setByChapter(v => !v)}>章ごと</button>
          {tags.map(t => (
            <button key={t} type="button" className="notebook-filter-tag" aria-pressed={activeFilter.kind === 'tag' && activeFilter.tag === t} onClick={() => setFilter({ kind: 'tag', tag: t })}>#{t}</button>
          ))}
        </div>
      )}
      {allEntries.length === 0 && (
        !notebookEditing && sessions.some(s => s.bookId === book.id)
          ? <p className="empty-msg">まだメモがありません。「編集」から、回ごとのページやメモを足せます</p>
          : <p className="empty-msg">まだ記録がありません</p>
      )}
      <datalist id={chapterListId}>
        {bookChapters.map(c => <option key={c} value={c} />)}
      </datalist>
      {allEntries.length > 0 && entries.length === 0 && <p className="empty-msg">合うメモがありません</p>}
      {byChapter ? (
        groupByChapter(entries).map(g => (
          <section key={g.chapter ?? ''} className="notebook-chapter">
            <h4 className="notebook-chapter-title">{g.chapter ?? '章なし'}</h4>
            <div className="notebook-list">{g.entries.map(renderEntry)}</div>
          </section>
        ))
      ) : (
        <div className="notebook-list">{entries.map(renderEntry)}</div>
      )}
      {editing?.key === 'new' ? editor : (
        <button type="button" className="btn-secondary notebook-add-free" onClick={() => startEdit({ key: 'new' }, '')}>
          <IconPlus size={15} />この本のメモを足す
        </button>
      )}
      {linked.length > 0 && (
        <section className="book-backlinks" aria-labelledby="book-backlinks-title">
          <h3 id="book-backlinks-title">この本に触れているメモ（{linked.length}）</h3>
          <ul>
            {linked.map(({ note, book: from }) => (
              <li key={note.id}>
                <button type="button" className="book-backlink" disabled={!canLeave} onClick={() => onOpenBook?.(from.id)}>
                  <span className="book-backlink-title">{from.title}</span>
                  <span className="book-backlink-date">{monthDay(new Date(note.createdAt))}</span>
                  <span className="book-backlink-line">{notePreviewLine(note.body)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
