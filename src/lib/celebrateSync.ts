import { getUserSettings, saveUserSettings } from './db'
import { isCelebrateEnabled, setCelebrateEnabled } from './celebrations'

// サーバーに送れなかった切り替えがあることの印。中身はだれの切り替えか（利用者の ID）。
// 同じ人が次にログインしたときだけ、サーバーの値より先に送り直す（別の人のサーバーには送らない）
const DIRTY_KEY = 'pr_celebrate_dirty'

function dirtyOwner(): string | null {
  try { return localStorage.getItem(DIRTY_KEY) } catch { return null }
}
function setDirtyOwner(userId: string | null): void {
  try {
    if (userId) localStorage.setItem(DIRTY_KEY, userId)
    else localStorage.removeItem(DIRTY_KEY)
  } catch { /* 保存できなくても続ける */ }
}

// この端末で切り替えた回数。サーバーを読んでいる間に切り替えられたら、読んだ古い値で上書きしないために使う
let localChanges = 0

// 送るのは 1 つずつ順に。すばやく切り替えても、あとに選んだ値が最後にサーバーへ届くようにする
let queue: Promise<void> = Promise.resolve()

function push(userId: string): Promise<void> {
  queue = queue.then(async () => {
    try {
      // 順番が来たときの端末の値（いちばん新しい選択）を送る
      await saveUserSettings(userId, { celebrate: isCelebrateEnabled() })
      if (dirtyOwner() === userId) setDirtyOwner(null)
    } catch {
      setDirtyOwner(userId)
    }
  })
  return queue
}

/**
 * ログインしたとき（起動時を含む）に、お祝いのオン・オフをサーバーとそろえる。
 * サーバーに値があればそれに合わせ、なければこの端末の値を送る。
 * 通信に失敗しても、この端末の値のままで続ける（アプリは止めない）。
 */
export async function syncCelebrateOnLogin(userId: string): Promise<void> {
  const owner = dirtyOwner()
  if (owner === userId) return push(userId)
  // 別の人の送れなかった印は、この人には関係ないので消す
  if (owner) setDirtyOwner(null)
  const changesBefore = localChanges
  try {
    const remote = (await getUserSettings(userId))?.celebrate ?? null
    // 読んでいる間に切り替えられていたら、その選択を残す（送るのは changeCelebrate が行う）
    if (localChanges !== changesBefore) return
    if (remote === null) return push(userId)
    setCelebrateEnabled(remote)
  } catch {
    // 読めなかったときは、この端末の値のまま
  }
}

/** 設定の画面で切り替えたとき。ログインしていればサーバーにも送る */
export async function changeCelebrate(on: boolean, userId: string | null): Promise<void> {
  localChanges += 1
  setCelebrateEnabled(on)
  if (userId) await push(userId)
}
