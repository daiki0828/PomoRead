// 管理画面の確認の出し分け。理由の欄がない確認だけ、iPhone アプリでは iOS の確認画面にする
import { nativeConfirm } from './native'

export interface ConfirmableAction {
  message: string
  confirmLabel: string
  /** 理由の入力を必須にするか（省略時は必須） */
  requireReason?: boolean
  onConfirm: (reason: string) => Promise<void>
}

/**
 * 理由の欄がない確認は、iPhone アプリなら iOS の確認画面で聞き、「はい」なら実行する。
 * Web のとき・iOS の確認画面が出せなかったとき・理由の欄があるときは、showWeb でアプリの確認画面を出す
 */
export async function confirmAction<A extends ConfirmableAction>(action: A, showWeb: (a: A) => void): Promise<void> {
  if (action.requireReason !== false) { showWeb(action); return }
  const ok = await nativeConfirm({ message: action.message, okButtonTitle: action.confirmLabel, cancelButtonTitle: 'キャンセル' })
  if (ok === null) { showWeb(action); return }
  if (ok) await action.onConfirm('')
}
