import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, within } from '@testing-library/react'
import AllNotes from '../components/AllNotes'

vi.mock('../lib/shareImage', () => ({ drawNoteImage: vi.fn(async () => new Blob(['png'])) }))
import type { Book, ReadingNote, Session } from '../types'

const book = (id: string, title: string): Book =>
  ({ id, title, author: '著者', totalPages: 100, currentPage: 0, genre: '小説', status: 'reading' } as Book)

const T = (d: number, h = 12, m = 0) => new Date(2026, 11, d, h, m).toISOString()

const note = (id: string, body: string, extra: Partial<ReadingNote> = {}): ReadingNote =>
  ({ id, bookId: 'b1', body, createdAt: T(10), updatedAt: T(10), ...extra })

const books = [book('b1', '三四郎'), book('b2', 'こころ')]

function setup(notes: ReadingNote[], sessions: Session[] = []) {
  const onOpenBook = vi.fn()
  const r = render(<AllNotes books={books} notes={notes} sessions={sessions} onOpenBook={onOpenBook} />)
  return { ...r, onOpenBook }
}

const cards = (c: HTMLElement) => c.querySelectorAll('.all-note')
const type = (value: string) => fireEvent.change(screen.getByRole('searchbox', { name: 'メモを探す' }), { target: { value } })
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }) })
afterEach(() => { vi.useRealTimers() })

describe('AllNotes: すべてのメモ（Issue #230）', () => {
  it('全部の本のメモを新しい順に、日付の見出しつきで出す', () => {
    const { container } = setup([
      note('a', '古いメモ', { createdAt: T(9) }),
      note('b', '新しいメモ', { bookId: 'b2', createdAt: T(11) }),
      note('c', 'まんなか', { createdAt: T(10) }),
    ])
    expect([...cards(container)].map(e => e.textContent)).toEqual([
      expect.stringContaining('新しいメモ'), expect.stringContaining('まんなか'), expect.stringContaining('古いメモ'),
    ])
    expect(screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent)).toEqual(['12月11日', '12月10日', '12月9日'])
    expect(within(cards(container)[0] as HTMLElement).getByRole('button', { name: 'こころ' })).toBeInTheDocument()
    expect(screen.getByText('全部で 3 件')).toBeInTheDocument()
  })

  it('今年でない日は年も出す', () => {
    setup([note('a', 'x', { createdAt: new Date(2020, 0, 5, 12).toISOString() })])
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('2020年1月5日')
  })

  it('メモがないときは「まだメモがありません」', () => {
    setup([])
    expect(screen.getByText('まだメモがありません')).toBeInTheDocument()
  })

  it('打って0.2秒たつと結果が変わり、件数と色付けが出る', () => {
    const { container } = setup([note('a', '漱石の友情'), note('b', 'ほかの話')])
    type('友情')
    wait(100)
    expect(cards(container)).toHaveLength(2)
    wait(100)
    expect(cards(container)).toHaveLength(1)
    expect(screen.getByText('全部で 1 件')).toBeInTheDocument()
    expect(container.querySelector('mark.note-hit')?.textContent).toBe('友情')
  })

  it('変換中は結果を変えない', () => {
    const { container } = setup([note('a', '漱石の友情'), note('b', 'ほかの話')])
    const box = screen.getByRole('searchbox', { name: 'メモを探す' })
    fireEvent.compositionStart(box)
    type('友情')
    wait(500)
    expect(cards(container)).toHaveLength(2)
    fireEvent.compositionEnd(box)
    wait(200)
    expect(cards(container)).toHaveLength(1)
  })

  it('合わないときは「見つかりませんでした」', () => {
    setup([note('a', '漱石の友情')])
    type('存在しない言葉')
    wait(200)
    expect(screen.getByText('見つかりませんでした')).toBeInTheDocument()
  })

  it('★だけ・タグで絞れる', () => {
    const { container } = setup([note('a', 'x #名言', { starred: true }), note('b', 'y #名言'), note('c', 'z')])
    const bar = screen.getByRole('group', { name: 'メモの絞り込み' })
    fireEvent.click(within(bar).getByRole('button', { name: '★だけ' }))
    expect(cards(container)).toHaveLength(1)
    fireEvent.click(within(bar).getByRole('button', { name: '#名言' }))
    expect(cards(container)).toHaveLength(2)
    expect(within(bar).getByRole('button', { name: '#名言' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(bar).getByRole('button', { name: 'すべて' }))
    expect(cards(container)).toHaveLength(3)
  })

  it('31件以上は30件ずつ出し、もっと見るで足し、言葉を変えると30件に戻る', () => {
    const notes = Array.from({ length: 35 }, (_, i) => note(`n${i}`, `メモ ${i}`, { createdAt: T(10, 0, i) }))
    const { container } = setup(notes)
    expect(cards(container)).toHaveLength(30)
    expect(screen.getByText('全部で 35 件')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'もっと見る' }))
    expect(cards(container)).toHaveLength(35)
    expect(screen.queryByRole('button', { name: 'もっと見る' })).toBeNull()
    type('メモ')
    wait(200)
    expect(cards(container)).toHaveLength(30)
  })

  it('本の名前を押すと onOpenBook にその本の id を渡す', () => {
    const { onOpenBook } = setup([note('a', 'x', { bookId: 'b2' })])
    fireEvent.click(screen.getByRole('button', { name: 'こころ' }))
    expect(onOpenBook).toHaveBeenCalledWith('b2', expect.anything())
  })

  it('ページは、メモのページか、その回の読み終えたページを出す', () => {
    const sessions: Session[] = [{ id: 's1', bookId: 'b1', bookTitle: '三四郎', date: '2026-12-10', duration: 25, endPage: 88 }]
    const { container } = setup([note('a', 'x', { page: 12 }), note('b', 'y', { sessionId: 's1', createdAt: T(9) })], sessions)
    expect(cards(container)[0].textContent).toContain('p.12')
    expect(cards(container)[1].textContent).toContain('p.88')
  })
})

describe('AllNotes: 打っている間の重さ（Issue #230 のレビュー）', () => {
  it('打っている間（0.2 秒たつまで）は、メモの表示を作り直さない', async () => {
    vi.resetModules()
    const renders = vi.fn()
    vi.doMock('../components/NoteView', () => ({ default: (p: { body: string }) => { renders(p.body); return <p>{p.body}</p> } }))
    const { default: Fresh } = await import('../components/AllNotes')
    render(<Fresh books={books} notes={[note('a', '漱石の友情'), note('b', 'ほかの話')]} sessions={[]} onOpenBook={vi.fn()} />)
    renders.mockClear()
    type('友')
    type('友情')
    expect(renders).not.toHaveBeenCalled()
    vi.doUnmock('../components/NoteView')
  })
})

describe('メモを画像で共有する（Issue #274）', () => {
  it('メモの「共有」を押すと、共有の画面が開く', () => {
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    setup([note('n1', '> 言葉', { bookId: 'b1', createdAt: T(10) })])
    fireEvent.click(screen.getByRole('button', { name: '『三四郎』のメモを共有' }))
    expect(screen.getByRole('dialog', { name: 'メモを共有' })).toBeInTheDocument()
  })

  it('共有のボタンの読み上げ名に、本の名前を入れる（#280）', () => {
    setup([note('n1', '> 言葉', { createdAt: T(10) }), note('n2', 'メモ', { bookId: 'b2', createdAt: T(11) })])
    expect(screen.getByRole('button', { name: '『三四郎』のメモを共有' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '『こころ』のメモを共有' })).toBeInTheDocument()
  })
})

describe('AllNotes: 本へのつながり（Issue #232）', () => {
  it('メモの [[名前]] を押すと、その本を開く', () => {
    const { onOpenBook } = setup([note('a', '→[[こころ]]と似ている')])
    fireEvent.click(screen.getByRole('button', { name: '本『こころ』を開く' }))
    expect(onOpenBook).toHaveBeenCalledWith('b2', expect.anything())
  })

describe('AllNotes（#272）', () => {
  const many = () => Array.from({ length: 35 }, (_, i) => note(`n${i}`, `メモ ${i}`, { createdAt: T(10, 0, i) }))

  it('前に打った言葉に戻しても、もっと見るで出した数はよみがえらない', () => {
    const { container } = setup(many())
    fireEvent.click(screen.getByRole('button', { name: 'もっと見る' }))
    expect(cards(container)).toHaveLength(35)
    type('メモ')
    wait(200)
    type('')
    wait(200)
    expect(cards(container)).toHaveLength(30)
  })

  it('末尾に空白を足しただけでは、30 件に戻さない', () => {
    const { container } = setup(many())
    type('メモ')
    wait(200)
    fireEvent.click(screen.getByRole('button', { name: 'もっと見る' }))
    expect(cards(container)).toHaveLength(35)
    type('メモ ')
    wait(200)
    expect(cards(container)).toHaveLength(35)
  })

  it('タグがなくなったら絞り込みも外れ、同じタグがまた出てもひとりでには効かない', () => {
    const onOpenBook = vi.fn()
    const notes = [note('a', 'x #名言'), note('b', 'y')]
    const r = render(<AllNotes books={books} notes={notes} sessions={[]} onOpenBook={onOpenBook} />)
    const bar = () => screen.getByRole('group', { name: 'メモの絞り込み' })
    fireEvent.click(within(bar()).getByRole('button', { name: '#名言' }))
    r.rerender(<AllNotes books={books} notes={[note('b', 'y')]} sessions={[]} onOpenBook={onOpenBook} />)
    r.rerender(<AllNotes books={books} notes={notes} sessions={[]} onOpenBook={onOpenBook} />)
    expect(within(bar()).getByRole('button', { name: 'すべて' })).toHaveAttribute('aria-pressed', 'true')
    expect(cards(r.container)).toHaveLength(2)
  })

  it('メモの中の全角のタグを押しても、帯の同じタグで絞り込む', () => {
    const { container } = setup([note('a', 'x #AI', { createdAt: T(11) }), note('b', 'y #ａｉ'), note('c', 'z')])
    fireEvent.click(within(cards(container)[1] as HTMLElement).getByRole('button', { name: 'タグ ａｉ' }))
    const bar = screen.getByRole('group', { name: 'メモの絞り込み' })
    expect(within(bar).getByRole('button', { name: '#AI' })).toHaveAttribute('aria-pressed', 'true')
    expect(cards(container)).toHaveLength(2)
  })

  it('変換が終わったときは、欄の文字を使う', () => {
    setup([note('a', '海の話'), note('b', '山の話')])
    const box = screen.getByRole('searchbox', { name: 'メモを探す' })
    fireEvent.compositionStart(box)
    fireEvent.change(box, { target: { value: '海' } })
    fireEvent.compositionEnd(box)
    wait(200)
    expect(document.querySelectorAll('.all-note')).toHaveLength(1)
  })

  it('本を開くときに、いまのスクロールの位置を渡し、戻ったときに戻す', () => {
    const root = document.createElement('div')
    root.id = 'root'
    document.body.appendChild(root)
    root.scrollTop = 420
    const { onOpenBook } = setup([note('a', 'x', { bookId: 'b2' })])
    fireEvent.click(screen.getByRole('button', { name: 'こころ' }))
    const memory = onOpenBook.mock.calls[0][1]
    expect(memory.scrollTop).toBe(420)
    root.scrollTop = 0
    render(<AllNotes books={books} notes={[note('a', 'x', { bookId: 'b2' })]} sessions={[]} onOpenBook={vi.fn()} initial={memory} />)
    expect(root.scrollTop).toBe(420)
    root.remove()
  })
})
})
