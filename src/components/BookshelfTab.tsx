import { useState, useRef, useEffect } from 'react'
import {
  IconPlus,
  IconTrash,
  IconBook,
  IconBookmark,
  IconCheck,
  IconChevronDown,
  IconChevronUp,
  IconSortAscending,
  IconSortDescending,
  IconQuestionMark,
  IconPencil,
  IconX,
  IconDeviceFloppy,
  IconSettings,
  IconRuler,
  IconTags,
  IconArrowsSort,
  IconSearch,
} from '@tabler/icons-react'
import type { Book, BookStatus, Genre } from '../types'
import { searchSuggestions, searchAuthors, searchPublishers, searchBooksBy, addUserSuggestion, addToAdminBooksCache, readingOf, type SuggestBook } from '../suggestBooks'
import { SuggestList, useSuggest, nameOrBookItems, type NameOrBook } from './SuggestList'
import { addSuggestBook } from '../lib/db'
import { useAuth } from '../auth/AuthContext'
import { validateBookFields, hasErrors, formatCcode } from '../lib/validate'
import type { FieldErrors } from '../lib/validate'
import { onReadingsUpdated } from '../lib/japanese'
import { normalize } from '../suggestBooks'
import HelpModal from './HelpModal'
import ConfirmDialog from './ConfirmDialog'

const BOOKSHELF_HELP = [
  {
    icon: <IconPlus size={18} />,
    title: '本の追加',
    desc: 'タイトルと著者名を入力して「＋」ボタンで登録。Enterキーでも追加できます',
    detail: 'タイトルと著者名を入力して「＋」ボタン（またはEnterキー）で本を登録します。有名な作品はタイトル入力中に候補が自動表示されます。選択すると著者・ジャンルが自動入力されます。',
    image: <img src="/help/bookshelf-add.svg" width="280" height="160" alt="" />,
  },
  {
    icon: <IconSettings size={18} />,
    title: '詳細設定',
    desc: '「詳細設定」を開くと出版社・ページ数・ジャンル・ISBN・Cコード・NDC・整理番号なども設定できます',
    detail: '「詳細設定」を開くと出版社・総ページ数・ジャンル・初期ステータスを設定できます。総ページ数を設定するとプログレスバーと進捗スライダーが表示されます。さらにISBN・Cコード・NDC・整理番号などの書誌情報も登録でき、本棚の検索対象にもなります。',
    image: <img src="/help/bookshelf-detail.svg" width="280" height="160" alt="" />,
  },
  {
    icon: <IconTags size={18} />,
    title: 'ステータス管理',
    desc: '読みたい・読書中・読了の3段階で本の状態を管理できます',
    detail: '各本には「読みたい」「読書中」「読了」の3つのステータスがあります。本カードのバッジをクリックするか、ドロップダウンから変更できます。タイマーで使用できるのは「読みたい」と「読書中」の本のみです。',
    image: <img src="/help/bookshelf-status.svg" width="280" height="160" alt="" />,
  },
  {
    icon: <IconRuler size={18} />,
    title: '読書進捗の記録',
    desc: 'ページ数を設定した本はスライダーや数値クリックで現在ページを記録できます',
    detail: '総ページ数を設定した本では現在ページを記録できます。ページ数の数値をクリックすると直接入力できます。スライダーで大まかに調整することも可能です。進捗はプログレスバーで視覚的に確認できます。',
    image: <img src="/help/bookshelf-progress.svg" width="280" height="160" alt="" />,
  },
  {
    icon: <IconSearch size={18} />,
    title: '本の検索',
    desc: 'タイトル・著者・出版社・ISBN など全フィールドを横断検索。ひらがなで漢字タイトルも検索できます',
    detail: '本棚上部の検索バーにキーワードを入力すると、タイトル・著者名・出版社・ジャンル・ISBN・Cコード・NDC・整理番号が一致する本をリアルタイムで絞り込みます。ひらがなで入力すると漢字タイトルも検索できます（例：「なつめ」→「夏目漱石」の本がヒット）。ステータスフィルターや並び替えと組み合わせて使用できます。入力欄右端の × ボタンで検索をクリアできます。',
    image: <img src="/help/bookshelf-search.svg" width="280" height="160" alt="" />,
  },
  {
    icon: <IconArrowsSort size={18} />,
    title: '並び替え',
    desc: '登録日・タイトル・セッション数・進捗で昇順/降順に並び替えられます',
    detail: '本棚上部の並び替えボタンで登録日・タイトル・セッション数・進捗（ページ）の4種類のキーで並び替えられます。同じキーを再度クリックすると昇順・降順が切り替わります。',
    image: <img src="/help/bookshelf-sort.svg" width="280" height="160" alt="" />,
  },
  {
    icon: <IconPencil size={18} />,
    title: 'メモ',
    desc: '各本に読書メモ・感想を自由に記録できます',
    detail: '本カードの編集モード（鉛筆アイコン）を開くとメモ欄が表示されます。読書中の気づきや感想などを自由に入力でき、保存後は本カードにそのまま表示されます。メモは検索対象外です。',
    image: <img src="/help/bookshelf-memo.svg" width="280" height="160" alt="" />,
  },
]

const GENRES: Genre[] = ['小説', 'ビジネス', '自己啓発', '技術', '歴史', 'その他']
const STATUS_OPTIONS: { value: BookStatus; label: string; desc: string; icon: React.ReactNode }[] = [
  { value: 'want',    label: '読みたい', desc: '積読・予定',    icon: <IconBookmark size={18} /> },
  { value: 'reading', label: '読書中',   desc: '現在読んでいる', icon: <IconBook size={18} /> },
  { value: 'done',    label: '読了',     desc: '読み終えた',    icon: <IconCheck size={18} /> },
]
const STATUS_LABELS: Record<BookStatus, string> = {
  want: '読みたい',
  reading: '読書中',
  done: '読了',
}

import { formatAuthor } from '../lib/format'

interface Props {
  books: Book[]
  onAdd: (book: Book) => void
  onUpdate: (book: Book) => void
  onDelete: (id: string) => void
}

const emptyDetails = {
  author: '',
  publisher: '',
  totalPages: 0,
  genre: 'その他' as Genre,
  status: 'want' as BookStatus,
  isbn: '',
  ccode: '',
  catalogNumber: '',
  ndc: '',
  memo: '',
}

type SortKey = 'created' | 'title' | 'sessions' | 'progress'
type SortDir = 'asc' | 'desc'

const SORT_LABELS: Record<SortKey, string> = {
  created:  '登録日',
  title:    'タイトル',
  sessions: 'セッション数',
  progress: '進捗',
}

function sortBooks(books: Book[], key: SortKey, dir: SortDir): Book[] {
  const d = dir === 'asc' ? 1 : -1
  return [...books].sort((a, b) => {
    switch (key) {
      case 'created':  return d * a.createdAt.localeCompare(b.createdAt)
      case 'title':    return d * a.title.localeCompare(b.title, 'ja')
      case 'sessions': return d * (a.sessions - b.sessions)
      case 'progress': {
        const ap = a.totalPages > 0 ? a.currentPage / a.totalPages : 0
        const bp = b.totalPages > 0 ? b.currentPage / b.totalPages : 0
        return d * (ap - bp)
      }
    }
  })
}

type EditForm = { title: string; author: string; publisher: string; totalPages: number; genre: Genre; isbn: string; ccode: string; catalogNumber: string; ndc: string; memo: string }

function StatusPicker({ value, onChange }: { value: BookStatus; onChange: (s: BookStatus) => void }) {
  return (
    <div className="status-picker">
      {STATUS_OPTIONS.map(opt => (
        <button
          key={opt.value}
          type="button"
          className={`status-pick-btn${value === opt.value ? ' active' : ''} ${opt.value}`}
          onClick={() => onChange(opt.value)}
        >
          <span className="status-pick-icon">{opt.icon}</span>
          <span className="status-pick-label">{opt.label}</span>
          <span className="status-pick-desc">{opt.desc}</span>
        </button>
      ))}
    </div>
  )
}

function renderBook(s: SuggestBook) {
  return (
    <>
      <span className="suggest-title">{s.title}</span>
      <span className="suggest-meta">{formatAuthor(s.author)}{s.publisher ? ` / ${s.publisher}` : ''}</span>
    </>
  )
}

function renderNameOrBook(item: NameOrBook<SuggestBook>) {
  return item.kind === 'name' ? <span className="suggest-title">{item.name}</span> : renderBook(item.book)
}

export default function BookshelfTab({ books, onAdd, onUpdate, onDelete }: Props) {
  const { user } = useAuth()
  const [showHelp, setShowHelp] = useState(false)
  // 削除しようとしている本（確認画面を出している間だけ入る）
  const [deleting, setDeleting] = useState<Book | null>(null)
  const [addErrors, setAddErrors] = useState<FieldErrors>({})
  const [editErrors, setEditErrors] = useState<FieldErrors>({})
  const [editingBookId, setEditingBookId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<EditForm>({ title: '', author: '', publisher: '', totalPages: 0, genre: 'その他', isbn: '', ccode: '', catalogNumber: '', ndc: '', memo: '' })
  const [quickTitle, setQuickTitle] = useState('')
  const [showDetails, setShowDetails] = useState(false)
  const [details, setDetails] = useState(emptyDetails)
  const [sortKey, setSortKey] = useState<SortKey>('created')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const [filterStatus, setFilterStatus] = useState<BookStatus | 'all'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [editingPageId, setEditingPageId] = useState<string | null>(null)
  const [pageInput, setPageInput] = useState('')
  const [memoInput, setMemoInput] = useState<Record<string, string>>({})
  // サジェストは入力欄ごとに分ける（タイトル・著者名・出版社）
  const titleSuggest = useSuggest<SuggestBook>()
  // 著者名・出版社の欄には、名前の候補と、その名前の本の候補を出す
  const authorSuggest = useSuggest<NameOrBook<SuggestBook>>()
  const publisherSuggest = useSuggest<NameOrBook<SuggestBook>>()
  const NAME_LIMIT = 3
  // 本の候補は、ほかの欄に入力済みの著者名・出版社でしぼる（著者名を先に入れたら、その著者の本だけを出す）
  const titleItems = (q: string, d: { author: string; publisher: string } = details) => searchSuggestions(q, { author: d.author, publisher: d.publisher })
  const authorItems = (q: string) => nameOrBookItems(searchAuthors(q).slice(0, NAME_LIMIT), searchBooksBy('author', q, { publisher: details.publisher }))
  const publisherItems = (q: string) => nameOrBookItems(searchPublishers(q).slice(0, NAME_LIMIT), searchBooksBy('publisher', q, { author: details.author }))
  const detailsFromSuggestion = useRef(false)
  // 空の欄を選んだら、ほかの欄に入力済みの著者名・出版社の本を候補に出す（文字を打たなくても選べるように）。
  // 候補から本を選んで全部の欄が埋まった直後は出さない
  const showOnFocus = (value: string) => !value.trim() && !detailsFromSuggestion.current
  const inputRef = useRef<HTMLInputElement>(null)

  // 読み方の辞書の読み込みが入力より遅れて終わったときも、入力中の文字でサジェストを出し直す（Issue #164）
  const quickTitleRef = useRef(quickTitle)
  useEffect(() => { quickTitleRef.current = quickTitle }, [quickTitle])
  const detailsRef = useRef(details)
  useEffect(() => { detailsRef.current = details }, [details])
  const showTitleSuggest = titleSuggest.show
  useEffect(() => onReadingsUpdated(() => {
    const d = detailsRef.current
    if (quickTitleRef.current.trim()) showTitleSuggest(searchSuggestions(quickTitleRef.current, { author: d.author, publisher: d.publisher }))
  }), [showTitleSuggest])

  const handleTitleChange = (value: string) => {
    // 候補から入れた著者名などは、タイトルを打ち直したら消す（そのときは、しぼらずに探す）
    const fromSuggestion = detailsFromSuggestion.current
    if (fromSuggestion) {
      setDetails(emptyDetails)
      setShowDetails(false)
      detailsFromSuggestion.current = false
    }
    setQuickTitle(value)
    titleSuggest.show(titleItems(value, fromSuggestion ? emptyDetails : details))
  }

  const applySuggestion = (s: SuggestBook) => {
    setQuickTitle(s.title)
    setDetails(prev => ({ ...prev, author: s.author, publisher: s.publisher ?? '', genre: s.genre as Genre, totalPages: s.totalPages ?? prev.totalPages, isbn: s.isbn ?? prev.isbn, ccode: s.ccode ?? prev.ccode, catalogNumber: s.catalogNumber ?? prev.catalogNumber, ndc: s.ndc ?? prev.ndc }))
    setShowDetails(true)
    detailsFromSuggestion.current = true
    titleSuggest.clear()
    inputRef.current?.focus()
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (titleSuggest.handleKey(e, applySuggestion, handleSubmit)) return
    if (e.key === 'Enter') handleSubmit()
  }

  const handleAuthorChange = (value: string) => {
    setDetails(d => ({ ...d, author: value }))
    authorSuggest.show(authorItems(value))
  }
  const applyAuthor = (item: NameOrBook<SuggestBook>) => {
    authorSuggest.clear()
    if (item.kind === 'book') applySuggestion(item.book)
    else setDetails(d => ({ ...d, author: item.name }))
  }

  const handlePublisherChange = (value: string) => {
    setDetails(d => ({ ...d, publisher: value }))
    publisherSuggest.show(publisherItems(value))
  }
  const applyPublisher = (item: NameOrBook<SuggestBook>) => {
    publisherSuggest.clear()
    if (item.kind === 'book') applySuggestion(item.book)
    else setDetails(d => ({ ...d, publisher: item.name }))
  }

  const handleSubmit = () => {
    if (!quickTitle.trim()) return
    const errs = validateBookFields(details)
    setAddErrors(errs)
    if (hasErrors(errs)) return
    const book: Book = {
      id: crypto.randomUUID(),
      title: quickTitle.trim(),
      ...details,
      author: formatAuthor(details.author.trim()),
      currentPage: 0,
      sessions: 0,
      createdAt: new Date().toISOString(),
    }
    if (book.publisher && book.totalPages > 0) {
      const suggestion = { title: book.title, author: book.author, genre: book.genre, publisher: book.publisher, totalPages: book.totalPages, isbn: book.isbn, ccode: book.ccode, catalogNumber: book.catalogNumber, ndc: book.ndc }
      if (user) {
        addToAdminBooksCache(suggestion)
        addSuggestBook(suggestion).catch(() => {})
      } else {
        addUserSuggestion(suggestion)
      }
    }
    onAdd(book)
    setQuickTitle('')
    setAddErrors({})
    setDetails(emptyDetails)
    setShowDetails(false)
    titleSuggest.clear()
    authorSuggest.clear()
    inputRef.current?.focus()
  }

  const autoStatus = (page: number, total: number): Book['status'] => {
    if (page >= total) return 'done'
    if (page > 0) return 'reading'
    return 'want'
  }

  const handlePageSlider = (book: Book, value: number) => {
    onUpdate({ ...book, currentPage: value, status: autoStatus(value, book.totalPages) })
  }

  const handlePageInput = (book: Book) => {
    const raw = parseInt(pageInput, 10)
    if (!isNaN(raw) && raw >= 0) {
      const v = Math.min(raw, book.totalPages)
      onUpdate({ ...book, currentPage: v, status: autoStatus(v, book.totalPages) })
    }
    setEditingPageId(null)
  }

  const startEdit = (book: Book) => {
    setEditingBookId(book.id)
    const pendingMemo = memoInput[book.id] !== undefined ? memoInput[book.id] : (book.memo ?? '')
    setMemoInput(prev => { const n = { ...prev }; delete n[book.id]; return n })
    setEditForm({ title: book.title, author: book.author, publisher: book.publisher ?? '', totalPages: book.totalPages, genre: book.genre, isbn: book.isbn ?? '', ccode: book.ccode ?? '', catalogNumber: book.catalogNumber ?? '', ndc: book.ndc ?? '', memo: pendingMemo })
  }

  const saveEdit = (book: Book) => {
    if (!editForm.title.trim() || !editForm.author.trim()) return
    const errs = validateBookFields(editForm)
    setEditErrors(errs)
    if (hasErrors(errs)) return
    onUpdate({ ...book, ...editForm, title: editForm.title.trim(), author: formatAuthor(editForm.author.trim()), publisher: editForm.publisher.trim() })
    setEditingBookId(null)
    setEditErrors({})
  }

  const statusIcon = (status: BookStatus) => {
    if (status === 'want') return <IconBookmark size={16} />
    if (status === 'reading') return <IconBook size={16} />
    return <IconCheck size={16} />
  }

  const q = normalize(searchQuery)
  const statusFiltered = filterStatus === 'all' ? books : books.filter(b => b.status === filterStatus)
  const displayBooks = q
    ? statusFiltered.filter(b => {
        if (
          normalize(b.title).includes(q) ||
          normalize(b.author).includes(q) ||
          normalize(b.publisher ?? '').includes(q) ||
          normalize(b.genre).includes(q) ||
          normalize(b.isbn ?? '').includes(q) ||
          normalize(b.ccode ?? '').includes(q) ||
          normalize(b.catalogNumber ?? '').includes(q) ||
          normalize(b.ndc ?? '').includes(q)
        ) return true
        const tr = readingOf(b.title)
        const ar = readingOf(b.author)
        return (tr !== undefined && normalize(tr).includes(q)) || (ar !== undefined && normalize(ar).includes(q))
      })
    : statusFiltered

  return (
    <div className="bookshelf-tab">
      {showHelp && <HelpModal title="本棚の使い方" items={BOOKSHELF_HELP} onClose={() => setShowHelp(false)} />}
      {deleting && (
        // 本を消しても、読書の記録（sessions）は本の題名を持ったまま残る
        <ConfirmDialog
          message={`『${deleting.title}』を削除しますか？読書の記録は残ります。`}
          confirmLabel="削除"
          danger
          requireReason={false}
          onConfirm={() => { onDelete(deleting.id); setDeleting(null) }}
          onCancel={() => setDeleting(null)}
        />
      )}
      <div className="tab-help-row">
        <button className="help-btn" onClick={() => setShowHelp(true)}>
          <IconQuestionMark size={15} />
          使い方
        </button>
      </div>
      <div className="quick-add-card">
        <div className="quick-add-header">
          <span>本を追加</span>
        </div>
        <div className="quick-add-row">
          <div className="inputs-wrap">
            <div className="suggest-wrap">
              <input
                ref={inputRef}
                className="quick-add-input"
                value={quickTitle}
                onChange={e => handleTitleChange(e.target.value)}
                onCompositionEnd={e => titleSuggest.show(titleItems((e.target as HTMLInputElement).value))}
                onKeyDown={handleKeyDown}
                onFocus={() => { if (showOnFocus(quickTitle)) titleSuggest.show(titleItems('')) }}
                onBlur={() => setTimeout(titleSuggest.clear, 150)}
                placeholder="タイトル *"
                autoComplete="off"
              />
              <SuggestList
                items={titleSuggest.items}
                active={titleSuggest.active}
                onPick={applySuggestion}
                render={renderBook}
              />
            </div>
            <input
              className="quick-add-input author-input"
              value={details.author}
              onChange={e => handleAuthorChange(e.target.value)}
              onCompositionEnd={e => authorSuggest.show(authorItems((e.target as HTMLInputElement).value))}
              onKeyDown={e => { if (!authorSuggest.handleKey(e, applyAuthor, handleSubmit) && e.key === 'Enter') handleSubmit() }}
              onFocus={() => { if (showOnFocus(details.author)) authorSuggest.show(authorItems('')) }}
              onBlur={() => setTimeout(authorSuggest.clear, 150)}
              placeholder="著者名 *"
              autoComplete="off"
            />
            <SuggestList
              items={authorSuggest.items}
              active={authorSuggest.active}
              onPick={applyAuthor}
              groupOf={item => (item.kind === 'name' ? '著者名' : '本')}
              render={renderNameOrBook}
            />
          </div>
          <button className="btn-primary quick-add-btn" onClick={handleSubmit} disabled={!quickTitle.trim() || !details.author.trim()}>
            <IconPlus size={18} />
          </button>
        </div>
        <button
          className="details-toggle"
          onClick={() => setShowDetails(v => !v)}
        >
          {showDetails ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
          詳細設定（出版社・ページ数・ジャンル）
        </button>
        {showDetails && (
          <div className="details-grid">
            <div className="form-field suggest-field">
              <label>出版社</label>
              <input
                value={details.publisher}
                onChange={e => handlePublisherChange(e.target.value)}
                onCompositionEnd={e => publisherSuggest.show(publisherItems((e.target as HTMLInputElement).value))}
                onKeyDown={e => { publisherSuggest.handleKey(e, applyPublisher) }}
                onFocus={() => { if (showOnFocus(details.publisher)) publisherSuggest.show(publisherItems('')) }}
                onBlur={() => setTimeout(publisherSuggest.clear, 150)}
                placeholder="出版社名"
                autoComplete="off"
              />
              <SuggestList
                items={publisherSuggest.items}
                active={publisherSuggest.active}
                onPick={applyPublisher}
                groupOf={item => (item.kind === 'name' ? '出版社' : '本')}
                render={renderNameOrBook}
              />
            </div>
            <div className="form-field">
              <label>総ページ数</label>
              <input
                type="number" min={0}
                value={details.totalPages || ''}
                onChange={e => setDetails({ ...details, totalPages: Number(e.target.value) })}
              />
            </div>
            <div className="form-field">
              <label>ジャンル</label>
              <select value={details.genre} onChange={e => setDetails({ ...details, genre: e.target.value as Genre })}>
                {GENRES.map(g => <option key={g}>{g}</option>)}
              </select>
            </div>
            <div className="form-field form-field-full">
              <label>ステータス</label>
              <StatusPicker value={details.status} onChange={s => setDetails({ ...details, status: s })} />
            </div>
            <div className="form-field">
              <label>ISBN</label>
              <input
                value={details.isbn}
                onChange={e => { setDetails({ ...details, isbn: e.target.value }); setAddErrors(p => ({ ...p, isbn: undefined })) }}
                placeholder="978-4-..."
                className={addErrors.isbn ? 'field-error' : ''}
              />
              {addErrors.isbn && <span className="field-error-msg">{addErrors.isbn}</span>}
            </div>
            <div className="form-field">
              <label>Cコード</label>
              <input
                value={details.ccode}
                onChange={e => { setDetails({ ...details, ccode: formatCcode(e.target.value) }); setAddErrors(p => ({ ...p, ccode: undefined })) }}
                placeholder="0193"
                className={addErrors.ccode ? 'field-error' : ''}
              />
              {addErrors.ccode && <span className="field-error-msg">{addErrors.ccode}</span>}
            </div>
            <div className="form-field">
              <label>NDC</label>
              <input
                value={details.ndc}
                onChange={e => { setDetails({ ...details, ndc: e.target.value }); setAddErrors(p => ({ ...p, ndc: undefined })) }}
                placeholder="913.6"
                className={addErrors.ndc ? 'field-error' : ''}
              />
              {addErrors.ndc && <span className="field-error-msg">{addErrors.ndc}</span>}
            </div>
            <div className="form-field">
              <label>文庫整理番号</label>
              <input
                value={details.catalogNumber}
                onChange={e => { setDetails({ ...details, catalogNumber: e.target.value }); setAddErrors(p => ({ ...p, catalogNumber: undefined })) }}
                placeholder="な-1-1"
                className={addErrors.catalogNumber ? 'field-error' : ''}
              />
              {addErrors.catalogNumber && <span className="field-error-msg">{addErrors.catalogNumber}</span>}
            </div>
          </div>
        )}
      </div>

      <div className="bookshelf-search-wrap">
        <IconSearch size={15} className="bookshelf-search-icon" />
        <input
          className="bookshelf-search-input"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          onCompositionEnd={e => setSearchQuery((e.target as HTMLInputElement).value)}
          placeholder="タイトル・著者・出版社で検索..."
          autoComplete="off"
        />
        {searchQuery && (
          <button className="bookshelf-search-clear" onClick={() => setSearchQuery('')} title="クリア">
            <IconX size={13} />
          </button>
        )}
      </div>

      <div className="sort-filter-row">
        <div className="filter-row">
          {(['all', 'want', 'reading', 'done'] as const).map(s => (
            <button
              key={s}
              className={`filter-btn${s !== 'all' ? ` ${s}` : ''}${filterStatus === s ? ' active' : ''}`}
              onClick={() => setFilterStatus(s)}
            >
              {s === 'all' ? 'すべて' : STATUS_LABELS[s]}
            </button>
          ))}
          <span className="book-count-label">
            {q ? `${displayBooks.length}件ヒット / 全${books.length}冊` : `全${books.length}冊`}
          </span>
        </div>
        <div className="sort-row">
          <span className="sort-label">並び替え</span>
          <select
            className="sort-select"
            value={sortKey}
            onChange={e => setSortKey(e.target.value as SortKey)}
          >
            {(Object.keys(SORT_LABELS) as SortKey[]).map(k => (
              <option key={k} value={k}>{SORT_LABELS[k]}</option>
            ))}
          </select>
          <button
            className="sort-dir-btn"
            onClick={() => setSortDir(d => d === 'asc' ? 'desc' : 'asc')}
            title={sortDir === 'asc' ? '昇順' : '降順'}
          >
            {sortDir === 'asc' ? <IconSortAscending size={18} /> : <IconSortDescending size={18} />}
          </button>
        </div>
      </div>

      <div className="book-list">
        {books.length === 0 && (
          <p className="empty-msg">本がまだ登録されていません</p>
        )}
        {books.length > 0 && displayBooks.length === 0 && (
          <p className="empty-msg">「{searchQuery}」に一致する本が見つかりません</p>
        )}
        {sortBooks(displayBooks, sortKey, sortDir).map(book => {
          const progress = book.totalPages > 0 ? (book.currentPage / book.totalPages) * 100 : 0
          const isEditing = editingBookId === book.id
          return (
            <div key={book.id} className={`book-card${isEditing ? ' editing' : ''}`}>
              <div className="book-card-top">
                <div className="book-info">
                  {isEditing ? (
                    <div className="edit-form">
                      <div className="edit-row">
                        <div className="form-field">
                          <label>タイトル</label>
                          <input value={editForm.title} onChange={e => setEditForm(f => ({ ...f, title: e.target.value }))} autoFocus />
                        </div>
                        <div className="form-field">
                          <label>著者名</label>
                          <input value={editForm.author} onChange={e => setEditForm(f => ({ ...f, author: e.target.value }))} />
                        </div>
                      </div>
                      <div className="edit-row">
                        <div className="form-field">
                          <label>出版社</label>
                          <input value={editForm.publisher} onChange={e => setEditForm(f => ({ ...f, publisher: e.target.value }))} placeholder="任意" />
                        </div>
                        <div className="form-field">
                          <label>総ページ数</label>
                          <input type="number" min={0} value={editForm.totalPages || ''} onChange={e => setEditForm(f => ({ ...f, totalPages: Number(e.target.value) }))} />
                        </div>
                      </div>
                      <div className="form-field">
                        <label>ジャンル</label>
                        <select value={editForm.genre} onChange={e => setEditForm(f => ({ ...f, genre: e.target.value as Genre }))}>
                          {GENRES.map(g => <option key={g}>{g}</option>)}
                        </select>
                      </div>
                      <div className="edit-row">
                        <div className="form-field">
                          <label>ISBN</label>
                          <input value={editForm.isbn} onChange={e => { setEditForm(f => ({ ...f, isbn: e.target.value })); setEditErrors(p => ({ ...p, isbn: undefined })) }} placeholder="978-4-..." className={editErrors.isbn ? 'field-error' : ''} />
                          {editErrors.isbn && <span className="field-error-msg">{editErrors.isbn}</span>}
                        </div>
                        <div className="form-field">
                          <label>Cコード</label>
                          <input value={editForm.ccode} onChange={e => { setEditForm(f => ({ ...f, ccode: formatCcode(e.target.value) })); setEditErrors(p => ({ ...p, ccode: undefined })) }} placeholder="0193" className={editErrors.ccode ? 'field-error' : ''} />
                          {editErrors.ccode && <span className="field-error-msg">{editErrors.ccode}</span>}
                        </div>
                        <div className="form-field">
                          <label>NDC</label>
                          <input value={editForm.ndc} onChange={e => { setEditForm(f => ({ ...f, ndc: e.target.value })); setEditErrors(p => ({ ...p, ndc: undefined })) }} placeholder="913.6" className={editErrors.ndc ? 'field-error' : ''} />
                          {editErrors.ndc && <span className="field-error-msg">{editErrors.ndc}</span>}
                        </div>
                        <div className="form-field">
                          <label>文庫整理番号</label>
                          <input value={editForm.catalogNumber} onChange={e => { setEditForm(f => ({ ...f, catalogNumber: e.target.value })); setEditErrors(p => ({ ...p, catalogNumber: undefined })) }} placeholder="な-1-1" className={editErrors.catalogNumber ? 'field-error' : ''} />
                          {editErrors.catalogNumber && <span className="field-error-msg">{editErrors.catalogNumber}</span>}
                        </div>
                      </div>
                      <div className="form-field form-field-full">
                        <label>メモ</label>
                        <textarea
                          className="book-memo-input"
                          value={editForm.memo}
                          onChange={e => setEditForm(f => ({ ...f, memo: e.target.value }))}
                          placeholder="読書メモ・感想など（任意）"
                          rows={3}
                        />
                      </div>
                      <div className="edit-actions">
                        <button className="btn-primary" onClick={() => saveEdit(book)} disabled={!editForm.title.trim() || !editForm.author.trim()}>
                          <IconDeviceFloppy size={15} />保存
                        </button>
                        <button className="btn-ghost" onClick={() => setEditingBookId(null)}>
                          <IconX size={15} />キャンセル
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <span className={`status-badge ${book.status}`}>
                        {statusIcon(book.status)}
                        {STATUS_LABELS[book.status]}
                      </span>
                      <h3>{book.title}</h3>
                      {book.author && <p className="author">{formatAuthor(book.author)}{book.publisher ? ` / ${book.publisher}` : ''}</p>}
                    </>
                  )}
                </div>
                <div className="book-meta">
                  <span className="sessions-count">{book.sessions} セッション</span>
                  <div className="book-actions">
                    {!isEditing && (
                      <button className="btn-icon-ghost" onClick={() => startEdit(book)} title="編集">
                        <IconPencil size={15} />
                      </button>
                    )}
                    <button className="btn-danger-ghost" onClick={() => setDeleting(book)} title="削除">
                      <IconTrash size={16} />
                    </button>
                  </div>
                </div>
              </div>

              {!isEditing && <span className="genre-tag">{book.genre}</span>}

              {!isEditing && (
                <textarea
                  className="book-memo-inline"
                  value={memoInput[book.id] !== undefined ? memoInput[book.id] : (book.memo ?? '')}
                  onChange={e => setMemoInput(prev => ({ ...prev, [book.id]: e.target.value }))}
                  onBlur={() => {
                    const val = memoInput[book.id]
                    if (val !== undefined) {
                      if (val !== (book.memo ?? '')) onUpdate({ ...book, memo: val })
                      setMemoInput(prev => { const n = { ...prev }; delete n[book.id]; return n })
                    }
                  }}
                  placeholder="読書メモ・感想など..."
                />
              )}

              {!isEditing && book.totalPages > 0 && (
                <div className="progress-wrap">
                  <div className="progress-header">
                    <span>進捗</span>
                    <span
                      className="page-display"
                      onClick={() => { if (editingPageId !== book.id) { setEditingPageId(book.id); setPageInput(String(book.currentPage)) } }}
                    >
                      {editingPageId === book.id ? (
                        <input
                          className="page-input-inline"
                          type="number" min={0} max={book.totalPages}
                          value={pageInput}
                          onChange={e => setPageInput(e.target.value)}
                          onBlur={() => handlePageInput(book)}
                          onKeyDown={e => e.key === 'Enter' && handlePageInput(book)}
                          autoFocus
                        />
                      ) : (
                        <span className="page-current">{book.currentPage}</span>
                      )}
                      {' / '}{book.totalPages}p
                    </span>
                  </div>
                  <div className="progress-bar-track">
                    <div className="progress-bar-fill" style={{ width: `${progress}%` }} />
                    <span
                      className="progress-bar-label"
                      style={{ color: progress >= 45 ? '#fff' : 'var(--accent)' }}
                    >
                      {Math.round(progress)}%
                    </span>
                    <input
                      type="range" min={0} max={book.totalPages}
                      value={book.currentPage}
                      onChange={e => handlePageSlider(book, Number(e.target.value))}
                      className="progress-slider"
                    />
                  </div>
                </div>
              )}

              {!isEditing && (
                <div className="status-select-row">
                  <StatusPicker value={book.status} onChange={s => onUpdate({ ...book, status: s })} />
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
