// 読書メモの書式（Issue #223）。記号つきの文章を読み取り、画面に出すための形（ブロックと行の中の書式）にする。
// HTML は作らない（画面の部品は NoteView が React の要素で組み立てる）。読み取れない記号は文字のまま残す。
//
// 使える書式:
//   見出し `#`・`##`・`###` ／ 箇条書き `- ` ／ 番号つき `1. ` ／ チェック `- [ ] `・`- [x] `
//   引用 `> ` ／ 区切り線 `---` ／ 太字 `**…**`
//   マーカー `==…==`（黄）、`=={"red"}…==`・`=={"blue"}…==`・`=={"green"}…==`・`=={"yellow"}…==`
//   タグ `#名言`（# のあとに空白がないもの。Issue #229）／ 行の終わりのページ `（p.42）`（引用のページ。Issue #229）

export type MarkColor = 'yellow' | 'red' | 'blue' | 'green'

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; children: Inline[] }
  | { kind: 'mark'; color: MarkColor; children: Inline[] }
  | { kind: 'tag'; tag: string }
  | { kind: 'page'; page: number }
  /** 本へのつながり `[[本の名前]]`（Issue #232）。title は前後の空白を除いたもの */
  | { kind: 'book'; title: string }

export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3; inline: Inline[] }
  | { kind: 'paragraph'; inline: Inline[] }
  | { kind: 'bullet'; items: Inline[][] }
  | { kind: 'ordered'; items: Inline[][] }
  | { kind: 'check'; items: { checked: boolean; line: number; inline: Inline[] }[] }
  | { kind: 'quote'; blocks: Block[] }
  | { kind: 'rule' }

const COLORS: readonly MarkColor[] = ['yellow', 'red', 'blue', 'green']

// ---- 行の中の書式 ----

function pushText(out: Inline[], t: string): void {
  if (!t) return
  const last = out[out.length - 1]
  if (last?.kind === 'text') last.text += t
  else out.push({ kind: 'text', text: t })
}

/** マーカーの中身の頭にある色の指定を読む。知らない色や崩れた指定は黄色にして、中身はそのまま残す */
function readColor(inner: string): { color: MarkColor; rest: string } {
  // iPhone のキーボードが " を “” に変えることがあるので、どちらも受け付ける
  const m = /^\{["“”]([a-z]+)["“”]\}/.exec(inner)
  if (m && (COLORS as readonly string[]).includes(m[1])) {
    return { color: m[1] as MarkColor, rest: inner.slice(m[0].length) }
  }
  return { color: 'yellow', rest: inner }
}

// タグの前に来てよい文字と、タグの終わりになる文字（空白・句読点・括弧・記号・#）。
// 全角の句読点・コロン・三点リーダー・かぎ括弧のなかまも区切りにする（#271）
const TAG_BOUNDARY = /[\s、。,.!?！？，．：；:;…‥「」『』()（）[\]【】〈〉《》＜＞<>“”‘’"'#＃]/
// 行の終わり（次が改行か、文の終わり）の（p.数字）
// 手で打ったときに残りがちな、あとの空白は（p.数字）といっしょに読む（#280）
const PAGE_AT_LINE_END = /[（(]p\.(\d+)[）)][ \t\u3000]*(?=\n|$)/

function parseInlineInner(s: string): Inline[] {
  const out: Inline[] = []
  let i = 0
  // 直前がタグで終わったか（`#a#b` の 2 つ目もタグにする）
  let afterTag = false
  while (i < s.length) {
    if (s.startsWith('**', i)) {
      const close = s.indexOf('**', i + 2)
      if (close > i + 2) {
        out.push({ kind: 'bold', children: parseInlineInner(s.slice(i + 2, close)) })
        i = close + 2
        afterTag = false
        continue
      }
    }
    if (s.startsWith('==', i)) {
      const close = s.indexOf('==', i + 2)
      if (close > i + 2) {
        const { color, rest } = readColor(s.slice(i + 2, close))
        out.push({ kind: 'mark', color, children: parseInlineInner(rest) })
        i = close + 2
        afterTag = false
        continue
      }
    }
    if (s.startsWith('[[', i)) {
      // 本へのつながり（Issue #232）。同じ行の中で閉じていて、中身が空でないときだけ
      const close = s.indexOf(']]', i + 2)
      const inner = close === -1 ? '' : s.slice(i + 2, close)
      const title = inner.trim()
      if (close !== -1 && title && !inner.includes('\n') && !inner.includes('[[')) {
        out.push({ kind: 'book', title })
        i = close + 2
        afterTag = false
        continue
      }
    }
    // 全角の ＃ もタグの始まりにする（#271）
    if ((s[i] === '#' || s[i] === '＃') && (i === 0 || afterTag || TAG_BOUNDARY.test(s[i - 1]))) {
      let j = i + 1
      while (j < s.length && !TAG_BOUNDARY.test(s[j])) j++
      const tag = s.slice(i + 1, j)
      if (tag && !/^\d+$/.test(tag)) {
        out.push({ kind: 'tag', tag })
        i = j
        afterTag = true
        continue
      }
    }
    pushText(out, s[i])
    i++
    afterTag = false
  }
  return out
}

/** 行の中の書式を読む */
export function parseInline(s: string): Inline[] {
  return parseInlineInner(s)
}

/** 引用の中で、行の終わりの（p.数字）をページの札にする（Issue #229。引用の外の文章は変えない） */
function pageChips(list: Inline[]): Inline[] {
  const out: Inline[] = []
  list.forEach((n, idx) => {
    if (n.kind !== 'text') { out.push(n); return }
    const isLast = idx === list.length - 1
    const re = new RegExp(PAGE_AT_LINE_END.source, 'g')
    let pos = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(n.text))) {
      const end = m.index + m[0].length
      if (end < n.text.length || isLast) {
        if (m.index > pos) pushText(out, n.text.slice(pos, m.index))
        out.push({ kind: 'page', page: Number(m[1]) })
        pos = end
      }
    }
    if (pos < n.text.length) pushText(out, n.text.slice(pos))
  })
  return out
}

function quotePages(blocks: Block[]): Block[] {
  return blocks.map(b => {
    if (b.kind === 'paragraph' || b.kind === 'heading') return { ...b, inline: pageChips(b.inline) }
    if (b.kind === 'bullet' || b.kind === 'ordered') return { ...b, items: b.items.map(pageChips) }
    if (b.kind === 'check') return { ...b, items: b.items.map(it => ({ ...it, inline: pageChips(it.inline) })) }
    return b
  })
}

// ---- ブロック ----

const HEADING = /^(#{1,3}) (.*)$/
const CHECK = /^- \[([ xX])\] ?(.*)$/
const BULLET = /^- (.*)$/
const ORDERED = /^\d+\. (.*)$/
const QUOTE = /^> ?(.*)$/

/** lineOffset は、引用の中で行番号をもとの文章の行番号にそろえるためのもの */
function parseLines(lines: string[], lineOffset: number): Block[] {
  const blocks: Block[] = []
  let para: string[] = []
  const flushPara = () => {
    if (para.length) blocks.push({ kind: 'paragraph', inline: parseInline(para.join('\n')) })
    para = []
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    // 段落を閉じてから見る（段落をはさんだリストを、前のリストにまとめないため）
    const lastBlock = () => blocks[blocks.length - 1]
    let m: RegExpExecArray | null

    if (line.trim() === '') { flushPara(); continue }

    if (QUOTE.test(line)) {
      flushPara()
      const start = i
      const inner: string[] = []
      while (i < lines.length && QUOTE.test(lines[i])) {
        inner.push((QUOTE.exec(lines[i]) as RegExpExecArray)[1])
        i++
      }
      i--
      blocks.push({ kind: 'quote', blocks: quotePages(parseLines(inner, lineOffset + start)) })
      continue
    }
    if (line.trim() === '---') { flushPara(); blocks.push({ kind: 'rule' }); continue }
    if ((m = HEADING.exec(line))) {
      flushPara()
      blocks.push({ kind: 'heading', level: m[1].length as 1 | 2 | 3, inline: parseInline(m[2]) })
      continue
    }
    if ((m = CHECK.exec(line))) {
      flushPara()
      const item = { checked: m[1] !== ' ', line: lineOffset + i, inline: parseInline(m[2]) }
      const last = lastBlock()
      if (last?.kind === 'check') last.items.push(item)
      else blocks.push({ kind: 'check', items: [item] })
      continue
    }
    if ((m = BULLET.exec(line))) {
      flushPara()
      const last = lastBlock()
      if (last?.kind === 'bullet') last.items.push(parseInline(m[1]))
      else blocks.push({ kind: 'bullet', items: [parseInline(m[1])] })
      continue
    }
    if ((m = ORDERED.exec(line))) {
      flushPara()
      const last = lastBlock()
      if (last?.kind === 'ordered') last.items.push(parseInline(m[1]))
      else blocks.push({ kind: 'ordered', items: [parseInline(m[1])] })
      continue
    }
    para.push(line)
  }
  flushPara()
  return blocks
}

export function parseNote(body: string): Block[] {
  return parseLines(body.replace(/\r\n?/g, '\n').split('\n'), 0)
}

/** その行（0 始まり）のチェックの印を入れかえる。チェックでない行なら変えない */
export function toggleCheck(body: string, line: number): string {
  // 読み取り（parseNote）と同じ行の数え方にするため、改行をそろえる
  const lines = body.replace(/\r\n?/g, '\n').split('\n')
  const target = lines[line]
  if (target === undefined) return body
  // 引用の中（重ねた引用も）のチェックも入れかえられるように、行の頭の `> ` は残す
  const m = /^((?:> ?)*- \[)([ xX])(\].*)$/.exec(target)
  if (!m) return body
  lines[line] = m[1] + (m[2] === ' ' ? 'x' : ' ') + m[3]
  return lines.join('\n')
}

// ---- 入力欄のボタン ----

export type Format = 'bold' | 'heading' | 'bullet' | 'ordered' | 'check' | 'quote' | 'rule' | { mark: MarkColor } | { quote: number | null } | { book: string }
export interface Selection { start: number; end: number }

function wrap(body: string, sel: Selection, before: string, after: string): { body: string; sel: Selection } {
  return {
    body: body.slice(0, sel.start) + before + body.slice(sel.start, sel.end) + after + body.slice(sel.end),
    sel: { start: sel.start + before.length, end: sel.end + before.length },
  }
}

function lineStart(body: string, pos: number): number {
  return body.lastIndexOf('\n', pos - 1) + 1
}

/** 入力欄のボタンを押したときに、記号を入れた文章と、新しい選択の位置を返す */
export function applyFormat(body: string, sel: Selection, fmt: Format): { body: string; sel: Selection } {
  if (fmt === 'bold') return wrap(body, sel, '**', '**')
  if (typeof fmt === 'object' && 'book' in fmt) {
    // 本へのつながり（Issue #232）: 選んだ範囲を [[名前]] に置き換え、カーソルを直後に置く
    const link = `[[${fmt.book}]]`
    const at = sel.start + link.length
    return { body: body.slice(0, sel.start) + link + body.slice(sel.end), sel: { start: at, end: at } }
  }
  if (typeof fmt === 'object' && 'quote' in fmt) {
    // 引用にページを付ける（Issue #229）: 行の頭に `> `、選んだ終わりの行の終わりに（p.数字）
    // 選んだ行すべてを引用にする（下の行から入れて、上の行の位置をずらさない）
    const starts: number[] = []
    for (let p = lineStart(body, sel.start); ; ) {
      starts.push(p)
      const nl = body.indexOf('\n', p)
      if (nl === -1 || nl >= sel.end) break
      p = nl + 1
    }
    let qbody = body
    for (const p of [...starts].reverse()) qbody = qbody.slice(0, p) + '> ' + qbody.slice(p)
    const shift = 2 * starts.length
    const quoted = { body: qbody, sel: { start: sel.start + 2, end: sel.end + shift } }
    if (fmt.quote === null) return quoted
    const nl = quoted.body.indexOf('\n', quoted.sel.end)
    const end = nl === -1 ? quoted.body.length : nl
    const page = `（p.${fmt.quote}）`
    return { body: quoted.body.slice(0, end) + page + quoted.body.slice(end), sel: quoted.sel }
  }
  if (typeof fmt === 'object') return wrap(body, sel, fmt.mark === 'yellow' ? '==' : `=={"${fmt.mark}"}`, '==')

  const ls = lineStart(body, sel.start)
  if (fmt === 'heading') {
    const rest = body.slice(ls)
    const m = /^(#{1,3}) /.exec(rest)
    const level = m ? m[1].length : 0
    const next = level >= 3 ? '' : '#'.repeat(level + 1) + ' '
    const removed = m ? m[0].length : 0
    const delta = next.length - removed
    return {
      body: body.slice(0, ls) + next + rest.slice(removed),
      sel: { start: Math.max(ls, sel.start + delta), end: Math.max(ls, sel.end + delta) },
    }
  }
  if (fmt === 'rule') {
    const before = body.slice(0, sel.start)
    const insert = (before && !before.endsWith('\n') ? '\n' : '') + '---\n'
    const pos = sel.start + insert.length
    return { body: before + insert + body.slice(sel.start), sel: { start: pos, end: pos } }
  }
  const prefix = { bullet: '- ', ordered: '1. ', check: '- [ ] ', quote: '> ' }[fmt]
  return {
    body: body.slice(0, ls) + prefix + body.slice(ls),
    sel: { start: sel.start + prefix.length, end: sel.end + prefix.length },
  }
}

// ---- タグ ----

// タグや本の名前を、行の中の書式の木から集める（pick が文字を返したものを、重なりなく出てきた順に）
type Pick = (n: Inline) => string | undefined

function collectInline(list: Inline[], out: string[], pick: Pick): void {
  for (const n of list) {
    const v = pick(n)
    if (v !== undefined) { if (!out.includes(v)) out.push(v) }
    else if (n.kind === 'bold' || n.kind === 'mark') collectInline(n.children, out, pick)
  }
}

function collectBlocks(blocks: Block[], out: string[], pick: Pick): void {
  for (const b of blocks) {
    if (b.kind === 'heading' || b.kind === 'paragraph') collectInline(b.inline, out, pick)
    else if (b.kind === 'bullet' || b.kind === 'ordered') b.items.forEach(it => collectInline(it, out, pick))
    else if (b.kind === 'check') b.items.forEach(it => collectInline(it.inline, out, pick))
    else if (b.kind === 'quote') collectBlocks(b.blocks, out, pick)
  }
}

/** メモに書かれたタグ（# は付けない）を、出てきた順に重なりなく返す */
export function noteTags(body: string): string[] {
  const out: string[] = []
  collectBlocks(parseNote(body), out, n => (n.kind === 'tag' ? n.tag : undefined))
  return out
}

/** メモの中の本へのつながりの名前を、出てきた順に重なりなく返す（Issue #232） */
export function noteBookLinks(body: string): string[] {
  const out: string[] = []
  collectBlocks(parseNote(body), out, n => (n.kind === 'book' ? n.title : undefined))
  return out
}
