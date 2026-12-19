import { useState, useEffect, useRef, useCallback } from 'react'
import { linkTitles } from '../lib/bookLinks'
import {
  IconPlayerPlay,
  IconPlayerPause,
  IconPlayerStop,
  IconSettings,
  IconBook,
  IconQuestionMark,
  IconClock,
  IconRefresh,
  IconChartBar,
  IconChevronDown,
  IconCheck,
  IconSearch,
  IconX,
  IconPencil,
  IconPlus,
  IconPlayerSkipForward,
} from '@tabler/icons-react'
import type { Book, Session } from '../types'
import type { TimerSnapshot } from '../lib/widgetState'
import HelpModal from './HelpModal'
import AfterFocusCard from './AfterFocusCard'
import ConfirmDialog from './ConfirmDialog'
import { applyProgress } from '../lib/progress'
import { toLocalDate } from '../lib/format'
import { haptic } from '../lib/native'
import {
  clampBreak, clampFocus, clampLongBreakMin, loadTimerDurations, onTimerDurationsChange, type TimerDurations,
} from '../lib/timerSettings'
import { changeTimerDurations } from '../lib/settingsSync'
import { useKeepAwake } from '../hooks/useKeepAwake'
import {
  requestTimerNotificationPermission, scheduleTimerNotification, cancelTimerNotification, showTimerNotificationIfHidden,
  type TimerPhase,
} from '../lib/timerNotify'

// 円のゲージの円周（半径 88）
const RING_CIRCUMFERENCE = 2 * Math.PI * 88

const TIMER_HELP = [
  {
    icon: <IconClock size={18} />,
    title: 'ポモドーロタイマー',
    desc: '集中時間が終わると自動で休憩フェーズへ切り替わります',
    detail: 'ポモドーロ法は25分の集中＋5分の休憩を繰り返す時間管理術です。集中時間が終わると自動で休憩フェーズへ切り替わります。歯車で「長い休憩まで」を決めておくと、その回数の集中のあとは自動で長い休憩に入ります。',
    image: <img src="/help/timer-pomodoro.svg" width="280" height="160" alt="" />,
  },
  {
    icon: <IconBook size={18} />,
    title: '本を選んでスタート',
    desc: '読書中・読みたい本を選択してからタイマーを開始できます。ドロップダウン内で検索も可能です',
    detail: 'タイマー開始前に読む本を選択してください。本選択ドロップダウンを開くと一覧が表示され、検索欄にタップするとタイトル・著者名で絞り込めます。「読みたい」ステータスの本を選ぶと、スタート時に自動で「読書中」に変更されます。本を選ばずにスタートすることはできません。',
    image: <img src="/help/timer-book-select.svg" width="280" height="160" alt="" />,
  },
  {
    icon: <IconRefresh size={18} />,
    title: '自動スタート / タブロック',
    desc: 'フェーズ終了後、次のタイマーが自動でスタートします。タイマー動作中は本棚・統計タブへの移動がロックされます',
    detail: '集中フェーズが終わると休憩タイマーが自動でスタートし、休憩が終わると再び集中タイマーが自動でスタートします。途中で一時停止・停止したい場合はボタンを押してください。読書中に停止すると、その回は記録されないので、止める前に確かめます。なお、タイマー動作中は本棚・統計タブへの移動がロックされます（設定タブは引き続き使用できます）。一時停止・停止するとロックは解除されます。',
    image: <img src="/help/timer-auto-start.svg" width="280" height="160" alt="" />,
  },
  {
    icon: <IconPencil size={18} />,
    title: '読んだページとメモの記録',
    desc: '集中が終わると、休憩の間に「何ページまで読んだか」とメモを聞くカードが出ます',
    detail: '集中が終わって休憩に入ると、読んだページとメモを記録するカードが出ます。休憩の時間は止まりません。「記録」を押すと、本のいまのページが変わり、メモは本の読書ノートに残ります。総ページ数まで入れると読了になり、休憩の終わりでタイマーが止まります。「あとで」を押した回は、停止したときにもう一度聞くか、本棚の本の画面から記録できます。書きかけのメモは本ごとに残ります。',
    image: <img src="/help/timer-after-focus.svg" width="280" height="160" alt="" />,
  },
  {
    icon: <IconSettings size={18} />,
    title: '時間のカスタマイズ',
    desc: '歯車アイコンから集中・休憩・長い休憩の時間と、今日の目標を変更できます',
    detail: '歯車アイコンから集中時間（1〜90分）と休憩時間（1〜30分）を自由に変更できます。デフォルトは集中25分・休憩5分です。「長い休憩まで」（なし・2〜8回ごと）と長い休憩の長さ（5〜60分）、今日の目標（なし・1〜20回）も決められます。読書中は「＋5分」で延ばせ（記録する長さにも足されます）、休憩中は「休憩をとばす」ですぐ次の集中を始められます。'
      + '「長い休憩まで」で、何回の集中ごとに長い休憩（5〜60分）を入れるかを決められます（はじめは4回ごと・15分。スタートしてから停止するまでの回数で数えます）。'
      + '「今日の目標」を決めると、今日のセッション数が「3 / 6」のように出て、達成するとお祝いが出ます。'
      + '設定変更後は「適用」ボタンを押してください。タイマーが動いている間に長さを変えたときは、いまの回はそのまま続き、次の集中・休憩から新しい長さになります。',
    image: <img src="/help/timer-settings.svg" width="280" height="160" alt="" />,
  },
  {
    icon: <IconChartBar size={18} />,
    title: '今日の実績',
    desc: '今日のセッション数と合計集中時間をリアルタイムで確認できます',
    detail: '画面下部に今日のセッション数と合計集中時間をリアルタイムで表示します。セッションはタイマーが正常に終了した際にカウントされます。統計タブでは過去の記録も確認できます。',
    image: <img src="/help/timer-today-stats.svg" width="280" height="160" alt="" />,
  },
]

type Phase = TimerPhase

// タイマーで選んだ本を覚える場所（端末ごと。Issue #354）
const TIMER_BOOK_KEY = 'pr_timer_book'
function readTimerBook(): string {
  try {
    return localStorage.getItem(TIMER_BOOK_KEY) ?? ''
  } catch {
    return ''
  }
}

// 集中を延長するときの長さ（分）。決め打ち（#224）
const EXTEND_MIN = 5
const PHASE_LABEL: Record<Phase, string> = { focus: '集中', break: '休憩', longBreak: '長い休憩' }

interface Props {
  books: Book[]
  sessions: Session[]
  onSessionComplete: (bookId: string, session: Session) => void
  onStatusChange: (bookId: string, status: Book['status']) => void
  onRunningChange?: (running: boolean) => void
  /** 集中のあとのカードで「記録」したとき。その回の id・何ページまで・メモ（Issue #223） */
  // false を返したときは記録できなかった（記録や本が見つからない）。カードは書きかけを残す
  onRecordProgress?: (sessionId: string, endPage: number, body: string) => boolean | void
  /** タイマーの様子が変わったとき（ホーム画面のウィジェットに出す。Issue #320）。1 秒ごとには呼ばない */
  onSnapshot?: (s: TimerSnapshot) => void
  /** ウィジェットの「集中を始める」。nonce（頼んだ時刻）が変わるたびに 1 回だけ扱い、止まっている集中のときだけ始める */
  startRequest?: { bookId: string; nonce: number } | null
}

// 集中のあとのカードに出す回
interface CardTarget {
  sessionId: string
  bookId: string
  minutes: number
}

export default function TimerTab({ books, sessions, onSessionComplete, onStatusChange, onRunningChange, onRecordProgress, onSnapshot, startRequest }: Props) {
  const [showHelp, setShowHelp] = useState(false)
  // 開いたときは、この端末に覚えている長さ（なければ 25 分・5 分）
  const [initialDurations] = useState(loadTimerDurations)
  const [focusMin, setFocusMin] = useState(initialDurations.focusMin)
  const [breakMin, setBreakMin] = useState(initialDurations.breakMin)
  const [inputFocusMin, setInputFocusMin] = useState(initialDurations.focusMin)
  const [inputBreakMin, setInputBreakMin] = useState(initialDurations.breakMin)
  // 長い休憩まで（0 はなし）・長い休憩の長さ・今日の目標（0 はなし）（#224）
  const [longBreakEvery, setLongBreakEvery] = useState(initialDurations.longBreakEvery)
  const [longBreakMin, setLongBreakMin] = useState(initialDurations.longBreakMin)
  const [dailyGoal, setDailyGoal] = useState(initialDurations.dailyGoal)
  const [inputLongBreakEvery, setInputLongBreakEvery] = useState(initialDurations.longBreakEvery)
  const [inputLongBreakMin, setInputLongBreakMin] = useState(initialDurations.longBreakMin)
  const [inputDailyGoal, setInputDailyGoal] = useState(initialDurations.dailyGoal)
  // この回の集中で延長した分。記録する長さと円のゲージに足す
  const [extraMin, setExtraMin] = useState(0)
  const [phase, setPhase] = useState<Phase>('focus')
  const [secondsLeft, setSecondsLeft] = useState(focusMin * 60)
  const [running, setRunning] = useState(false)
  // タイマーが動いている間（集中も休憩も）は、画面を自動で暗くしない
  useKeepAwake(running)
  // タイマーで選んだ本は端末に覚え、開き直しても選んだままにする（Issue #354）
  const [selectedBookId, setSelectedBookId] = useState<string>(readTimerBook)
  // 読書中の途中で停止するときの確認（その回は記録されないため。Issue #354）
  const [confirmStop, setConfirmStop] = useState(false)
  // 本を選ばずにスタートを押したときだけ案内を出す（何もしていないうちに出すとエラーに見えるため）
  const [showBookHint, setShowBookHint] = useState(false)
  const [showBookDropdown, setShowBookDropdown] = useState(false)
  const [bookSearch, setBookSearch] = useState('')
  const [showSettings, setShowSettings] = useState(false)
  // 時間の設定を開いたときに、タイマーが動いている・一時停止中だったか（次の回から変わることを知らせるため）
  const [settingsWhileActive, setSettingsWhileActive] = useState(false)
  const bookDropdownRef = useRef<HTMLDivElement>(null)
  const bookSearchRef = useRef<HTMLInputElement>(null)
  const today = toLocalDate()
  // 今日の実績は親から渡されるセッション一覧から毎回求める（記録すると親の一覧に追加される）
  const todaySessionList = sessions.filter(s => s.date === today)
  const todaySessions = todaySessionList.length
  const totalMinutes = todaySessionList.reduce((sum, s) => sum + s.duration, 0)
  // 実行中のフェーズが終わる時刻（ミリ秒）。止まっている間は null。
  // 1秒ごとに数を減らす方式だと、別タブ表示中やアプリが裏にいる間にタイマーが遅れるため、終了時刻から残りを計算する
  const endAtRef = useRef<number | null>(null)
  // 集中・休憩が終わって次に入ったときの終わりの時刻（ウィジェットに渡し直すきっかけ。表示には使わない）
  const [phaseEndAt, setPhaseEndAt] = useState<number | null>(null)
  // 描画を待たずに同じフェーズを二重に終わらせないよう、今のフェーズを ref でも持つ
  const phaseRef = useRef<Phase>(phase)
  // 一時停止中の残り時間（ミリ秒）。秒に丸めると、止めるたびに1秒未満ずつずれるため、ミリ秒のまま持つ
  const pausedMsRef = useRef<number | null>(null)
  // 動いている・一時停止中にほかの端末から届いた長さ。いまのタイマーは変えず、停止したときに使う
  const pendingDurationsRef = useRef<TimerDurations | null>(null)
  // 次の回から変わる長さがあるか（「次の回から変わります」を出すため）
  const [hasPending, setHasPending] = useState(false)
  const setPending = useCallback((d: TimerDurations | null) => {
    pendingDurationsRef.current = d
    setHasPending(d !== null)
  }, [])
  // スタート（または長い休憩）から数えた、終わった集中の回数。長い休憩の区切りに使う（#224）
  const focusCountRef = useRef(0)
  // この回の集中で延長した分（finishPhase から最新の値を読むため ref でも持つ）
  const extraMinRef = useRef(0)
  // いま使っている長さ。ほかの端末から届いた長さと比べるため（届いたときの処理は登録し直さないので ref で読む）
  const lengthsRef = useRef({ focusMin, breakMin, longBreakMin })
  useEffect(() => {
    lengthsRef.current = { focusMin, breakMin, longBreakMin }
  }, [focusMin, breakMin, longBreakMin])
  // 集中のあとのカード（Issue #223）。出ていなければ null
  const [card, setCard] = useState<CardTarget | null>(null)
  // 今回の動き（スタートから停止まで）で作った集中の回。停止したとき、記録していない最後の回にカードを出すため
  const runSessionsRef = useRef<CardTarget[]>([])
  // カードで記録した回の id
  const recordedIdsRef = useRef<Set<string>>(new Set())
  // カードで総ページ数まで記録して読了になった本。休憩の終わりでタイマーを止めるため
  const finishedBookIdRef = useRef<string | null>(null)
  const hiddenDuringBreakRef = useRef(false)

  // 次に終わる集中のあとが長い休憩かどうかと、その長さ（every は「長い休憩まで」の値）
  const upcomingBreak = useCallback((every: number, lens: { breakMin: number; longBreakMin: number } = { breakMin, longBreakMin }): { kind: 'break' | 'longBreak'; min: number } => {
    const isLong = every > 0 && focusCountRef.current + 1 >= every
    return isLong ? { kind: 'longBreak', min: lens.longBreakMin } : { kind: 'break', min: lens.breakMin }
  }, [breakMin, longBreakMin])
  const setExtra = (min: number) => {
    extraMinRef.current = min
    setExtraMin(min)
  }
  // 円のゲージ。秒ごとではなく描画のたびに動かすため、React の描画を通さず直接書き換える
  const ringRef = useRef<SVGCircleElement>(null)

  const selectableBooks = books.filter(b => b.status !== 'done')
  const selectedBook = selectableBooks.find(b => b.id === selectedBookId) ?? null
  // 選んだ本を覚える。読み終えた本・本棚にない本は忘れる（本棚を読み込む前は、まだ分からないので残す）
  const selectedBookUsable = selectedBook !== null
  useEffect(() => {
    try {
      if (selectedBookUsable) localStorage.setItem(TIMER_BOOK_KEY, selectedBookId)
      else if (selectedBookId === '' || books.length > 0) localStorage.removeItem(TIMER_BOOK_KEY)
    } catch { /* 覚えられなくてもタイマーは使える */ }
  }, [selectedBookId, selectedBookUsable, books.length])

  const bq = bookSearch.trim().toLowerCase()
  const filteredSelectableBooks = bq
    ? selectableBooks.filter(b =>
        b.title.toLowerCase().includes(bq) ||
        b.author.toLowerCase().includes(bq) ||
        (b.publisher ?? '').toLowerCase().includes(bq)
      )
    : selectableBooks

  // ドロップダウン外クリックで閉じる
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (bookDropdownRef.current && !bookDropdownRef.current.contains(e.target as Node)) {
        setShowBookDropdown(false)
        setBookSearch('')
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  // running 変化を親に通知
  useEffect(() => {
    onRunningChange?.(running)
  }, [running, onRunningChange])

  // タイマーを止めて、はじめの集中に戻す（停止ボタンと、読み終えた本の休憩が終わったとき）
  const stopRun = useCallback(() => {
    endAtRef.current = null
    pausedMsRef.current = null
    runSessionsRef.current = []
    finishedBookIdRef.current = null
    focusCountRef.current = 0
    extraMinRef.current = 0
    setExtraMin(0)
    void cancelTimerNotification()
    phaseRef.current = 'focus'
    setRunning(false)
    setPhase('focus')
    const pending = pendingDurationsRef.current
    setPending(null)
    if (pending) {
      setFocusMin(pending.focusMin)
      setBreakMin(pending.breakMin)
      setLongBreakMin(pending.longBreakMin)
    }
    setSecondsLeft((pending?.focusMin ?? focusMin) * 60)
  }, [focusMin, setPending])

  // 動いている間に変えた長さがあれば、いまから使う。次のフェーズに使う長さを返す（Issue #354）。
  // 裏から戻って 2 つのフェーズを続けて片付けるときも新しい長さを使えるよう、lengthsRef もすぐ書き換える
  const takePending = useCallback((): { focusMin: number; breakMin: number; longBreakMin: number } => {
    const pending = pendingDurationsRef.current
    if (!pending) return lengthsRef.current
    pendingDurationsRef.current = null
    setHasPending(false)
    const lens = { focusMin: pending.focusMin, breakMin: pending.breakMin, longBreakMin: pending.longBreakMin }
    lengthsRef.current = lens
    setFocusMin(lens.focusMin)
    setBreakMin(lens.breakMin)
    setLongBreakMin(lens.longBreakMin)
    return lens
  }, [])

  // フェーズを切り替え、次のフェーズの終了時刻を endAtRef に入れる。endedAt は終わったフェーズの終了時刻。
  // skipped は「休憩をとばす」で終わらせたとき（カードは閉じず、終わりの振動もしない）
  const finishPhase = useCallback((endedAt: number, opts?: { skipped?: boolean }) => {
    // ちょうど終わったときだけ振動させる。裏から戻って、終わっていたフェーズをあとから片付けるときは振動させない
    if (!opts?.skipped && Date.now() - endedAt < 2000) haptic('success')
    if (phaseRef.current === 'focus') {
      // この回は、始めたときの長さで記録する。動いている間に変えた長さは、このあとの休憩から使う（Issue #354）
      const minutes = lengthsRef.current.focusMin + extraMinRef.current
      const lens = takePending()
      // 長い休憩の区切りに届いたら、長い休憩にして数え直す（#224）
      const next = upcomingBreak(longBreakEvery, lens)
      focusCountRef.current = next.kind === 'longBreak' ? 0 : focusCountRef.current + 1
      extraMinRef.current = 0
      setExtraMin(0)
      if (selectedBookId) {
        const book = books.find(b => b.id === selectedBookId)
        const newSession: Session = {
          id: crypto.randomUUID(),
          bookId: selectedBookId,
          bookTitle: book?.title ?? '',
          date: toLocalDate(new Date(endedAt)),
          duration: minutes,
          endedAt: new Date(endedAt).toISOString(),
        }
        onSessionComplete(selectedBookId, newSession)
        // 休憩の間に、読んだページとメモを聞く
        const target = { sessionId: newSession.id, bookId: selectedBookId, minutes }
        runSessionsRef.current = [...runSessionsRef.current, target]
        setCard(target)
      }
      phaseRef.current = next.kind
      hiddenDuringBreakRef.current = document.visibilityState === 'hidden'
      setPhase(next.kind)
      setSecondsLeft(next.min * 60)
      endAtRef.current = endedAt + next.min * 60 * 1000
      showTimerNotificationIfHidden('focus')
      // 次のフェーズ（休憩・長い休憩）の終わりを通知で予約する（アプリのみ）
      void scheduleTimerNotification(next.kind, endAtRef.current)
    } else {
      // ちょうど休憩が終わったときはカードを閉じる（答えなかった回は、停止のときか本の画面から記録できる）。
      // 裏から戻って休憩まで片付けるときや、休憩の間に裏に回っていたときは、まだ見ていないカードなので残す。
      // 休憩をとばしたときも残す（読み続けたい人が、ページを記録する機会をなくさないため）
      if (!opts?.skipped && Date.now() - endedAt < 2000 && !hiddenDuringBreakRef.current) setCard(null)
      const endedPhase = phaseRef.current
      // カードで読み終えた本なら、次の集中は始めずに止める（読み終えた本には記録を続けない）
      const book = books.find(b => b.id === selectedBookId)
      if (selectedBookId && (finishedBookIdRef.current === selectedBookId || book?.status === 'done')) {
        stopRun()
        setSelectedBookId('')
        return
      }
      // 動いている間に変えた長さは、次の集中から使う（Issue #354）
      const lens = takePending()
      // 次の集中は、休憩が終わった時刻ではなく今から数える。
      // アプリが裏にいる間に休憩が終わっていたら、戻った時刻から集中を始める（読んでいない時間を集中に数えない）
      const focusEndAt = Math.max(endedAt, Date.now()) + lens.focusMin * 60 * 1000
      phaseRef.current = 'focus'
      setPhase('focus')
      setSecondsLeft(lens.focusMin * 60)
      endAtRef.current = focusEndAt
      if (!opts?.skipped) showTimerNotificationIfHidden(endedPhase)
      // 集中の終わりと、そのあとの休憩（長い休憩）の終わりを予約する（アプリのみ）
      const following = upcomingBreak(longBreakEvery, lens)
      void scheduleTimerNotification('focus', focusEndAt, focusEndAt + following.min * 60 * 1000, following.kind)
    }
  }, [selectedBookId, books, longBreakEvery, upcomingBreak, onSessionComplete, stopRun, takePending])

  // 休憩の間に一度でも裏に回ったか（休憩の終わりに、見ていないカードを閉じないため）
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && phaseRef.current !== 'focus') hiddenDuringBreakRef.current = true
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  // 画面を離れてタイマーが消えるときは、予約した通知も取り消す
  useEffect(() => () => { void cancelTimerNotification() }, [])

  // タイマーの更新処理からは常に最新の finishPhase を呼ぶ
  const finishPhaseRef = useRef(finishPhase)
  useEffect(() => {
    finishPhaseRef.current = finishPhase
  }, [finishPhase])

  useEffect(() => {
    if (!running) return
    const tick = () => {
      const endAt = endAtRef.current
      if (endAt === null) return
      const left = Math.ceil((endAt - Date.now()) / 1000)
      if (left > 0) {
        setSecondsLeft(left)
        return
      }
      finishPhaseRef.current(endAt)
      // 集中のあとの休憩まで終わるほど離れていたら、休憩も終わらせて、今から次の集中を始める。
      // 次の集中は今から数えるので、何時間離れていても記録される集中は 1 回だけ
      const breakEndAt = endAtRef.current
      if (phaseRef.current !== 'focus' && breakEndAt !== null && breakEndAt <= Date.now()) {
        finishPhaseRef.current(breakEndAt)
      }
      const nextEndAt = endAtRef.current
      // 休憩まで一度に終わるとフェーズが集中のまま変わらないので、終わりの時刻でウィジェットに知らせる
      setPhaseEndAt(nextEndAt)
      if (nextEndAt !== null) setSecondsLeft(Math.max(0, Math.ceil((nextEndAt - Date.now()) / 1000)))
    }
    // 表示の秒が切り替わる瞬間に合わせて次の更新を予約する（一定間隔だと最大で間隔ぶん表示が遅れるため）
    let timer: ReturnType<typeof setTimeout> | undefined
    const run = () => {
      clearTimeout(timer)
      tick()
      const endAt = endAtRef.current
      if (endAt === null) return
      const msToNextSecond = ((endAt - Date.now()) % 1000 + 1000) % 1000
      timer = setTimeout(run, msToNextSecond + 10)
    }
    run()
    // 別タブやアプリから戻ったら、すぐに正しい残り時間にする
    document.addEventListener('visibilitychange', run)
    window.addEventListener('focus', run)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', run)
      window.removeEventListener('focus', run)
    }
  }, [running])

  // 種類ごとの長さ（分）。集中は延長した分も足す
  const phaseMinutes = useCallback((p: Phase): number =>
    p === 'focus' ? focusMin + extraMinRef.current : p === 'longBreak' ? longBreakMin : breakMin,
  [focusMin, breakMin, longBreakMin])
  const totalMs = (phase === 'focus' ? focusMin + extraMin : phase === 'longBreak' ? longBreakMin : breakMin) * 60 * 1000

  // 動作中は、画面の描画のたびに残りミリ秒から円のゲージを動かす（秒ごとだと 1 秒ごとに止まって見える）
  useEffect(() => {
    if (!running) return
    let frame = 0
    const draw = () => {
      const endAt = endAtRef.current
      const ring = ringRef.current
      if (endAt !== null && ring) {
        const phaseMs = phaseMinutes(phaseRef.current) * 60 * 1000
        ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE * Math.min(1, Math.max(0, (endAt - Date.now()) / phaseMs)))
      }
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [running, phaseMinutes])

  // 止まっているときは、一時停止した位置（なければ表示中の残り秒）に合わせる
  useEffect(() => {
    if (running) return
    const ring = ringRef.current
    if (!ring) return
    const leftMs = pausedMsRef.current ?? secondsLeft * 1000
    ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE * Math.min(1, Math.max(0, leftMs / totalMs)))
  }, [running, secondsLeft, totalMs])

  const handleStart = () => {
    // 集中は本を選んでから始める（本棚が空のときも始めない。記録先の本がないため）
    if (phase === 'focus' && !selectedBook) {
      setShowBookHint(true)
      return
    }
    beginRun(phase === 'focus' ? selectedBook : null)
  }

  // タイマーを動かす。集中なら、その本を読書中にする（読みたいの本のとき）
  const beginRun = (focusBook: Book | null) => {
    if (focusBook?.status === 'want') onStatusChange(focusBook.id, 'reading')
    haptic('light')
    const endAt = Date.now() + (pausedMsRef.current ?? secondsLeft * 1000)
    pausedMsRef.current = null
    endAtRef.current = endAt
    setRunning(true)
    const endingPhase = phase
    // 集中なら、そのあとの休憩（長い休憩）の終わりもあわせて予約する（アプリが裏にいても休憩の終わりを知らせるため）
    const following = upcomingBreak(longBreakEvery)
    void requestTimerNotificationPermission().then(() => {
      // 許可を待つ間に一時停止・停止されていたら予約しない
      if (endAtRef.current !== endAt) return
      if (endingPhase !== 'focus') void scheduleTimerNotification(endingPhase, endAt)
      else void scheduleTimerNotification('focus', endAt, endAt + following.min * 60 * 1000, following.kind)
    })
  }

  // ウィジェットの「集中を始める」（Issue #320）。止まっている集中のときだけ、その本を選んで始める
  const beginRunRef = useRef<(b: Book | null) => void>(() => {})
  useEffect(() => { beginRunRef.current = beginRun })
  const handledNonceRef = useRef<number | null>(null)
  useEffect(() => {
    if (!startRequest || handledNonceRef.current === startRequest.nonce) return
    // nonce は頼んだ時刻。1 分より前の頼みは扱わない（ログインし直して画面が作り直されたときに、古いリンクで始まらないように）
    if (Date.now() - startRequest.nonce > 60 * 1000) return
    // 本がまだ見つからないときは扱い済みにせず、本棚が届いてからもう一度見る（アプリが閉じていたときは、本棚より先にリンクが届く）
    const target = selectableBooks.find(b => b.id === startRequest.bookId)
    if (!target) return
    handledNonceRef.current = startRequest.nonce
    if (running || pausedMsRef.current !== null || phaseRef.current !== 'focus') return
    // oxlint-disable-next-line react/set-state-in-effect
    setSelectedBookId(target.id)
    setShowBookHint(false)
    beginRunRef.current(target)
  }, [startRequest, running, selectableBooks])

  // タイマーの様子をウィジェットへ渡す（数字が変わるたびではなく、動き・フェーズ・本・目標・延長が変わったとき）
  useEffect(() => {
    onSnapshot?.({
      phase: phase === 'focus' ? 'focus' : 'break',
      running,
      endAt: running ? endAtRef.current : null,
      pausedLeftMs: running ? null : pausedMsRef.current,
      selectedBookId: selectedBook?.id ?? null,
      dailyGoal,
      totalMs,
      nextBreakMs: phase === 'focus' ? upcomingBreak(longBreakEvery).min * 60 * 1000 : null,
    })
  }, [onSnapshot, phase, running, selectedBook?.id, dailyGoal, extraMin, phaseEndAt, totalMs, upcomingBreak, longBreakEvery])

  // 集中の終わりと、そのあとの休憩の終わりを予約し直す（延長したときや、長い休憩までを変えたとき）
  const rescheduleFocus = (every: number, lens?: { breakMin: number; longBreakMin: number }) => {
    const endAt = endAtRef.current
    if (endAt === null || phaseRef.current !== 'focus') return
    const following = upcomingBreak(every, lens)
    void scheduleTimerNotification('focus', endAt, endAt + following.min * 60 * 1000, following.kind)
  }

  // ＋5分: 動いている集中の終わりを 5 分のばす。記録する長さにも足す（#224）
  const handleExtend = () => {
    // 裏から戻った直後で、表示が変わる前に押されたときは、もう終わった集中をのばさない（このあとの更新で片付く）
    if (endAtRef.current === null || phaseRef.current !== 'focus' || endAtRef.current <= Date.now()) return
    haptic('light')
    endAtRef.current += EXTEND_MIN * 60 * 1000
    setExtra(extraMinRef.current + EXTEND_MIN)
    setSecondsLeft(Math.max(0, Math.ceil((endAtRef.current - Date.now()) / 1000)))
    rescheduleFocus(longBreakEvery)
  }

  // 休憩をとばす: 休憩（長い休憩）を今終わったことにして、すぐ次の集中を始める。カードは閉じない（#224）
  const handleSkipBreak = () => {
    if (endAtRef.current === null || phaseRef.current === 'focus') return
    haptic('light')
    finishPhase(Date.now(), { skipped: true })
    const endAt = endAtRef.current
    if (endAt !== null) setSecondsLeft(Math.max(0, Math.ceil((endAt - Date.now()) / 1000)))
  }

  const handlePause = () => {
    haptic('light')
    if (endAtRef.current !== null) {
      const ms = Math.max(0, endAtRef.current - Date.now())
      pausedMsRef.current = ms
      setSecondsLeft(Math.ceil(ms / 1000))
    }
    endAtRef.current = null
    void cancelTimerNotification()
    setRunning(false)
  }

  const handleStop = () => {
    // 読書中の途中で止めると、その回は記録されないので確かめる（Issue #354）
    if (phaseRef.current === 'focus' && (endAtRef.current !== null || pausedMsRef.current !== null)) {
      setConfirmStop(true)
      return
    }
    stopNow()
  }

  const stopNow = () => {
    setConfirmStop(false)
    // 記録していない最後の回があれば、カードを 1 枚だけ出す（集中の途中で止めた回は記録しないので出さない）
    const unrecorded = runSessionsRef.current.filter(t =>
      !recordedIdsRef.current.has(t.sessionId) && sessions.find(s => s.id === t.sessionId)?.endPage === undefined)
    setCard(unrecorded.length > 0 ? unrecorded[unrecorded.length - 1] : null)
    stopRun()
  }

  const saveCard = (target: CardTarget, endPage: number, body: string): boolean => {
    recordedIdsRef.current.add(target.sessionId)
    if (onRecordProgress?.(target.sessionId, endPage, body) === false) {
      // 記録できなかった。書きかけはカードが残す（本ごとの書きかけとして、本の画面でも続きを書ける）
      setCard(null)
      return false
    }
    const book = books.find(b => b.id === target.bookId)
    if (book && applyProgress(book, endPage).status === 'done') {
      finishedBookIdRef.current = target.bookId
      if (selectedBookId === target.bookId) {
        // 次の集中がもう始まっている（裏から戻ったときなど）なら、すぐに止める。読み終えた本に記録を続けない。
        // 休憩中なら、休憩の終わりで止める（finishPhase）。止まっているなら、本の選択を外すだけ
        const active = endAtRef.current !== null || pausedMsRef.current !== null
        if (active && phaseRef.current === 'focus') {
          stopRun()
          setSelectedBookId('')
        } else if (!active) {
          setSelectedBookId('')
        } else if (phaseRef.current !== 'focus') {
          // 休憩（長い休憩）の終わりで止まり、次の集中は始まらないので、予約した通知（休憩の終わり・次の集中の終わり）を取り消す
          void cancelTimerNotification()
        }
      }
    }
    setCard(null)
    return true
  }

  // ほかの端末（ログイン時のサーバー）から長さが届いたとき。止まっていればすぐ使い、
  // 動いている・一時停止中なら、いまの回の長さは変えずに、次の回（か停止したとき）から使う
  // 長い休憩までと今日の目標は、タイマーを止めずにすぐ使う（#224）
  useEffect(() => onTimerDurationsChange(d => {
    setLongBreakEvery(d.longBreakEvery)
    setDailyGoal(d.dailyGoal)
    if (endAtRef.current !== null || pausedMsRef.current !== null) {
      // いまと同じ長さ（この画面での適用や、ログインのそろえ）なら、停止を待つものはない。
      // 残すと、次の「適用」で長さが変わったとみなしてタイマーを止めてしまうため
      const cur = lengthsRef.current
      const same = d.focusMin === cur.focusMin && d.breakMin === cur.breakMin && d.longBreakMin === cur.longBreakMin
      setPending(same ? null : d)
      return
    }
    setPending(null)
    setFocusMin(d.focusMin)
    setBreakMin(d.breakMin)
    setLongBreakMin(d.longBreakMin)
    phaseRef.current = 'focus'
    setPhase('focus')
    setSecondsLeft(d.focusMin * 60)
  }), [setPending])

  const openSettings = () => {
    // 次の回から使う長さ（ほかの端末から届いたものも）があれば、そちらを入力に出す
    const next = pendingDurationsRef.current ?? { focusMin, breakMin, longBreakMin }
    setInputFocusMin(next.focusMin)
    setInputBreakMin(next.breakMin)
    setInputLongBreakMin(next.longBreakMin)
    setInputLongBreakEvery(longBreakEvery)
    setInputDailyGoal(dailyGoal)
    setSettingsWhileActive(endAtRef.current !== null || pausedMsRef.current !== null)
    setShowSettings(true)
  }

  const applySettings = () => {
    const next: TimerDurations = {
      focusMin: clampFocus(inputFocusMin),
      breakMin: clampBreak(inputBreakMin),
      longBreakEvery: inputLongBreakEvery,
      longBreakMin: clampLongBreakMin(inputLongBreakMin),
      dailyGoal: inputDailyGoal,
    }
    setShowSettings(false)
    // 長い休憩までと今日の目標は、タイマーを止めずにすぐ使う（長い休憩までは、いま数えている回数にも当てはめる）
    setLongBreakEvery(next.longBreakEvery)
    setDailyGoal(next.dailyGoal)
    // 入力には次の回から使う長さも出しているので、比べるのはいまの長さとだけ。選んだ値が次の回から使う長さより優先する
    const lengthsChanged = next.focusMin !== focusMin || next.breakMin !== breakMin || next.longBreakMin !== longBreakMin
    const active = endAtRef.current !== null || pausedMsRef.current !== null
    if (lengthsChanged && active) {
      // 動いている・一時停止中は止めず、いまの回はそのまま続けて、次の集中・休憩から新しい長さを使う（Issue #354）
      setPending(next)
      rescheduleFocus(next.longBreakEvery, next)
    } else if (lengthsChanged) {
      setPending(null)
      setFocusMin(next.focusMin)
      setBreakMin(next.breakMin)
      setLongBreakMin(next.longBreakMin)
      endAtRef.current = null
      pausedMsRef.current = null
      focusCountRef.current = 0
      setExtra(0)
      void cancelTimerNotification()
      phaseRef.current = 'focus'
      setRunning(false)
      setPhase('focus')
      setSecondsLeft(next.focusMin * 60)
    } else {
      setPending(null)
      // 動いている集中のあとが長い休憩になるかが変わることがあるので、予約し直す
      rescheduleFocus(next.longBreakEvery)
    }
    // 覚えて、ほかの端末とそろえる
    void changeTimerDurations(next)
  }

  const minutes = Math.floor(secondsLeft / 60).toString().padStart(2, '0')
  const seconds = (secondsLeft % 60).toString().padStart(2, '0')

  const cardBook = card ? books.find(b => b.id === card.bookId) : undefined

  return (
    <div className="timer-tab">
      {showHelp && <HelpModal title="タイマーの使い方" items={TIMER_HELP} onClose={() => setShowHelp(false)} />}
      <div className="tab-help-row">
        <button className="help-btn" onClick={() => setShowHelp(true)}>
          <IconQuestionMark size={15} />
          使い方
        </button>
      </div>
      <div className="timer-card">
        <div className={`phase-badge ${phase}`}>
          {PHASE_LABEL[phase]}
        </div>

        <div className="timer-ring-wrap">
          <svg className="timer-ring" viewBox="0 0 200 200">
            <circle cx="100" cy="100" r="88" className="ring-bg" />
            <circle
              ref={ringRef}
              cx="100" cy="100" r="88"
              className={`ring-progress ${phase === 'focus' ? 'focus' : 'break'}`}
              strokeDasharray={`${RING_CIRCUMFERENCE}`}
            />
          </svg>
          <div className="timer-display">{minutes}:{seconds}</div>
        </div>

        <div className="timer-controls">
          {!running ? (
            <button className="btn-primary" onClick={handleStart}>
              <IconPlayerPlay size={20} />
              スタート
            </button>
          ) : (
            <button className="btn-secondary" onClick={handlePause}>
              <IconPlayerPause size={20} />
              一時停止
            </button>
          )}
          <button className="btn-ghost" onClick={handleStop} aria-label="停止">
            <IconPlayerStop size={20} />
          </button>
          <button className="btn-ghost" onClick={() => showSettings ? setShowSettings(false) : openSettings()} aria-label="時間の設定">
            <IconSettings size={20} />
          </button>
          {/* ＋5分・休憩をとばす（#224）。狭い画面では、この 1 つだけが次の行に回る。
              種類が変わっても同じボタンのままにして、押したあとも選択（キーボードの位置）が外れないようにする */}
          {running && (
            phase === 'focus' ? (
              <button className="btn-ghost timer-extra-btn" onClick={handleExtend} aria-label="集中を5分延長">
                <IconPlus size={16} />5分
              </button>
            ) : (
              <button className="btn-ghost timer-extra-btn" onClick={handleSkipBreak}>
                <IconPlayerSkipForward size={16} />休憩をとばす
              </button>
            )
          )}
        </div>
        {hasPending && <p className="timer-pending-note" role="status">次の回から変わります</p>}
        {confirmStop && (
          <ConfirmDialog
            message="この回は記録されません。停止しますか？"
            confirmLabel="停止する"
            cancelLabel="続ける"
            danger
            onConfirm={stopNow}
            onCancel={() => setConfirmStop(false)}
          />
        )}

        {showSettings && (
          <div className="settings-panel">
            <div className="settings-row">
              <label>集中時間（分）</label>
              <input
                type="number" min={1} max={90} value={inputFocusMin}
                onChange={e => setInputFocusMin(Number(e.target.value))}
              />
            </div>
            <div className="settings-row">
              <label>休憩時間（分）</label>
              <input
                type="number" min={1} max={30} value={inputBreakMin}
                onChange={e => setInputBreakMin(Number(e.target.value))}
              />
            </div>
            <div className="settings-row">
              <label htmlFor="timer-long-break-every">長い休憩まで</label>
              <select
                id="timer-long-break-every" value={inputLongBreakEvery}
                onChange={e => setInputLongBreakEvery(Number(e.target.value))}
              >
                <option value={0}>なし</option>
                {[2, 3, 4, 5, 6, 7, 8].map(n => <option key={n} value={n}>{n}回ごと</option>)}
              </select>
            </div>
            <div className="settings-row">
              <label htmlFor="timer-long-break-min">長い休憩（分）</label>
              <input
                id="timer-long-break-min" type="number" min={5} max={60} value={inputLongBreakMin}
                disabled={inputLongBreakEvery === 0}
                onChange={e => setInputLongBreakMin(Number(e.target.value))}
              />
            </div>
            <div className="settings-row">
              <label htmlFor="timer-daily-goal">今日の目標</label>
              <select
                id="timer-daily-goal" value={inputDailyGoal}
                onChange={e => setInputDailyGoal(Number(e.target.value))}
              >
                <option value={0}>なし</option>
                {Array.from({ length: 20 }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}回</option>)}
              </select>
            </div>
            {settingsWhileActive && (
              <p className="settings-note">動いている間に変えた長さは、いまの回はそのままで、次の回から使います</p>
            )}
            <button className="btn-primary" onClick={applySettings}>適用</button>
          </div>
        )}

        <div className="book-select-wrap" ref={bookDropdownRef}>
          <button
            className={`book-select-btn${showBookDropdown ? ' open' : ''}${running ? ' disabled' : ''}`}
            onClick={() => { if (!running) { setShowBookDropdown(v => !v); setBookSearch('') } }}
            disabled={running}
          >
            <IconBook size={16} className="book-select-icon" />
            <span className="book-select-label">
              {selectedBook ? selectedBook.title : '本を選択...'}
            </span>
            {selectedBook && (
              <span className="book-select-author">
                {selectedBook.author}{selectedBook.publisher ? `/${selectedBook.publisher}` : ''}
              </span>
            )}
            <IconChevronDown size={16} className={`book-select-chevron${showBookDropdown ? ' rotated' : ''}`} />
          </button>

          {showBookDropdown && (
            <div className="book-select-dropdown">
              {selectableBooks.length === 0 ? (
                <div className="book-select-empty">本棚に本を追加してください</div>
              ) : (
                <>
                  <div className="book-dropdown-search-wrap">
                    <IconSearch size={13} className="book-dropdown-search-icon" />
                    <input
                      ref={bookSearchRef}
                      className="book-dropdown-search-input"
                      value={bookSearch}
                      onChange={e => setBookSearch(e.target.value)}
                      placeholder="タイトル・著者で検索..."
                      autoComplete="off"
                    />
                    {bookSearch && (
                      <button className="book-dropdown-search-clear" onClick={() => setBookSearch('')}>
                        <IconX size={11} />
                      </button>
                    )}
                  </div>
                  <div className="book-dropdown-list">
                    {filteredSelectableBooks.length === 0 ? (
                      <div className="book-select-empty">「{bookSearch}」に一致する本がありません</div>
                    ) : (
                      filteredSelectableBooks.map(b => (
                        <button
                          key={b.id}
                          className={`book-select-option${b.id === selectedBookId ? ' selected' : ''}`}
                          onClick={() => { setSelectedBookId(b.id); setShowBookHint(false); setShowBookDropdown(false); setBookSearch('') }}
                        >
                          <span className={`book-status-dot status-${b.status}`} />
                          <span className="book-option-title">{b.title}</span>
                          <span className="book-option-meta">
                            {b.author}{b.publisher ? `/${b.publisher}` : ''}
                          </span>
                          {b.id === selectedBookId && <IconCheck size={14} className="book-option-check" />}
                        </button>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
        {showBookHint && phase === 'focus' && !selectedBook && !running && (
          <p className="hint">
            {selectableBooks.length === 0 ? '本棚に本を追加してからスタートしてください' : '本を選択してからスタートしてください'}
          </p>
        )}
      </div>

      {card && cardBook && (
        <AfterFocusCard
          key={card.sessionId}
          book={cardBook}
          sessionMinutes={card.minutes}
          initialPage={cardBook.currentPage}
          onSave={(endPage, body) => saveCard(card, endPage, body)}
          onLater={() => setCard(null)}
          bookTitles={linkTitles(books, cardBook.id)}
        />
      )}

      <div className="stats-row">
        <div className="stat-card">
          <span className="stat-value">{dailyGoal > 0 ? `${todaySessions} / ${dailyGoal}` : todaySessions}</span>
          <span className="stat-label">今日のセッション</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{totalMinutes}</span>
          <span className="stat-label">今日の集中（分）</span>
        </div>
      </div>
    </div>
  )
}
