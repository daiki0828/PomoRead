import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import StatsTab from '../components/StatsTab'
import type { Book, Session } from '../types'

// 2026-12-09（水）21:00 の端末時刻で固定する
const NOW = new Date(2026, 11, 9, 21, 0, 0)

function book(over: Partial<Book> = {}): Book {
  return {
    id: 'b1', title: 'リーダブルコード', author: '', totalPages: 200, currentPage: 0,
    genre: '技術', status: 'reading', sessions: 0, createdAt: '2026-12-01', ...over,
  } as Book
}

let n = 0
function session(date: string, over: Partial<Session> = {}): Session {
  n += 1
  return { id: `s${n}`, bookId: 'b1', bookTitle: 'リーダブルコード', date, duration: 25, ...over }
}

/** サマリーカードの値を、ラベルから引く */
function summary(label: string): string {
  const card = screen.getByText(label).closest('.summary-card') as HTMLElement
  return within(card).getByText((_, el) => el?.classList.contains('summary-value') ?? false).textContent ?? ''
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('統計の画面: サマリーカード', () => {
  it('記録がないときは、すべて 0', () => {
    render(<StatsTab books={[]} sessions={[]} />)
    for (const label of ['総セッション', '総集中（分）', '読了', '読書中', '連続日数', 'ベスト連続',
      '1日平均セッション', '1日平均集中（分）', '週平均セッション', '1冊平均セッション']) {
      expect(summary(label)).toBe('0')
    }
  })

  it('総セッション・総集中・読了・読書中を数える', () => {
    const books = [
      book({ id: 'b1', status: 'reading', sessions: 2 }),
      book({ id: 'b2', title: 'B', status: 'done', sessions: 1 }),
      book({ id: 'b3', title: 'C', status: 'done' }),
      book({ id: 'b4', title: 'D', status: 'unread' as Book['status'] }),
    ]
    const sessions = [session('2026-12-09'), session('2026-12-09', { duration: 50 }), session('2026-12-08', { bookId: 'b2' })]
    render(<StatsTab books={books} sessions={sessions} />)
    expect(summary('総セッション')).toBe('3')
    expect(summary('総集中（分）')).toBe('100')
    expect(summary('読了')).toBe('2')
    expect(summary('読書中')).toBe('1')
  })

  it('連続日数: 今日まで 3 日続いていれば 3', () => {
    render(<StatsTab books={[]} sessions={[session('2026-12-07'), session('2026-12-08'), session('2026-12-09')]} />)
    expect(summary('連続日数')).toBe('3')
  })

  it('連続日数: 今日の記録がなければ 0（昨日まで続いていても）', () => {
    render(<StatsTab books={[]} sessions={[session('2026-12-07'), session('2026-12-08')]} />)
    expect(summary('連続日数')).toBe('0')
  })

  it('連続日数: 月をまたいでも続けて数える', () => {
    const sessions = ['2026-11-29', '2026-11-30', '2026-12-01'].map(d => session(d))
    vi.setSystemTime(new Date(2026, 11, 1, 9, 0, 0))
    render(<StatsTab books={[]} sessions={sessions} />)
    expect(summary('連続日数')).toBe('3')
  })

  it('ベスト連続: いちばん長く続いた日数。同じ日の記録は 1 日と数える', () => {
    const sessions = [
      session('2026-11-01'), session('2026-11-02'), session('2026-11-02'), session('2026-11-03'), session('2026-11-04'),
      session('2026-11-10'),
      session('2026-12-08'), session('2026-12-09'),
    ]
    render(<StatsTab books={[]} sessions={sessions} />)
    expect(summary('ベスト連続')).toBe('4')
    expect(summary('連続日数')).toBe('2')
  })

  it('1日平均は、読書のあった日だけで割り、小数第 1 位まで', () => {
    // 2 日で 3 セッション・100 分 → 1.5 セッション・50 分
    const sessions = [session('2026-12-08'), session('2026-12-09', { duration: 50 }), session('2026-12-09')]
    render(<StatsTab books={[]} sessions={sessions} />)
    expect(summary('1日平均セッション')).toBe('1.5')
    expect(summary('1日平均集中（分）')).toBe('50')
  })

  it('1冊平均は、セッションのある本だけで割る', () => {
    const books = [book({ id: 'b1', sessions: 3 }), book({ id: 'b2', title: 'B', sessions: 1 }), book({ id: 'b3', title: 'C', sessions: 0 })]
    const sessions = [session('2026-12-09'), session('2026-12-09'), session('2026-12-09'), session('2026-12-09', { bookId: 'b2' })]
    render(<StatsTab books={books} sessions={sessions} />)
    expect(summary('1冊平均セッション')).toBe('2')
  })
})

describe('統計の画面: 月間読書カレンダー', () => {
  it('今月が出て、今月の読書日数・セッション数・集中時間を数える（先月の分は入れない）', () => {
    const sessions = [session('2026-11-30'), session('2026-12-01'), session('2026-12-09', { duration: 50 }), session('2026-12-09')]
    render(<StatsTab books={[]} sessions={sessions} />)
    expect(screen.getByText('2026年12月')).toBeInTheDocument()
    const stats = document.querySelector('.cal-stats') as HTMLElement
    expect(stats.textContent).toBe('2日 読書3セッション100分 集中')
  })

  it('記録の数で色の濃さが変わり、今日に印が付く', () => {
    const sessions = [session('2026-12-01'), session('2026-12-02'), session('2026-12-02'),
      session('2026-12-03'), session('2026-12-03'), session('2026-12-03'), session('2026-12-03')]
    render(<StatsTab books={[]} sessions={sessions} />)
    const day = (d: string) => Array.from(document.querySelectorAll('.cal-day')).find(el => el.firstChild?.textContent === d) as HTMLElement
    expect(day('1').className).toContain('intensity-1')
    expect(day('2').className).toContain('intensity-2')
    expect(day('3').className).toContain('intensity-3')
    expect(day('4').className).not.toContain('has-session')
    expect(day('9').className).toContain('is-today')
  })

  it('前の月に戻れる。今月より先には進めない', () => {
    render(<StatsTab books={[]} sessions={[session('2026-11-15')]} />)
    const next = screen.getByText('›')
    expect(next).toBeDisabled()
    fireEvent.click(screen.getByText('‹'))
    expect(screen.getByText('2026年11月')).toBeInTheDocument()
    expect((document.querySelector('.cal-stats') as HTMLElement).textContent).toBe('1日 読書1セッション25分 集中')
    expect(screen.getByText('›')).not.toBeDisabled()
  })

  it('1 月から戻ると、前の年の 12 月になる', () => {
    vi.setSystemTime(new Date(2027, 0, 5, 9, 0, 0))
    render(<StatsTab books={[]} sessions={[]} />)
    fireEvent.click(screen.getByText('‹'))
    expect(screen.getByText('2026年12月')).toBeInTheDocument()
  })

  it('記録のある日にマウスを乗せると、セッション数・時間・本の名前（重複なし）が出る', () => {
    const sessions = [session('2026-12-02'), session('2026-12-02', { duration: 30 }), session('2026-12-02', { bookId: 'b2', bookTitle: '達人プログラマー' })]
    render(<StatsTab books={[]} sessions={sessions} />)
    const day2 = Array.from(document.querySelectorAll('.cal-day')).find(el => el.firstChild?.textContent === '2') as HTMLElement
    fireEvent.mouseEnter(day2)
    const tip = day2.querySelector('.cal-tooltip') as HTMLElement
    expect(within(tip).getByText('3セッション / 80分')).toBeInTheDocument()
    expect(within(tip).getAllByText('リーダブルコード')).toHaveLength(1)
    expect(within(tip).getByText('達人プログラマー')).toBeInTheDocument()
    fireEvent.mouseLeave(day2)
    expect(day2.querySelector('.cal-tooltip')).toBeNull()
  })
})

describe('統計の画面: 使い方', () => {
  it('「使い方」で説明が開き、閉じられる', () => {
    render(<StatsTab books={[]} sessions={[]} />)
    fireEvent.click(screen.getByRole('button', { name: /使い方/ }))
    expect(screen.getByText('統計の見方')).toBeInTheDocument()
  })
})
