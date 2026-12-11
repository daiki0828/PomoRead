// その端末で前に選んだ本を覚えておき、候補の先頭に出す（Issue #253）。
// 通信がなくてもすぐ出せるように、端末（localStorage）に 30 冊まで覚える。
import { sameBook } from '../../supabase/functions/_shared/ndlBook.ts'
import type { SuggestBook } from '../suggestBooks'

/** 覚えておく本の数 */
export const RECENT_PICKS_MAX = 30
const KEY = 'pr_recent_picks'

const isBook = (v: unknown): v is SuggestBook =>
  !!v && typeof v === 'object' && typeof (v as SuggestBook).title === 'string' && typeof (v as SuggestBook).author === 'string'

export function getRecentPicks(): SuggestBook[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(raw) ? raw.filter(isBook) : []
  } catch {
    return []
  }
}

/** 選んだ本を先頭に覚える。同じ本はいままでのものを消す */
export function rememberPick(book: SuggestBook): void {
  const { fromNdl: _fromNdl, ...rest } = book
  const next = [rest, ...getRecentPicks().filter(b => !sameBook(b, book))].slice(0, RECENT_PICKS_MAX)
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // 保存できない端末（容量いっぱい・使えない設定）では覚えない
  }
}
