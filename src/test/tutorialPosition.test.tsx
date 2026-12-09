import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import TutorialOverlay from '../components/TutorialOverlay'

const renderTutorial = (onTabChange = vi.fn(), isAdmin = false, layout: 'bottom' | 'top' = 'bottom') => {
  // スポットライトを当てるタブのボタン。どのボタンにも data-tab が付いている
  // bottom: アプリの画面の下のタブ（先頭に選んでいる印のレンズがあり、設定はいつも最後）
  // top: ブラウザの画面の上のタブ（設定と管理は右の組に入る）
  const nav = document.createElement('div')
  nav.id = 'test-nav'
  const admin = isAdmin ? '<button class="tab-btn" data-tab="admin">管理</button>' : ''
  nav.innerHTML = layout === 'bottom'
    ? `<nav class="tab-nav"><span class="tab-indicator" aria-hidden="true"></span><button class="tab-btn" data-tab="timer">タイマー</button><button class="tab-btn" data-tab="bookshelf">本棚</button><button class="tab-btn" data-tab="stats">統計</button>${admin}<button class="tab-btn" data-tab="settings">設定</button></nav>`
    : `<nav class="top-nav"><button class="top-nav-btn" data-tab="timer">タイマー</button><button class="top-nav-btn" data-tab="bookshelf">本棚</button><button class="top-nav-btn" data-tab="stats">統計</button><div class="top-nav-right">${admin.replace('tab-btn', 'top-nav-btn')}<button class="top-nav-btn" data-tab="settings">設定</button></div></nav>`
  document.body.prepend(nav)
  render(<TutorialOverlay onDone={vi.fn()} onTabChange={onTabChange} />)
  return onTabChange
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  document.getElementById('test-nav')?.remove()
})

// 出てくるときのアニメーション（tutorialFadeIn）は transform を動かす。
// 画面の真ん中に寄せるのに transform を使うと、アニメーションの間だけ打ち消されて、カードが右下にずれて見える
describe('チュートリアルのカードの位置', () => {
  it('最初のカードは、transform を使わずに真ん中に寄せる', () => {
    renderTutorial()
    const card = screen.getByText('PomoRead へようこそ！').closest('.tutorial-tooltip') as HTMLElement
    expect(card.style.transform).toBe('')
    expect(card.style.translate).toBe('-50% -50%')
  })
})

// ステップを進めたときの動き（iPhone でガタガタしないように）
describe('チュートリアルの動き', () => {
  it('スポットライトは、位置を transform で動かす（top・left を毎回計算し直さない）', () => {
    renderTutorial()
    fireEvent.click(screen.getByText('次へ →'))
    const spot = document.querySelector('.tutorial-spotlight') as HTMLElement
    expect(spot).not.toBeNull()
    expect(spot.style.transform).toMatch(/^translate\(/)
    expect(spot.style.top).toBe('')
    expect(spot.style.left).toBe('')
  })

  it('タブの切り替えは、スポットライトが動き始めるのと同時に行う（次へを押したらすぐ）', () => {
    vi.useFakeTimers()
    const onTabChange = renderTutorial()
    fireEvent.click(screen.getByText('次へ →'))
    expect(onTabChange).toHaveBeenCalledWith('timer')
  })

  it('前へで戻ったときも、すぐに前のタブに切り替える', () => {
    vi.useFakeTimers()
    const onTabChange = renderTutorial()
    fireEvent.click(screen.getByText('次へ →'))
    fireEvent.click(screen.getByText('次へ →'))
    expect(onTabChange).toHaveBeenLastCalledWith('bookshelf')
    fireEvent.click(screen.getByText('← 前へ'))
    expect(onTabChange).toHaveBeenLastCalledWith('timer')
  })
})

// 最初の「PomoRead へようこそ！」から次へ進むときの動き
// （真ん中のカードが、大きさを変えながら斜めに滑っていき、画面全体も一段暗くなっていた）
describe('最初のカードから次へ進むとき', () => {
  it('真ん中のカードを滑らせず、新しい位置でカードを出し直す', () => {
    renderTutorial()
    const before = document.querySelector('.tutorial-tooltip')
    fireEvent.click(screen.getByText('次へ →'))
    const after = document.querySelector('.tutorial-tooltip')
    expect(after).not.toBeNull()
    expect(after).not.toBe(before)
  })

  it('スポットライトがあるときは、背景の暗い幕を重ねない（二重に暗くならない）', () => {
    renderTutorial()
    const overlay = document.querySelector('.tutorial-overlay') as HTMLElement
    expect(overlay.classList.contains('has-spot')).toBe(false)
    fireEvent.click(screen.getByText('次へ →'))
    expect(document.querySelector('.tutorial-overlay')!.classList.contains('has-spot')).toBe(true)
  })
})

// パソコンの画面では、タブを切り替えると上のタブのボタンの幅が変わって、ボタンの位置が少し動く。
// 動く前に測った位置のままだと、スポットライトがボタンからずれる
describe('タブを切り替えたあとのスポットライトの位置', () => {
  it('タブを切り替えたあとのボタンの位置を測る', () => {
    vi.useFakeTimers()
    let left = 100
    const onTabChange = vi.fn(() => { left = 120 })
    renderTutorial(onTabChange)
    // 2 つ目のステップ（タイマーのタブ）が照らす、最初のタブのボタン
    const btn = document.querySelector('.tab-nav .tab-btn') as HTMLElement
    btn.getBoundingClientRect = () => ({ top: 10, left, width: 80, height: 40, right: left + 80, bottom: 50, x: left, y: 10, toJSON: () => ({}) })
    fireEvent.click(screen.getByText('次へ →'))
    // タブを切り替えたあとの位置（ずれたあとの位置）に、最初から向かう
    const spot = () => (document.querySelector('.tutorial-spotlight') as HTMLElement).style.transform
    expect(onTabChange).toHaveBeenCalled()
    expect(spot()).toBe('translate(112px, 2px)')
  })
})

// 設定の画面から「チュートリアルをもう一度見る」で開いたときも、最初のカードはタイマーの画面の上に出す
describe('最初のカード「PomoRead へようこそ！」', () => {
  it('開いたらすぐ、タイマーのタブに切り替える', () => {
    const onTabChange = renderTutorial()
    expect(screen.getByText('PomoRead へようこそ！')).toBeInTheDocument()
    expect(onTabChange).toHaveBeenCalledWith('timer')
  })

  it('前へで最初のカードに戻ったときも、タイマーのタブにする', () => {
    const onTabChange = renderTutorial()
    fireEvent.click(screen.getByText('次へ →'))
    fireEvent.click(screen.getByText('次へ →'))
    fireEvent.click(screen.getByText('← 前へ'))
    fireEvent.click(screen.getByText('← 前へ'))
    expect(screen.getByText('PomoRead へようこそ！')).toBeInTheDocument()
    expect(onTabChange).toHaveBeenLastCalledWith('timer')
  })
})

// タブを画面の下に移したので、設定のステップは帯の最後のボタンを照らし、カードはその上に出す
describe('設定のステップ（下のタブ）', () => {
  const rect = (top: number, left: number) => ({ top, left, width: 70, height: 50, right: left + 70, bottom: top + 50, x: left, y: top, toJSON: () => ({}) })
  const toSettings = () => { for (let i = 0; i < 4; i++) fireEvent.click(screen.getByText('次へ →')) }
  const spot = () => document.querySelector('.tutorial-spotlight') as HTMLElement

  for (const isAdmin of [false, true]) {
    it(`${isAdmin ? '管理者のときも、' : ''}光の枠が設定のタブ（帯の最後のボタン）に合う`, () => {
      renderTutorial(vi.fn(), isAdmin)
      const btns = [...document.querySelectorAll('.tab-nav .tab-btn')] as HTMLElement[]
      btns.forEach((b, i) => { b.getBoundingClientRect = () => rect(700, 10 + i * 80) })
      toSettings()
      const lastLeft = 10 + (btns.length - 1) * 80
      expect(spot().style.transform).toBe(`translate(${lastLeft - 8}px, 692px)`)
    })
  }

  for (const isAdmin of [false, true]) {
    it(`ブラウザの上のタブでも${isAdmin ? '（管理者）' : ''}、光の枠が設定のタブに合う`, () => {
      renderTutorial(vi.fn(), isAdmin, 'top')
      const settings = document.querySelector('[data-tab="settings"]') as HTMLElement
      document.querySelectorAll('.top-nav [data-tab]').forEach((b, i) => {
        (b as HTMLElement).getBoundingClientRect = () => rect(60, 10 + i * 80)
      })
      settings.getBoundingClientRect = () => rect(60, 900)
      toSettings()
      expect(spot().style.transform).toBe('translate(892px, 52px)')
    })
  }

  it('照らす場所が画面の下にあるとき、カードは光の枠の上に出る', () => {
    renderTutorial()
    const last = document.querySelector('.tab-nav > .tab-btn:last-of-type') as HTMLElement
    last.getBoundingClientRect = () => rect(window.innerHeight - 60, 300)
    toSettings()
    const card = document.querySelector('.tutorial-tooltip') as HTMLElement
    expect(card.style.bottom).not.toBe('')
    expect(card.style.top).toBe('')
  })
})
