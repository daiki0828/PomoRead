import type { Book, ReadingNote } from '../types'
import { parseNote, noteTags, type Block, type Inline } from './noteMarkdown'
import { normalize } from '../../supabase/functions/_shared/ndlBook'
import { toLocalDate } from './format'

// すべての本の読書メモを探す（Issue #230）。メモは端末に読み込み済みなので、サーバーには問い合わせない

export function inlineText(list: Inline[]): string {
  return list.map(n => {
    switch (n.kind) {
      case 'text': return n.text
      case 'bold':
      case 'mark': return inlineText(n.children)
      case 'tag': return `#${n.tag}`
      case 'page': return `p.${n.page}`
      case 'book': return `『${n.title}』`
    }
  }).join('')
}

export function blocksText(blocks: Block[]): string[] {
  const out: string[] = []
  for (const b of blocks) {
    switch (b.kind) {
      case 'heading':
      case 'paragraph': out.push(inlineText(b.inline)); break
      case 'bullet':
      case 'ordered': for (const it of b.items) out.push(inlineText(it)); break
      case 'check': for (const it of b.items) out.push(inlineText(it.inline)); break
      case 'quote': out.push(...blocksText(b.blocks)); break
      case 'rule': break
    }
  }
  return out
}

/** 画面に見えている文字（書式の記号を除く）。ブロックの間は改行 */
export function notePlainText(body: string): string {
  return blocksText(parseNote(body)).join('\n')
}

// 項目（段落・本の名前など）の区切り。normalize は空白や改行を消すので、消えない文字でつなぎ、項目をまたいで合わないようにする
const SEP = '\u0000'

export interface NoteQuery { words: string[]; tags: string[] }

/** 半角・全角の空白で区切る。# から始まる語はタグ。# だけの語と空の語は捨てる */
export function parseQuery(q: string): NoteQuery {
  const words: string[] = []
  const tags: string[] = []
  for (const raw of q.split(/[\s　]+/)) {
    if (!raw) continue
    if (raw.startsWith('#') || raw.startsWith('＃')) {
      const t = normalize(raw.slice(1))
      if (t) tags.push(t)
    } else {
      const w = normalize(raw)
      if (w) words.push(w)
    }
  }
  return { words, tags }
}

export interface SearchItem {
  note: ReadingNote
  book: Book
  /** 本文の段落ごとの見えている文字・本の名前・著者名・章を、それぞれそろえて SEP でつないだもの */
  key: string
  /** そろえたタグ */
  tags: string[]
  /** 表示用のタグ（そろえる前） */
  rawTags: string[]
}

function noteMs(n: ReadingNote): number {
  const t = Date.parse(n.createdAt)
  return Number.isNaN(t) ? 0 : t
}

/**
 * 下ごしらえ（探しやすい形にそろえた文字）を作る関数を返す。
 * 呼ぶたびに、id・更新時刻・本の名前・著者名が同じメモは、前に作ったものを使い回す
 */
export function createSearchIndex(): (notes: ReadingNote[], books: Book[]) => SearchItem[] {
  let cache = new Map<string, { stamp: string; item: SearchItem }>()
  return (notes, books) => {
    const byId = new Map(books.map(b => [b.id, b]))
    const next = new Map<string, { stamp: string; item: SearchItem }>()
    const items: { item: SearchItem; t: number; order: number }[] = []
    notes.forEach((note, order) => {
      const book = byId.get(note.bookId)
      if (!book) return
      const stamp = `${note.updatedAt}\u0000${note.body}\u0000${note.chapter ?? ''}\u0000${note.starred ? 1 : 0}\u0000${book.title}\u0000${book.author}`
      const hit = cache.get(note.id)
      let item: SearchItem
      if (hit && hit.stamp === stamp) {
        // 探す文字は同じなので使い回す。ページなどの表示に使う中身は新しいものにする
        item = hit.item.note === note && hit.item.book === book ? hit.item : { ...hit.item, note, book }
      } else {
        const rawTags = noteTags(note.body)
        item = {
          note,
          book,
          key: [...blocksText(parseNote(note.body)), book.title, book.author, note.chapter ?? ''].map(normalize).join(SEP),
          tags: rawTags.map(normalize),
          rawTags,
        }
      }
      next.set(note.id, { stamp, item })
      items.push({ item, t: noteMs(note), order })
    })
    cache = next
    return items.sort((a, b) => b.t - a.t || a.order - b.order).map(x => x.item)
  }
}

/** 言葉（かつ）・タグ（かつ）・★だけ・帯のタグで絞る。並びは変えない */
export function searchNotes(items: SearchItem[], query: NoteQuery, starredOnly: boolean, tag: string | null): SearchItem[] {
  const barTag = tag === null ? null : normalize(tag)
  return items.filter(i =>
    (!starredOnly || i.note.starred === true) &&
    (barTag === null || i.tags.includes(barTag)) &&
    query.tags.every(t => i.tags.includes(t)) &&
    query.words.every(w => i.key.includes(w)))
}

/** 端末の日付ごとにまとめる。並びは変えない */
export function groupByDay(items: SearchItem[]): { day: string; items: SearchItem[] }[] {
  const groups: { day: string; items: SearchItem[] }[] = []
  for (const item of items) {
    const day = toLocalDate(new Date(noteMs(item.note)))
    const last = groups[groups.length - 1]
    if (last && last.day === day) last.items.push(item)
    else groups.push({ day, items: [item] })
  }
  return groups
}

/**
 * 使われている回数の多い順のタグ（表示用）。同じ回数なら出てきた順。
 * 大きさや半角・全角だけが違うタグ（#AI と #ａｉ）は 1 つにまとめ、最初に出た書き方で出す（#272）
 */
export function allTags(items: SearchItem[]): string[] {
  const count = new Map<string, { label: string; n: number }>()
  for (const i of items) {
    i.rawTags.forEach((raw, j) => {
      const key = i.tags[j]
      const hit = count.get(key)
      if (hit) hit.n += 1
      else count.set(key, { label: raw, n: 1 })
    })
  }
  return [...count.values()].sort((a, b) => b.n - a.n).map(t => t.label)
}
