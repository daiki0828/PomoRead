import { getCelebrateSetting, saveCelebrateSetting } from './db'
import { isCelebrateEnabled, setCelebrateEnabled } from './celebrations'

// サーバーに送れなかった切り替えがあることの印。次にログインしたとき、サーバーの値より先に送り直す
const DIRTY_KEY = 'pr_celebrate_dirty'

function isDirty(): boolean {
  try { return localStorage.getItem(DIRTY_KEY) === '1' } catch { return false }
}
function setDirty(on: boolean): void {
  try {
    if (on) localStorage.setItem(DIRTY_KEY, '1')
    else localStorage.removeItem(DIRTY_KEY)
  } catch { /* 保存できなくても続ける */ }
}

async function push(userId: string): Promise<void> {
  try {
    await saveCelebrateSetting(userId, isCelebrateEnabled())
    setDirty(false)
  } catch {
    setDirty(true)
  }
}

/**
 * ログインしたとき（起動時を含む）に、お祝いのオン・オフをサーバーとそろえる。
 * サーバーに値があればそれに合わせ、なければこの端末の値を送る。
 * 通信に失敗しても、この端末の値のままで続ける（アプリは止めない）。
 */
export async function syncCelebrateOnLogin(userId: string): Promise<void> {
  if (isDirty()) return push(userId)
  try {
    const remote = await getCelebrateSetting(userId)
    if (remote === null) return push(userId)
    setCelebrateEnabled(remote)
  } catch {
    // 読めなかったときは、この端末の値のまま
  }
}

/** 設定の画面で切り替えたとき。ログインしていればサーバーにも送る */
export async function changeCelebrate(on: boolean, userId: string | null): Promise<void> {
  setCelebrateEnabled(on)
  if (userId) await push(userId)
}
