import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import TimerTab from '../components/TimerTab'
import type { Book } from '../types'
import { DEFAULT_DURATIONS, setTimerDurations } from '../lib/timerSettings'

const notify = vi.hoisted(() => ({
  requestTimerNotificationPermission: vi.fn(() => Promise.resolve()),
  scheduleTimerNotification: vi.fn(() => Promise.resolve()),
  cancelTimerNotification: vi.fn(() => Promise.resolve()),
  showTimerNotificationIfHidden: vi.fn(),
}))
vi.mock('../lib/timerNotify', () => notify)
const haptic = vi.hoisted(() => vi.fn())
const setKeepAwake = vi.hoisted(() => vi.fn((_on: boolean) => Promise.resolve()))
vi.mock('../lib/native', () => ({ haptic: (k: string) => haptic(k), setKeepAwake: (on: boolean) => setKeepAwake(on) }))

// タイマーで選んだ本は端末に覚える（Issue #354）ので、テストごとに忘れさせる
beforeEach(() => { localStorage.removeItem('pr_timer_book') })

const book = {
  id: 'b1', title: 'テスト本', author: '著者', totalPages: 100, currentPage: 0,
  genre: 'other', status: 'reading', sessions: 0, createdAt: '2026-11-01',
} as unknown as Book

function startWithBook(onSessionComplete = vi.fn()) {
  render(<TimerTab books={[book]} sessions={[]} onSessionComplete={onSessionComplete} onStatusChange={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: /本を選択/ }))
  fireEvent.click(screen.getByRole('button', { name: /テスト本/ }))
  fireEvent.click(screen.getByRole('button', { name: /スタート/ }))
  return onSessionComplete
}

// setInterval が呼ばれない（裏で止まっている）まま時間だけ進め、画面に戻ったことにする
function jumpAndReturn(ms: number) {
  act(() => {
    vi.setSystemTime(Date.now() + ms)
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

describe('TimerTab のタイマー', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0, 0))
  })
  afterEach(() => { vi.useRealTimers() })

  it('裏にいる間も時間が進み、戻ったときに正しい残り時間を表示する', () => {
    startWithBook()
    jumpAndReturn(10 * 60 * 1000)
    expect(screen.getByText('15:00')).toBeInTheDocument()
  })

  it('裏にいる間に集中が終わっていたら、1回だけ記録して休憩に移る', () => {
    const onSessionComplete = startWithBook()
    jumpAndReturn(26 * 60 * 1000)
    expect(onSessionComplete).toHaveBeenCalledTimes(1)
    expect(onSessionComplete.mock.calls[0][1]).toMatchObject({ bookId: 'b1', duration: 25, date: '2026-11-26' })
    expect(screen.getByText('休憩', { selector: '.phase-badge' })).toBeInTheDocument()
    // 集中の終了（10:25）から 1 分経っているので、休憩は残り 4 分
    expect(screen.getByText('04:00')).toBeInTheDocument()
  })

  it('一時停止中は時間が進まない', () => {
    startWithBook()
    jumpAndReturn(5 * 60 * 1000)
    fireEvent.click(screen.getByRole('button', { name: /一時停止/ }))
    jumpAndReturn(60 * 60 * 1000)
    expect(screen.getByText('20:00')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /スタート/ }))
    jumpAndReturn(60 * 1000)
    expect(screen.getByText('19:00')).toBeInTheDocument()
  })
})

describe('TimerTab の長時間放置', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0, 0))
  })
  afterEach(() => { vi.useRealTimers() })

  it('休憩まで終わるほど離れていたら、集中を1回だけ記録し、戻った時刻から次の集中を始める', () => {
    const onSessionComplete = startWithBook()
    jumpAndReturn(8 * 60 * 60 * 1000)
    expect(onSessionComplete).toHaveBeenCalledTimes(1)
    expect(screen.getByText('集中', { selector: '.phase-badge' })).toBeInTheDocument()
    expect(screen.getByText('25:00')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /一時停止/ })).toBeInTheDocument()
    // 表示は秒の切り替わりの少しあと（10ms）に更新されるので、少し多めに進める
    act(() => { vi.advanceTimersByTime(60 * 1000 + 20) })
    expect(screen.getByText('24:00')).toBeInTheDocument()
  })

  it('休憩が終わった少しあとに戻っても、次の集中は戻った時刻から数える', () => {
    const onSessionComplete = startWithBook()
    // 集中は 10:25、休憩は 10:30 に終わる。10:31 に戻る
    jumpAndReturn(31 * 60 * 1000)
    expect(onSessionComplete).toHaveBeenCalledTimes(1)
    expect(screen.getByText('集中', { selector: '.phase-badge' })).toBeInTheDocument()
    expect(screen.getByText('25:00')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /一時停止/ })).toBeInTheDocument()
  })
})

describe('TimerTab の通知', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0, 0))
    Object.values(notify).forEach(f => f.mockClear())
  })
  afterEach(() => { vi.useRealTimers() })

  it('スタートで許可を確認し、集中の終了時刻に通知を予約する', async () => {
    startWithBook()
    expect(notify.requestTimerNotificationPermission).toHaveBeenCalledTimes(1)
    await act(async () => {})
    // アプリが裏にいても休憩の終わりを知らせられるよう、休憩の終わりもあわせて予約する
    expect(notify.scheduleTimerNotification).toHaveBeenCalledWith(
      'focus', new Date(2026, 10, 26, 10, 25, 0).getTime(), new Date(2026, 10, 26, 10, 30, 0).getTime(), 'break',
    )
  })

  it('集中が終わったら終わったことを知らせ、休憩の終わりを予約し直す', async () => {
    startWithBook()
    await act(async () => {})
    jumpAndReturn(25 * 60 * 1000)
    expect(notify.showTimerNotificationIfHidden).toHaveBeenCalledWith('focus')
    expect(notify.scheduleTimerNotification).toHaveBeenLastCalledWith('break', new Date(2026, 10, 26, 10, 30, 0).getTime())
  })

  it('一時停止・停止すると予約を取り消す', () => {
    startWithBook()
    fireEvent.click(screen.getByRole('button', { name: /一時停止/ }))
    expect(notify.cancelTimerNotification).toHaveBeenCalled()
  })
})

describe('TimerTab の秒の精度', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0, 0))
  })
  afterEach(() => { vi.useRealTimers() })

  it('ちょうど1秒で表示が切り替わる', () => {
    startWithBook()
    act(() => { vi.advanceTimersByTime(999) })
    expect(screen.getByText('25:00')).toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(20) })
    expect(screen.getByText('24:59')).toBeInTheDocument()
  })

  it('一時停止と再開をくり返しても、1秒未満の端数を失わない', () => {
    startWithBook()
    for (let i = 0; i < 3; i++) {
      act(() => { vi.advanceTimersByTime(600) })
      fireEvent.click(screen.getByRole('button', { name: /一時停止/ }))
      fireEvent.click(screen.getByRole('button', { name: /スタート/ }))
    }
    // 動いていた合計は 1.8 秒なので、あと 0.2 秒少しで 24:58 になる
    act(() => { vi.advanceTimersByTime(250) })
    expect(screen.getByText('24:58')).toBeInTheDocument()
  })
})

describe('TimerTab の円のゲージ', () => {
  const CIRC = 2 * Math.PI * 88
  const ringOffset = () => {
    const el = document.querySelector('.ring-progress') as SVGCircleElement
    return parseFloat(el.style.strokeDashoffset || el.getAttribute('stroke-dashoffset') || 'NaN')
  }
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0, 0))
  })
  afterEach(() => { vi.useRealTimers() })

  it('秒の途中でも止まらずに進む', () => {
    startWithBook()
    act(() => { vi.advanceTimersByTime(500) })
    // 25 分のうち 0.5 秒ぶん進んでいる（秒単位の更新だと、まだ 0 のまま）
    expect(ringOffset()).toBeCloseTo(CIRC * (1500 - 0.5) / 1500, 1)
    act(() => { vi.advanceTimersByTime(250) })
    expect(ringOffset()).toBeCloseTo(CIRC * (1500 - 0.75) / 1500, 1)
  })

  it('一時停止したら、その位置で止まり、停止すると元に戻る', () => {
    startWithBook()
    act(() => { vi.advanceTimersByTime(30 * 1000 + 400) })
    fireEvent.click(screen.getByRole('button', { name: /一時停止/ }))
    const paused = ringOffset()
    expect(paused).toBeCloseTo(CIRC * (1500 - 30.4) / 1500, 1)
    act(() => { vi.advanceTimersByTime(10 * 1000) })
    expect(ringOffset()).toBeCloseTo(paused, 5)
    // 停止ボタン（アイコンだけのボタン）
    fireEvent.click(document.querySelector('.timer-controls .btn-ghost') as HTMLElement)
    // 読書中の途中なので確かめる（Issue #354）
    fireEvent.click(screen.getByRole('button', { name: '停止する' }))
    expect(ringOffset()).toBeCloseTo(CIRC, 5)
  })
})

describe('TimerTab の本の選択', () => {
  it('本棚に本が 1 冊もなければ、スタートしても集中は始まらず、本の追加を案内する', () => {
    const onSessionComplete = vi.fn()
    render(<TimerTab books={[]} sessions={[]} onSessionComplete={onSessionComplete} onStatusChange={vi.fn()} />)
    // 何も操作していないうちは、案内を出さない（エラーに見えるため）
    expect(screen.queryByText('本棚に本を追加してからスタートしてください')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /スタート/ }))
    expect(screen.getByRole('button', { name: /スタート/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /一時停止/ })).not.toBeInTheDocument()
    expect(screen.getByText('本棚に本を追加してからスタートしてください')).toBeInTheDocument()
  })

  it('読み終わった本しかないときも、スタートできない', () => {
    const done = { ...book, status: 'done' } as Book
    render(<TimerTab books={[done]} sessions={[]} onSessionComplete={vi.fn()} onStatusChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /スタート/ }))
    expect(screen.queryByRole('button', { name: /一時停止/ })).not.toBeInTheDocument()
    expect(screen.getByText('本棚に本を追加してからスタートしてください')).toBeInTheDocument()
  })

  it('本を選ばずにスタートを押したときだけ案内を出し、本を選ぶと消える', () => {
    render(<TimerTab books={[book]} sessions={[]} onSessionComplete={vi.fn()} onStatusChange={vi.fn()} />)
    expect(screen.queryByText('本を選択してからスタートしてください')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /スタート/ }))
    expect(screen.queryByRole('button', { name: /一時停止/ })).not.toBeInTheDocument()
    expect(screen.getByText('本を選択してからスタートしてください')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /本を選択/ }))
    fireEvent.click(screen.getByRole('button', { name: /テスト本/ }))
    expect(screen.queryByText('本を選択してからスタートしてください')).not.toBeInTheDocument()
  })
})

describe('TimerTab の振動（Issue #204）', () => {
  beforeEach(() => {
    haptic.mockReset()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0, 0))
  })
  afterEach(() => { vi.useRealTimers() })

  it('集中の時間が終わると haptic("success") を 1 回呼ぶ', () => {
    startWithBook()
    haptic.mockReset()
    act(() => { vi.advanceTimersByTime(25 * 60 * 1000 + 500) })
    expect(haptic.mock.calls.filter(c => c[0] === 'success')).toHaveLength(1)
  })

  it('休憩の時間が終わると haptic("success") を 1 回呼ぶ', () => {
    startWithBook()
    act(() => { vi.advanceTimersByTime(25 * 60 * 1000 + 500) })
    haptic.mockReset()
    act(() => { vi.advanceTimersByTime(5 * 60 * 1000) })
    expect(haptic.mock.calls.filter(c => c[0] === 'success')).toHaveLength(1)
  })

  it('裏から戻って、終わっていたフェーズをあとから片付けるときは haptic を呼ばない', () => {
    startWithBook()
    haptic.mockReset()
    jumpAndReturn(26 * 60 * 1000)
    expect(haptic).not.toHaveBeenCalled()
  })

  it('スタートと一時停止で haptic("light")', () => {
    startWithBook()
    expect(haptic).toHaveBeenLastCalledWith('light')
    haptic.mockReset()
    fireEvent.click(screen.getByRole('button', { name: /一時停止/ }))
    expect(haptic).toHaveBeenCalledWith('light')
  })
})

// 集中・休憩の長さは端末に覚え、開き直しても使う。ほかの端末から届いた長さは、止まっているときだけすぐ使う
const sync = vi.hoisted(() => ({ changeTimerDurations: vi.fn((_d: unknown) => Promise.resolve()) }))
vi.mock('../lib/settingsSync', () => sync)

describe('覚えた長さを使う', () => {
  beforeEach(() => {
    localStorage.clear()
    sync.changeTimerDurations.mockClear()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0, 0))
  })
  afterEach(() => { vi.useRealTimers() })

  it('覚えている長さで、タイマーを用意する', () => {
    setTimerDurations({ ...DEFAULT_DURATIONS, focusMin: 40, breakMin: 10 })
    render(<TimerTab books={[book]} sessions={[]} onSessionComplete={vi.fn()} onStatusChange={vi.fn()} />)
    expect(screen.getByText('40:00')).toBeInTheDocument()
  })

  it('時間の設定で「適用」を押すと、長さを覚える', () => {
    render(<TimerTab books={[book]} sessions={[]} onSessionComplete={vi.fn()} onStatusChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '時間の設定' }))
    fireEvent.change(screen.getAllByRole('spinbutton')[0], { target: { value: '30' } })
    fireEvent.click(screen.getByRole('button', { name: '適用' }))
    expect(sync.changeTimerDurations).toHaveBeenCalledWith({ ...DEFAULT_DURATIONS, focusMin: 30, breakMin: 5 })
    expect(screen.getByText('30:00')).toBeInTheDocument()
  })

  it('止まっているときに届いた長さは、すぐ使う', () => {
    render(<TimerTab books={[book]} sessions={[]} onSessionComplete={vi.fn()} onStatusChange={vi.fn()} />)
    act(() => { setTimerDurations({ ...DEFAULT_DURATIONS, focusMin: 50, breakMin: 5 }) })
    expect(screen.getByText('50:00')).toBeInTheDocument()
  })

  it('一時停止中に届いた長さは、停止を押したときに使う', () => {
    startWithBook()
    act(() => { vi.advanceTimersByTime(60 * 1000) })
    fireEvent.click(screen.getByRole('button', { name: /一時停止/ }))
    act(() => { setTimerDurations({ ...DEFAULT_DURATIONS, focusMin: 50, breakMin: 5 }) })
    expect(screen.getByText('24:00')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '停止' }))
    fireEvent.click(screen.getByRole('button', { name: '停止する' }))
    expect(screen.getByText('50:00')).toBeInTheDocument()
  })

  // ほかの端末で選んだ長さを、古い入力のまま「適用」で上書きしないため（レビューの指摘）
  it('一時停止中に届いた長さは、時間の設定を開いたときの入力にも出す', () => {
    startWithBook()
    fireEvent.click(screen.getByRole('button', { name: /一時停止/ }))
    act(() => { setTimerDurations({ ...DEFAULT_DURATIONS, focusMin: 50, breakMin: 10 }) })
    fireEvent.click(screen.getByRole('button', { name: '時間の設定' }))
    const [focus, brk] = screen.getAllByRole('spinbutton') as HTMLInputElement[]
    expect(focus.value).toBe('50')
    expect(brk.value).toBe('10')
  })
})

describe('タイマーが動いている間は画面を消さない', () => {
  beforeEach(() => {
    localStorage.clear()
    setKeepAwake.mockClear()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0, 0))
  })
  afterEach(() => { vi.useRealTimers() })

  it('スタートで画面を消さないようにし、一時停止で戻す', () => {
    startWithBook()
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByRole('button', { name: /一時停止/ }))
    expect(setKeepAwake).toHaveBeenLastCalledWith(false)
  })
})

describe('集中のあとにページとメモを聞くカード（Issue #223）', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0, 0))
  })
  afterEach(() => { vi.useRealTimers() })

  function start() {
    const onSessionComplete = vi.fn()
    const onRecordProgress = vi.fn()
    render(
      <TimerTab books={[book]} sessions={[]} onSessionComplete={onSessionComplete}
        onStatusChange={vi.fn()} onRecordProgress={onRecordProgress} />,
    )
    fireEvent.click(screen.getByRole('button', { name: /本を選択/ }))
    fireEvent.click(screen.getByRole('button', { name: /テスト本/ }))
    fireEvent.click(screen.getByRole('button', { name: /スタート/ }))
    return { onSessionComplete, onRecordProgress }
  }
  const card = () => screen.queryByRole('region', { name: '読んだところの記録' })

  it('集中が終わって休憩に入るとカードが出て、休憩の時間は進み続ける', () => {
    start()
    expect(card()).toBeNull()
    jumpAndReturn(25 * 60 * 1000)
    expect(card()).toBeInTheDocument()
    jumpAndReturn(60 * 1000)
    expect(screen.getByText('04:00')).toBeInTheDocument()
  })

  it('休憩が終わるとカードが閉じる', () => {
    start()
    jumpAndReturn(25 * 60 * 1000)
    jumpAndReturn(5 * 60 * 1000)
    expect(card()).toBeNull()
    expect(screen.getByText('集中', { selector: '.phase-badge' })).toBeInTheDocument()
  })

  it('「記録」で、その回の id・ページ・メモを渡してカードを閉じる', () => {
    const { onSessionComplete, onRecordProgress } = start()
    jumpAndReturn(25 * 60 * 1000)
    fireEvent.change(screen.getByLabelText('何ページまで'), { target: { value: '30' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'メモ' }), { target: { value: 'よかった' } })
    fireEvent.click(screen.getByRole('button', { name: '記録' }))
    const sessionId = onSessionComplete.mock.calls[0][1].id
    expect(onRecordProgress).toHaveBeenCalledWith(sessionId, 30, 'よかった')
    expect(card()).toBeNull()
  })

  it('集中の終わった時刻を、記録に入れる', () => {
    const { onSessionComplete } = start()
    jumpAndReturn(25 * 60 * 1000)
    expect(onSessionComplete.mock.calls[0][1].endedAt).toBe(new Date(2026, 10, 26, 10, 25, 0).toISOString())
  })

  it('「あとで」を押した回があって停止すると、カードが 1 枚出て、いちばん最後の回に付く', () => {
    const { onSessionComplete, onRecordProgress } = start()
    jumpAndReturn(25 * 60 * 1000)
    fireEvent.click(screen.getByRole('button', { name: 'あとで' }))
    jumpAndReturn(5 * 60 * 1000)
    jumpAndReturn(25 * 60 * 1000)
    fireEvent.click(screen.getByRole('button', { name: 'あとで' }))
    fireEvent.click(screen.getByRole('button', { name: '停止' }))
    expect(screen.getAllByRole('region', { name: '読んだところの記録' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '記録' }))
    expect(onRecordProgress).toHaveBeenCalledTimes(1)
    expect(onRecordProgress.mock.calls[0][0]).toBe(onSessionComplete.mock.calls[1][1].id)
  })

  it('記録していない回がなければ、停止してもカードは出ない', () => {
    start()
    jumpAndReturn(25 * 60 * 1000)
    fireEvent.click(screen.getByRole('button', { name: '記録' }))
    fireEvent.click(screen.getByRole('button', { name: '停止' }))
    expect(card()).toBeNull()
  })

  it('集中の途中で停止したら、カードは出ない', () => {
    start()
    jumpAndReturn(10 * 60 * 1000)
    fireEvent.click(screen.getByRole('button', { name: '停止' }))
    expect(card()).toBeNull()
  })

  it('裏にいる間に集中と休憩が終わっていたら、戻ったときにカードが 1 枚出る', () => {
    start()
    jumpAndReturn(40 * 60 * 1000)
    expect(screen.getAllByRole('region', { name: '読んだところの記録' })).toHaveLength(1)
  })

  it('裏から戻って次の集中が始まっているときに読了まで記録したら、すぐにタイマーを止め、読み終えた本に記録を続けない', () => {
    const { onSessionComplete } = start()
    jumpAndReturn(40 * 60 * 1000)
    expect(screen.getByText('集中', { selector: '.phase-badge' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('何ページまで'), { target: { value: '100' } })
    fireEvent.click(screen.getByRole('button', { name: '記録' }))
    expect(screen.getByRole('button', { name: /スタート/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /本を選択/ })).toBeInTheDocument()
    jumpAndReturn(30 * 60 * 1000)
    expect(onSessionComplete).toHaveBeenCalledTimes(1)
  })

  it('総ページ数まで記録したら、休憩の終わりでタイマーが止まり、本の選択が空になる', () => {
    const { onSessionComplete } = start()
    jumpAndReturn(25 * 60 * 1000)
    fireEvent.change(screen.getByLabelText('何ページまで'), { target: { value: '100' } })
    fireEvent.click(screen.getByRole('button', { name: '記録' }))
    jumpAndReturn(5 * 60 * 1000)
    expect(screen.getByRole('button', { name: /スタート/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /本を選択/ })).toBeInTheDocument()
    jumpAndReturn(30 * 60 * 1000)
    expect(onSessionComplete).toHaveBeenCalledTimes(1)
    expect(card()).toBeNull()
  })
})

describe('集中のあとのカードの小さな改善（Issue #236）', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0, 0))
    notify.cancelTimerNotification.mockClear()
  })
  afterEach(() => {
    vi.useRealTimers()
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  })

  function start() {
    render(<TimerTab books={[book]} sessions={[]} onSessionComplete={vi.fn()} onStatusChange={vi.fn()} onRecordProgress={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /本を選択/ }))
    fireEvent.click(screen.getByRole('button', { name: /テスト本/ }))
    fireEvent.click(screen.getByRole('button', { name: /スタート/ }))
  }
  const card = () => screen.queryByRole('region', { name: '読んだところの記録' })
  const setVisibility = (v: 'visible' | 'hidden') => {
    Object.defineProperty(document, 'visibilityState', { value: v, configurable: true })
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
  }

  it('休憩の間に裏に回っていたら、休憩が終わった直後に戻っても、見ていないカードは閉じない', () => {
    start()
    jumpAndReturn(25 * 60 * 1000)
    expect(card()).toBeInTheDocument()
    setVisibility('hidden')
    act(() => { vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1000) })
    setVisibility('visible')
    expect(screen.getByText('集中', { selector: '.phase-badge' })).toBeInTheDocument()
    expect(card()).toBeInTheDocument()
  })

  it('休憩中に読了まで記録したら、休憩の終わりの通知を取り消す（次の集中は始まらないため）', () => {
    start()
    jumpAndReturn(25 * 60 * 1000)
    notify.cancelTimerNotification.mockClear()
    fireEvent.change(screen.getByLabelText('何ページまで'), { target: { value: '100' } })
    fireEvent.click(screen.getByRole('button', { name: '記録' }))
    expect(notify.cancelTimerNotification).toHaveBeenCalled()
  })
})

describe('長い休憩・＋5分・休憩をとばす・今日の目標（#224）', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0, 0))
    Object.values(notify).forEach(f => f.mockClear())
  })
  afterEach(() => { vi.useRealTimers() })

  const badge = () => document.querySelector('.phase-badge')?.textContent
  const at = (h: number, m: number) => new Date(2026, 10, 26, h, m, 0).getTime()
  // 集中を 1 回終わらせ、続く休憩も終わらせる（終わった時刻ちょうどに戻る）
  function focusThenBreak(breakMin: number) {
    jumpAndReturn(25 * 60 * 1000)
    jumpAndReturn(breakMin * 60 * 1000)
  }

  describe('長い休憩', () => {
    it('2 回ごと・長い休憩 15 分: 1 回目のあとは「休憩」5 分、2 回目のあとは「長い休憩」15 分', () => {
      setTimerDurations({ ...DEFAULT_DURATIONS, longBreakEvery: 2, longBreakMin: 15 })
      startWithBook()
      jumpAndReturn(25 * 60 * 1000)
      expect(badge()).toBe('休憩')
      expect(screen.getByText('05:00')).toBeInTheDocument()
      jumpAndReturn(5 * 60 * 1000)
      jumpAndReturn(25 * 60 * 1000)
      expect(badge()).toBe('長い休憩')
      expect(screen.getByText('15:00')).toBeInTheDocument()
    })

    it('集中の始まりで、そのあとが長い休憩なら、その終わりを長い休憩として予約する', async () => {
      setTimerDurations({ ...DEFAULT_DURATIONS, longBreakEvery: 2, longBreakMin: 15 })
      startWithBook()
      await act(async () => {})
      focusThenBreak(5)
      // 10:30 に始まった 2 回目の集中は 10:55 に終わり、そのあとの長い休憩は 11:10 に終わる
      expect(notify.scheduleTimerNotification).toHaveBeenLastCalledWith('focus', at(10, 55), at(11, 10), 'longBreak')
      jumpAndReturn(25 * 60 * 1000)
      expect(notify.scheduleTimerNotification).toHaveBeenLastCalledWith('longBreak', at(11, 10))
    })

    it('停止したら数え直す', () => {
      setTimerDurations({ ...DEFAULT_DURATIONS, longBreakEvery: 2 })
      startWithBook()
      jumpAndReturn(25 * 60 * 1000)
      fireEvent.click(screen.getByRole('button', { name: '停止' }))
      fireEvent.click(screen.getByRole('button', { name: /スタート/ }))
      jumpAndReturn(25 * 60 * 1000)
      expect(badge()).toBe('休憩')
    })

    it('なし（0）なら長い休憩にならない', () => {
      setTimerDurations({ ...DEFAULT_DURATIONS, longBreakEvery: 0 })
      startWithBook()
      for (let i = 0; i < 5; i++) focusThenBreak(5)
      jumpAndReturn(25 * 60 * 1000)
      expect(badge()).toBe('休憩')
    })

    it('裏から戻ったとき、長い休憩まで終わっていても集中は 1 回だけ記録する', () => {
      setTimerDurations({ ...DEFAULT_DURATIONS, longBreakEvery: 2, longBreakMin: 15 })
      const onSessionComplete = startWithBook()
      focusThenBreak(5)
      expect(onSessionComplete).toHaveBeenCalledTimes(1)
      // 2 回目の集中の途中で離れ、集中（25 分）と長い休憩（15 分）より長くたってから戻る
      jumpAndReturn(60 * 60 * 1000)
      expect(onSessionComplete).toHaveBeenCalledTimes(2)
      expect(badge()).toBe('集中')
      expect(screen.getByText('25:00')).toBeInTheDocument()
    })
  })

  describe('＋5分', () => {
    const extend = () => screen.queryByRole('button', { name: '集中を5分延長' })

    it('集中中で動いているときだけ出る', () => {
      render(<TimerTab books={[book]} sessions={[]} onSessionComplete={vi.fn()} onStatusChange={vi.fn()} />)
      expect(extend()).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: /本を選択/ }))
      fireEvent.click(screen.getByRole('button', { name: /テスト本/ }))
      fireEvent.click(screen.getByRole('button', { name: /スタート/ }))
      expect(extend()).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: /一時停止/ }))
      expect(extend()).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: /スタート/ }))
      jumpAndReturn(25 * 60 * 1000)
      expect(extend()).toBeNull()
    })

    it('＋5分で、終わりの時刻と通知の予約が 5 分のびる', async () => {
      startWithBook()
      await act(async () => {})
      fireEvent.click(extend()!)
      expect(screen.getByText('30:00')).toBeInTheDocument()
      expect(notify.scheduleTimerNotification).toHaveBeenLastCalledWith('focus', at(10, 30), at(10, 35), 'break')
      jumpAndReturn(29 * 60 * 1000)
      expect(badge()).toBe('集中')
    })

    it('延長した集中は、足した分も記録する', () => {
      const onSessionComplete = startWithBook()
      fireEvent.click(extend()!)
      fireEvent.click(extend()!)
      jumpAndReturn(35 * 60 * 1000)
      expect(onSessionComplete).toHaveBeenCalledTimes(1)
      expect(onSessionComplete.mock.calls[0][1]).toMatchObject({ duration: 35 })
      // 次の集中は、延長なしの 25 分に戻る
      jumpAndReturn(5 * 60 * 1000)
      jumpAndReturn(25 * 60 * 1000)
      expect(onSessionComplete.mock.calls[1][1]).toMatchObject({ duration: 25 })
    })
  })

  describe('休憩をとばす', () => {
    const skip = () => screen.queryByRole('button', { name: '休憩をとばす' })

    it('休憩中だけ出て、押すとすぐ 25:00 の集中になる', async () => {
      startWithBook()
      expect(skip()).toBeNull()
      jumpAndReturn(25 * 60 * 1000)
      await act(async () => {})
      fireEvent.click(skip()!)
      expect(badge()).toBe('集中')
      expect(screen.getByText('25:00')).toBeInTheDocument()
      expect(notify.scheduleTimerNotification).toHaveBeenLastCalledWith('focus', at(10, 50), at(10, 55), 'break')
    })

    it('とばしてもカードは閉じない', () => {
      render(
        <TimerTab books={[book]} sessions={[]} onSessionComplete={vi.fn()}
          onStatusChange={vi.fn()} onRecordProgress={vi.fn()} />,
      )
      fireEvent.click(screen.getByRole('button', { name: /本を選択/ }))
      fireEvent.click(screen.getByRole('button', { name: /テスト本/ }))
      fireEvent.click(screen.getByRole('button', { name: /スタート/ }))
      jumpAndReturn(25 * 60 * 1000)
      fireEvent.click(skip()!)
      expect(screen.getByRole('region', { name: '読んだところの記録' })).toBeInTheDocument()
    })

    it('長い休憩をとばしたら数え直す', () => {
      setTimerDurations({ ...DEFAULT_DURATIONS, longBreakEvery: 2 })
      startWithBook()
      focusThenBreak(5)
      jumpAndReturn(25 * 60 * 1000)
      expect(badge()).toBe('長い休憩')
      fireEvent.click(skip()!)
      jumpAndReturn(25 * 60 * 1000)
      expect(badge()).toBe('休憩')
    })
  })

  describe('今日の目標と、設定の欄', () => {
    const today = '2026-11-26'
    const sessions = [1, 2].map(i => ({ id: `s${i}`, bookId: 'b1', bookTitle: 'テスト本', date: today, duration: 25 }))

    it('目標があると「2 / 6」の形で出る。なしならいままでの数だけ', () => {
      const { unmount } = render(<TimerTab books={[book]} sessions={sessions} onSessionComplete={vi.fn()} onStatusChange={vi.fn()} />)
      expect(screen.getByText('2', { selector: '.stat-value' })).toBeInTheDocument()
      unmount()
      setTimerDurations({ ...DEFAULT_DURATIONS, dailyGoal: 6 })
      render(<TimerTab books={[book]} sessions={sessions} onSessionComplete={vi.fn()} onStatusChange={vi.fn()} />)
      expect(screen.getByText('2 / 6', { selector: '.stat-value' })).toBeInTheDocument()
    })

    it('目標と長い休憩までだけの変更では止まらない', () => {
      startWithBook()
      act(() => { vi.advanceTimersByTime(60 * 1000 + 20) })
      fireEvent.click(screen.getByRole('button', { name: '時間の設定' }))
      fireEvent.change(screen.getByLabelText('今日の目標'), { target: { value: '6' } })
      fireEvent.change(screen.getByLabelText('長い休憩まで'), { target: { value: '3' } })
      fireEvent.click(screen.getByRole('button', { name: '適用' }))
      expect(screen.getByRole('button', { name: /一時停止/ })).toBeInTheDocument()
      expect(screen.getByText('24:00')).toBeInTheDocument()
      expect(sync.changeTimerDurations).toHaveBeenLastCalledWith({ ...DEFAULT_DURATIONS, longBreakEvery: 3, dailyGoal: 6 })
      expect(screen.getByText('0 / 6', { selector: '.stat-value' })).toBeInTheDocument()
    })

    it('長い休憩までを、いまの回数にすぐ当てはめる', () => {
      startWithBook()
      focusThenBreak(5)
      focusThenBreak(5)
      fireEvent.click(screen.getByRole('button', { name: '時間の設定' }))
      fireEvent.change(screen.getByLabelText('長い休憩まで'), { target: { value: '2' } })
      fireEvent.click(screen.getByRole('button', { name: '適用' }))
      jumpAndReturn(25 * 60 * 1000)
      expect(badge()).toBe('長い休憩')
    })
  })

  describe('見直しで見つかった点', () => {
    it('動いている間に目標だけを 2 回続けて適用しても止まらない（自分の変更が「停止待ちの長さ」に残らない）', () => {
      // 本物と同じく、覚えた値を画面に知らせる
      sync.changeTimerDurations.mockImplementation(async (d: unknown) => { setTimerDurations(d as Parameters<typeof setTimerDurations>[0]) })
      startWithBook()
      for (const goal of ['6', '8']) {
        fireEvent.click(screen.getByRole('button', { name: '時間の設定' }))
        fireEvent.change(screen.getByLabelText('今日の目標'), { target: { value: goal } })
        fireEvent.click(screen.getByRole('button', { name: '適用' }))
      }
      expect(screen.getByRole('button', { name: /一時停止/ })).toBeInTheDocument()
      sync.changeTimerDurations.mockImplementation((_d: unknown) => Promise.resolve())
    })

    it('動いている間に同じ長さが届いた（ログインのそろえ）あとに目標だけを適用しても止まらない', () => {
      startWithBook()
      act(() => { setTimerDurations({ ...DEFAULT_DURATIONS }) })
      fireEvent.click(screen.getByRole('button', { name: '時間の設定' }))
      fireEvent.change(screen.getByLabelText('今日の目標'), { target: { value: '6' } })
      fireEvent.click(screen.getByRole('button', { name: '適用' }))
      expect(screen.getByRole('button', { name: /一時停止/ })).toBeInTheDocument()
    })

    it('長い休憩中に読了まで記録したら、長い休憩の終わりの通知を取り消す', () => {
      setTimerDurations({ ...DEFAULT_DURATIONS, longBreakEvery: 2 })
      render(
        <TimerTab books={[book]} sessions={[]} onSessionComplete={vi.fn()}
          onStatusChange={vi.fn()} onRecordProgress={vi.fn()} />,
      )
      fireEvent.click(screen.getByRole('button', { name: /本を選択/ }))
      fireEvent.click(screen.getByRole('button', { name: /テスト本/ }))
      fireEvent.click(screen.getByRole('button', { name: /スタート/ }))
      focusThenBreak(5)
      jumpAndReturn(25 * 60 * 1000)
      expect(badge()).toBe('長い休憩')
      notify.cancelTimerNotification.mockClear()
      fireEvent.change(screen.getByLabelText('何ページまで'), { target: { value: '100' } })
      fireEvent.click(screen.getByRole('button', { name: '記録' }))
      expect(notify.cancelTimerNotification).toHaveBeenCalled()
    })

    it('休憩をとばしたあとも、押したボタンに選択が残る（キーボードで使う人のため）', () => {
      startWithBook()
      jumpAndReturn(25 * 60 * 1000)
      const btn = screen.getByRole('button', { name: '休憩をとばす' })
      btn.focus()
      fireEvent.click(btn)
      expect(document.activeElement).toBe(screen.getByRole('button', { name: '集中を5分延長' }))
    })

    it('終わっていた集中は、表示が変わる前に＋5分を押してものばさない', () => {
      const onSessionComplete = startWithBook()
      // 裏にいる間に集中の終わりを過ぎ、戻った知らせが届く前に押す
      act(() => { vi.setSystemTime(Date.now() + 26 * 60 * 1000) })
      fireEvent.click(screen.getByRole('button', { name: '集中を5分延長' }))
      jumpAndReturn(0)
      expect(onSessionComplete).toHaveBeenCalledTimes(1)
      expect(onSessionComplete.mock.calls[0][1]).toMatchObject({ duration: 25 })
    })
  })
})

describe('TimerTab とホーム画面のウィジェット（Issue #320）', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0, 0))
  })
  afterEach(() => { vi.useRealTimers() })

  const done = { ...book, id: 'b9', title: '読んだ本', status: 'done' } as unknown as Book
  type Req = { bookId: string; nonce: number } | null
  function setup() {
    const onSnapshot = vi.fn()
    const props = { books: [book, done], sessions: [], onSessionComplete: vi.fn(), onStatusChange: vi.fn(), onSnapshot }
    const r = render(<TimerTab {...props} startRequest={null} />)
    const request = (req: Req) => r.rerender(<TimerTab {...props} startRequest={req} />)
    return { onSnapshot, request }
  }
  const last = (f: ReturnType<typeof vi.fn>) => f.mock.calls[f.mock.calls.length - 1][0]

  it('スタート・一時停止のたびに、タイマーの様子を渡す', () => {
    const { onSnapshot } = setup()
    fireEvent.click(screen.getByRole('button', { name: /本を選択/ }))
    fireEvent.click(screen.getByRole('button', { name: /テスト本/ }))
    fireEvent.click(screen.getByRole('button', { name: /スタート/ }))
    expect(last(onSnapshot)).toMatchObject({ phase: 'focus', running: true, endAt: Date.now() + 25 * 60 * 1000, pausedLeftMs: null, selectedBookId: 'b1' })
    jumpAndReturn(5 * 60 * 1000)
    fireEvent.click(screen.getByRole('button', { name: /一時停止/ }))
    expect(last(onSnapshot)).toMatchObject({ phase: 'focus', running: false, endAt: null, pausedLeftMs: 20 * 60 * 1000 })
  })

  it('止まっていて集中のとき、リンクの本を選んで集中を始める', () => {
    const { onSnapshot, request } = setup()
    request({ bookId: 'b1', nonce: Date.now() })
    expect(screen.getByRole('button', { name: /一時停止/ })).toBeInTheDocument()
    expect(last(onSnapshot)).toMatchObject({ running: true, selectedBookId: 'b1' })
  })

  it('一時停止中に届いても、再開もやり直しもしない', () => {
    const { request } = setup()
    request({ bookId: 'b1', nonce: Date.now() })
    jumpAndReturn(5 * 60 * 1000)
    fireEvent.click(screen.getByRole('button', { name: /一時停止/ }))
    request({ bookId: 'b1', nonce: Date.now() + 1 })
    expect(screen.getByText('20:00')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /スタート/ })).toBeInTheDocument()
  })

  it('動いている間（休憩中も）に届いても、何も変えない', () => {
    const { onSnapshot, request } = setup()
    request({ bookId: 'b1', nonce: Date.now() })
    jumpAndReturn(26 * 60 * 1000)
    const before = last(onSnapshot)
    expect(before).toMatchObject({ phase: 'break', running: true })
    request({ bookId: 'b1', nonce: Date.now() + 1 })
    expect(last(onSnapshot)).toEqual(before)
  })

  it('読了の本・本棚にない本では始めない', () => {
    const { request } = setup()
    request({ bookId: 'b9', nonce: Date.now() })
    request({ bookId: 'gone', nonce: Date.now() + 1 })
    expect(screen.getByRole('button', { name: /スタート/ })).toBeInTheDocument()
  })

  it('1 分より前の頼みは扱わない（ログインし直したときなどに、古いリンクで始まらないように）', () => {
    const { request } = setup()
    request({ bookId: 'b1', nonce: Date.now() - 61 * 1000 })
    expect(screen.getByRole('button', { name: /スタート/ })).toBeInTheDocument()
  })

  it('全体の長さを渡し、＋5分で延びた長さを渡し直す', () => {
    const { onSnapshot, request } = setup()
    request({ bookId: 'b1', nonce: Date.now() })
    expect(last(onSnapshot)).toMatchObject({ totalMs: 25 * 60 * 1000 })
    fireEvent.click(screen.getByRole('button', { name: '集中を5分延長' }))
    expect(last(onSnapshot)).toMatchObject({ totalMs: 30 * 60 * 1000 })
  })

  it('休憩に入ったら、休憩の長さを渡す', () => {
    const { onSnapshot, request } = setup()
    request({ bookId: 'b1', nonce: Date.now() })
    jumpAndReturn(26 * 60 * 1000)
    expect(last(onSnapshot)).toMatchObject({ phase: 'break', totalMs: 5 * 60 * 1000 })
  })

  it('長い休憩に入ったら、長い休憩の長さを渡す', () => {
    setTimerDurations({ ...DEFAULT_DURATIONS, longBreakEvery: 2, longBreakMin: 15 })
    const { onSnapshot, request } = setup()
    request({ bookId: 'b1', nonce: Date.now() })
    jumpAndReturn(26 * 60 * 1000)
    jumpAndReturn(5 * 60 * 1000)
    jumpAndReturn(25 * 60 * 1000)
    expect(last(onSnapshot)).toMatchObject({ phase: 'break', totalMs: 15 * 60 * 1000 })
  })

  it('集中の間は、そのあとの休憩の長さを渡す（長い休憩の前は長い休憩の長さ）', () => {
    setTimerDurations({ ...DEFAULT_DURATIONS, longBreakEvery: 2, longBreakMin: 15 })
    const { onSnapshot, request } = setup()
    request({ bookId: 'b1', nonce: Date.now() })
    expect(last(onSnapshot)).toMatchObject({ phase: 'focus', nextBreakMs: 5 * 60 * 1000 })
    jumpAndReturn(26 * 60 * 1000)
    expect(last(onSnapshot)).toMatchObject({ phase: 'break', nextBreakMs: null })
    jumpAndReturn(5 * 60 * 1000)
    expect(last(onSnapshot)).toMatchObject({ phase: 'focus', nextBreakMs: 15 * 60 * 1000 })
  })

  it('裏にいる間に休憩まで終わったら、次の集中の終わりの時刻を渡す', () => {
    const { onSnapshot, request } = setup()
    request({ bookId: 'b1', nonce: Date.now() })
    jumpAndReturn(31 * 60 * 1000)
    expect(last(onSnapshot)).toMatchObject({ phase: 'focus', running: true, endAt: Date.now() + 25 * 60 * 1000 })
  })

  it('本棚がまだ読み込まれていないときに届いた頼みは、本が届いてから扱う', () => {
    const onSnapshot = vi.fn()
    const props = { sessions: [], onSessionComplete: vi.fn(), onStatusChange: vi.fn(), onSnapshot }
    const req = { bookId: 'b1', nonce: Date.now() }
    const r = render(<TimerTab {...props} books={[]} startRequest={req} />)
    expect(screen.queryByRole('button', { name: /一時停止/ })).not.toBeInTheDocument()
    r.rerender(<TimerTab {...props} books={[book]} startRequest={req} />)
    expect(screen.getByRole('button', { name: /一時停止/ })).toBeInTheDocument()
  })

  it('同じ nonce では 2 回目を扱わない', () => {
    const { request } = setup()
    request({ bookId: 'b1', nonce: Date.now() })
    fireEvent.click(screen.getByRole('button', { name: /^停止/ }))
    fireEvent.click(screen.getByRole('button', { name: '停止する' }))
    request({ bookId: 'b1', nonce: Date.now() })
    expect(screen.getByRole('button', { name: /スタート/ })).toBeInTheDocument()
  })
})

describe('止め方・時間の設定・選んだ本（Issue #354）', () => {
  beforeEach(() => {
    localStorage.clear()
    sync.changeTimerDurations.mockClear()
    Object.values(notify).forEach(f => f.mockClear())
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0, 0))
  })
  afterEach(() => { vi.useRealTimers() })

  const badge = () => document.querySelector('.phase-badge')?.textContent

  describe('読書中の途中で停止するときは確かめる', () => {
    it('動いている読書中に停止を押すと確かめ、「停止する」で止まる', () => {
      startWithBook()
      jumpAndReturn(60 * 1000)
      fireEvent.click(screen.getByRole('button', { name: '停止' }))
      expect(screen.getByText('この回は記録されません。停止しますか？')).toBeInTheDocument()
      expect(screen.getByText('24:00')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: '停止する' }))
      expect(screen.getByText('25:00')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /スタート/ })).toBeInTheDocument()
    })

    it('「続ける」を押すと、止めずにそのまま進む', () => {
      startWithBook()
      jumpAndReturn(60 * 1000)
      fireEvent.click(screen.getByRole('button', { name: '停止' }))
      fireEvent.click(screen.getByRole('button', { name: '続ける' }))
      expect(screen.queryByText('この回は記録されません。停止しますか？')).not.toBeInTheDocument()
      jumpAndReturn(60 * 1000)
      expect(screen.getByText('23:00')).toBeInTheDocument()
    })

    it('一時停止中の読書中も確かめる', () => {
      startWithBook()
      fireEvent.click(screen.getByRole('button', { name: /一時停止/ }))
      fireEvent.click(screen.getByRole('button', { name: '停止' }))
      expect(screen.getByText('この回は記録されません。停止しますか？')).toBeInTheDocument()
    })

    it('休憩中は確かめずに止める（読書の回はもう記録してあるため）', () => {
      startWithBook()
      jumpAndReturn(26 * 60 * 1000)
      fireEvent.click(screen.getByRole('button', { name: '停止' }))
      expect(screen.queryByText('この回は記録されません。停止しますか？')).not.toBeInTheDocument()
      expect(screen.getByText('25:00')).toBeInTheDocument()
    })
  })

  describe('動いている間に変えた長さは、次の回から使う', () => {
    function applyLengths(focus: string, brk: string) {
      fireEvent.click(screen.getByRole('button', { name: '時間の設定' }))
      const [f, b] = screen.getAllByRole('spinbutton')
      fireEvent.change(f, { target: { value: focus } })
      fireEvent.change(b, { target: { value: brk } })
      fireEvent.click(screen.getByRole('button', { name: '適用' }))
    }

    it('時間の設定を開くと、次の回から変わることを知らせる', () => {
      startWithBook()
      fireEvent.click(screen.getByRole('button', { name: '時間の設定' }))
      expect(screen.getByText(/次の回から使います/)).toBeInTheDocument()
    })

    it('止まっているときは、設定に知らせを出さない', () => {
      render(<TimerTab books={[book]} sessions={[]} onSessionComplete={vi.fn()} onStatusChange={vi.fn()} />)
      fireEvent.click(screen.getByRole('button', { name: '時間の設定' }))
      expect(screen.queryByText(/次の回から使います/)).not.toBeInTheDocument()
    })

    it('読書中に変えても止めず、この回はいまの長さで記録し、休憩と次の読書から新しい長さを使う', () => {
      const onSessionComplete = startWithBook()
      jumpAndReturn(60 * 1000)
      applyLengths('30', '10')
      expect(screen.getByRole('button', { name: /一時停止/ })).toBeInTheDocument()
      expect(screen.getByText('24:00')).toBeInTheDocument()
      expect(screen.getByText('次の回から変わります')).toBeInTheDocument()
      expect(sync.changeTimerDurations).toHaveBeenCalledWith({ ...DEFAULT_DURATIONS, focusMin: 30, breakMin: 10 })
      // 24 分後に読書が終わる
      jumpAndReturn(24 * 60 * 1000)
      expect(onSessionComplete.mock.calls[0][1]).toMatchObject({ duration: 25 })
      expect(badge()).toBe('休憩')
      expect(screen.getByText('10:00')).toBeInTheDocument()
      expect(screen.queryByText('次の回から変わります')).not.toBeInTheDocument()
      jumpAndReturn(10 * 60 * 1000)
      expect(screen.getByText('30:00')).toBeInTheDocument()
    })

    it('読書中に変えたら、そのあとの休憩の終わりも新しい長さで予約し直す', async () => {
      startWithBook()
      await act(async () => { await Promise.resolve() })
      notify.scheduleTimerNotification.mockClear()
      applyLengths('30', '10')
      const endAt = new Date(2026, 10, 26, 10, 25, 0).getTime()
      expect(notify.scheduleTimerNotification).toHaveBeenLastCalledWith('focus', endAt, endAt + 10 * 60 * 1000, 'break')
    })

    it('裏にいる間に読書と休憩が続けて終わっても、次の読書は新しい長さで始まる', () => {
      startWithBook()
      applyLengths('30', '10')
      jumpAndReturn(36 * 60 * 1000)
      expect(screen.getByText('30:00')).toBeInTheDocument()
    })

    it('休憩中に変えたら、休憩はそのままで、次の読書から新しい長さを使う', () => {
      startWithBook()
      jumpAndReturn(25 * 60 * 1000)
      applyLengths('40', '10')
      expect(screen.getByText('05:00')).toBeInTheDocument()
      jumpAndReturn(5 * 60 * 1000)
      expect(screen.getByText('40:00')).toBeInTheDocument()
    })

    it('長い休憩の長さを変えても止めない', () => {
      startWithBook()
      jumpAndReturn(60 * 1000)
      fireEvent.click(screen.getByRole('button', { name: '時間の設定' }))
      fireEvent.change(screen.getByLabelText('長い休憩（分）'), { target: { value: '20' } })
      fireEvent.click(screen.getByRole('button', { name: '適用' }))
      expect(screen.getByRole('button', { name: /一時停止/ })).toBeInTheDocument()
      expect(screen.getByText('24:00')).toBeInTheDocument()
      expect(sync.changeTimerDurations).toHaveBeenLastCalledWith({ ...DEFAULT_DURATIONS, longBreakMin: 20 })
    })

    it('変えたあとに停止したら、新しい長さで待つ', () => {
      startWithBook()
      jumpAndReturn(25 * 60 * 1000)
      applyLengths('40', '10')
      fireEvent.click(screen.getByRole('button', { name: '停止' }))
      expect(screen.getByText('40:00')).toBeInTheDocument()
    })
  })

  describe('選んだ本を覚える', () => {
    const renderTimer = (books: Book[]) =>
      render(<TimerTab books={books} sessions={[]} onSessionComplete={vi.fn()} onStatusChange={vi.fn()} />)
    const label = () => document.querySelector('.book-select-label')?.textContent

    it('選んだ本は、開き直しても選んだまま', () => {
      const { unmount } = renderTimer([book])
      fireEvent.click(screen.getByRole('button', { name: /本を選択/ }))
      fireEvent.click(screen.getByRole('button', { name: /テスト本/ }))
      unmount()
      renderTimer([book])
      expect(label()).toBe('テスト本')
    })

    it('覚えた本を読み終えていたら選ばず、覚えた本を忘れる', () => {
      localStorage.setItem('pr_timer_book', 'b1')
      renderTimer([{ ...book, status: 'done' } as Book])
      expect(label()).toBe('本を選択...')
      expect(localStorage.getItem('pr_timer_book')).toBeNull()
    })

    it('覚えた本が本棚になければ選ばず、覚えた本を忘れる', () => {
      localStorage.setItem('pr_timer_book', 'gone')
      renderTimer([book])
      expect(label()).toBe('本を選択...')
      expect(localStorage.getItem('pr_timer_book')).toBeNull()
    })

    it('本棚を読み込む前は忘れず、読み込んだら選ぶ', () => {
      localStorage.setItem('pr_timer_book', 'b1')
      const { rerender } = renderTimer([])
      expect(localStorage.getItem('pr_timer_book')).toBe('b1')
      rerender(<TimerTab books={[book]} sessions={[]} onSessionComplete={vi.fn()} onStatusChange={vi.fn()} />)
      expect(label()).toBe('テスト本')
    })

    it('覚えた本で、選び直さずにスタートできる', () => {
      localStorage.setItem('pr_timer_book', 'b1')
      renderTimer([book])
      fireEvent.click(screen.getByRole('button', { name: /スタート/ }))
      expect(screen.getByRole('button', { name: /一時停止/ })).toBeInTheDocument()
    })
  })
})
