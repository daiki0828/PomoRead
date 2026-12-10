// iPhone アプリの iOS の部品（振動・確認・共有・ステータスバー）を呼ぶ窓口。
// iPhone アプリでないときは何もしない（または Web の動きに戻す）。部品の呼び出しが失敗しても、アプリの動きは止めない
import { Capacitor } from '@capacitor/core'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { Dialog } from '@capacitor/dialog'
import { Share } from '@capacitor/share'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { StatusBar, Style } from '@capacitor/status-bar'

const isApp = (): boolean => Capacitor.isNativePlatform()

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
  const { blob, text, fileName } = opts
  if (isApp()) {
    try {
      const { uri } = await Filesystem.writeFile({ path: fileName, data: await blobToBase64(blob), directory: Directory.Cache })
      await Share.share({ text, files: [uri] })
      return 'shared'
    } catch (e) {
      if (isCancel(e)) return 'cancelled'
      throw e
    }
  }
  const file = new File([blob], fileName, { type: blob.type })
  if (typeof navigator.canShare === 'function' && typeof navigator.share === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text })
      return 'shared'
    } catch (e) {
      if (isCancel(e)) return 'cancelled'
      throw e
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  URL.revokeObjectURL(url)
  return 'saved'
}

/** ステータスバーの文字の色を、アプリの明るさに合わせる */
export function setStatusBarStyle(theme: 'light' | 'dark' | 'system'): void {
  if (!isApp()) return
  const style = theme === 'light' ? Style.Light : theme === 'dark' ? Style.Dark : Style.Default
  StatusBar.setStyle({ style }).catch(() => {})
}
