// メモの書きかけを、本ごとに端末へ覚える（Issue #223）。休憩が終わってカードが閉じても消えないようにする
const KEY = 'pr_note_drafts'

function load(): Record<string, string> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}

export function getDraft(bookId: string): string {
  const v = load()[bookId]
  return typeof v === 'string' ? v : ''
}

export function setDraft(bookId: string, body: string): void {
  const all = load()
  if (body) all[bookId] = body
  else delete all[bookId]
  try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* 保存できなくても、書きかけが残らないだけ */ }
}

export function clearDraft(bookId: string): void {
  setDraft(bookId, '')
}
