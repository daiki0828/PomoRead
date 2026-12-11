import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const native = vi.hoisted(() => ({ value: false }))
const ln = vi.hoisted(() => ({
  checkPermissions: vi.fn(() => Promise.resolve({ display: 'granted' })),
  requestPermissions: vi.fn(() => Promise.resolve({ display: 'granted' })),
  schedule: vi.fn(() => Promise.resolve()),
  cancel: vi.fn(() => Promise.resolve()),
}))
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native.value } }))
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: ln }))

import { scheduleTimerNotification, cancelTimerNotification, showTimerNotificationIfHidden } from '../lib/timerNotify'

describe('timerNotify（アプリ）', () => {
  beforeEach(() => { native.value = true; Object.values(ln).forEach(f => f.mockClear()) })

  it('終了時刻にローカル通知を予約する（前の予約は取り消す）', async () => {
    const at = new Date(2026, 10, 26, 10, 25).getTime()
    await scheduleTimerNotification('focus', at)
    expect(ln.cancel).toHaveBeenCalled()
    expect(ln.schedule).toHaveBeenCalledWith({
      notifications: [expect.objectContaining({ title: '集中時間が終わりました', schedule: expect.objectContaining({ at: new Date(at) }) })],
    })
  })

  it('集中の終わりと一緒に、休憩の終わりも予約できる', async () => {
    const focusEnd = new Date(2026, 10, 26, 10, 25).getTime()
    const breakEnd = new Date(2026, 10, 26, 10, 30).getTime()
    await scheduleTimerNotification('focus', focusEnd, breakEnd)
    expect(ln.schedule).toHaveBeenCalledWith({
      notifications: [
        expect.objectContaining({ id: 1001, title: '集中時間が終わりました', schedule: expect.objectContaining({ at: new Date(focusEnd) }) }),
        expect.objectContaining({ id: 1002, title: '休憩が終わりました', schedule: expect.objectContaining({ at: new Date(breakEnd) }) }),
      ],
    })
  })

  it('集中の終わりと、そのあとの長い休憩の終わりを予約する（#224）', async () => {
    const focusEnd = new Date(2026, 10, 26, 10, 25).getTime()
    const longEnd = new Date(2026, 10, 26, 10, 40).getTime()
    await scheduleTimerNotification('focus', focusEnd, longEnd, 'longBreak')
    expect(ln.schedule).toHaveBeenCalledWith({
      notifications: [
        expect.objectContaining({ id: 1001, title: '集中時間が終わりました' }),
        expect.objectContaining({ id: 1002, title: '長い休憩が終わりました', schedule: expect.objectContaining({ at: new Date(longEnd) }) }),
      ],
    })
  })

  it('長い休憩の終わりを予約する（#224）', async () => {
    const at = new Date(2026, 10, 26, 10, 40).getTime()
    await scheduleTimerNotification('longBreak', at)
    expect(ln.schedule).toHaveBeenCalledWith({
      notifications: [expect.objectContaining({ title: '長い休憩が終わりました', body: '次の集中を始めましょう。' })],
    })
  })

  it('許可されていなければ予約しない', async () => {
    ln.checkPermissions.mockResolvedValueOnce({ display: 'denied' })
    await scheduleTimerNotification('break', Date.now() + 1000)
    expect(ln.schedule).not.toHaveBeenCalled()
  })

  it('取り消し', async () => {
    await cancelTimerNotification()
    expect(ln.cancel).toHaveBeenCalledWith({ notifications: [{ id: 1001 }, { id: 1002 }] })
  })
})

describe('timerNotify（Web）', () => {
  const ctor = vi.fn()
  let hidden = true
  beforeEach(() => {
    native.value = false
    ctor.mockClear()
    hidden = true
    vi.stubGlobal('Notification', Object.assign(function (this: object, title: string, opts: object) { ctor(title, opts) }, { permission: 'granted' }))
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('タブが裏にあるときだけ通知を出す', () => {
    showTimerNotificationIfHidden('focus')
    expect(ctor).toHaveBeenCalledWith('集中時間が終わりました', expect.objectContaining({ body: expect.any(String) }))
    hidden = false
    showTimerNotificationIfHidden('break')
    expect(ctor).toHaveBeenCalledTimes(1)
  })

  it('長い休憩が終わったときも、裏にあれば通知を出す（#224）', () => {
    showTimerNotificationIfHidden('longBreak')
    expect(ctor).toHaveBeenCalledWith('長い休憩が終わりました', expect.objectContaining({ body: '次の集中を始めましょう。' }))
  })

  it('Web ではローカル通知の予約はしない', async () => {
    await scheduleTimerNotification('focus', Date.now() + 1000)
    expect(ln.schedule).not.toHaveBeenCalled()
  })
})
