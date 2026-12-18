import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import BookDetail from '../components/BookDetail'
import type { Book, ReadingNote, Session } from '../types'

vi.mock('../lib/native', () => ({ nativeConfirm: vi.fn(), haptic: vi.fn() }))
vi.mock('../lib/shareImage', () => ({ drawNoteImage: vi.fn(async () => new Blob(['png'])) }))

const book = {
  id: 'b1', title: '星を継ぐもの', author: 'ホーガン', totalPages: 300, currentPage: 120,
  genre: '小説', status: 'reading', sessions: 2, createdAt: '2026-12-01', memo: '全体の感想',
} as Book
const T = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString()
const sessions: Session[] = [
  { id: 's1', bookId: 'b1', bookTitle: '星を継ぐもの', date: '2026-12-09', duration: 25, endedAt: T(9, 22, 10), endPage: 80 },
  { id: 's2', bookId: 'b1', bookTitle: '星を継ぐもの', date: '2026-12-10', duration: 25, endedAt: T(10, 21, 30), endPage: 120 },
  { id: 's3', bookId: 'b1', bookTitle: '星を継ぐもの', date: '2026-12-08', duration: 30 },
]
const notes: ReadingNote[] = [
  { id: 'n1', bookId: 'b1', sessionId: 's2', page: 120, body: '主人公が気づく\n- [ ] あとで調べる', createdAt: T(10, 21, 31), updatedAt: T(10, 21, 31) },
]

// 読書ノートの編集に入る（Issue #309。はじめは読むだけ）
const openNotebookEdit = () => fireEvent.click(screen.getByRole('button', { name: '読書ノートを編集' }))

function setup(over: { notes?: ReadingNote[]; read?: boolean } = {}) {
  const props = {
    onBack: vi.fn(), onUpdate: vi.fn(), onDelete: vi.fn(), onEdit: vi.fn(),
    onSaveNote: vi.fn(), onDeleteNote: vi.fn(),
  }
  render(<BookDetail book={book} sessions={sessions} notes={over.notes ?? notes} {...props} />)
  if (!over.read) openNotebookEdit()
  return props
}
const entries = () => screen.getAllByRole('article')

describe('本の詳しい画面', () => {
  it('「‹ 本棚」で戻る', () => {
    const p = setup()
    fireEvent.click(screen.getByRole('button', { name: /本棚/ }))
    expect(p.onBack).toHaveBeenCalled()
  })

  it('回の見出しに、日付・時刻・分数・進んだページを出す', () => {
    setup()
    expect(within(entries()[0]).getByText('12/10 21:30')).toBeInTheDocument()
    expect(within(entries()[0]).getByText('25分')).toBeInTheDocument()
    expect(within(entries()[0]).getByText('p.80 → 120（40ページ）')).toBeInTheDocument()
    expect(within(entries()[1]).getByText('p.80')).toBeInTheDocument()
  })

  it('終わった時刻のない古い回は、日付だけを出す', () => {
    setup()
    expect(within(entries()[2]).getByText('12/8')).toBeInTheDocument()
  })

  it('本のメモ（長い文章）が読書ノートの上にあり、離れると保存する', () => {
    const p = setup()
    const memo = screen.getByRole('textbox', { name: '本のメモ' })
    expect(memo).toHaveValue('全体の感想')
    fireEvent.change(memo, { target: { value: '書きかえた' } })
    fireEvent.blur(memo)
    expect(p.onUpdate).toHaveBeenCalledWith(expect.objectContaining({ id: 'b1', memo: '書きかえた' }))
  })

  it('メモの「直す」で入力欄が開き、保存で書きかえる', () => {
    const p = setup()
    fireEvent.click(within(entries()[0]).getByRole('button', { name: '直す' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'メモ' }), { target: { value: '直した' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(p.onSaveNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1', sessionId: 's2', body: '直した' }))
  })

  it('メモの「消す」は、確認の画面のあとで消す', () => {
    const p = setup()
    fireEvent.click(within(entries()[0]).getByRole('button', { name: '消す' }))
    expect(p.onDeleteNote).not.toHaveBeenCalled()
    const dialog = within(document.querySelector('.confirm-overlay') as HTMLElement)
    fireEvent.click(dialog.getByRole('button', { name: '削除' }))
    expect(p.onDeleteNote).toHaveBeenCalledWith('n1')
  })

  it('メモのない回の「メモを足す」で、その回のメモを作る', () => {
    const p = setup()
    fireEvent.click(within(entries()[1]).getByRole('button', { name: 'メモを足す' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'メモ' }), { target: { value: '新しいメモ' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(p.onSaveNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'note-s1', bookId: 'b1', sessionId: 's1', page: 80, body: '新しいメモ' }))
  })

  it('「この本のメモを足す」で、集中と関係のないメモを作る', () => {
    const p = setup()
    fireEvent.click(screen.getByRole('button', { name: 'この本のメモを足す' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'メモ' }), { target: { value: '登場人物の整理' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    const saved = p.onSaveNote.mock.calls[0][0]
    expect(saved).toMatchObject({ bookId: 'b1', body: '登場人物の整理' })
    expect(saved.sessionId).toBeUndefined()
  })

  it('チェックを押すと、印を入れかえて保存する', () => {
    const p = setup()
    fireEvent.click(within(entries()[0]).getByRole('checkbox'))
    expect(p.onSaveNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1', body: '主人公が気づく\n- [x] あとで調べる' }))
  })

  it('集中の記録を消すボタンはない', () => {
    setup()
    expect(within(entries()[1]).queryByRole('button', { name: /消す|削除/ })).toBeNull()
  })

  it('「削除」と「編集」は、親に知らせる', () => {
    const p = setup()
    fireEvent.click(screen.getByRole('button', { name: '削除' }))
    fireEvent.click(screen.getByRole('button', { name: '編集' }))
    expect(p.onDelete).toHaveBeenCalled()
    expect(p.onEdit).toHaveBeenCalled()
  })
})

describe('本のメモが、ほかで書きかわったとき', () => {
  it('開いている間に本のメモが変わったら、欄も新しい値を出し、離れても古い値で上書きしない', () => {
    const onUpdate = vi.fn()
    const props = { sessions, notes, onBack: vi.fn(), onUpdate, onDelete: vi.fn(), onEdit: vi.fn(), onSaveNote: vi.fn(), onDeleteNote: vi.fn() }
    const { rerender } = render(<BookDetail book={book} {...props} />)
    rerender(<BookDetail book={{ ...book, memo: 'ほかで書いた' }} {...props} />)
    const memo = screen.getByRole('textbox', { name: '本のメモ' })
    expect(memo).toHaveValue('ほかで書いた')
    fireEvent.focus(memo)
    fireEvent.blur(memo)
    expect(onUpdate).not.toHaveBeenCalled()
  })
})

describe('書きかけを守る（Issue #236）', () => {
  it('別のメモの入力欄を開いても、書いていた文は残り、開き直すと出る', () => {
    setup()
    fireEvent.click(within(entries()[0]).getByRole('button', { name: '直す' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'メモ' }), { target: { value: '書きかけ' } })
    fireEvent.click(within(entries()[1]).getByRole('button', { name: 'メモを足す' }))
    fireEvent.click(within(entries()[0]).getByRole('button', { name: '直す' }))
    expect(screen.getByRole('textbox', { name: 'メモ' })).toHaveValue('書きかけ')
  })

  it('直している間にメモがほかで消えても、その回のメモとして保存する', () => {
    const props = { onBack: vi.fn(), onUpdate: vi.fn(), onDelete: vi.fn(), onEdit: vi.fn(), onSaveNote: vi.fn(), onDeleteNote: vi.fn() }
    const { rerender } = render(<BookDetail book={book} sessions={sessions} notes={notes} {...props} />)
    openNotebookEdit()
    fireEvent.click(within(entries()[0]).getByRole('button', { name: '直す' }))
    rerender(<BookDetail book={book} sessions={sessions} notes={[]} {...props} />)
    fireEvent.change(screen.getByRole('textbox', { name: 'メモ' }), { target: { value: '直した' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(props.onSaveNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1', sessionId: 's2', page: 120, body: '直した' }))
  })

  it('本のメモを書いている途中で画面を離れても、書いた分を保存する', () => {
    const props = { onBack: vi.fn(), onUpdate: vi.fn(), onDelete: vi.fn(), onEdit: vi.fn(), onSaveNote: vi.fn(), onDeleteNote: vi.fn() }
    const { unmount } = render(<BookDetail book={book} sessions={sessions} notes={notes} {...props} />)
    const memo = screen.getByRole('textbox', { name: '本のメモ' })
    fireEvent.focus(memo)
    fireEvent.change(memo, { target: { value: '途中まで' } })
    unmount()
    expect(props.onUpdate).toHaveBeenCalledWith(expect.objectContaining({ memo: '途中まで' }))
  })
})

describe('回の「何ページまで」を入れる・直す（Issue #235）', () => {
  function setupPage() {
    const props = {
      onBack: vi.fn(), onUpdate: vi.fn(), onDelete: vi.fn(), onEdit: vi.fn(),
      onSaveNote: vi.fn(), onDeleteNote: vi.fn(), onSetPage: vi.fn(),
    }
    render(<BookDetail book={book} sessions={sessions} notes={notes} {...props} />)
    openNotebookEdit()
    return props
  }

  it('ページのない回は「ページを入れる」から入れられる', () => {
    const props = setupPage()
    const s3 = entries()[2]
    fireEvent.click(within(s3).getByRole('button', { name: 'ページを入れる' }))
    fireEvent.change(within(s3).getByLabelText('何ページまで'), { target: { value: '150' } })
    fireEvent.click(within(s3).getByRole('button', { name: '保存' }))
    expect(props.onSetPage).toHaveBeenCalledWith('s3', 150)
    expect(within(s3).queryByLabelText('何ページまで')).toBeNull()
  })

  it('ページのある回は「ページを直す」で、いまの数から直せる', () => {
    const props = setupPage()
    const s2 = entries()[0]
    fireEvent.click(within(s2).getByRole('button', { name: 'ページを直す' }))
    const input = within(s2).getByLabelText('何ページまで')
    expect(input).toHaveValue(120)
    fireEvent.change(input, { target: { value: '110' } })
    fireEvent.click(within(s2).getByRole('button', { name: '保存' }))
    expect(props.onSetPage).toHaveBeenCalledWith('s2', 110)
  })

  it('総ページ数を超える数・空では保存できず、理由を出す', () => {
    setupPage()
    const s2 = entries()[0]
    fireEvent.click(within(s2).getByRole('button', { name: 'ページを直す' }))
    const input = within(s2).getByLabelText('何ページまで')
    fireEvent.change(input, { target: { value: '301' } })
    expect(within(s2).getByRole('button', { name: '保存' })).toBeDisabled()
    expect(input).toHaveAccessibleDescription(/300 ページまで/)
    fireEvent.change(input, { target: { value: '' } })
    expect(within(s2).getByRole('button', { name: '保存' })).toBeDisabled()
  })

  it('Enter キー（スマホの「完了」）でも保存できる', () => {
    const props = setupPage()
    const s2 = entries()[0]
    fireEvent.click(within(s2).getByRole('button', { name: 'ページを直す' }))
    const input = within(s2).getByLabelText('何ページまで')
    fireEvent.change(input, { target: { value: '115' } })
    const form = input.closest('form')
    expect(form).not.toBeNull()
    fireEvent.submit(form as HTMLFormElement)
    expect(props.onSetPage).toHaveBeenCalledWith('s2', 115)
  })

  it('「やめる」で閉じ、何も変えない', () => {
    const props = setupPage()
    const s2 = entries()[0]
    fireEvent.click(within(s2).getByRole('button', { name: 'ページを直す' }))
    fireEvent.click(within(s2).getByRole('button', { name: 'やめる' }))
    expect(props.onSetPage).not.toHaveBeenCalled()
    expect(within(s2).queryByLabelText('何ページまで')).toBeNull()
  })
})

describe('メモの星と章（Issue #229）', () => {
  const two: ReadingNote[] = [
    ...notes,
    { id: 'n2', bookId: 'b1', body: '自由なメモ', chapter: '第1章', createdAt: T(11, 9), updatedAt: T(11, 9) },
  ]

  it('星のボタンで、お気に入りを付け外しする', () => {
    const p = setup({ notes: two })
    const star = within(entries()[0]).getByRole('button', { name: /^お気に入り/ })
    expect(star).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(star)
    expect(p.onSaveNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'n2', starred: true }))
    expect(p.onSaveNote.mock.calls[0][0].updatedAt).not.toBe(T(11, 9))
  })

  it('星のボタンは、メモごとに日付の入った名前で読み上げる（#271）', () => {
    setup({ notes: two })
    const names = screen.getAllByRole('button', { name: /^お気に入り/ }).map(b => b.getAttribute('aria-label'))
    expect(new Set(names).size).toBe(names.length)
    expect(names).toContain('お気に入り（12/11 9:00 のメモ）')
  })

  it('星の付いたメモは、押すと外れる', () => {
    const p = setup({ notes: [{ ...notes[0], starred: true }] })
    const star = screen.getByRole('button', { name: /^お気に入り/ })
    expect(star).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(star)
    const saved = p.onSaveNote.mock.calls[0][0] as ReadingNote
    expect(saved.id).toBe('n1')
    expect(saved.starred).toBeUndefined()
  })

  it('章の欄に入れて離れると保存し、その本の章が候補に出る', () => {
    const p = setup({ notes: two })
    const box = within(entries()[1]).getByRole('combobox', { name: '章' })
    const list = document.getElementById(box.getAttribute('list') ?? '')
    expect([...(list?.querySelectorAll('option') ?? [])].map(o => o.getAttribute('value'))).toEqual(['第1章'])
    fireEvent.change(box, { target: { value: '第3章' } })
    fireEvent.blur(box)
    expect(p.onSaveNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1', chapter: '第3章' }))
  })

  it('章は 50 文字で切り、前と同じなら保存しない', () => {
    const p = setup({ notes: two })
    const box = within(entries()[0]).getByRole('combobox', { name: '章' })
    expect(box).toHaveValue('第1章')
    fireEvent.change(box, { target: { value: '第1章' } })
    fireEvent.blur(box)
    expect(p.onSaveNote).not.toHaveBeenCalled()
    fireEvent.change(box, { target: { value: 'あ'.repeat(60) } })
    fireEvent.blur(box)
    expect(p.onSaveNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'n2', chapter: 'あ'.repeat(50) }))
  })

  it('章を空にすると、章の項目を外す', () => {
    const p = setup({ notes: two })
    const box = within(entries()[0]).getByRole('combobox', { name: '章' })
    fireEvent.change(box, { target: { value: '  ' } })
    fireEvent.blur(box)
    const saved = p.onSaveNote.mock.calls[0][0] as ReadingNote
    expect(saved.chapter).toBeUndefined()
  })

  it('メモのない回には、星も章もない', () => {
    setup()
    expect(within(entries()[1]).queryByRole('button', { name: /^お気に入り/ })).toBeNull()
    expect(within(entries()[1]).queryByRole('combobox', { name: '章' })).toBeNull()
  })
})

describe('読書ノートの絞り込みと章（Issue #229）', () => {
  const many: ReadingNote[] = [
    { ...notes[0], body: '#名言 主人公が気づく', chapter: '第2章' },
    { id: 'n2', bookId: 'b1', sessionId: 's1', body: 'ふつう', starred: true, chapter: '第1章', createdAt: T(9, 22, 11), updatedAt: T(9, 22, 11) },
    { id: 'n3', bookId: 'b1', body: '#名言 #あとで調べる', createdAt: T(11, 9), updatedAt: T(11, 9) },
  ]
  const filterBar = () => screen.getByRole('group', { name: '読書ノートの絞り込み' })

  it('帯に「すべて」「★だけ」「章ごと」と、その本のタグ（よく使う順）が並ぶ', () => {
    setup({ notes: many })
    const names = within(filterBar()).getAllByRole('button').map(b => b.textContent)
    expect(names).toEqual(['すべて', '★だけ', '章ごと', '#名言', '#あとで調べる'])
    expect(within(filterBar()).getByRole('button', { name: 'すべて' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('「★だけ」で星のメモだけ出す', () => {
    setup({ notes: many })
    fireEvent.click(within(filterBar()).getByRole('button', { name: '★だけ' }))
    expect(entries()).toHaveLength(1)
    expect(within(entries()[0]).getByText('ふつう')).toBeInTheDocument()
  })

  it('帯のタグか、メモの中のタグの札を押すと、そのタグで絞る', () => {
    setup({ notes: many })
    fireEvent.click(within(filterBar()).getByRole('button', { name: '#あとで調べる' }))
    expect(entries()).toHaveLength(1)
    fireEvent.click(within(filterBar()).getByRole('button', { name: 'すべて' }))
    fireEvent.click(within(entries()[1]).getByRole('button', { name: 'タグ 名言' }))
    expect(entries()).toHaveLength(2)
    expect(within(filterBar()).getByRole('button', { name: '#名言' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('合うメモがないと「合うメモがありません」', () => {
    setup()
    fireEvent.click(within(filterBar()).getByRole('button', { name: '★だけ' }))
    expect(screen.getByText('合うメモがありません')).toBeInTheDocument()
  })

  it('「章ごと」で章の見出しの下にまとめ、章なしは最後', () => {
    setup({ notes: many })
    fireEvent.click(within(filterBar()).getByRole('button', { name: '章ごと' }))
    expect(screen.getAllByRole('heading', { level: 4 }).map(h => h.textContent)).toEqual(['第2章', '第1章', '章なし'])
    fireEvent.click(within(filterBar()).getByRole('button', { name: '章ごと' }))
    expect(screen.queryAllByRole('heading', { level: 4 })).toHaveLength(0)
  })

  it('読むときも章ごとに効き、メモのある回だけを並べる', () => {
    setup({ notes: many, read: true })
    fireEvent.click(within(filterBar()).getByRole('button', { name: '章ごと' }))
    expect(entries()).toHaveLength(3)
  })

  it('絞っていたタグがメモから消えたら、すべてに戻る', () => {
    const p = { onBack: vi.fn(), onUpdate: vi.fn(), onDelete: vi.fn(), onEdit: vi.fn(), onSaveNote: vi.fn(), onDeleteNote: vi.fn() }
    const { rerender } = render(<BookDetail book={book} sessions={sessions} notes={many} {...p} />)
    openNotebookEdit()
    fireEvent.click(within(filterBar()).getByRole('button', { name: '#あとで調べる' }))
    expect(entries()).toHaveLength(1)
    rerender(<BookDetail book={book} sessions={sessions} notes={[many[0], many[1], { ...many[2], body: '#名言' }]} {...p} />)
    expect(within(filterBar()).getByRole('button', { name: 'すべて' })).toHaveAttribute('aria-pressed', 'true')
    expect(entries()).toHaveLength(4)
  })
})

describe('本の詳しい画面の書き出す（Issue #273）', () => {
  it('書き出すボタンがあり、押すとシートが開き、メモが0件なら押せない', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '書き出す' }))
    expect(screen.getByRole('dialog', { name: 'メモを書き出す' })).toBeInTheDocument()
  })
  it('メモがないときは押せない', () => {
    setup({ notes: [] })
    expect(screen.getByRole('button', { name: '書き出す' })).toBeDisabled()
  })
})

describe('メモを画像で共有する（Issue #274）', () => {
  it('メモの「共有」を押すと、共有の画面が開く', () => {
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    setup()
    fireEvent.click(within(entries()[0]).getByRole('button', { name: '共有' }))
    expect(screen.getByRole('dialog', { name: 'メモを共有' })).toBeInTheDocument()
  })
})

describe('本の詳しい画面の「感想を書く」（#275）', () => {
  const props = () => ({ onBack: vi.fn(), onUpdate: vi.fn(), onDelete: vi.fn(), onEdit: vi.fn(), onSaveNote: vi.fn(), onDeleteNote: vi.fn() })

  it('読了の本では「感想を書く」で感想の画面が開き、保存すると onUpdate に新しい memo が渡る', () => {
    const p = props()
    render(<BookDetail book={{ ...book, status: 'done' }} sessions={sessions} notes={notes} {...p} />)
    fireEvent.click(screen.getByRole('button', { name: '感想を書く' }))
    const dialog = screen.getByRole('dialog', { name: '『星を継ぐもの』の感想' })
    fireEvent.change(within(dialog).getByLabelText('本全体の感想'), { target: { value: '読み終えた感想' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '保存する' }))
    expect(p.onUpdate).toHaveBeenCalledWith(expect.objectContaining({ id: 'b1', memo: '読み終えた感想' }))
    expect(screen.queryByRole('dialog', { name: '『星を継ぐもの』の感想' })).not.toBeInTheDocument()
  })

  it('読了でない本には「感想を書く」がない', () => {
    render(<BookDetail book={book} sessions={sessions} notes={notes} {...props()} />)
    expect(screen.queryByRole('button', { name: '感想を書く' })).not.toBeInTheDocument()
  })
})

describe('本の詳しい画面の本のメモの書きかけと、感想の画面（#275 の見直し）', () => {
  it('本のメモを書きかけのまま「感想を書く」を押すと、書きかけを保存し、感想の画面に引き継ぐ', () => {
    const p = { onBack: vi.fn(), onUpdate: vi.fn(), onDelete: vi.fn(), onEdit: vi.fn(), onSaveNote: vi.fn(), onDeleteNote: vi.fn() }
    render(<BookDetail book={{ ...book, status: 'done' }} sessions={sessions} notes={notes} {...p} />)
    const inline = screen.getByLabelText('本のメモ')
    fireEvent.focus(inline)
    fireEvent.change(inline, { target: { value: '書きかけ' } })
    fireEvent.click(screen.getByRole('button', { name: '感想を書く' }))
    expect(p.onUpdate).toHaveBeenCalledWith(expect.objectContaining({ memo: '書きかけ' }))
    const dialog = screen.getByRole('dialog', { name: '『星を継ぐもの』の感想' })
    expect(within(dialog).getByLabelText('本全体の感想')).toHaveValue('書きかけ')
  })
})

describe('読む・編集（Issue #309）', () => {
  it('はじめは読むで、メモのあるものだけを並べ、直す・消す・メモを足す・ページ・章の欄は出さない', () => {
    setup({ read: true })
    expect(entries()).toHaveLength(1)
    const e = entries()[0]
    for (const name of ['直す', '消す', 'メモを足す', 'ページを入れる', 'ページを直す']) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
    expect(within(e).queryByRole('combobox', { name: '章' })).toBeNull()
  })

  it('読むでも、チェック・星・共有は使える', () => {
    const p = setup({ read: true })
    fireEvent.click(within(entries()[0]).getByRole('checkbox'))
    expect(p.onSaveNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1', body: '主人公が気づく\n- [x] あとで調べる' }))
    fireEvent.click(within(entries()[0]).getByRole('button', { name: /^お気に入り/ }))
    expect(p.onSaveNote).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'n1', starred: true }))
    expect(within(entries()[0]).getByRole('button', { name: '共有' })).toBeInTheDocument()
  })

  it('読むでは、章が付いていれば文字で出す', () => {
    setup({ read: true, notes: [{ ...notes[0], chapter: '第3章' }] })
    expect(within(entries()[0]).getByText('第3章')).toBeInTheDocument()
  })

  it('「読書ノートを編集」ですべての回が出て、「読書ノートの編集を終える」で読むに戻る', () => {
    setup({ read: true })
    openNotebookEdit()
    expect(entries()).toHaveLength(3)
    expect(screen.getAllByRole('button', { name: 'メモを足す' }).length).toBeGreaterThan(0)
    expect(within(entries()[0]).getByRole('button', { name: '直す' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '読書ノートの編集を終える' }))
    expect(entries()).toHaveLength(1)
  })

  it('「メモのある回だけ」のチェックはない', () => {
    setup({ read: true })
    expect(screen.queryByRole('checkbox', { name: 'メモのある回だけ' })).toBeNull()
  })

  it('読むでメモが 1 つもなく回はあるときは、編集から足せると案内する', () => {
    setup({ read: true, notes: [] })
    expect(screen.queryAllByRole('article')).toHaveLength(0)
    expect(screen.getByText(/まだメモがありません/)).toBeInTheDocument()
  })

  it('読むでも「この本のメモを足す」で書ける', () => {
    const p = setup({ read: true })
    fireEvent.click(screen.getByRole('button', { name: 'この本のメモを足す' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'メモ' }), { target: { value: '読むときに書いた' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(p.onSaveNote).toHaveBeenCalledWith(expect.objectContaining({ bookId: 'b1', body: '読むときに書いた' }))
  })
})

describe('本へのつながり（Issue #232）', () => {
  const other = { ...book, id: 'b2', title: '夜と霧' } as Book
  const third = { ...book, id: 'b3', title: '自省録' } as Book
  const props = () => ({
    onBack: vi.fn(), onUpdate: vi.fn(), onDelete: vi.fn(), onEdit: vi.fn(),
    onSaveNote: vi.fn(), onDeleteNote: vi.fn(), onOpenBook: vi.fn(),
  })

  it('読書ノートの [[名前]] を押すと、その本を開く', () => {
    const p = props()
    const ns: ReadingNote[] = [{ id: 'x', bookId: 'b1', body: '→[[夜と霧]]と似ている', createdAt: T(10, 9), updatedAt: T(10, 9) }]
    render(<BookDetail book={book} books={[book, other]} sessions={sessions} notes={ns} {...p} />)
    fireEvent.click(screen.getByRole('button', { name: '本『夜と霧』を開く' }))
    expect(p.onOpenBook).toHaveBeenCalledWith('b2')
  })

  it('指された本の画面に「この本に触れているメモ」を新しい順に出し、押すと元の本を開く', () => {
    const p = props()
    const ns: ReadingNote[] = [
      { id: 'y1', bookId: 'b1', body: '[[夜と霧]] と同じ話', createdAt: T(10, 9), updatedAt: T(10, 9) },
      { id: 'y2', bookId: 'b3', body: '# 見出し\n[[夜と霧]] を思い出す', createdAt: T(12, 9), updatedAt: T(12, 9) },
    ]
    render(<BookDetail book={other} books={[book, other, third]} sessions={[]} notes={ns} {...p} />)
    const sec = screen.getByRole('region', { name: 'この本に触れているメモ（2）' })
    const rows = within(sec).getAllByRole('button')
    expect(rows.map(r => r.textContent)).toEqual([
      expect.stringContaining('自省録'), expect.stringContaining('星を継ぐもの'),
    ])
    expect(rows[0].textContent).toContain('12/12')
    expect(rows[0].textContent).toContain('見出し')
    fireEvent.click(rows[1])
    expect(p.onOpenBook).toHaveBeenCalledWith('b1')
    fireEvent.click(screen.getByRole('button', { name: '読書ノートを編集' }))
    expect(screen.getByRole('region', { name: 'この本に触れているメモ（2）' })).toBeInTheDocument()
  })

  it('書きかけのメモがある間は、本へ移れない（書いた分が消えないように。見直し）', () => {
    const p = props()
    const ns: ReadingNote[] = [
      { id: 'x', bookId: 'b2', body: '→[[星を継ぐもの]]と似ている', createdAt: T(10, 9), updatedAt: T(10, 9) },
      { id: 'y', bookId: 'b1', body: '[[夜と霧]] と同じ話', createdAt: T(11, 9), updatedAt: T(11, 9) },
    ]
    render(<BookDetail book={other} books={[book, other]} sessions={[]} notes={ns} {...p} />)
    fireEvent.click(screen.getByRole('button', { name: '読書ノートを編集' }))
    fireEvent.click(screen.getByRole('button', { name: /この本のメモを足す/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'メモ' }), { target: { value: '書きかけ' } })
    expect(screen.queryByRole('button', { name: '本『星を継ぐもの』を開く' })).toBeNull()
    const row = within(screen.getByRole('region', { name: /この本に触れているメモ/ })).getByRole('button')
    expect(row).toBeDisabled()
  })

  it('触れているメモが 0 件なら、その節を出さない', () => {
    render(<BookDetail book={other} books={[book, other]} sessions={[]} notes={[]} {...props()} />)
    expect(screen.queryByText(/この本に触れているメモ/)).toBeNull()
  })
})

describe('「完了」で書いているメモも保存する（Issue #349）', () => {
  it('メモを直している途中に「完了」を押すと、書いた分を保存して読むに戻る', () => {
    const p = setup()
    fireEvent.click(within(entries()[0]).getByRole('button', { name: '直す' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'メモ' }), { target: { value: '直した' } })
    fireEvent.click(screen.getByRole('button', { name: '読書ノートの編集を終える' }))
    expect(p.onSaveNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1', sessionId: 's2', body: '直した' }))
    expect(screen.getByRole('button', { name: '読書ノートを編集' })).toBeInTheDocument()
  })

  it('メモのない回に書いている途中に「完了」を押しても、その回のメモとして保存する', () => {
    const p = setup()
    fireEvent.click(within(entries()[1]).getByRole('button', { name: 'メモを足す' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'メモ' }), { target: { value: '新しいメモ' } })
    fireEvent.click(screen.getByRole('button', { name: '読書ノートの編集を終える' }))
    expect(p.onSaveNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'note-s1', sessionId: 's1', body: '新しいメモ' }))
  })

  it('何も書いていないときは、保存せずに閉じる', () => {
    const p = setup()
    fireEvent.click(within(entries()[1]).getByRole('button', { name: 'メモを足す' }))
    fireEvent.click(screen.getByRole('button', { name: '読書ノートの編集を終える' }))
    expect(p.onSaveNote).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '読書ノートを編集' }))
    expect(screen.queryByRole('textbox', { name: 'メモ' })).toBeNull()
  })
})
