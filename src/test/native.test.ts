import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const env = vi.hoisted(() => ({ native: false }))
const m = vi.hoisted(() => ({
  notification: vi.fn(), impact: vi.fn(), selectionStart: vi.fn(), selectionChanged: vi.fn(), selectionEnd: vi.fn(),
  confirm: vi.fn(), share: vi.fn(), writeFile: vi.fn(), setStyle: vi.fn(), keepAwakeSet: vi.fn(() => Promise.resolve()),
  setBooks: vi.fn(), getInbox: vi.fn(), removeInbox: vi.fn(), clearInbox: vi.fn(), widgetSet: vi.fn(),
}))

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => env.native }, registerPlugin: (name: string) => (name === 'ShareInbox' ? { setBooks: m.setBooks, getInbox: m.getInbox, remove: m.removeInbox, clear: m.clearInbox } : name === 'WidgetBridge' ? { setState: m.widgetSet } : { set: m.keepAwakeSet }) }))
vi.mock('@capacitor/haptics', () => ({
  Haptics: { notification: m.notification, impact: m.impact, selectionStart: m.selectionStart, selectionChanged: m.selectionChanged, selectionEnd: m.selectionEnd },
  NotificationType: { Success: 'SUCCESS' },
  ImpactStyle: { Light: 'LIGHT' },
}))
vi.mock('@capacitor/dialog', () => ({ Dialog: { confirm: m.confirm } }))
vi.mock('@capacitor/share', () => ({ Share: { share: m.share } }))
vi.mock('@capacitor/filesystem', () => ({ Filesystem: { writeFile: m.writeFile }, Directory: { Cache: 'CACHE' } }))
vi.mock('@capacitor/status-bar', () => ({ StatusBar: { setStyle: m.setStyle }, Style: { Light: 'LIGHT', Dark: 'DARK', Default: 'DEFAULT' } }))

import { haptic, nativeConfirm, setKeepAwake, shareImage, shareFile, copyText, writeShareBooks, readSharedNotes, removeSharedNotes, clearSharedNotes, writeWidgetState } from '../lib/native'

const blob = () => new Blob(['png'], { type: 'image/png' })

beforeEach(() => {
  env.native = false
  for (const f of Object.values(m)) { f.mockReset(); f.mockResolvedValue(undefined) }
})
afterEach(() => { vi.unstubAllGlobals() })

describe('haptic', () => {
  it('アプリでないとき haptic は部品を呼ばない', () => {
    haptic('success'); haptic('light'); haptic('selection')
    expect(m.notification).not.toHaveBeenCalled()
    expect(m.impact).not.toHaveBeenCalled()
    expect(m.selectionStart).not.toHaveBeenCalled()
  })
  it('アプリで haptic("success") は notification(Success) を呼ぶ', () => {
    env.native = true
    haptic('success')
    expect(m.notification).toHaveBeenCalledWith({ type: 'SUCCESS' })
  })
  it('haptic の部品が失敗しても例外を投げない', async () => {
    env.native = true
    m.impact.mockRejectedValue(new Error('x'))
    expect(() => haptic('light')).not.toThrow()
    await Promise.resolve()
  })
})

describe('nativeConfirm', () => {
  const opts = { message: '消しますか', okButtonTitle: '削除', cancelButtonTitle: 'キャンセル' }
  it('アプリでないとき nativeConfirm は null', async () => {
    expect(await nativeConfirm(opts)).toBeNull()
    expect(m.confirm).not.toHaveBeenCalled()
  })
  it('アプリで nativeConfirm は Dialog.confirm の value を返す', async () => {
    env.native = true
    m.confirm.mockResolvedValue({ value: true })
    expect(await nativeConfirm(opts)).toBe(true)
    expect(m.confirm).toHaveBeenCalledWith(opts)
  })
  it('Dialog.confirm が失敗したら null', async () => {
    env.native = true
    m.confirm.mockRejectedValue(new Error('x'))
    expect(await nativeConfirm(opts)).toBeNull()
  })
})

describe('shareImage', () => {
  it('アプリで shareImage は書き出したファイルの uri と文を Share.share に渡し、shared', async () => {
    env.native = true
    m.writeFile.mockResolvedValue({ uri: 'file:///cache/a.png' })
    expect(await shareImage({ blob: blob(), text: 'ひとこと', fileName: 'a.png' })).toBe('shared')
    expect(m.writeFile).toHaveBeenCalledWith(expect.objectContaining({ path: 'a.png', directory: 'CACHE' }))
    expect(m.share).toHaveBeenCalledWith({ text: 'ひとこと', files: ['file:///cache/a.png'] })
  })
  it('アプリで共有を閉じたら cancelled（例外を投げない）', async () => {
    env.native = true
    m.writeFile.mockResolvedValue({ uri: 'file:///cache/a.png' })
    m.share.mockRejectedValue(new Error('Share canceled'))
    expect(await shareImage({ blob: blob(), text: 't', fileName: 'a.png' })).toBe('cancelled')
  })
  it('Web で canShare が true なら navigator.share、shared', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, canShare: () => true, share })
    expect(await shareImage({ blob: blob(), text: 't', fileName: 'a.png' })).toBe('shared')
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ text: 't' }))
  })
  it('Web で navigator.share が AbortError なら cancelled', async () => {
    const err = Object.assign(new Error('abort'), { name: 'AbortError' })
    vi.stubGlobal('navigator', { ...navigator, canShare: () => true, share: vi.fn().mockRejectedValue(err) })
    expect(await shareImage({ blob: blob(), text: 't', fileName: 'a.png' })).toBe('cancelled')
  })
  it('Web で canShare がないなら、ダウンロードして saved', async () => {
    vi.stubGlobal('navigator', { ...navigator, canShare: undefined, share: undefined })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    expect(await shareImage({ blob: blob(), text: 't', fileName: 'a.png' })).toBe('saved')
    expect(click).toHaveBeenCalled()
    click.mockRestore()
  })
})

describe('画面を消さない（iPhone アプリ）', () => {
  beforeEach(() => { env.native = true; m.keepAwakeSet.mockClear() })
  afterEach(() => { env.native = false })

  it('自前の部品に、オン・オフをそのまま渡す', async () => {
    await setKeepAwake(true)
    expect(m.keepAwakeSet).toHaveBeenLastCalledWith({ on: true })
    await setKeepAwake(false)
    expect(m.keepAwakeSet).toHaveBeenLastCalledWith({ on: false })
  })

  it('部品のない古い版のアプリでも止まらない', async () => {
    m.keepAwakeSet.mockRejectedValueOnce(new Error('not implemented'))
    await expect(setKeepAwake(true)).resolves.toBeUndefined()
  })
})

describe('shareFile・copyText（Issue #273）', () => {
  it('アプリで shareFile は文がないとき text を渡さない', async () => {
    env.native = true
    m.writeFile.mockResolvedValue({ uri: 'file:///cache/a.md' })
    expect(await shareFile({ blob: new Blob(['x'], { type: 'text/markdown' }), fileName: 'a.md' })).toBe('shared')
    expect(m.share).toHaveBeenCalledWith({ files: ['file:///cache/a.md'] })
  })
  it('Web で共有が取り消し以外で失敗したら（ファイルの種類を断られたなど）、ダウンロードして saved（Issue #278）', async () => {
    for (const err of [Object.assign(new Error('not allowed'), { name: 'NotAllowedError' }), new TypeError('unsupported')]) {
      vi.stubGlobal('navigator', { ...navigator, canShare: () => true, share: vi.fn().mockRejectedValue(err) })
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
      URL.createObjectURL = vi.fn(() => 'blob:x')
      URL.revokeObjectURL = vi.fn()
      expect(await shareFile({ blob: new Blob(['x'], { type: 'text/markdown' }), fileName: 'a.md' })).toBe('saved')
      expect(click).toHaveBeenCalled()
      click.mockRestore()
    }
  })
  it('Web のダウンロードは、URL をすぐには取り消さない（取り消すと保存されないブラウザがある。Issue #278）', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('navigator', { ...navigator, canShare: undefined, share: undefined })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    expect(await shareFile({ blob: new Blob(['x']), fileName: 'a.zip' })).toBe('saved')
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x')
    click.mockRestore()
    vi.useRealTimers()
  })
  it('コピーできたら true', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    expect(await copyText('abc')).toBe(true)
    expect(writeText).toHaveBeenCalledWith('abc')
  })
  it('clipboard がない・失敗するときは false（投げない）', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined })
    expect(await copyText('abc')).toBe(false)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
    expect(await copyText('abc')).toBe(false)
  })
})

describe('共有の置き場所（Issue #319）', () => {
  const entry = { id: 'b1', title: '夜と霧', status: 'reading' as const }
  const row = { id: 'n1', text: '言葉', page: null, bookId: 'b1', newBook: null, createdAt: '2026-12-16T01:00:00.000Z' }

  it('アプリで writeShareBooks は本の一覧を JSON で渡し、null ならキーを消す', async () => {
    env.native = true
    await writeShareBooks([entry])
    expect(m.setBooks).toHaveBeenCalledWith({ json: JSON.stringify([entry]) })
    await writeShareBooks(null)
    expect(m.setBooks).toHaveBeenLastCalledWith({ json: null })
  })
  it('アプリで readSharedNotes は置き場所の JSON を読み、形の合わない行を除く', async () => {
    env.native = true
    m.getInbox.mockResolvedValue({ json: JSON.stringify([row, { id: 'x' }]) })
    expect(await readSharedNotes()).toEqual({ notes: [row], dropIds: ['x'], dirty: true })
  })
  it('部品が失敗したら readSharedNotes は空', async () => {
    env.native = true
    m.getInbox.mockRejectedValue(new Error('no plugin'))
    expect(await readSharedNotes()).toEqual({ notes: [], dropIds: [], dirty: false })
  })
  it('アプリで removeSharedNotes は id を渡す', async () => {
    env.native = true
    await removeSharedNotes(['n1'])
    expect(m.removeInbox).toHaveBeenCalledWith({ ids: ['n1'] })
  })
  it('id がなくても removeSharedNotes は部品を呼ぶ（id のない読めない行を消すため）', async () => {
    env.native = true
    await removeSharedNotes([])
    expect(m.removeInbox).toHaveBeenCalledWith({ ids: [] })
  })
  it('アプリで clearSharedNotes は部品の clear を呼ぶ', async () => {
    env.native = true
    await clearSharedNotes()
    expect(m.clearInbox).toHaveBeenCalledTimes(1)
  })
  it('Web では部品を呼ばず、readSharedNotes は空', async () => {
    await writeShareBooks([entry])
    await removeSharedNotes(['n1'])
    await clearSharedNotes()
    expect(m.clearInbox).not.toHaveBeenCalled()
    expect(await readSharedNotes()).toEqual({ notes: [], dropIds: [], dirty: false })
    expect(m.setBooks).not.toHaveBeenCalled()
    expect(m.getInbox).not.toHaveBeenCalled()
    expect(m.removeInbox).not.toHaveBeenCalled()
  })
})

describe('ウィジェットの置き場所（Issue #320）', () => {
  const state = { date: '2026-12-16', count: 1, goal: 4, book: null, phase: 'idle' as const, paused: false, endAt: null, pausedLeftMs: null, totalMs: null, nextBreakMs: null }

  it('アプリで writeWidgetState は JSON を渡し、null ならキーを消す', async () => {
    env.native = true
    await writeWidgetState(state)
    expect(m.widgetSet).toHaveBeenCalledWith({ json: JSON.stringify(state) })
    await writeWidgetState(null)
    expect(m.widgetSet).toHaveBeenLastCalledWith({ json: null })
  })
  it('部品が失敗しても投げない', async () => {
    env.native = true
    m.widgetSet.mockRejectedValue(new Error('no plugin'))
    await expect(writeWidgetState(state)).resolves.toBeUndefined()
  })
  it('Web では部品を呼ばない', async () => {
    await writeWidgetState(state)
    expect(m.widgetSet).not.toHaveBeenCalled()
  })
})
