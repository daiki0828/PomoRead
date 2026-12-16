import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import NoteView from '../components/NoteView'
import { normalize } from '../../supabase/functions/_shared/ndlBook'
import NoteEditor from '../components/NoteEditor'
import { pickNotePrompt, NOTE_PROMPTS } from '../lib/notePrompts'
import { useState } from 'react'

describe('NoteView: メモを整えて出す', () => {
  it('見出しはページの見出し（本の名前 h2・読書ノート h3）の下に来る h4〜h6 で出す', () => {
    render(<NoteView body={'# 大\n## 中\n### 小'} />)
    expect(screen.getByRole('heading', { level: 4, name: '大' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 5, name: '中' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 6, name: '小' })).toBeInTheDocument()
  })

  it('太字は strong、マーカーは色の分かる mark で出す', () => {
    const { container } = render(<NoteView body={'**大事** と =={"red"}疑問== と ==黄=='} />)
    expect(container.querySelector('strong')?.textContent).toBe('大事')
    const marks = container.querySelectorAll('mark')
    expect(marks[0].textContent).toBe('疑問')
    expect(marks[0].className).toContain('mark-red')
    expect(marks[1].className).toContain('mark-yellow')
  })

  it('箇条書き・番号つき・引用・区切り線', () => {
    const { container } = render(<NoteView body={'- a\n\n1. b\n\n> c\n\n---'} />)
    expect(container.querySelector('ul li')?.textContent).toBe('a')
    expect(container.querySelector('ol li')?.textContent).toBe('b')
    expect(container.querySelector('blockquote')?.textContent).toBe('c')
    expect(container.querySelector('hr')).not.toBeNull()
  })

  it('HTML のタグは文字のまま出して、部品にはしない', () => {
    const { container } = render(<NoteView body={'<script>alert(1)</script><img src=x>'} />)
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText('<script>alert(1)</script><img src=x>')).toBeInTheDocument()
  })

  it('段落の中の改行は改行として出す', () => {
    const { container } = render(<NoteView body={'一\n二'} />)
    expect(container.querySelector('br')).not.toBeNull()
  })

  it('チェックを押すと、印を入れかえた文章を渡す', () => {
    const onToggle = vi.fn()
    render(<NoteView body={'- [ ] 調べる\n- [x] 読んだ'} onToggleCheck={onToggle} />)
    const boxes = screen.getAllByRole('checkbox')
    expect(boxes[0]).not.toBeChecked()
    expect(boxes[1]).toBeChecked()
    fireEvent.click(boxes[0])
    expect(onToggle).toHaveBeenCalledWith('- [x] 調べる\n- [x] 読んだ')
  })

  it('onToggleCheck がないときは、チェックを押せない', () => {
    render(<NoteView body={'- [ ] a'} />)
    expect(screen.getByRole('checkbox')).toBeDisabled()
  })
})

function Editor({ initial = '' }: { initial?: string }) {
  const [v, setV] = useState(initial)
  return <NoteEditor value={v} onChange={setV} placeholder="問いかけ" />
}

describe('NoteEditor: 書式のボタン', () => {
  it('6 つのボタンと「その他の書式」がある', () => {
    render(<Editor />)
    for (const name of ['太字', '見出し', '箇条書き', 'チェックリスト', 'マーカー', '引用', 'その他の書式']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    }
  })

  it('「太字」で選んだ文字を ** で囲む', () => {
    render(<Editor initial="ここが大事" />)
    const box = screen.getByRole('textbox') as HTMLTextAreaElement
    box.setSelectionRange(2, 4)
    fireEvent.click(screen.getByRole('button', { name: '太字' }))
    expect(box.value).toBe('ここ**が大**事')
  })

  it('「マーカー」で 4 色が出て、「赤」で =={"red"}…== が入る', () => {
    render(<Editor initial="疑問" />)
    const box = screen.getByRole('textbox') as HTMLTextAreaElement
    box.setSelectionRange(0, 2)
    fireEvent.click(screen.getByRole('button', { name: 'マーカー' }))
    for (const name of ['黄', '赤', '青', '緑']) expect(screen.getByRole('button', { name })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '赤' }))
    expect(box.value).toBe('=={"red"}疑問==')
    expect(screen.queryByRole('button', { name: '赤' })).toBeNull()
  })

  it('「その他の書式」に、番号つきの箇条書きと区切り線がある', () => {
    render(<Editor initial="a" />)
    const box = screen.getByRole('textbox') as HTMLTextAreaElement
    box.setSelectionRange(0, 0)
    fireEvent.click(screen.getByRole('button', { name: 'その他の書式' }))
    fireEvent.click(screen.getByRole('button', { name: '番号つきの箇条書き' }))
    expect(box.value).toBe('1. a')
    fireEvent.click(screen.getByRole('button', { name: 'その他の書式' }))
    expect(screen.getByRole('button', { name: '区切り線' })).toBeInTheDocument()
  })

  it('空のときは、問いかけがうすく出る', () => {
    render(<Editor />)
    expect(screen.getByRole('textbox')).toHaveAttribute('placeholder', '問いかけ')
  })
})

describe('きっかけの問いかけ', () => {
  it('5 つあり、数によって順に変わる', () => {
    expect(NOTE_PROMPTS).toHaveLength(5)
    expect(pickNotePrompt(0)).toBe('いちばん印象に残った一文は？')
    expect(pickNotePrompt(1)).toBe(NOTE_PROMPTS[1])
    expect(pickNotePrompt(5)).toBe(NOTE_PROMPTS[0])
    expect(pickNotePrompt(-1)).toBe(NOTE_PROMPTS[4])
  })
})

describe('読書ノートの小さな改善（Issue #236）', () => {
  it('メモの見出しは h4 から始める（画面の「読書ノート」の h3 より下の段）', () => {
    render(<NoteView body={'# 大\n## 中\n### 小'} />)
    expect(screen.getByRole('heading', { level: 4, name: '大' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 6, name: '小' })).toBeInTheDocument()
  })

  it('書式のボタンは「書式」のまとまり（矢印キーで動かないので toolbar にしない）', () => {
    render(<Editor />)
    expect(screen.getByRole('group', { name: '書式' })).toBeInTheDocument()
    expect(screen.queryByRole('toolbar')).toBeNull()
  })

  it('開いたメニューは Escape で閉じる', () => {
    render(<Editor />)
    fireEvent.click(screen.getByRole('button', { name: 'マーカー' }))
    fireEvent.keyDown(screen.getByRole('button', { name: '赤' }), { key: 'Escape' })
    expect(screen.queryByRole('button', { name: '赤' })).toBeNull()
  })

  it('隠れていて高さが測れないときは 0 にせず、見えてから測り直す', () => {
    const spy = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(0)
    render(<Editor initial={'1\n2\n3\n4'} />)
    const box = screen.getByRole('textbox') as HTMLTextAreaElement
    expect(box.style.height).not.toBe('0px')
    spy.mockReturnValue(96)
    fireEvent.focus(box)
    expect(box.style.height).toBe('96px')
    spy.mockRestore()
  })
})

describe('メモの長さの上限（Issue #237）', () => {
  it('入力欄はサーバーと同じ 20000 文字までしか入らない', () => {
    render(<NoteEditor value="" onChange={() => {}} label="メモ" />)
    expect(screen.getByRole('textbox', { name: 'メモ' })).toHaveAttribute('maxLength', '20000')
  })
})

describe('タグとページの札（Issue #229）', () => {
  it('タグは押せる札で出し、押すとタグを渡す', () => {
    const onTagClick = vi.fn()
    render(<NoteView body="とても #名言 だ" onTagClick={onTagClick} />)
    fireEvent.click(screen.getByRole('button', { name: 'タグ 名言' }))
    expect(onTagClick).toHaveBeenCalledWith('名言')
  })
  it('onTagClick がないときは、タグは押せない文字の札', () => {
    render(<NoteView body="#名言" />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('#名言')).toHaveClass('note-tag')
  })
  it('引用の終わりのページは「42ページ」と読める札（読み上げ用の文字を中に持つ。#271）', () => {
    const { container } = render(<NoteView body="> 本の言葉（p.42）" />)
    const page = container.querySelector('.note-page') as HTMLElement
    expect(page.querySelector('[aria-hidden="true"]')?.textContent).toBe('p.42')
    expect(page.querySelector('.sr-only')?.textContent).toBe('42ページ')
    expect(screen.queryByText(/（p\.42）/)).toBeNull()
  })

})

describe('NoteEditor: 引用のページ（Issue #229）', () => {
  it('「引用」でページの欄が出て、入れるとページ付きの引用になる', () => {
    render(<Editor initial="本の言葉" />)
    const box = screen.getByRole('textbox', { name: 'メモ' }) as HTMLTextAreaElement
    box.setSelectionRange(0, 4)
    fireEvent.click(screen.getByRole('button', { name: '引用' }))
    fireEvent.change(screen.getByLabelText('ページ（空でもよい）'), { target: { value: '42' } })
    fireEvent.click(screen.getByRole('button', { name: '入れる' }))
    expect(box.value).toBe('> 本の言葉（p.42）')
    expect(screen.queryByLabelText('ページ（空でもよい）')).toBeNull()
  })
  it('ページを入れている間に本文を変えたら、いまの選択の位置に入れる（#271）', () => {
    render(<Editor initial="本の言葉" />)
    const box = screen.getByRole('textbox', { name: 'メモ' }) as HTMLTextAreaElement
    box.setSelectionRange(0, 4)
    fireEvent.click(screen.getByRole('button', { name: '引用' }))
    fireEvent.change(box, { target: { value: 'まえがき\n本の言葉' } })
    box.setSelectionRange(5, 9)
    fireEvent.change(screen.getByLabelText('ページ（空でもよい）'), { target: { value: '42' } })
    fireEvent.click(screen.getByRole('button', { name: '入れる' }))
    expect(box.value).toBe('まえがき\n> 本の言葉（p.42）')
  })
  it('ページが空のまま「入れる」と > だけ', () => {
    render(<Editor initial="本の言葉" />)
    const box = screen.getByRole('textbox', { name: 'メモ' }) as HTMLTextAreaElement
    box.setSelectionRange(0, 0)
    fireEvent.click(screen.getByRole('button', { name: '引用' }))
    fireEvent.click(screen.getByRole('button', { name: '入れる' }))
    expect(box.value).toBe('> 本の言葉')
  })
  it('数字でないページは入れられない', () => {
    render(<Editor initial="本の言葉" />)
    fireEvent.click(screen.getByRole('button', { name: '引用' }))
    fireEvent.change(screen.getByLabelText('ページ（空でもよい）'), { target: { value: '0' } })
    expect(screen.getByRole('button', { name: '入れる' })).toBeDisabled()
  })
})

describe('NoteView: 合った言葉の色付け（Issue #230）', () => {
  it('合った言葉に色を付ける', () => {
    const { container } = render(<NoteView body="漱石の友情の話" highlight={[normalize('友情')]} />)
    expect(container.querySelector('mark.note-hit')?.textContent).toBe('友情')
  })

  it('カタカナのメモをひらがなで探しても、元の文字に色が付く', () => {
    const { container } = render(<NoteView body="これはカタカナです" highlight={[normalize('かたかな')]} />)
    expect(container.querySelector('mark.note-hit')?.textContent).toBe('カタカナ')
  })

  it('半角の濁点も、元の 2 文字ごと色が付く', () => {
    const { container } = render(<NoteView body="ｶﾞｲﾄﾞ本" highlight={[normalize('ガイド')]} />)
    expect(container.querySelector('mark.note-hit')?.textContent).toBe('ｶﾞｲﾄﾞ')
  })

  it('太字やマーカーの中でも色が付く', () => {
    const { container } = render(<NoteView body={'**大事な友情**と==友情=='} highlight={[normalize('友情')]} />)
    expect(container.querySelectorAll('mark.note-hit')).toHaveLength(2)
  })

  it('highlight がないときは色を付けない', () => {
    const { container } = render(<NoteView body="漱石の友情の話" />)
    expect(container.querySelector('mark.note-hit')).toBeNull()
  })
})

describe('NoteView: 本へのつながり（Issue #232）', () => {
  const books = [{ id: 'b1', title: '夜と霧' }] as import('../types').Book[]
  it('本棚にある名前は押せて、押すとその本を開く', () => {
    const onOpen = vi.fn()
    render(<NoteView body="→[[夜と霧]]と同じ" bookLinks={{ books, onOpen }} />)
    fireEvent.click(screen.getByRole('button', { name: '本『夜と霧』を開く' }))
    expect(onOpen).toHaveBeenCalledWith('b1')
  })
  it('本棚にない名前は押せず、薄い文字で出す', () => {
    const { container } = render(<NoteView body="[[自省録]]" bookLinks={{ books, onOpen: vi.fn() }} />)
    expect(screen.queryByRole('button')).toBeNull()
    const el = container.querySelector('.note-book-link')
    expect(el?.textContent).toBe('『自省録』（本棚にありません）')
    expect(el?.className).toContain('missing')
    // 色だけでなく、読み上げでも本棚にないと分かる（#317）
    expect(el?.querySelector('.sr-only')?.textContent).toBe('（本棚にありません）')
  })
  it('bookLinks を渡さないときは押せない', () => {
    render(<NoteView body="[[夜と霧]]" />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('『夜と霧』')).toBeInTheDocument()
  })
})

function LinkEditor({ initial = '', titles }: { initial?: string; titles?: string[] }) {
  const [v, setV] = useState(initial)
  return <NoteEditor value={v} onChange={setV} bookTitles={titles} />
}

describe('NoteEditor: 本へのつながり（Issue #232）', () => {
  it('「本へのつながり」で本の一覧が出て、絞り込んで選ぶとカーソルの位置に [[名前]] が入る', () => {
    render(<LinkEditor initial="ab" titles={['夜と霧', '自省録']} />)
    const box = screen.getByRole('textbox') as HTMLTextAreaElement
    box.setSelectionRange(1, 1)
    fireEvent.click(screen.getByRole('button', { name: '本へのつながり' }))
    expect(screen.getByRole('button', { name: '自省録' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('本の名前で絞る'), { target: { value: '夜' } })
    expect(screen.queryByRole('button', { name: '自省録' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '夜と霧' }))
    expect(box.value).toBe('a[[夜と霧]]b')
    expect(screen.queryByLabelText('本の名前で絞る')).toBeNull()
  })

  it('bookTitles を渡さないときは、ボタンがない', () => {
    render(<LinkEditor />)
    expect(screen.queryByRole('button', { name: '本へのつながり' })).toBeNull()
  })

  it('本が 0 冊なら「本棚に本がありません」', () => {
    render(<LinkEditor titles={[]} />)
    fireEvent.click(screen.getByRole('button', { name: '本へのつながり' }))
    expect(screen.getByText('本棚に本がありません')).toBeInTheDocument()
  })

  it('半角の「ｳﾞｧ」も、ひとまとまりで見つけて色を付ける（#272）', () => {
    const { container } = render(<NoteView body="ｳﾞｧｲｵﾘﾝの音" highlight={[normalize('バイオリン')]} />)
    expect(container.querySelector('mark.note-hit')?.textContent).toBe('ｳﾞｧｲｵﾘﾝ')
  })

  it('太字の境目をまたぐ言葉にも色を付ける（#272）', () => {
    const { container } = render(<NoteView body="大切な**友**情の話" highlight={[normalize('友情')]} />)
    expect([...container.querySelectorAll('mark.note-hit')].map(m => m.textContent).join('')).toBe('友情')
  })

  it('タグとページの中の言葉にも色を付ける（#272）', () => {
    const { container } = render(<NoteView body="> メモ #名言（p.42）" highlight={[normalize('名言'), normalize('p.42')]} />)
    expect(container.querySelector('.note-tag mark.note-hit')?.textContent).toBe('名言')
    expect(container.querySelector('.note-page mark.note-hit')?.textContent).toBe('p.42')
  })
})
