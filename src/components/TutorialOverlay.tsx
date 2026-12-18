import { useState, useEffect, useLayoutEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { IconSparkles, IconClock, IconBooks, IconChartBar, IconSettings } from '@tabler/icons-react'
import { NativeTabBar, type TabFrame } from '../lib/nativeTabBar'

const TUTORIAL_KEY = 'pr_tutorial_done'
interface Rect { top: number; left: number; width: number; height: number }

type TabName = 'timer' | 'bookshelf' | 'stats' | 'settings'

interface Step {
  icon: React.ReactNode
  title: string
  desc: string[]        // 箇条書き
  selector?: string
  tab?: TabName         // 遷移先タブ
}

const STEPS: Step[] = [
  {
    icon: <IconSparkles size={18} />,
    title: 'PomoRead へようこそ！',
    desc: [
      '読書に特化したポモドーロタイマーアプリです。',
      '本棚・タイマー・統計の3つの機能で、読書習慣をサポートします。',
      '主な機能を順番にご紹介します。',
    ],
    // 設定の画面から開き直したときも、タイマーの画面の上で始める
    tab: 'timer',
  },
  {
    icon: <IconClock size={18} />,
    title: 'タイマー（ポモドーロ法）',
    desc: [
      'ポモドーロ法は「25分集中 → 5分休憩」を繰り返す時間管理術です。休憩へは自動で切り替わり、決めた回数ごとに長い休憩に入ります。',
      '読む本をドロップダウンから選択してスタート。検索欄でタイトル・著者名を入力してすばやく絞り込めます。',
      '歯車アイコンから集中・休憩・長い休憩の時間と、今日の目標を変更できます。',
      '集中が終わると、休憩の間に何ページまで読んだかとメモを記録できます。',
      'タイマー動作中は本棚・統計タブへの移動がロックされます。',
    ],
    selector: '[data-tab="timer"]',
    tab: 'timer',
  },
  {
    icon: <IconBooks size={18} />,
    title: '本棚',
    desc: [
      'タイトル・著者・出版社・ジャンル・総ページ数を登録して本を管理します。',
      '検索バーでタイトル・著者・出版社を入力すると、本をすばやく絞り込めます。',
      '現在のページ数を更新することで、読書進捗を記録できます。',
      '本のカードを押すと、本のメモと読書ノートが開きます。直すときは読書ノートの「編集」を押します。読了にすると感想も書けます。',
      '上の「本｜メモ」の「メモ」で、全部の本のメモを見て探せます。書き出しや画像での共有もできます。',
    ],
    selector: '[data-tab="bookshelf"]',
    tab: 'bookshelf',
  },
  {
    icon: <IconChartBar size={18} />,
    title: '統計',
    desc: [
      '週ごとのセッション数や月ごとの集中時間、読書カレンダーをグラフで確認できます。',
      '本ごとの読書時間や総セッション数も一覧で表示されます。',
      '連続読書日数（ストリーク）でモチベーションを維持しましょう。「共有」でふり返りを画像にできます。',
    ],
    selector: '[data-tab="stats"]',
    tab: 'stats',
  },
  {
    icon: <IconSettings size={18} />,
    title: '設定・ログイン',
    desc: [
      'ライト・ダーク・システムテーマを切り替えられます。',
      'アカウントを作成してログインすると、データがクラウドに保存されます。',
      'ログイン中はスマホ・PC など複数デバイス間でデータが自動同期されます。',
    ],
    selector: '[data-tab="settings"]',
    tab: 'settings',
  },
]

export function shouldShowTutorial() {
  return !localStorage.getItem(TUTORIAL_KEY)
}

const TAB_LABEL: Record<TabName, string> = { timer: 'タイマー', bookshelf: '本棚', stats: '統計', settings: '設定' }

interface Props {
  onDone: () => void
  onTabChange: (tab: TabName) => void
  /** iPhone アプリの本物のタブバーを使っているとき（Issue #202）。光の枠ではなく、下向きの矢印でタブを指す */
  nativeTabBar?: boolean
}

const TOOLTIP_W = 320
/** しっぽの根もとの幅の半分と、カードの角の丸みをよける幅 */
const TAIL_HALF = 12
const TAIL_INSET = 24
/** カードの下のふちから、本物のタブバーの上までの高さ */
export const TAIL_H = 26

/**
 * 本物のタブバーのタブを指す、吹き出しのしっぽの形（画面の左はしからの位置）。
 * 根もとはカード（画面の真ん中・幅 320px）の下のふちの中に収め、先はタブの真ん中に置く。
 */
export function bubbleTail(tipX: number, viewportW: number): { baseLeft: number; baseRight: number; tip: number } {
  const cardW = Math.min(TOOLTIP_W, viewportW)
  const cardLeft = (viewportW - cardW) / 2
  const min = cardLeft + TAIL_INSET
  const max = cardLeft + cardW - TAIL_INSET
  const center = Math.min(Math.max(tipX, min), max)
  return { baseLeft: center - TAIL_HALF, baseRight: center + TAIL_HALF, tip: tipX }
}

export default function TutorialOverlay({ onDone, onTabChange, nativeTabBar = false }: Props) {
  const [step, setStep] = useState(0)
  const [spotRect, setSpotRect] = useState<Rect | null>(null)
  const [frames, setFrames] = useState<TabFrame[] | null>(null)

  const current = STEPS[step]
  const isLast = step === STEPS.length - 1
  // 本物のタブバーで、タブを説明するステップ（タブを指す矢印を出す）
  const nativeTabStep = nativeTabBar && !!current.selector && !!current.tab
  const found = nativeTabStep ? frames?.find(f => f.tab === current.tab) ?? null : null
  const arrowFrame = found && found.width > 0 ? found : null

  // 本物のタブバーは、チュートリアルの間は押せなくする（途中でタブを押してステップとずれないように）。
  // 閉じたら（完了・スキップ・幕を押す）押せるように戻す
  useEffect(() => {
    if (!nativeTabBar) return
    NativeTabBar.setInteractive({ interactive: false }).catch(() => {})
    return () => {
      NativeTabBar.setInteractive({ interactive: true }).catch(() => {})
    }
  }, [nativeTabBar])

  // タブの位置は、ステップを移るたびと、画面の大きさが変わったときに取り直す
  // （あとから管理のタブが増えたり、向きを変えたりしても、矢印が合うように）
  useEffect(() => {
    if (!nativeTabBar) return
    let cancelled = false
    const load = () => {
      NativeTabBar.getTabFrames()
        .then(({ frames }) => { if (!cancelled) setFrames(frames) })
        .catch(() => {})
    }
    load()
    window.addEventListener('resize', load)
    return () => {
      cancelled = true
      window.removeEventListener('resize', load)
    }
  }, [nativeTabBar, step])

  // チュートリアル中はページスクロールを無効化
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  const finish = useCallback(() => {
    localStorage.setItem(TUTORIAL_KEY, '1')
    onDone()
  }, [onDone])

  // スポットライトを当てる要素の位置を測る
  const measure = useCallback(() => {
    // 本物のタブバーは Web の画面の外にあるので、光の枠は当てない
    const el = current.selector && !nativeTabBar ? document.querySelector(current.selector) : null
    if (!el) { setSpotRect(null); return }
    const r = el.getBoundingClientRect()
    const pad = 8
    setSpotRect({ top: r.top - pad, left: r.left - pad, width: r.width + pad * 2, height: r.height + pad * 2 })
  }, [current.selector, nativeTabBar])

  // ステップを移る。タブの切り替えも同じタイミングで行い、スポットライトが動き始めるのとそろえる
  // （ステップとタブは同じ描き直しでまとめて変わるので、切り替えたあとのボタンの位置へ最初から向かう）
  const goTo = (next: number) => {
    const tab = STEPS[next].tab
    if (tab) onTabChange(tab)
    setStep(next)
  }

  // 開いたときに、最初のステップのタブ（タイマー）にする
  useLayoutEffect(() => {
    const tab = STEPS[0].tab
    if (tab) onTabChange(tab)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // スポットライトの位置。描く前に測って、すぐに動き始める
  useLayoutEffect(() => {
    // 画面上の要素の位置（DOM）を読んで合わせるため、effect の中で更新する
    // oxlint-disable-next-line react/set-state-in-effect
    measure()
  }, [step, measure])

  // 画面の大きさが変わったときも測り直す
  useEffect(() => {
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [measure])

  // ツールチップ位置: スポットライトの下、なければ画面中央
  const tooltipStyle = (() => {
    if (arrowFrame) {
      // 本物のタブバーの少し上に置き、カードの下の矢印でタブを指す
      return { left: '50%', translate: '-50% 0', bottom: `calc(var(--native-tab-bar-height, 0px) + ${TAIL_H + 4}px)` } as React.CSSProperties
    }
    if (!spotRect) {
      // 出てくるときのアニメーションが transform を動かすので、真ん中に寄せるのは translate で行う
      // （transform で寄せると、アニメーションの間だけ打ち消されて右下にずれて見える）
      return { top: '50%', left: '50%', translate: '-50% -50%' } as React.CSSProperties
    }
    const gap = 14
    const tooltipW = TOOLTIP_W
    const belowY = spotRect.top + spotRect.height + gap
    const aboveY = spotRect.top - gap
    const leftX = Math.max(12, Math.min(
      spotRect.left + spotRect.width / 2 - tooltipW / 2,
      window.innerWidth - tooltipW - 12
    ))
    if (belowY + 260 > window.innerHeight) {
      return { bottom: window.innerHeight - aboveY, left: leftX } as React.CSSProperties
    }
    return { top: belowY, left: leftX } as React.CSSProperties
  })()

  return createPortal(
    <>
      {/* 背景オーバーレイ（クリックでスキップ） */}
      {/* スポットライトがあるときは、スポットライトの影が暗くするので、幕は透明にする（二重に暗くならないように） */}
      <div className={`tutorial-overlay${spotRect ? ' has-spot' : ''}`} onClick={finish} />

      {/* スポットライト */}
      {spotRect && (
        <div
          className="tutorial-spotlight"
          // 位置は transform で動かす（top・left を動かすと、まわりを暗くする大きな影ごと毎回計算し直して重い）
          style={{ transform: `translate(${spotRect.left}px, ${spotRect.top}px)`, width: spotRect.width, height: spotRect.height }}
        />
      )}

      {/* 本物のタブバーのタブを指す、カードの下のふちから伸びる吹き出しのしっぽ */}
      {arrowFrame && (() => {
        const vw = window.innerWidth
        const t = bubbleTail(arrowFrame.left + arrowFrame.width / 2, vw)
        return (
          <svg
            className="tutorial-arrow"
            aria-hidden="true"
            width={vw}
            height={TAIL_H}
            viewBox={`0 0 ${vw} ${TAIL_H}`}
          >
            {/* 根もとはカードに 1px 重ねて、つなぎ目を見せない */}
            <polygon points={`${t.baseLeft},-1 ${t.baseRight},-1 ${t.tip},${TAIL_H}`} />
          </svg>
        )
      })()}

      {/* ツールチップ */}
      {/* 真ん中のカードとスポットライトのそばのカードは、置き方が違うので滑らせると斜めに大きく動く。
          置き方が変わるときは key を変えてカードを出し直す（ふわっと出る） */}
      <div
        key={arrowFrame ? 'native' : spotRect ? 'spot' : 'center'}
        className="tutorial-tooltip"
        style={tooltipStyle}
        onClick={e => e.stopPropagation()}
      >
        {/* ステップドット */}
        <div className="tutorial-dots">
          {STEPS.map((_, i) => (
            <span key={i} className={`tutorial-dot${i === step ? ' active' : ''}`} />
          ))}
        </div>

        <div className="tutorial-step" key={step}>
          <h3 className="tutorial-title">{current.icon}{current.title}</h3>
          {nativeTabStep && current.tab && <p className="tutorial-native-hint">下の{TAB_LABEL[current.tab]}のタブ</p>}
          <ul className="tutorial-desc-list">
            {current.desc.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>

        <div className="tutorial-actions">
          <button className="tutorial-skip-btn" onClick={finish}>スキップ</button>
          <div className="tutorial-nav">
            {step > 0 && (
              <button className="tutorial-prev-btn" onClick={() => goTo(step - 1)}>← 前へ</button>
            )}
            <button className="tutorial-next-btn" onClick={() => isLast ? finish() : goTo(step + 1)}>
              {isLast ? '完了' : '次へ →'}
            </button>
          </div>
        </div>
      </div>
    </>,
    document.body
  )
}
