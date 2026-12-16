// iPhone アプリの iOS の部品（振動・確認・共有・ステータスバー・画面を消さない）を呼ぶ窓口。
// iPhone アプリでないときは何もしない（または Web の動きに戻す）。部品の呼び出しが失敗しても、アプリの動きは止めない
import { Capacitor, registerPlugin } from '@capacitor/core'
import { parseInbox, type InboxRead, type ShareBookEntry } from './shareInbox'
import type { WidgetState } from './widgetState'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { Dialog } from '@capacitor/dialog'
import { Share } from '@capacitor/share'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { StatusBar, Style } from '@capacitor/status-bar'

const isApp = (): boolean => Capacitor.isNativePlatform()
/** iPhone・Android のアプリの中で動いているか */
export const isNativeApp = isApp

/** 振動。待たずに返し、失敗は握りつぶす */
export function haptic(kind: 'success' | 'light' | 'selection'): void {
  if (!isApp()) return
  const run = async () => {
    if (kind === 'success') await Haptics.notification({ type: NotificationType.Success })
    else if (kind === 'light') await Haptics.impact({ style: ImpactStyle.Light })
    else {
      await Haptics.selectionStart()
      await Haptics.selectionChanged()
      await Haptics.selectionEnd()
    }
  }
  run().catch(() => {})
}

/** iOS の確認画面。iPhone アプリでない・失敗したときは null（呼び出し側が Web の確認画面を出す） */
export async function nativeConfirm(opts: { title?: string; message: string; okButtonTitle: string; cancelButtonTitle: string }): Promise<boolean | null> {
  if (!isApp()) return null
  try {
    const { value } = await Dialog.confirm(opts)
    return value
  } catch {
    return null
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

const isCancel = (e: unknown): boolean =>
  (e instanceof Error && (e.name === 'AbortError' || /cancel/i.test(e.message)))

/** 画像を共有する。iPhone アプリは iOS の共有の画面、Web は共有できればそれ、できなければダウンロード */
export async function shareImage(opts: { blob: Blob; text: string; fileName: string }): Promise<'shared' | 'saved' | 'cancelled'> {
  return shareFile(opts)
}

/**
 * ファイルを共有する（画像・Markdown・zip など。Issue #273）。iPhone アプリは共有の画面、
 * Web は共有できればその画面、できなければファイルの保存
 */
export async function shareFile(opts: { blob: Blob; fileName: string; text?: string }): Promise<'shared' | 'saved' | 'cancelled'> {
  const { blob, text, fileName } = opts
  if (isApp()) {
    try {
      const { uri } = await Filesystem.writeFile({ path: fileName, data: await blobToBase64(blob), directory: Directory.Cache })
      await Share.share(text === undefined ? { files: [uri] } : { text, files: [uri] })
      return 'shared'
    } catch (e) {
      if (isCancel(e)) return 'cancelled'
      throw e
    }
  }
  const file = new File([blob], fileName, { type: blob.type })
  if (typeof navigator.canShare === 'function' && typeof navigator.share === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share(text === undefined ? { files: [file] } : { files: [file], text })
      return 'shared'
    } catch (e) {
      if (isCancel(e)) return 'cancelled'
      // 共有できると答えたのに、ファイルの種類などで断るブラウザがある（パソコンの Safari・Chrome など。Issue #278）。
      // そのときはダウンロードに切り替える
    }
  }
  downloadBlob(blob, fileName)
  return 'saved'
}

/** ファイルをダウンロードする。URL をすぐに取り消すと保存されないブラウザがあるので、少し待ってから取り消す */
function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** ステータスバーの文字の色を、アプリの明るさに合わせる */
export function setStatusBarStyle(theme: 'light' | 'dark' | 'system'): void {
  if (!isApp()) return
  const style = theme === 'light' ? Style.Light : theme === 'dark' ? Style.Dark : Style.Default
  StatusBar.setStyle({ style }).catch(() => {})
}

// ---- 画面を消さない ----
// iPhone アプリは自前の部品（ios/App/App/KeepAwakePlugin.swift）、Web はブラウザの Screen Wake Lock を使う
interface KeepAwakePlugin { set(o: { on: boolean }): Promise<void> }
const KeepAwake = registerPlugin<KeepAwakePlugin>('KeepAwake')

let wantAwake = false
type WakeLockHandle = { release(): Promise<void>; addEventListener?(type: 'release', cb: () => void): void }
let wakeLock: WakeLockHandle | null = null
// 取っている途中のロック。重ねて頼まないよう、1 つだけにする
let pendingLock: Promise<void> | null = null

function requestWakeLock(): Promise<void> {
  const wl = (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLockHandle> } }).wakeLock
  if (!wl || wakeLock) return Promise.resolve()
  pendingLock ??= (async () => {
    try {
      const lock = await wl.request('screen')
      // 取っている間にオフにされていたら、すぐ外す
      if (!wantAwake) { await lock.release().catch(() => {}); return }
      wakeLock = lock
      // 電池が少ないときなど、ブラウザが自分で外したときは、次のオンで取り直せるようにする
      lock.addEventListener?.('release', () => { if (wakeLock === lock) wakeLock = null })
    } catch { /* 取れなくても、画面が消えるだけ */ }
    finally { pendingLock = null }
  })()
  // 途中でオフ→オンされても、取り終わったときの wantAwake で、残すか外すかを決める
  return pendingLock
}

// タブが裏に回るとブラウザが自動で外すので、戻ったときにオンのままなら取り直す
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') { wakeLock = null; return }
    if (wantAwake && !isApp()) void requestWakeLock()
  })
}

/** 画面を自動で暗くしない（on）／ふだんどおりに戻す（off）。失敗しても止めない */
export async function setKeepAwake(on: boolean): Promise<void> {
  wantAwake = on
  if (isApp()) {
    try { await KeepAwake.set({ on }) } catch { /* 古い版のアプリでは部品がない */ }
    return
  }
  if (on) {
    await requestWakeLock()
  } else if (wakeLock) {
    const lock = wakeLock
    wakeLock = null
    await lock.release().catch(() => {})
  }
}

/** 文をコピーする（Issue #273）。コピーできたら true、できないときは false（投げない） */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

// ---- 共有から送られたメモの置き場所（Issue #319） ----
// iPhone アプリの自前の部品（ios/App/App/ShareInboxPlugin.swift）で App Group の置き場所を読み書きする。
// Web・Android や、部品のない古い版のアプリでは何もしない
interface ShareInboxPlugin {
  setBooks(o: { json: string | null }): Promise<void>
  getInbox(): Promise<{ json: string | null }>
  remove(o: { ids: string[] }): Promise<void>
  clear(): Promise<void>
}
const ShareInbox = registerPlugin<ShareInboxPlugin>('ShareInbox')

/** 共有の画面に出す本の一覧を書き出す。null は消す（ログアウトしたとき） */
export async function writeShareBooks(list: ShareBookEntry[] | null): Promise<void> {
  if (!isApp()) return
  try { await ShareInbox.setBooks({ json: list === null ? null : JSON.stringify(list) }) } catch { /* 部品がない */ }
}

/** 共有から送られて、まだ取り込んでいないメモ（読めなかった行の印も返す） */
export async function readSharedNotes(): Promise<InboxRead> {
  const none: InboxRead = { notes: [], dropIds: [], dirty: false }
  if (!isApp()) return none
  try {
    const { json } = await ShareInbox.getInbox()
    return parseInbox(json)
  } catch {
    return none
  }
}

/** 取り込んだ（捨てた）メモを置き場所から消す。id のない読めない行と壊れた中身も一緒に消える */
export async function removeSharedNotes(ids: string[]): Promise<void> {
  if (!isApp()) return
  try { await ShareInbox.remove({ ids }) } catch { /* 部品がない */ }
}

/** まだ取り込んでいないメモを全部消す（ログアウトしたとき） */
export async function clearSharedNotes(): Promise<void> {
  if (!isApp()) return
  try { await ShareInbox.clear() } catch { /* 部品がない */ }
}

// ホーム画面のウィジェット（Issue #320）。iPhone アプリの自前の部品（ios/App/App/WidgetBridgePlugin.swift）で
// App Group の pr_widget_state に書き、ウィジェットに書き直しを頼む
interface WidgetBridgePlugin {
  setState(opts: { json: string | null }): Promise<void>
}
const WidgetBridge = registerPlugin<WidgetBridgePlugin>('WidgetBridge')

/** ウィジェットに出す値を書く。null なら消す（ログアウトしたとき） */
export async function writeWidgetState(state: WidgetState | null): Promise<void> {
  if (!isApp()) return
  try { await WidgetBridge.setState({ json: state === null ? null : JSON.stringify(state) }) } catch { /* 部品がない */ }
}
