import { getUserSettings, saveUserSettings } from './db'
import { isCelebrateEnabled, setCelebrateEnabled } from './celebrations'
import {
  isValidBreak, isValidDailyGoal, isValidFocus, isValidLongBreakEvery, isValidLongBreakMin,
  loadTimerDurations, setTimerDurations, type TimerDurations,
} from './timerSettings'

// 端末をまたいでそろえる設定（お祝いのオン・オフ、タイマーの長さ・長い休憩・今日の目標）を、表 user_settings とそろえる。
// 別々に送ると、行がまだない人で、片方が作った行の既定値をもう片方が読んでしまうので、
// 送るときはいつも全部まとめて送る。

// サーバーに送れなかった変更があることの印。中身はだれの変更か（利用者の ID）。
// 同じ人が次にログインしたときだけ、サーバーの値より先に送り直す（別の人のサーバーには送らない）。
// 1.1.0 までのアプリはお祝いだけを pr_celebrate_dirty に残していたので、同じ意味として読む
const DIRTY_KEY = 'pr_settings_dirty'
const OLD_DIRTY_KEY = 'pr_celebrate_dirty'

function dirtyOwner(): string | null {
  try { return localStorage.getItem(DIRTY_KEY) ?? localStorage.getItem(OLD_DIRTY_KEY) } catch { return null }
}
function setDirtyOwner(userId: string | null): void {
  try {
    if (userId) {
      localStorage.setItem(DIRTY_KEY, userId)
    } else {
      localStorage.removeItem(DIRTY_KEY)
      localStorage.removeItem(OLD_DIRTY_KEY)
    }
  } catch { /* 保存できなくても続ける */ }
}

// いまログインしている人。タイマーの画面はログイン情報を持たないので、長さを変えたときはこの人に送る
let currentUserId: string | null = null

// この端末で変えた回数。サーバーを読んでいる間に変えられたら、読んだ古い値で上書きしないために使う
let localChanges = 0

// 送るのは 1 つずつ順に。すばやく変えても、あとに選んだ値が最後にサーバーへ届くようにする
let queue: Promise<void> = Promise.resolve()

function push(userId: string): Promise<void> {
  queue = queue.then(async () => {
    try {
      // 順番が来たときの端末の値（いちばん新しい選択）を送る
      const d = loadTimerDurations()
      await saveUserSettings(userId, {
        celebrate: isCelebrateEnabled(),
        focusMin: d.focusMin,
        breakMin: d.breakMin,
        longBreakEvery: d.longBreakEvery,
        longBreakMin: d.longBreakMin,
        dailyGoal: d.dailyGoal,
      })
      if (dirtyOwner() === userId) setDirtyOwner(null)
    } catch {
      setDirtyOwner(userId)
    }
  })
  return queue
}

/**
 * ログインしたとき（起動時を含む）に、設定をサーバーとそろえる。
 * サーバーに値があればそれに合わせ、なければこの端末の値を送る。
 * 古いアプリが作った行（空の列がある）や範囲の外の値なら、正しい項目だけ合わせて、端末の値で埋めて送る。
 * 通信に失敗しても、この端末の値のままで続ける（アプリは止めない）。
 */
export async function syncSettingsOnLogin(userId: string): Promise<void> {
  currentUserId = userId
  const owner = dirtyOwner()
  if (owner === userId) return push(userId)
  // 別の人の送れなかった印は、この人には関係ないので消す
  if (owner) setDirtyOwner(null)
  const changesBefore = localChanges
  try {
    const remote = await getUserSettings(userId)
    // 読んでいる間に変えられていたら、その選択を残す（送るのは change〜 が行う）
    if (localChanges !== changesBefore) return
    if (remote === null) return push(userId)
    setCelebrateEnabled(remote.celebrate)
    const local = loadTimerDurations()
    const merged: TimerDurations = {
      focusMin: isValidFocus(remote.focusMin) ? remote.focusMin : local.focusMin,
      breakMin: isValidBreak(remote.breakMin) ? remote.breakMin : local.breakMin,
      longBreakEvery: isValidLongBreakEvery(remote.longBreakEvery) ? remote.longBreakEvery : local.longBreakEvery,
      longBreakMin: isValidLongBreakMin(remote.longBreakMin) ? remote.longBreakMin : local.longBreakMin,
      dailyGoal: isValidDailyGoal(remote.dailyGoal) ? remote.dailyGoal : local.dailyGoal,
    }
    setTimerDurations(merged)
    const complete = isValidFocus(remote.focusMin) && isValidBreak(remote.breakMin) &&
      isValidLongBreakEvery(remote.longBreakEvery) && isValidLongBreakMin(remote.longBreakMin) && isValidDailyGoal(remote.dailyGoal)
    if (!complete) return push(userId)
  } catch {
    // 読めなかったときは、この端末の値のまま
  }
}

/** ログアウトしたとき。これ以降の変更はサーバーに送らない */
export function forgetSettingsUser(): void {
  currentUserId = null
}

/** 設定の画面でお祝いを切り替えたとき。ログインしていればサーバーにも送る */
export async function changeCelebrate(on: boolean, userId: string | null): Promise<void> {
  localChanges += 1
  setCelebrateEnabled(on)
  if (userId) await push(userId)
}

/** タイマーの設定（長さ・長い休憩・今日の目標）を変えたとき。ログインしていればサーバーにも送る */
export async function changeTimerDurations(d: TimerDurations): Promise<void> {
  localChanges += 1
  setTimerDurations(d)
  if (currentUserId) await push(currentUserId)
}
