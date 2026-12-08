import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, act, fireEvent } from '@testing-library/react'
import { withTimeout, TimeoutError, errorText } from '../lib/withTimeout'
import { BusyLabel } from '../components/Busy'
import SyncIndicator from '../components/SyncIndicator'
import ConfirmDialog from '../components/ConfirmDialog'
import SplashScreen from '../components/SplashScreen'

// Issue #165: 実行中の表示で、進んでいるのか止まったのかが分かるようにする
afterEach(() => { vi.useRealTimers() })

describe('withTimeout — 時間切れを付ける', () => {
  it('間に合えば、そのままの結果を返す', async () => {
    await expect(withTimeout(Promise.resolve(42), 1000)).resolves.toBe(42)
  })

  it('終わらなければ、時間切れの失敗にする', async () => {
    vi.useFakeTimers()
    const p = withTimeout(new Promise(() => {}), 1000)
    const assertion = expect(p).rejects.toBeInstanceOf(TimeoutError)
    await vi.advanceTimersByTimeAsync(1000)
    await assertion
  })

  it('時間切れのときは、通信の状態を確かめるよう伝える文にする', () => {
    expect(errorText(new TimeoutError())).toMatch(/時間がかかっています/)
    expect(errorText(new Error('x'))).toMatch(/もう一度/)
  })
})

describe('BusyLabel — 実行中の文字と回る印', () => {
  it('実行中でなければ、ふだんの文字を出す', () => {
    render(<button><BusyLabel busy={false} busyText="送信中...">送信</BusyLabel></button>)
    expect(screen.getByRole('button')).toHaveTextContent('送信')
    expect(document.querySelector('.spinner')).toBeNull()
  })

  it('実行中は、回る印と実行中の文字を出し、5 秒たつと「時間がかかっています」に変える', async () => {
    vi.useFakeTimers()
    render(<button><BusyLabel busy busyText="送信中...">送信</BusyLabel></button>)
    expect(screen.getByRole('button')).toHaveTextContent('送信中...')
    expect(document.querySelector('.spinner')).not.toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(screen.getByRole('button')).toHaveTextContent('時間がかかっています…')
  })
})

describe('SyncIndicator — 同期の表示', () => {
  it('オフラインのときは、押すと読み込み直せる', () => {
    const onRetry = vi.fn()
    render(<SyncIndicator state="offline" isLoggedIn onRetry={onRetry} />)
    fireEvent.click(screen.getByRole('button', { name: /再読み込み/ }))
    expect(onRetry).toHaveBeenCalled()
  })

  it('同期が終わったら、チェックの印を出し、少しして文字を消す', async () => {
    vi.useFakeTimers()
    render(<SyncIndicator state="synced" isLoggedIn />)
    expect(screen.getByText('同期済み')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(screen.queryByText('同期済み')).toBeNull()
    expect(document.querySelector('.sync-indicator.synced')).not.toBeNull()
  })
})

describe('ConfirmDialog — 確定の操作が終わるまでの表示', () => {
  it('確定の操作が失敗したら、閉じずに理由を出す', async () => {
    const onConfirm = vi.fn(() => Promise.reject(new Error('fail')))
    render(<ConfirmDialog message="消しますか？" confirmLabel="削除する" onConfirm={onConfirm} onCancel={vi.fn()} />)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '削除する' })) })
    expect(screen.getByRole('alert')).toHaveTextContent(/もう一度/)
    expect(screen.getByRole('button', { name: '削除する' })).toBeEnabled()
  })

  it('実行中は、ボタンに実行中の表示を出して押せなくする', async () => {
    render(<ConfirmDialog message="消しますか？" confirmLabel="削除する" onConfirm={() => new Promise(() => {})} onCancel={vi.fn()} />)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '削除する' })) })
    expect(screen.getByText('実行中...')).toBeInTheDocument()
    expect(screen.getByText('実行中...').closest('button')).toBeDisabled()
  })
})

describe('SplashScreen — 起動時の画面', () => {
  it('5 秒たっても終わらないときは「時間がかかっています」と出す', async () => {
    vi.useFakeTimers()
    render(<SplashScreen exiting={false} />)
    expect(screen.queryByText(/時間がかかっています/)).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(screen.getByText(/時間がかかっています/)).toBeInTheDocument()
  })
})

import { renderHook } from '@testing-library/react'
import { useBusyAction } from '../hooks/useBusyAction'

describe('useBusyAction — ボタンの操作の実行中と失敗', () => {
  it('実行中は押したボタンの key が busy になり、失敗したらその key に理由が付く', async () => {
    const { result } = renderHook(() => useBusyAction())
    let reject!: (e: Error) => void
    let done!: Promise<boolean>
    act(() => { done = result.current.run('a', () => new Promise((_, r) => { reject = r })) })
    expect(result.current.isBusy('a')).toBe(true)
    expect(result.current.isBusy('b')).toBe(false)
    await act(async () => { reject(new Error('x')); await done })
    expect(result.current.isBusy('a')).toBe(false)
    expect(result.current.errorFor('a')).toMatch(/もう一度/)
    expect(result.current.errorFor('b')).toBeNull()
  })
})

import { useResetOnReturn } from '../hooks/useResetOnReturn'

describe('useResetOnReturn — ほかの画面から戻ったら、実行中を解く', () => {
  const setVisibility = (v: 'visible' | 'hidden') => {
    Object.defineProperty(document, 'visibilityState', { value: v, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  }

  it('実行中にアプリが裏に回って戻り、少したっても終わらなければ、解く', async () => {
    vi.useFakeTimers()
    const onReturn = vi.fn()
    renderHook(() => useResetOnReturn(true, onReturn, 3000))
    act(() => { setVisibility('hidden') })
    act(() => { setVisibility('visible') })
    expect(onReturn).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(onReturn).toHaveBeenCalledTimes(1)
  })

  it('戻ったあとに終われば（実行中でなくなれば）、何もしない', async () => {
    vi.useFakeTimers()
    const onReturn = vi.fn()
    const { rerender } = renderHook(({ active }) => useResetOnReturn(active, onReturn, 3000), { initialProps: { active: true } })
    act(() => { setVisibility('hidden') })
    act(() => { setVisibility('visible') })
    rerender({ active: false })
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(onReturn).not.toHaveBeenCalled()
  })
})
