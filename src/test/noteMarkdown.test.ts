import { describe, it, expect } from 'vitest'
import { parseNote, parseInline, noteTags, toggleCheck, applyFormat, noteBookLinks, type Block, type Inline } from '../lib/noteMarkdown'

const text = (t: string): Inline => ({ kind: 'text', text: t })
const para = (...inline: Inline[]): Block => ({ kind: 'paragraph', inline })

describe('parseNote: ブロック', () => {
  it('見出しの大・中・小', () => {
    expect(parseNote('# 大\n## 中\n### 小')).toEqual([
      { kind: 'heading', level: 1, inline: [text('大')] },
      { kind: 'heading', level: 2, inline: [text('中')] },
      { kind: 'heading', level: 3, inline: [text('小')] },
    ])
  })

  it('#### 以上や、空白のない # は見出しにしない', () => {
    expect(parseNote('#### 四')).toEqual([para(text('#### 四'))])
    expect(parseNote('#タグ')).toEqual([para({ kind: 'tag', tag: 'タグ' })]) // 見出しではなくタグ（Issue #229）
  })

  it('箇条書き・番号つき・チェックリスト', () => {
    expect(parseNote('- a\n- b')).toEqual([{ kind: 'bullet', items: [[text('a')], [text('b')]] }])
    expect(parseNote('1. a\n2. b')).toEqual([{ kind: 'ordered', items: [[text('a')], [text('b')]] }])
    expect(parseNote('- [ ] a\n- [x] b')).toEqual([{ kind: 'check', items: [
      { checked: false, line: 0, inline: [text('a')] },
      { checked: true, line: 1, inline: [text('b')] },
    ] }])
  })

  it('区切り線', () => {
    expect(parseNote('a\n\n---\n\nb')).toEqual([para(text('a')), { kind: 'rule' }, para(text('b'))])
  })

  it('引用（中の段落にマーカーも使える）', () => {
    expect(parseNote('> 時間は ==使い方== だ')).toEqual([{ kind: 'quote', blocks: [
      para(text('時間は '), { kind: 'mark', color: 'yellow', children: [text('使い方')] }, text(' だ')),
    ] }])
  })

  it('空行で段落を分け、段落の中の改行は残す', () => {
    expect(parseNote('一行目\n二行目\n\n次の段落')).toEqual([para(text('一行目\n二行目')), para(text('次の段落'))])
  })

  it('空の文章は何も出さない', () => {
    expect(parseNote('')).toEqual([])
    expect(parseNote('\n\n')).toEqual([])
  })
})

describe('parseNote: 行の中の書式', () => {
  it('太字', () => {
    expect(parseNote('**大事**')).toEqual([para({ kind: 'bold', children: [text('大事')] })])
  })

  it('マーカーの 4 色', () => {
    const mark = (body: string) => (parseNote(body)[0] as { inline: Inline[] }).inline[0]
    expect(mark('==a==')).toEqual({ kind: 'mark', color: 'yellow', children: [text('a')] })
    expect(mark('=={"yellow"}a==')).toEqual({ kind: 'mark', color: 'yellow', children: [text('a')] })
    expect(mark('=={"red"}a==')).toEqual({ kind: 'mark', color: 'red', children: [text('a')] })
    expect(mark('=={"blue"}a==')).toEqual({ kind: 'mark', color: 'blue', children: [text('a')] })
    expect(mark('=={"green"}a==')).toEqual({ kind: 'mark', color: 'green', children: [text('a')] })
  })

  it('iPhone の向きのある “” でも色の指定とみなす', () => {
    expect(parseNote('=={“red”}a==')).toEqual([para({ kind: 'mark', color: 'red', children: [text('a')] })])
  })

  it('知らない色や崩れた指定は黄色にして、かっこの部分は文字で残す', () => {
    expect(parseNote('=={"pink"}a==')).toEqual([para({ kind: 'mark', color: 'yellow', children: [text('{"pink"}a')] })])
    expect(parseNote('=={red}a==')).toEqual([para({ kind: 'mark', color: 'yellow', children: [text('{red}a')] })])
    expect(parseNote('==注意:ここ==')).toEqual([para({ kind: 'mark', color: 'yellow', children: [text('注意:ここ')] })])
  })

  it('マーカーの中の太字', () => {
    expect(parseNote('=={"blue"}**a**==')).toEqual([para({ kind: 'mark', color: 'blue', children: [{ kind: 'bold', children: [text('a')] }] })])
  })

  it('閉じていない記号は文字のまま', () => {
    expect(parseNote('**閉じてない')).toEqual([para(text('**閉じてない'))])
    expect(parseNote('==閉じてない')).toEqual([para(text('==閉じてない'))])
  })

  it('HTML は文字のまま', () => {
    expect(parseNote('<script>x</script>')).toEqual([para(text('<script>x</script>'))])
  })
})

describe('toggleCheck', () => {
  it('その行の [ ] と [x] を入れかえる', () => {
    expect(toggleCheck('- [ ] a\n- [x] b', 0)).toBe('- [x] a\n- [x] b')
    expect(toggleCheck('- [ ] a\n- [x] b', 1)).toBe('- [ ] a\n- [ ] b')
  })

  it('チェックでない行や、ない行は変えない', () => {
    expect(toggleCheck('- a', 0)).toBe('- a')
    expect(toggleCheck('- [ ] a', 5)).toBe('- [ ] a')
  })
})

describe('applyFormat', () => {
  it('太字: 選んだ文字を ** で囲む', () => {
    expect(applyFormat('ここが大事', { start: 2, end: 4 }, 'bold')).toEqual({ body: 'ここ**が大**事', sel: { start: 4, end: 6 } })
  })

  it('太字: 選んでいなければ記号だけ入れて、間にカーソル', () => {
    expect(applyFormat('ab', { start: 1, end: 1 }, 'bold')).toEqual({ body: 'a****b', sel: { start: 3, end: 3 } })
  })

  it('マーカー: 黄は ==…==、ほかの色は =={"red"}…== で、半角の " を使う', () => {
    expect(applyFormat('ab', { start: 0, end: 2 }, { mark: 'yellow' }).body).toBe('==ab==')
    expect(applyFormat('ab', { start: 0, end: 2 }, { mark: 'red' }).body).toBe('=={"red"}ab==')
  })

  it('見出し: その行の頭を # → ## → ### → なし の順に変える', () => {
    const sel = { start: 0, end: 0 }
    expect(applyFormat('題', sel, 'heading').body).toBe('# 題')
    expect(applyFormat('# 題', sel, 'heading').body).toBe('## 題')
    expect(applyFormat('## 題', sel, 'heading').body).toBe('### 題')
    expect(applyFormat('### 題', sel, 'heading').body).toBe('題')
    expect(applyFormat('一\n二', { start: 3, end: 3 }, 'heading').body).toBe('一\n# 二')
  })

  it('行の頭に付ける記号', () => {
    const sel = { start: 0, end: 0 }
    expect(applyFormat('a', sel, 'bullet').body).toBe('- a')
    expect(applyFormat('a', sel, 'ordered').body).toBe('1. a')
    expect(applyFormat('a', sel, 'check').body).toBe('- [ ] a')
    expect(applyFormat('a', sel, 'quote').body).toBe('> a')
  })

  it('区切り線は新しい行に入れる', () => {
    expect(applyFormat('a', { start: 1, end: 1 }, 'rule').body).toBe('a\n---\n')
    expect(applyFormat('', { start: 0, end: 0 }, 'rule').body).toBe('---\n')
  })
})

describe('リストの途中に段落があるとき（書いた順のまま）', () => {
  it('チェックリスト・段落・チェックリストの順を保つ', () => {
    expect(parseNote('- [ ] a\ntext\n- [ ] b').map(b => b.kind)).toEqual(['check', 'paragraph', 'check'])
  })
  it('箇条書き・段落・箇条書きの順を保つ', () => {
    expect(parseNote('- a\ntext\n- b').map(b => b.kind)).toEqual(['bullet', 'paragraph', 'bullet'])
  })
  it('番号つき・段落・番号つきの順を保つ', () => {
    expect(parseNote('1. a\ntext\n2. b').map(b => b.kind)).toEqual(['ordered', 'paragraph', 'ordered'])
  })
})

describe('チェックの切りかえ（Issue #236）', () => {
  it('二重の引用の中のチェックも切りかえる', () => {
    const body = '> > - [ ] a'
    const line = (parseNote(body)[0] as Extract<Block, { kind: 'quote' }>)
    expect(line.kind).toBe('quote')
    expect(toggleCheck(body, 0)).toBe('> > - [x] a')
  })

  it('改行が \\r だけの文章でも、読み取りと同じ行を切りかえる', () => {
    const body = 'x\r- [ ] a'
    const check = parseNote(body).find(b => b.kind === 'check') as Extract<Block, { kind: 'check' }>
    expect(toggleCheck(body, check.items[0].line)).toBe('x\n- [x] a')
  })
})

describe('タグ（Issue #229）', () => {
  it('#のあとに空白のない言葉をタグにする', () => {
    expect(parseInline('とても #名言 だ')).toEqual([
      { kind: 'text', text: 'とても ' }, { kind: 'tag', tag: '名言' }, { kind: 'text', text: ' だ' },
    ])
  })
  it('句読点・括弧・次の # の手前で切る', () => {
    expect(noteTags('#あとで調べる、#名言（大事）#a#b')).toEqual(['あとで調べる', '名言', 'a', 'b'])
  })
  it('数字だけ・前に文字が続く・見出しはタグにしない', () => {
    expect(noteTags('#1 と C#言語 と https://x.jp/#top')).toEqual([])
    expect(noteTags('# 見出し')).toEqual([])
  })
  it('全角の記号の前後でもタグを読み、全角の＃もタグにする（#271）', () => {
    expect(noteTags('#名言…あとで #問い：なぜ #大事，次 【#章】 「#引用」')).toEqual(['名言', '問い', '大事', '章', '引用'])
    expect(noteTags('全角の ＃タグ も読む')).toEqual(['タグ'])
  })
  it('重なりは 1 つにする（引用・箇条書きの中も数える）', () => {
    expect(noteTags('#名言 #名言\n> #名言\n- #読む')).toEqual(['名言', '読む'])
  })
  it('太字やマーカーの中のタグも読む', () => {
    expect(noteTags('**#大事** =={"red"}#疑問==')).toEqual(['大事', '疑問'])
  })
})

describe('引用のページ（Issue #229）', () => {
  it('引用の行の終わりの（p.数字）を札にする', () => {
    expect(parseNote('> 本の言葉（p.42）')).toEqual([{ kind: 'quote', blocks: [para(text('本の言葉'), { kind: 'page', page: 42 })] }])
    expect(parseNote('> 本の言葉 (p.7)')).toEqual([{ kind: 'quote', blocks: [para(text('本の言葉 '), { kind: 'page', page: 7 })] }])
    // 手で打って（p.数字）のあとに空白が残っても、ページとして読む（#280）
    expect(parseNote('> 本の言葉（p.42）  ')).toEqual([{ kind: 'quote', blocks: [para(text('本の言葉'), { kind: 'page', page: 42 })] }])
    expect(parseNote('> 言葉A（p.10）\u3000\n> 言葉B')).toEqual([{ kind: 'quote', blocks: [para(text('言葉A'), { kind: 'page', page: 10 }, text('\n言葉B'))] }])
  })
  it('続けて書いた引用は、行ごとに札にする', () => {
    expect(parseNote('> 言葉A（p.10）\n> 言葉B（p.20）')).toEqual([{ kind: 'quote', blocks: [
      para(text('言葉A'), { kind: 'page', page: 10 }, text('\n言葉B'), { kind: 'page', page: 20 }),
    ] }])
  })
  it('行の途中の（p.数字）と、引用の外の（p.数字）は文字のまま', () => {
    expect(parseNote('> （p.42）のあと')).toEqual([{ kind: 'quote', blocks: [para(text('（p.42）のあと'))] }])
    expect(parseNote('参考文献（p.3）')).toEqual([para(text('参考文献（p.3）'))])
  })
})

describe('引用にページを付ける（Issue #229）', () => {
  it('行の頭に > を、行の終わりに（p.数字）を入れる', () => {
    expect(applyFormat('本の言葉', { start: 0, end: 4 }, { quote: 42 }).body).toBe('> 本の言葉（p.42）')
    expect(applyFormat('前\n本の言葉\n後', { start: 3, end: 3 }, { quote: 7 }).body).toBe('前\n> 本の言葉（p.7）\n後')
  })
  it('何行も選んだときは、どの行も引用にして、最後の行にページを付ける', () => {
    expect(applyFormat('一行目\n二行目', { start: 0, end: 7 }, { quote: 5 }).body).toBe('> 一行目\n> 二行目（p.5）')
  })
  it('ページが空なら > だけ', () => {
    expect(applyFormat('本の言葉', { start: 0, end: 4 }, { quote: null }).body).toBe('> 本の言葉')
  })
})

describe('本へのつながり（Issue #232）', () => {
  it('[[名前]] を本へのつながりとして読む', () => {
    expect(parseInline('→[[夜と霧]]と同じ')).toEqual([
      { kind: 'text', text: '→' },
      { kind: 'book', title: '夜と霧' },
      { kind: 'text', text: 'と同じ' },
    ])
  })
  it('名前の前後の空白は除く', () => {
    expect(parseInline('[[ 夜と霧 ]]')).toEqual([{ kind: 'book', title: '夜と霧' }])
  })
  it('太字の中でも読む', () => {
    expect(parseInline('**[[夜と霧]]**')).toEqual([{ kind: 'bold', children: [{ kind: 'book', title: '夜と霧' }] }])
  })
  it.each(['[[夜と霧', '[[]]', '[[  ]]', '[[夜と\n霧]]'])('%j は文字のまま', s => {
    expect(parseInline(s).some(n => n.kind === 'book')).toBe(false)
    expect(parseInline(s).map(n => (n.kind === 'text' ? n.text : '')).join('')).toBe(s)
  })
  it('noteBookLinks は重複なしで出てきた順', () => {
    expect(noteBookLinks('[[A]] と [[B]]、また [[A]]')).toEqual(['A', 'B'])
  })
  it('noteBookLinks は引用・箇条書きの中も拾う', () => {
    expect(noteBookLinks('> [[A]]（p.3）\n\n- [[B]]\n- **[[C]]**')).toEqual(['A', 'B', 'C'])
  })
  it('applyFormat の book は選んだ範囲を [[名前]] にしてカーソルを後ろに置く', () => {
    expect(applyFormat('ab', { start: 1, end: 1 }, { book: '夜と霧' })).toEqual({ body: 'a[[夜と霧]]b', sel: { start: 8, end: 8 } })
    expect(applyFormat('aXYb', { start: 1, end: 3 }, { book: 'Z' })).toEqual({ body: 'a[[Z]]b', sel: { start: 6, end: 6 } })
  })
})
