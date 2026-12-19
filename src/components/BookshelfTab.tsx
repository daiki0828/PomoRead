import { useState, useRef, useEffect, useCallback } from 'react'
import {
  IconPlus,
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
import type { Book, BookStatus, Genre, ReadingNote, Session } from '../types'
import { searchSuggestions, searchAuthors, searchPublishers, searchBooksBy, addUserSuggestion, readingOf, isBuiltinBook, mergeNames, SUGGEST_TOTAL_LIMIT, type SuggestBook } from '../suggestBooks'
import { SuggestList, useSuggest, nameOrBookItems, type NameOrBook } from './SuggestList'
import { useNdlSearch } from '../hooks/useNdlSearch'
import { mergeWithNdl, rankNdlBooks, appendSuggestions } from '../lib/ndlSuggest'
import { useServerSuggest } from '../hooks/useServerSuggest'
import { rememberPick, holdRecentPicks, releaseRecentPicks } from '../lib/recentPicks'
import { registerSuggestBook } from '../lib/db'
import { useAuth } from '../auth/AuthContext'
import { validateBookFields, hasErrors, formatCcode } from '../lib/validate'
import type { FieldErrors } from '../lib/validate'
import { onReadingsUpdated } from '../lib/japanese'
import { normalize } from '../suggestBooks'
import HelpModal from './HelpModal'
import ConfirmDialog from './ConfirmDialog'
import { autoStatus } from '../lib/progress'

const BOOKSHELF_HELP = [
  {
    icon: <IconPlus size={18} />,
    title: '本の追加',
    desc: 'タイトルと著者名を入力して「＋」ボタンで登録。Enterキーでも追加できます',
    detail: 'タイトルと著者名を入力して「＋」ボタン（またはEnterキー）で本を登録します。有名な作品はタイトル入力中に候補が自動表示されます。選択すると著者・ジャンルが自動入力されます。入力が少し止まると、国立国会図書館サーチで見つかった本も候補の下に出ます（ページ数・ISBN も入ります）。',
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
    detail: '各本には「読みたい」「読書中」「読了」の3つのステータスがあります。本のカードを押して開く詳しい画面の3つのボタンで変更できます。ページを記録すると自動で「読書中」に、総ページ数まで進めると「読了」になります。タイマーで使用できるのは「読みたい」と「読書中」の本のみです。',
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
    detail: '本棚上部の並び替えの欄で、登録日・タイトル・セッション数・進捗（ページ）の4種類のキーを選べます。となりの向きのボタンで昇順・降順が切り替わります。',
    image: <img src="/help/bookshelf-sort.svg" width="280" height="160" alt="" />,
  },
  {
    icon: <IconPencil size={18} />,
    title: '本の詳しい画面と読書ノート',
    desc: '本のカードを押すと、本のメモと、集中した回ごとの読書ノートを見られます。直すときは「編集」を押します',
    detail: '本のカード（ページの操作のほか）を押すと、その本の詳しい画面が開きます。本全体の感想を書く「本のメモ」と、集中した回ごとに読んだページとメモが並ぶ「読書ノート」があります。読書ノートは、はじめは「読む」で、メモのある回だけが並びます（チェック・★・共有はこのままできます）。見出しの横の「編集」を押すと、メモのない回も並び、回ごとの「ページを入れる」「ページを直す」で何ページまで読んだかをあとから入れたり直したりできます（いちばん新しい回なら、本のいまのページも変わります。本棚で動かしたページは戻しません）。「メモを足す」「直す」「消す」と章も編集のときにでき、「完了」で書いているメモも保存して読むに戻ります。一番下の「この本のメモを足す」は、読むのときも使え、集中と関係のないメモを書けます。見出し・太字・箇条書き・チェックリスト・マーカー・引用などの書式と、[[本の名前]] でほかの本へのつながりも使えます。編集と削除もこの画面からできます。「‹ 本棚」で一覧に戻ります。',
    image: <img src="/help/bookshelf-memo.svg" width="280" height="160" alt="" />,
  },
  {
    icon: <IconBookmark size={18} />,
    title: 'すべてのメモと検索',
    desc: '上の「本｜メモ」の「メモ」で、全部の本のメモを新しい順に見て、探せます',
    detail: '本棚の上の「本｜メモ」で「メモ」を選ぶと、全部の本のメモが日付ごとに新しい順で並びます。検索欄では、本文・本の名前・著者名・章の言葉で探せます（空白で区切ると「かつ」、#から始めるとタグ）。★だけやタグでも絞れます。メモを押すとその本の詳しい画面が開き、「‹ 本棚」で戻ると探した言葉はそのまま残ります。',
    image: <img src="/help/bookshelf-all-notes.svg" width="280" height="160" alt="" />,
  },
  {
    icon: <IconDeviceFloppy size={18} />,
    title: '書き出しと画像で共有',
    desc: 'メモを Obsidian・Notion 向けに書き出したり、引用や一言を画像にして共有できます',
    detail: '本の詳しい画面と「メモ」の「書き出す」で、いま絞っているメモを Obsidian 向け（本ごとのファイル）か Notion 向けの文章にして、コピーかファイルに保存できます。メモの「共有」では、メモの中の引用（本の言葉）か、自分の一言（60文字まで）を、縦長・横長の画像にして共有できます。',
    image: <img src="/help/bookshelf-export-share.svg" width="280" height="160" alt="" />,
  },
  {
    icon: <IconCheck size={18} />,
    title: '読み終えたら感想を書く',
    desc: '読了にすると、読書ノートを読み返しながら本全体の感想を書けます',
    detail: '本を読了にすると出るお祝いの画面と、読了の本の詳しい画面の「感想を書く」で開きます。上で読書ノートを章ごとに古い順で読み返し（章はたたんだり開いたりでき、★だけにも絞れます）、下で本全体の感想を書きます。感想は「本のメモ」に入り、閉じるときにも保存されます。',
    image: <img src="/help/bookshelf-reflection.svg" width="280" height="160" alt="" />,
  },
]

const GENRES: Genre[] = ['小説', 'ビジネス', '自己啓発', '技術', '歴史', 'その他']
const STATUS_LABELS: Record<BookStatus, string> = {
  want: '読みたい',
  reading: '読書中',
  done: '読了',
}

import { formatAuthor } from '../lib/format'
import { clearDraft } from '../lib/noteDrafts'
import BookDetail from './BookDetail'
import AllNotes, { type AllNotesMemory } from './AllNotes'
import StatusPicker from './StatusPicker'

interface Props {
  books: Book[]
  onAdd: (book: Book) => void
  onUpdate: (book: Book) => void
  onDelete: (id: string) => void
  /** 本の詳しい画面の読書ノートに使う（Issue #223） */
  sessions?: Session[]
  notes?: ReadingNote[]
  onSaveNote?: (note: ReadingNote) => void
  onDeleteNote?: (id: string) => void
  onSetPage?: (sessionId: string, endPage: number) => void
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

type EditForm = { title: string; author: string; publisher: string; totalPages: number; genre: Genre; isbn: string; ccode: string; catalogNumber: string; ndc: string }

function renderBook(s: SuggestBook) {
  return (
    <>
      <span className="suggest-title">{s.title}</span>
      <span className="suggest-meta">{formatAuthor(s.author)}{s.publisher ? ` / ${s.publisher}` : ''}{s.fromNdl && s.totalPages ? ` / ${s.totalPages} ページ` : ''}</span>
    </>
  )
}

function renderNameOrBook(item: NameOrBook<SuggestBook>) {
  return item.kind === 'name' ? <span className="suggest-title">{item.name}</span> : renderBook(item.book)
}

// notes を渡さないときの空の一覧。描くたびに新しい配列にならないよう外に置く（#272）
const NO_NOTES: ReadingNote[] = []

export default function BookshelfTab({ books, onAdd, onUpdate, onDelete, sessions = [], notes = NO_NOTES, onSaveNote = () => {}, onDeleteNote = () => {}, onSetPage }: Props) {
  const { user } = useAuth()
  const [showHelp, setShowHelp] = useState(false)
  // 削除しようとしている本（確認画面を出している間だけ入る）
  const [deleting, setDeleting] = useState<Book | null>(null)
  const [addErrors, setAddErrors] = useState<FieldErrors>({})
  const [editErrors, setEditErrors] = useState<FieldErrors>({})
  const [editingBookId, setEditingBookId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<EditForm>({ title: '', author: '', publisher: '', totalPages: 0, genre: 'その他', isbn: '', ccode: '', catalogNumber: '', ndc: '' })
  const [quickTitle, setQuickTitle] = useState('')
  const [showDetails, setShowDetails] = useState(false)
  const [details, setDetails] = useState(emptyDetails)
  const [sortKey, setSortKey] = useState<SortKey>('created')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const [filterStatus, setFilterStatus] = useState<BookStatus | 'all'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [editingPageId, setEditingPageId] = useState<string | null>(null)
  const [pageInput, setPageInput] = useState('')
  // 詳しい画面を開いている本
  const [openBookId, setOpenBookId] = useState<string | null>(null)
  // 本棚の「本｜メモ」の切り替え（Issue #230）。本棚を開くといつも「本」から
  const [view, setView] = useState<'books' | 'notes'>('books')
  // 「メモ」で探した言葉などは、本の詳しい画面から戻ったときに元に戻す
  const [notesMemory, setNotesMemory] = useState<AllNotesMemory | undefined>(undefined)
  const openFromNotes = useCallback((bookId: string, m: AllNotesMemory) => { setNotesMemory(m); setOpenBookId(bookId) }, [])
  // サジェストは入力欄ごとに分ける（タイトル・著者名・出版社）
  const titleSuggest = useSuggest<SuggestBook>()
  // 著者名・出版社の欄には、名前の候補と、その名前の本の候補を出す
  const authorSuggest = useSuggest<NameOrBook<SuggestBook>>()
  const publisherSuggest = useSuggest<NameOrBook<SuggestBook>>()
  const NAME_LIMIT = 3
  // 本の候補は、ほかの欄に入力済みの著者名・出版社でしぼる（著者名を先に入れたら、その著者の本だけを出す）
  const titleItems = (q: string, d: { author: string; publisher: string } = details) => searchSuggestions(q, { author: d.author, publisher: d.publisher })
  // 名前の行: 端末で見つけた名前のあとに、サーバーから届いた本の名前を足す（文字を打ったときだけ。#253 の直し）
  const authorNames = (q: string, books: SuggestBook[]) => (q.trim() ? mergeNames(searchAuthors(q), books, 'author') : []).slice(0, NAME_LIMIT)
  const publisherNames = (q: string, books: SuggestBook[]) => (q.trim() ? mergeNames(searchPublishers(q), books, 'publisher') : []).slice(0, NAME_LIMIT)
  const authorItems = (q: string) => nameOrBookItems(searchAuthors(q).slice(0, NAME_LIMIT), searchBooksBy('author', q, { publisher: details.publisher }))
  const publisherItems = (q: string) => nameOrBookItems(searchPublishers(q).slice(0, NAME_LIMIT), searchBooksBy('publisher', q, { author: details.author }))
  const detailsFromSuggestion = useRef(false)
  // 本を追加したあと、タイトルの欄に戻すときは候補を出さない（追加した本の文字で一覧が開かないように）
  const skipFocusSuggest = useRef(false)
  // 欄を選んだら候補を出す。空の欄なら、ほかの欄に入力済みの著者名・出版社の本を出し（文字を打たなくても選べるように）、
  // 文字の入った欄に戻ったときは、その文字で出す（Issue #262）。候補から本を選んで全部の欄が埋まった直後は出さない
  const showOnFocus = () => !detailsFromSuggestion.current && !skipFocusSuggest.current
  const inputRef = useRef<HTMLInputElement>(null)

  // 読み方の辞書の読み込みが入力より遅れて終わったときも、入力中の文字でサジェストを出し直す（Issue #164）
  const quickTitleRef = useRef(quickTitle)
  useEffect(() => { quickTitleRef.current = quickTitle }, [quickTitle])
  const detailsRef = useRef(details)
  useEffect(() => { detailsRef.current = details }, [details])
  const showTitleSuggest = titleSuggest.show
  // 一覧を作り直す処理は、届いた候補（サーバー・国立国会図書館）を使うので、それらを読んだあとで決める（下の titleRebuildRef）
  const titleRebuildRef = useRef<() => void>(() => {})
  // 欄に入ったときに覚えた「前に選んだ本」は、本棚の画面を閉じたら手放す（#254）
  useEffect(() => releaseRecentPicks, [])
  useEffect(() => onReadingsUpdated(() => titleRebuildRef.current()), [])

  // 国立国会図書館サーチ（Issue #234）: タイトルの欄に打っている間だけ、入力が止まったら探す（2 文字から）。
  // 欄が空のまま入ったときもオンにし、ほかの欄の文字でサーバーの候補を出す（#253 の直し）。
  // 欄から離れた・Escape で閉じた・候補を選んだ・追加したら止める（打ち直せばまた探す）
  const [ndlActive, setNdlActive] = useState(false)
  // 日本語を変換している間は、止まっても国立国会図書館にたずねない（確定してからたずねる。Issue #250）
  const [titleComposing, setTitleComposing] = useState(false)
  const ndl = useNdlSearch(quickTitle, details.author, ndlActive && !titleComposing, !!user)
  // 本の候補の表（サーバー、Issue #253）: 入力が 0.3 秒止まったら探す。ログインしている人だけ（ほかの人は表を読めない）。
  // 届いた本は、端末の候補の下に足す（上の行は動かさない）。国立国会図書館サーチの本は、さらにその下
  const loggedIn = !!user
  const titleServer = useServerSuggest(quickTitle, 'title', { author: details.author, publisher: details.publisher }, ndlActive && loggedIn)
  const [authorServerOn, setAuthorServerOn] = useState(false)
  const [publisherServerOn, setPublisherServerOn] = useState(false)
  const authorServer = useServerSuggest(details.author, 'author', { publisher: details.publisher }, authorServerOn && loggedIn)
  const publisherServer = useServerSuggest(details.publisher, 'publisher', { author: details.author }, publisherServerOn && loggedIn)
  const replaceTitleSuggest = titleSuggest.replace
  useEffect(() => {
    if (titleServer.books.length === 0 && ndl.books.length === 0) return
    const d = detailsRef.current
    const q = quickTitleRef.current
    const local = searchSuggestions(q, { author: d.author, publisher: d.publisher })
    replaceTitleSuggest(mergeWithNdl(appendSuggestions(local, titleServer.books), rankNdlBooks(q, ndl.books)))
  }, [titleServer.books, ndl.books, replaceTitleSuggest])
  const replaceAuthorSuggest = authorSuggest.replace
  useEffect(() => {
    if (authorServer.books.length === 0) return
    const d = detailsRef.current
    const books = appendSuggestions(searchBooksBy('author', d.author, { publisher: d.publisher }), authorServer.books, SUGGEST_TOTAL_LIMIT)
    replaceAuthorSuggest(nameOrBookItems(authorNames(d.author, authorServer.books), books))
  }, [authorServer.books, replaceAuthorSuggest])
  const replacePublisherSuggest = publisherSuggest.replace
  useEffect(() => {
    if (publisherServer.books.length === 0) return
    const d = detailsRef.current
    const books = appendSuggestions(searchBooksBy('publisher', d.publisher, { author: d.author }), publisherServer.books, SUGGEST_TOTAL_LIMIT)
    replacePublisherSuggest(nameOrBookItems(publisherNames(d.publisher, publisherServer.books), books))
  }, [publisherServer.books, replacePublisherSuggest])
  // 届いている候補（サーバー・国立国会図書館）も含めて一覧を作る。変換の確定や読みの辞書の読み込みで一覧を出し直すとき、
  // 端末の候補だけで出し直して、届いた候補が消えないようにする（Issue #253）
  const titleWithFetched = (q: string, d: { author: string; publisher: string } = details) =>
    mergeWithNdl(appendSuggestions(titleItems(q, d), titleServer.books), rankNdlBooks(q, ndl.books))
  const authorWithFetched = (q: string) =>
    nameOrBookItems(authorNames(q, authorServer.books), appendSuggestions(searchBooksBy('author', q, { publisher: details.publisher }), authorServer.books, SUGGEST_TOTAL_LIMIT))
  const publisherWithFetched = (q: string) =>
    nameOrBookItems(publisherNames(q, publisherServer.books), appendSuggestions(searchBooksBy('publisher', q, { author: details.author }), publisherServer.books, SUGGEST_TOTAL_LIMIT))
  useEffect(() => {
    // 閉じた一覧（欄から離れた・Escape・選んだ・追加した）は開き直さない
    titleRebuildRef.current = () => {
      const q = quickTitleRef.current
      if (ndlActive && q.trim()) showTitleSuggest(titleWithFetched(q, detailsRef.current))
    }
  })

  const titleFooter = ndl.status === 'loading' ? '探しています…'
    : ndl.status === 'busy' ? '国立国会図書館サーチが混んでいるため、いまは探せません。少し待ってから打ち直してください'
    : ndl.status === 'failed' ? '国立国会図書館サーチにつながりませんでした'
    : titleSuggest.items.some(b => b.fromNdl) ? '国立国会図書館サーチの情報を含みます' : undefined

  const handleTitleChange = (value: string) => {
    setNdlActive(true)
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
    rememberPick(s)
    setQuickTitle(s.title)
    setNdlActive(false)
    setAuthorServerOn(false)
    setPublisherServerOn(false)
    setDetails(prev => ({ ...prev, author: s.author, publisher: s.publisher ?? '', genre: s.genre as Genre, totalPages: s.totalPages ?? prev.totalPages, isbn: s.isbn ?? prev.isbn, ccode: s.ccode ?? prev.ccode, catalogNumber: s.catalogNumber ?? prev.catalogNumber, ndc: s.ndc ?? prev.ndc }))
    setShowDetails(true)
    detailsFromSuggestion.current = true
    titleSuggest.clear()
    inputRef.current?.focus()
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Escape で閉じたら、探している途中の問い合わせもやめる（あとから届いた結果で開き直さないように）
    if ((e.key === 'Escape' || e.key === 'Enter') && !e.nativeEvent.isComposing) setNdlActive(false)
    if (titleSuggest.handleKey(e, applySuggestion, handleSubmit)) return
    if (e.key === 'Enter') handleSubmit()
  }

  const handleAuthorChange = (value: string) => {
    setDetails(d => ({ ...d, author: value }))
    setAuthorServerOn(true)
    authorSuggest.show(authorItems(value))
  }
  const applyAuthor = (item: NameOrBook<SuggestBook>) => {
    authorSuggest.clear()
    setAuthorServerOn(false)
    if (item.kind === 'book') applySuggestion(item.book)
    else setDetails(d => ({ ...d, author: item.name }))
  }

  const handlePublisherChange = (value: string) => {
    setDetails(d => ({ ...d, publisher: value }))
    setPublisherServerOn(true)
    publisherSuggest.show(publisherItems(value))
  }
  const applyPublisher = (item: NameOrBook<SuggestBook>) => {
    publisherSuggest.clear()
    setPublisherServerOn(false)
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
      // 次に打ったとき、いちばん上に出す（Issue #253）
      rememberPick(suggestion)
      if (user) {
        // アプリに入っている本も関数に送り、選ばれた回数を数える。関数を呼べないときは候補の表に入れない（Issue #253）
        registerSuggestBook(suggestion, { builtin: isBuiltinBook(suggestion) }).catch(() => {})
      } else {
        addUserSuggestion(suggestion)
      }
    }
    onAdd(book)
    setQuickTitle('')
    setNdlActive(false)
    setAuthorServerOn(false)
    setPublisherServerOn(false)
    setAddErrors({})
    setDetails(emptyDetails)
    setShowDetails(false)
    titleSuggest.clear()
    authorSuggest.clear()
    skipFocusSuggest.current = true
    inputRef.current?.focus()
    skipFocusSuggest.current = false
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
    setEditForm({ title: book.title, author: book.author, publisher: book.publisher ?? '', totalPages: book.totalPages, genre: book.genre, isbn: book.isbn ?? '', ccode: book.ccode ?? '', catalogNumber: book.catalogNumber ?? '', ndc: book.ndc ?? '' })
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

  const deleteDialog = deleting && (
    // 本を消しても、読書の記録（sessions）は本の題名を持ったまま残る。読書ノートのメモは一緒に消える
    <ConfirmDialog
      message={`『${deleting.title}』を削除しますか？読書の記録は残ります。読書ノートのメモは消えます。`}
      confirmLabel="削除"
      danger
      requireReason={false}
      onConfirm={() => { clearDraft(deleting.id); onDelete(deleting.id); setDeleting(null); setOpenBookId(null); setEditingBookId(null) }}
      onCancel={() => setDeleting(null)}
    />
  )

  const openBook = openBookId ? books.find(b => b.id === openBookId) : undefined
  if (openBook) {
    const editing = editingBookId === openBook.id
    return (
      <div className="bookshelf-tab">
        {deleteDialog}
        <BookDetail
          key={openBook.id}
          book={openBook}
          sessions={sessions}
          notes={notes}
          books={books}
          onOpenBook={id => { setOpenBookId(id); setEditingBookId(null) }}
          onBack={() => { setOpenBookId(null); setEditingBookId(null) }}
          onUpdate={onUpdate}
          onDelete={() => setDeleting(openBook)}
          onEdit={() => startEdit(openBook)}
          editSlot={editing ? (
                <div className="edit-form">
                  <div className="edit-row">
                    <div className="form-field">
                      <label htmlFor="edit-title">タイトル</label>
                      <input id="edit-title" value={editForm.title} onChange={e => setEditForm(f => ({ ...f, title: e.target.value }))} autoFocus />
                    </div>
                    <div className="form-field">
                      <label htmlFor="edit-author">著者名</label>
                      <input id="edit-author" value={editForm.author} onChange={e => setEditForm(f => ({ ...f, author: e.target.value }))} />
                    </div>
                  </div>
                  <div className="edit-row">
                    <div className="form-field">
                      <label htmlFor="edit-publisher">出版社</label>
                      <input id="edit-publisher" value={editForm.publisher} onChange={e => setEditForm(f => ({ ...f, publisher: e.target.value }))} placeholder="任意" />
                    </div>
                    <div className="form-field">
                      <label htmlFor="edit-total">総ページ数</label>
                      <input id="edit-total" type="number" min={0} value={editForm.totalPages || ''} onChange={e => setEditForm(f => ({ ...f, totalPages: Number(e.target.value) }))} />
                    </div>
                  </div>
                  <div className="form-field">
                    <label htmlFor="edit-genre">ジャンル</label>
                    <select id="edit-genre" value={editForm.genre} onChange={e => setEditForm(f => ({ ...f, genre: e.target.value as Genre }))}>
                      {GENRES.map(g => <option key={g}>{g}</option>)}
                    </select>
                  </div>
                  <div className="edit-row">
                    <div className="form-field">
                      <label htmlFor="edit-isbn">ISBN</label>
                      <input id="edit-isbn" value={editForm.isbn} onChange={e => { setEditForm(f => ({ ...f, isbn: e.target.value })); setEditErrors(p => ({ ...p, isbn: undefined })) }} placeholder="978-4-..." className={editErrors.isbn ? 'field-error' : ''} />
                      {editErrors.isbn && <span className="field-error-msg">{editErrors.isbn}</span>}
                    </div>
                    <div className="form-field">
                      <label htmlFor="edit-ccode">Cコード</label>
                      <input id="edit-ccode" value={editForm.ccode} onChange={e => { setEditForm(f => ({ ...f, ccode: formatCcode(e.target.value) })); setEditErrors(p => ({ ...p, ccode: undefined })) }} placeholder="0193" className={editErrors.ccode ? 'field-error' : ''} />
                      {editErrors.ccode && <span className="field-error-msg">{editErrors.ccode}</span>}
                    </div>
                    <div className="form-field">
                      <label htmlFor="edit-ndc">NDC</label>
                      <input id="edit-ndc" value={editForm.ndc} onChange={e => { setEditForm(f => ({ ...f, ndc: e.target.value })); setEditErrors(p => ({ ...p, ndc: undefined })) }} placeholder="913.6" className={editErrors.ndc ? 'field-error' : ''} />
                      {editErrors.ndc && <span className="field-error-msg">{editErrors.ndc}</span>}
                    </div>
                    <div className="form-field">
                      <label htmlFor="edit-catalog">文庫整理番号</label>
                      <input id="edit-catalog" value={editForm.catalogNumber} onChange={e => { setEditForm(f => ({ ...f, catalogNumber: e.target.value })); setEditErrors(p => ({ ...p, catalogNumber: undefined })) }} placeholder="な-1-1" className={editErrors.catalogNumber ? 'field-error' : ''} />
                      {editErrors.catalogNumber && <span className="field-error-msg">{editErrors.catalogNumber}</span>}
                    </div>
                  </div>
                  <div className="edit-actions">
                    <button className="btn-primary" onClick={() => saveEdit(openBook)} disabled={!editForm.title.trim() || !editForm.author.trim()}>
                      <IconDeviceFloppy size={15} />保存
                    </button>
                    <button className="btn-ghost" onClick={() => setEditingBookId(null)}>
                      <IconX size={15} />キャンセル
                    </button>
                  </div>
                </div>
          ) : undefined}
          onSaveNote={onSaveNote}
          onDeleteNote={onDeleteNote}
          onSetPage={onSetPage}
        />
      </div>
    )
  }

  const viewSwitch = (
    <div className="bookshelf-view-switch" role="group" aria-label="表示の切り替え">
      <button type="button" aria-pressed={view === 'books'} onClick={() => setView('books')}>本</button>
      <button type="button" aria-pressed={view === 'notes'} onClick={() => setView('notes')}>メモ</button>
    </div>
  )
  const helpRow = (
    <div className="tab-help-row">
      <button className="help-btn" onClick={() => setShowHelp(true)}>
        <IconQuestionMark size={15} />
        使い方
      </button>
    </div>
  )

  if (view === 'notes') {
    return (
      <div className="bookshelf-tab">
        {showHelp && <HelpModal title="本棚の使い方" items={BOOKSHELF_HELP} onClose={() => setShowHelp(false)} />}
        {helpRow}
        {viewSwitch}
        <AllNotes books={books} notes={notes} sessions={sessions} onOpenBook={openFromNotes} initial={notesMemory} />
      </div>
    )
  }

  return (
    <div className="bookshelf-tab">
      {showHelp && <HelpModal title="本棚の使い方" items={BOOKSHELF_HELP} onClose={() => setShowHelp(false)} />}
      {deleteDialog}
      {helpRow}
      {viewSwitch}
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
                onCompositionStart={() => setTitleComposing(true)}
                onCompositionEnd={e => { setTitleComposing(false); titleSuggest.show(titleWithFetched((e.target as HTMLInputElement).value)) }}
                onKeyDown={handleKeyDown}
                onFocus={() => { holdRecentPicks(); if (showOnFocus()) { setNdlActive(true); titleSuggest.show(quickTitle.trim() ? titleWithFetched(quickTitle) : titleItems('')) } }}
                onBlur={() => { setNdlActive(false); setTimeout(titleSuggest.clear, 150) }}
                placeholder="タイトル *"
                autoComplete="off"
              />
              <SuggestList
                items={titleSuggest.items}
                active={titleSuggest.active}
                onPick={applySuggestion}
                render={renderBook}
                footer={titleFooter}
              />
            </div>
            <input
              className="quick-add-input author-input"
              value={details.author}
              onChange={e => handleAuthorChange(e.target.value)}
              onCompositionEnd={e => authorSuggest.show(authorWithFetched((e.target as HTMLInputElement).value))}
              onKeyDown={e => {
                // 閉じたら、探している途中の問い合わせもやめる（あとから届いた候補で開き直さないように）
                if ((e.key === 'Escape' || e.key === 'Enter') && !e.nativeEvent.isComposing) setAuthorServerOn(false)
                if (!authorSuggest.handleKey(e, applyAuthor, handleSubmit) && e.key === 'Enter') handleSubmit()
              }}
              onFocus={() => { holdRecentPicks(); if (showOnFocus()) { setAuthorServerOn(true); authorSuggest.show(details.author.trim() ? authorWithFetched(details.author) : authorItems('')) } }}
              onBlur={() => { setAuthorServerOn(false); setTimeout(authorSuggest.clear, 150) }}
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
                onCompositionEnd={e => publisherSuggest.show(publisherWithFetched((e.target as HTMLInputElement).value))}
                onKeyDown={e => {
                  if ((e.key === 'Escape' || e.key === 'Enter') && !e.nativeEvent.isComposing) setPublisherServerOn(false)
                  publisherSuggest.handleKey(e, applyPublisher)
                }}
                onFocus={() => { holdRecentPicks(); if (showOnFocus()) { setPublisherServerOn(true); publisherSuggest.show(details.publisher.trim() ? publisherWithFetched(details.publisher) : publisherItems('')) } }}
                onBlur={() => { setPublisherServerOn(false); setTimeout(publisherSuggest.clear, 150) }}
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
          return (
            <div key={book.id} className="book-card">
              {/* 見出しで本を飛ばし読みできるように、読み上げ用の見出しを置く（ボタンの中の見出しは読み上げで見出しにならないため） */}
              <h3 className="sr-only">{book.title}</h3>
              {/* ページの操作のほかを押すと、本の詳しい画面を開く（Issue #223） */}
              <button type="button" className="book-card-open" onClick={() => setOpenBookId(book.id)} aria-label={`『${book.title}』を開く`}>
                <span className="book-card-top">
                  <span className="book-info">
                    <span className={`status-badge ${book.status}`}>
                      {statusIcon(book.status)}
                      {STATUS_LABELS[book.status]}
                    </span>
                    <span className="book-card-title">{book.title}</span>
                    {book.author && <span className="author">{formatAuthor(book.author)}{book.publisher ? ` / ${book.publisher}` : ''}</span>}
                  </span>
                  <span className="book-meta">
                    <span className="sessions-count">{book.sessions} セッション</span>
                  </span>
                </span>
                <span className="genre-tag">{book.genre}</span>
              </button>

              {book.totalPages > 0 && (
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
                          aria-label={`${book.title}のいまのページ`}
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
                      aria-label={`${book.title}のページ`}
                    />
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
