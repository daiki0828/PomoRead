import { describe, it, expect } from 'vitest'
import { exportNotes, noteBodyToMarkdown, safeFileName } from '../lib/noteExport'
import type { Book, ReadingNote, Session } from '../types'

const book = (id: string, title: string, extra: Partial<Book> = {}): Book =>
  ({ id, title, author: '夏目漱石', publisher: '新潮社', totalPages: 300, currentPage: 0, genre: '小説', status: 'done', createdAt: '', ...extra } as Book)

const at = (d: number, h = 12, m = 0) => new Date(2026, 11, d, h, m).toISOString()
const note = (id: string, body: string, extra: Partial<ReadingNote> = {}): ReadingNote =>
  ({ id, bookId: 'b1', body, createdAt: at(10), updatedAt: at(10), ...extra })
const NOW = new Date(2026, 11, 13, 9)

describe('noteBodyToMarkdown', () => {
  it('本文の見出しの段を下げ、6段で止める', () => {
    expect(noteBodyToMarkdown('# A\n## B\n### C\n本文', 'obsidian')).toBe('#### A\n##### B\n###### C\n本文')
  })

  it('Notionは見出しが4段までなので、本文の大見出しを3段、それより小さい見出しを4段にする', () => {
    expect(noteBodyToMarkdown('# A\n## B\n### C\n本文', 'notion')).toBe('### A\n#### B\n#### C\n本文')
  })

  it('Obsidianはマーカーを==…==に、Notionは太字にする', () => {
    const body = '=={"red"}赤==と==黄==、閉じない==のまま'
    expect(noteBodyToMarkdown(body, 'obsidian')).toBe('==赤==と==黄==、閉じない==のまま')
    expect(noteBodyToMarkdown(body, 'notion')).toBe('**赤**と**黄**、閉じない==のまま')
  })
})

describe('noteBodyToMarkdown: アプリと同じ区切りになるよう空行を足す（レビュー）', () => {
  it('区切り線の前に空行を足す（前の行が見出しにならないように）', () => {
    expect(noteBodyToMarkdown('前の段落\n---\n次', 'obsidian')).toBe('前の段落\n\n---\n次')
  })
  it('引用や箇条書きのすぐ後のふつうの行の前に空行を足す', () => {
    expect(noteBodyToMarkdown('> 引用（p.4）\n感想', 'notion')).toBe('> 引用（p.4）\n\n感想')
    expect(noteBodyToMarkdown('- a\nb', 'notion')).toBe('- a\n\nb')
    expect(noteBodyToMarkdown('- [ ] a\nb', 'notion')).toBe('- [ ] a\n\nb')
    expect(noteBodyToMarkdown('1. a\nb', 'notion')).toBe('1. a\n\nb')
    expect(noteBodyToMarkdown('> a\n> b\n- c\n- d', 'notion')).toBe('> a\n> b\n- c\n- d')
  })
})

describe('exportNotes', () => {
  it('メモの1行目に日付・ページ・★・章を付ける', () => {
    const sessions: Session[] = [{ id: 's1', bookId: 'b1', bookTitle: '三四郎', date: '2026-12-10', duration: 25, endPage: 88 }]
    const r = exportNotes([book('b1', '三四郎')], [
      note('a', '本文A', { createdAt: at(13, 21, 5), page: 42, starred: true, chapter: '第3章' }),
      note('b', '本文B', { createdAt: at(11), sessionId: 's1' }),
    ], sessions, 'notion', NOW)
    expect(r.text).toContain('2026年12月13日 21:05 ・ p.42 ・ ★ ・ 第3章\n\n本文A')
    expect(r.text).toContain('2026年12月11日 12:00 ・ p.88\n\n本文B')
  })

  it('本の中は古い順、本は最後に書いた時刻の新しい順', () => {
    const r = exportNotes([book('b1', '古い本'), book('b2', '新しい本')], [
      note('a2', 'あと', { createdAt: at(10, 20) }),
      note('a1', 'さき', { createdAt: at(10, 8) }),
      note('c', '別の本', { bookId: 'b2', createdAt: at(12) }),
    ], [], 'notion', NOW)
    expect(r.text.indexOf('# 新しい本')).toBeLessThan(r.text.indexOf('# 古い本'))
    expect(r.text.indexOf('さき')).toBeLessThan(r.text.indexOf('あと'))
  })

  it('Obsidianは本ごとのファイルで、頭にプロパティを付ける', () => {
    const r = exportNotes([book('b1', '三四郎')], [note('a', '本文')], [], 'obsidian', NOW)
    expect(r.files).toHaveLength(1)
    expect(r.files[0].name).toBe('三四郎.md')
    const t = r.files[0].text
    expect(t.startsWith('---\ntitle: "三四郎"\nauthor: "夏目漱石"\n')).toBe(true)
    for (const s of ['publisher: "新潮社"', 'status: "読了"', 'pages: 300', 'tags: [PomoRead]', 'exported: 2026-12-13']) expect(t).toContain(s)
    const end = t.indexOf('\n---\n', 4)
    expect(end).toBeGreaterThan(0)
    expect(t.slice(end)).toContain('本文')
  })

  it('プロパティの値の"と\\を逃がす', () => {
    const r = exportNotes([book('b1', 'X', { author: 'A "B" \\C' })], [note('a', 'x')], [], 'obsidian', NOW)
    expect(r.files[0].text).toContain('author: "A \\"B\\" \\\\C"')
  })

  it('Notionは1つのファイルで、本ごとに大見出しと著者の行', () => {
    const r = exportNotes([book('b1', '三四郎'), book('b2', 'こころ')], [note('a', 'x'), note('b', 'y', { bookId: 'b2' })], [], 'notion', NOW)
    expect(r.files).toHaveLength(1)
    expect(r.files[0].name).toBe('pomoread-notes-2026-12-13.md')
    expect(r.files[0].text).toContain('# 三四郎\n夏目漱石 ・ 新潮社')
    expect(r.files[0].text).toBe(r.text)
  })

  it('コピー用の文章は1つにまとめ、Obsidianでもプロパティを付けない', () => {
    const r = exportNotes([book('b1', '三四郎'), book('b2', 'こころ')], [note('a', 'x'), note('b', 'y', { bookId: 'b2' })], [], 'obsidian', NOW)
    expect(r.text).not.toContain('title:')
    expect(r.text).toContain('\n\n---\n\n')
  })

  it('同じ名前の本は (2) を付ける', () => {
    const r = exportNotes([book('b1', 'X'), book('b2', 'X')], [note('a', 'x'), note('b', 'y', { bookId: 'b2', createdAt: at(11) })], [], 'obsidian', NOW)
    expect(r.files.map(f => f.name).sort()).toEqual(['X (2).md', 'X.md'])
  })

  it('件数を数え、本棚にない本のメモは入れない', () => {
    const r = exportNotes([book('b1', '三四郎')], [note('a', 'x'), note('b', 'y'), note('c', 'z', { bookId: 'gone' })], [], 'notion', NOW)
    expect(r.bookCount).toBe(1)
    expect(r.noteCount).toBe(2)
    expect(r.text).not.toContain('z')
  })
})

describe('ファイル名のぶつかり（レビュー）', () => {
  it('付けた名前とぶつからないよう番号を上げ、大文字小文字の違いもぶつかりとみなす', () => {
    const r = exportNotes([book('b1', 'X'), book('b2', 'X'), book('b3', 'X (2)'), book('b4', 'abc'), book('b5', 'ABC')],
      ['b1', 'b2', 'b3', 'b4', 'b5'].map((id, i) => note(`n${i}`, 'x', { bookId: id, createdAt: at(10, i) })), [], 'obsidian', NOW)
    const names = r.files.map(f => f.name.normalize('NFC').toLowerCase())
    expect(new Set(names).size).toBe(5)
  })
})

describe('safeFileName', () => {
  it('ファイル名に使えない文字を置き換え、80文字で切る', () => {
    expect(safeFileName('a/b:c*?')).toBe('a-b-c--')
    expect(safeFileName('a'.repeat(200))).toHaveLength(80)
    expect(safeFileName('あ'.repeat(200))).toHaveLength(66) // 3 バイトの文字は 200 バイトで止まる
  })
  it('UTF-8 で 200 バイトまでに切る（絵文字の名前でも保存できるように）', () => {
    const name = safeFileName('😀'.repeat(90))
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(200)
    expect(name).toBe('😀'.repeat(50))
  })
})

describe('本へのつながり（Issue #232）', () => {
  it('Obsidian はそのまま [[名前]]', () => {
    expect(noteBodyToMarkdown('→[[夜と霧]]', 'obsidian')).toBe('→[[夜と霧]]')
  })
  it('Obsidian で、ファイル名に使えない文字のある名前は [[ファイル名|名前]]', () => {
    expect(noteBodyToMarkdown('[[A: B]]', 'obsidian')).toBe('[[A- B|A: B]]')
  })
  it('Notion は『名前』', () => {
    expect(noteBodyToMarkdown('→[[夜と霧]]', 'notion')).toBe('→『夜と霧』')
  })
  it('入れ子の [[a [[b]] は、アプリと同じく内側の b だけをつなぐ（#317）', () => {
    expect(noteBodyToMarkdown('[[a [[夜と霧]]', 'notion')).toBe('[[a 『夜と霧』')
    expect(noteBodyToMarkdown('[[a [[夜と霧]]', 'obsidian')).toBe('[[a [[夜と霧]]')
  })
  it('Obsidian で、大文字・小文字だけ違う名前の本は、書き出したファイルの名前でつなぐ（#317）', () => {
    const r = exportNotes([book('b1', 'Abc'), book('b2', 'abc')], [
      note('n1', 'A のメモ', { bookId: 'b1', createdAt: '2026-12-10T03:00:00.000Z' }),
      note('n2', '→[[abc]] と [[Abc]]', { bookId: 'b2', createdAt: '2026-12-11T03:00:00.000Z' }),
    ], [], 'obsidian', NOW)
    expect(r.files.map(f => f.name)).toEqual(['abc.md', 'Abc (2).md'])
    const b2 = r.files.find(f => f.name === 'abc.md')!.text
    expect(b2).toContain('→[[abc]] と [[Abc (2)|Abc]]')
  })
  it('閉じない [[ はどちらでもそのまま', () => {
    expect(noteBodyToMarkdown('[[夜と霧', 'obsidian')).toBe('[[夜と霧')
    expect(noteBodyToMarkdown('[[夜と霧', 'notion')).toBe('[[夜と霧')
  })
})

describe('書き出しの細かい点（#276）', () => {
  it('iPhone の曲がった引用符のマーカーも置き換える', () => {
    expect(noteBodyToMarkdown('=={“red”}赤==', 'obsidian')).toBe('==赤==')
    expect(noteBodyToMarkdown('=={”blue”}青==', 'notion')).toBe('**青**')
  })
  it('Notion: 内側の空白は太字の外に出し、中の太字の記号は外し、2 行にまたがるマーカーは行ごとに太字にする', () => {
    expect(noteBodyToMarkdown('a== x ==b', 'notion')).toBe('a **x** b')
    expect(noteBodyToMarkdown('==**大事**な所==', 'notion')).toBe('**大事な所**')
    expect(noteBodyToMarkdown('==一行目\n二行目==', 'notion')).toBe('**一行目**\n**二行目**')
    expect(noteBodyToMarkdown('==一行目\n二行目==', 'obsidian')).toBe('==一行目==\n==二行目==')
  })
  it('アプリで見出しにならない #### 以上の行は、書き出しでも見出しにしない', () => {
    expect(noteBodyToMarkdown('#### 小さい', 'obsidian')).toBe('\\#### 小さい')
    expect(noteBodyToMarkdown('###### x', 'notion')).toBe('\\###### x')
  })
  it('日時が読めないメモは、日付を出さない', () => {
    const { text } = exportNotes([book('b1', 'こころ')], [note('a', 'x', { createdAt: 'こわれた', page: 3 })], [], 'notion', NOW)
    expect(text).not.toContain('1970')
    expect(text).toContain('## p.3')
  })
  it('プロパティの題名の DEL・C1 制御文字・U+FEFF・行区切りを \\uXXXX にする', () => {
    const { files } = exportNotes([book('b1', 'a\u007fb\u0085c\ufeffd\u2028e')], [note('a', 'x')], [], 'obsidian', NOW)
    expect(files[0].text).toContain('title: "a\\u007fb\\u0085c\\ufeffd\\u2028e"')
  })
})

describe('safeFileName（#276）', () => {
  it('. で始まる名前は隠しファイルにならないよう前の . を外す', () => {
    expect(safeFileName('.hack')).toBe('hack')
    expect(safeFileName('...')).toBe('notes')
  })
  it('Windows の予約名には _ を付ける', () => {
    expect(safeFileName('CON')).toBe('_CON')
    expect(safeFileName('nul')).toBe('_nul')
    expect(safeFileName('com1.txt')).toBe('_com1.txt')
    expect(safeFileName('CONSOLE')).toBe('CONSOLE')
  })
  it('Obsidian のリンクを壊す # ^ [ ] | と制御文字を - にし、終わりの . と空白を外す', () => {
    expect(safeFileName('a#b^c[d]e|f')).toBe('a-b-c-d-e-f')
    expect(safeFileName('a\u0001b\u007fc')).toBe('a-b-c')
    expect(safeFileName('題名. ')).toBe('題名')
  })
})
