import { describe, it, expect } from 'vitest'
import { noteQuotes, noteFirstLine, noteShareText, NOTE_WORDS_MAX } from '../lib/noteShare'

describe('noteQuotes', () => {
  it('引用ごとに言葉とページを取り出す（ページは言葉から除く）', () => {
    const body = '感想\n> 精神的に向上心のないものは馬鹿だ（p.42）\n\nあいだ\n> ページのない引用'
    expect(noteQuotes(body)).toEqual([
      { text: '精神的に向上心のないものは馬鹿だ', page: 42 },
      { text: 'ページのない引用' },
    ])
  })
  it('引用の中の段落は改行でつなぐ', () => {
    expect(noteQuotes('> 一つ目\n>\n> 二つ目（p.8）')).toEqual([{ text: '一つ目\n二つ目', page: 8 }])
  })
  it('空の引用は候補にしない', () => {
    expect(noteQuotes('> \n\nふつうの文')).toEqual([])
  })
  it('太字やマーカーの記号を除き、タグは # 付きの文字で残す', () => {
    expect(noteQuotes('> **大事**な=={"red"}言葉== #名言')).toEqual([{ text: '大事な言葉 #名言' }])
  })
  it('言葉全体が「」や『』で囲まれていたら、その 1 組を外す（画像で括弧が二重にならないように）', () => {
    expect(noteQuotes('> 「悪い人間という」（p.87）\n\n> 『二重』\n\n> “英語の引用”')).toEqual([
      { text: '悪い人間という', page: 87 },
      { text: '二重' },
      { text: '英語の引用' },
    ])
  })
  it('括弧が言葉の一部だけなら外さない', () => {
    expect(noteQuotes('> 「A」と「B」\n\n> 前「中」')).toEqual([{ text: '「A」と「B」' }, { text: '前「中」' }])
  })
  it('引用の途中の（p.数字）は文字として残し、最後のものだけをページにする', () => {
    expect(noteQuotes('> 前（p.3）\n> 後（p.5）')).toEqual([{ text: '前（p.3）\n後', page: 5 }])
  })
})

describe('notePreviewLine（#317）', () => {
  it('引用以外の最初の行があれば、それ', async () => {
    const { notePreviewLine } = await import('../lib/noteShare')
    expect(notePreviewLine('> 引用\n本文')).toBe('本文')
  })
  it('引用だけのメモは、最初の引用の言葉', async () => {
    const { notePreviewLine } = await import('../lib/noteShare')
    expect(notePreviewLine('> 一行目\n> 精神的に向上心のないものは馬鹿だ（p.42）')).toBe('一行目 精神的に向上心のないものは馬鹿だ')
  })
})

describe('noteFirstLine', () => {
  it('引用以外で最初の空でない行（書式の記号を除く）', () => {
    expect(noteFirstLine('> 引用\n\n# 見出し\n本文')).toBe('見出し')
    expect(noteFirstLine('- **箇条書き**\n本文')).toBe('箇条書き')
  })
  it('引用だけのメモは空', () => {
    expect(noteFirstLine('> 引用だけ（p.1）')).toBe('')
  })
  it('60 文字で切る', () => {
    expect(NOTE_WORDS_MAX).toBe(60)
    expect(Array.from(noteFirstLine('あ'.repeat(70)))).toHaveLength(60)
  })
})

describe('noteShareText', () => {
  const tags = '#PomoRead #読書 #読書記録 https://pomoread.com'
  it('引用は「より」を付ける', () => {
    expect(noteShareText({ title: 'こころ', author: '夏目漱石' }, 'quote')).toBe(`『こころ』夏目漱石 より ${tags}`)
  })
  it('一言は「より」を付けない', () => {
    expect(noteShareText({ title: 'こころ', author: '夏目漱石' }, 'words')).toBe(`『こころ』夏目漱石 ${tags}`)
  })
  it('著者が空なら本の名前だけ', () => {
    expect(noteShareText({ title: 'こころ', author: '' }, 'quote')).toBe(`『こころ』 より ${tags}`)
  })
  it('本の名前は 60 文字まで', () => {
    const t = noteShareText({ title: 'あ'.repeat(61), author: '' }, 'words')
    expect(t.startsWith(`『${'あ'.repeat(59)}…』`)).toBe(true)
  })
})

describe('本へのつながり（Issue #232）', () => {
  it('一言と引用で、[[名前]] は『名前』になる', () => {
    expect(noteFirstLine('→[[夜と霧]]と似ている')).toBe('→『夜と霧』と似ている')
    expect(noteQuotes('> [[夜と霧]]の言葉（p.3）')[0].text).toBe('『夜と霧』の言葉')
  })
})
