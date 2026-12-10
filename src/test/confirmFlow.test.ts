import { describe, it, expect, vi, beforeEach } from 'vitest'

const nativeConfirm = vi.hoisted(() => vi.fn())
vi.mock('../lib/native', () => ({ nativeConfirm }))

import { confirmAction } from '../lib/confirmFlow'

const action = (requireReason?: boolean) => ({
  message: 'サジェスト「本」を削除しますか？', confirmLabel: '削除する', danger: true, requireReason,
  onConfirm: vi.fn(() => Promise.resolve()),
})

// 実行中の表示・時間切れ・失敗の表示は、管理画面の useBusyAction().run が受け持つ
let run: ReturnType<typeof vi.fn<(fn: () => Promise<unknown>) => Promise<boolean>>>
beforeEach(() => {
  nativeConfirm.mockReset()
  run = vi.fn(async (fn: () => Promise<unknown>) => { await fn(); return true })
})

// 管理画面の確認: 理由の欄がないものだけ iOS の確認画面にする
describe('confirmAction', () => {
  it('管理画面: アプリでサジェストの削除を押すと nativeConfirm が呼ばれ、true なら削除する', async () => {
    nativeConfirm.mockResolvedValue(true)
    const a = action(false); const showWeb = vi.fn()
    await confirmAction(a, showWeb, run)
    expect(nativeConfirm).toHaveBeenCalledWith({ message: a.message, okButtonTitle: '削除する', cancelButtonTitle: 'キャンセル' })
    expect(a.onConfirm).toHaveBeenCalledWith('')
    expect(showWeb).not.toHaveBeenCalled()
  })
  it('管理画面: nativeConfirm が false なら何もしない', async () => {
    nativeConfirm.mockResolvedValue(false)
    const a = action(false); const showWeb = vi.fn()
    await confirmAction(a, showWeb, run)
    expect(a.onConfirm).not.toHaveBeenCalled()
    expect(showWeb).not.toHaveBeenCalled()
  })
  it('管理画面: nativeConfirm が null（Web）なら、いままでどおり ConfirmDialog が出る', async () => {
    nativeConfirm.mockResolvedValue(null)
    const a = action(false); const showWeb = vi.fn()
    await confirmAction(a, showWeb, run)
    expect(showWeb).toHaveBeenCalledWith(a)
  })
  it('管理画面: 理由の欄がある確認（ロールの変更など）は、アプリでも ConfirmDialog', async () => {
    const a = action(undefined); const showWeb = vi.fn()
    await confirmAction(a, showWeb, run)
    expect(nativeConfirm).not.toHaveBeenCalled()
    expect(showWeb).toHaveBeenCalledWith(a)
  })
  it('iOS の確認で「はい」なら、run を通して実行する（失敗を握りつぶさず、二度押しも防ぐ）', async () => {
    nativeConfirm.mockResolvedValue(true)
    const a = action(false)
    await confirmAction(a, vi.fn(), run)
    expect(run).toHaveBeenCalledTimes(1)
    expect(a.onConfirm).toHaveBeenCalledTimes(1)
  })
})
