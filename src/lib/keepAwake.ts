// 「タイマーが動いている間は画面を消さない」のオン・オフ。端末ごとに覚え、ほかの端末とはそろえない
// （机に置く iPhone と、持ち歩く端末で使い分けたいことがあるため）。はじめはオン
const KEY = 'pr_keep_awake'

export function isKeepAwakeEnabled(): boolean {
  try { return localStorage.getItem(KEY) !== '0' } catch { return true }
}

const listeners = new Set<(on: boolean) => void>()

export function setKeepAwakeEnabled(on: boolean): void {
  try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* 保存できなくても続ける */ }
  for (const cb of listeners) cb(on)
}

/** オン・オフが変わったときに呼ぶ関数を登録する。戻り値で登録を外す */
export function onKeepAwakeEnabledChange(cb: (on: boolean) => void): () => void {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}
