import { useState, useCallback, useEffect } from 'react'
import { IconMessageCircle } from '@tabler/icons-react'
import TabBar, { type Tab } from './components/TabBar'
import TopTabNav from './components/TopTabNav'
import { isNativeApp } from './lib/platform'
import { tabBarKind, tabForRole } from './lib/tabLayout'
import { useNativeTabBar } from './hooks/useNativeTabBar'
import { useOverlayHidesNativeBar } from './hooks/useOverlayHidesNativeBar'
import { SpeedInsights } from '@vercel/speed-insights/react'
import { supabase } from './lib/supabase'
import { APP_URL_SCHEME } from './lib/constants'
import TimerTab from './components/TimerTab'
import BookshelfTab from './components/BookshelfTab'
import StatsTab from './components/StatsTab'
import SettingsTab from './components/SettingsTab'
import AdminTab, { type AdminSection } from './components/AdminTab'
import { useFeedbackAlerts } from './hooks/useFeedbackAlerts'
import { registerAdminPush } from './lib/adminPush'
import SyncIndicator from './components/SyncIndicator'
import SplashScreen from './components/SplashScreen'
import TutorialOverlay, { shouldShowTutorial } from './components/TutorialOverlay'
import AuthModal from './auth/AuthModal'
import { AuthProvider, useAuth } from './auth/AuthContext'
import type { Book, ReadingNote, Session } from './types'
import { getBooks, saveBook, saveAllBooks, deleteBook, getSessions, saveSession, getReadingNotes, saveReadingNote, deleteReadingNote, usedLocalFallback, resetLocalFallback } from './lib/db'
import { recordProgress, setSessionPage } from './lib/progress'
import { createSerialQueue, settleAll } from './lib/serialQueue'
import { SUGGEST_BOOKS, getUserSuggestions } from './suggestBooks'
import { getRecentPicks } from './lib/recentPicks'
import { buildReadingIndex } from './lib/japanese'
import { useStatusBarStyle } from './hooks/useStatusBarStyle'
import { useCelebrations } from './hooks/useCelebrations'
import { useShareInbox } from './hooks/useShareInbox'
import { useWidgetSync } from './hooks/useWidgetSync'
import { parseWidgetLink, type TimerSnapshot } from './lib/widgetState'
import CelebrationLayer from './components/CelebrationLayer'

export type Theme = 'light' | 'dark' | 'system'
export type SyncState = 'idle' | 'syncing' | 'synced' | 'offline'

function AppInner() {
  const { user, role, loading: authLoading, bannedError, clearBannedError, passwordRecoveryMode, startPasswordRecovery } = useAuth()
  const [selectedTab, setTab] = useState<Tab>('timer')
  const [books, setBooks] = useState<Book[]>([])
  const [sessions, setSessions] = useState<Session[]>([])
  // 読書ノートのメモ（Issue #223）
  const [notes, setNotes] = useState<ReadingNote[]>([])
  const { current: celebration, bookChanged, sessionAdded, dismiss: dismissCelebration } = useCelebrations()
  const [theme, setTheme] = useState<Theme>(() =>
    (localStorage.getItem('pr_theme') as Theme) ?? 'system'
  )
  const [syncState, setSyncState] = useState<SyncState>('idle')
  const [timerRunning, setTimerRunning] = useState(false)
  // ホーム画面のウィジェット（Issue #320）: タイマーの様子と、「集中を始める」のリンクで届いた頼み
  const [timerSnapshot, setTimerSnapshot] = useState<TimerSnapshot | null>(null)
  const [widgetStart, setWidgetStart] = useState<{ bookId: string; nonce: number } | null>(null)
  const [showAuthModal, setShowAuthModal] = useState(false)
  const [dataLoaded, setDataLoaded] = useState(false)
  // 今の利用者の本棚をサーバーから読めたか（オフライン・時間切れでは false。共有のメモの取り込みに使う。Issue #319）
  const [serverLoaded, setServerLoaded] = useState(false)
  const [splashDone, setSplashDone] = useState(false)
  const [splashVisible, setSplashVisible] = useState(true)
  const [showTutorial, setShowTutorial] = useState(false)
  // 数を増やすと、サーバーからの読み込みをやり直す（オフラインの表示を押したとき）
  const [reloadKey, setReloadKey] = useState(0)
  // 管理タブを開くときの最初の画面。通知から開いたときはフィードバックにする（key を変えて開き直す）
  const [adminView, setAdminView] = useState<{ section: AdminSection; key: number }>({ section: 'users', key: 0 })
  const isAdmin = role === 'admin'
  // 管理を開いたまま管理者でなくなったら（ログアウトなど）、タイマーを出す
  const tab = authLoading ? selectedTab : tabForRole(selectedTab, isAdmin)
  const { unread: feedbackUnread, alert: feedbackAlert, dismissAlert } = useFeedbackAlerts(isAdmin)

  // iPhone アプリの本物のタブバー（Issue #202）。使えないとき・止めてあるときは active が false で、Web の帯を出す
  useStatusBarStyle(theme)
  const { active: nativeBarActive } = useNativeTabBar({ tab, timerRunning, isAdmin, feedbackUnread, theme }, setTab)
  useOverlayHidesNativeBar(nativeBarActive)

  const openAdminFeedback = useCallback(() => {
    setAdminView(v => ({ section: 'feedback', key: v.key + 1 }))
    setTab('admin')
  }, [])

  // 管理者の iPhone では、フィードバックのプッシュ通知を受け取れるようにする
  useEffect(() => {
    if (!isAdmin || !user) return
    let cleanup = () => {}
    let cancelled = false
    void registerAdminPush(openAdminFeedback).then(c => { if (cancelled) c(); else cleanup = c })
    return () => { cancelled = true; cleanup() }
  }, [isAdmin, user, openAdminFeedback])

  useEffect(() => {
    const t = setTimeout(() => setSplashDone(true), 2500)
    return () => clearTimeout(t)
  }, [])

  useEffect(() => {
    // フォームは SettingsTab が表示し、変更完了時にモードを解除する
    // パスワード再設定リンク（外部から来るイベント）に合わせてタブを切り替えるため、effect の中で更新する
    // oxlint-disable-next-line react/set-state-in-effect
    if (passwordRecoveryMode) setTab('settings')
  }, [passwordRecoveryMode])

  useEffect(() => {
    if ((window as any).Capacitor?.isNativePlatform?.() !== true) return
    let handle: { remove: () => void } | null = null
    let cleanedUp = false
    import('@capacitor/app').then(({ App: CapApp }) => {
      CapApp.addListener('appUrlOpen', async ({ url }: { url: string }) => {
        if (!url.startsWith(APP_URL_SCHEME)) return
        // ウィジェットから開いたとき。アプリが閉じていたときは、ログインの確認より先に届くので、ここでは捨てずに覚えておく。
        // 集中を始めるのは、ログインして本棚をサーバーから読み終えてから（TimerTab に渡すのは user && serverLoaded のとき）
        const widgetLink = parseWidgetLink(url)
        if (widgetLink) {
          setTab('timer')
          if (widgetLink.kind === 'start') setWidgetStart({ bookId: widgetLink.bookId, nonce: Date.now() })
          return
        }
        const urlObj = new URL(url)
        const code = urlObj.searchParams.get('code')
        if (code) {
          await supabase.auth.exchangeCodeForSession(code)
        } else {
          const hash = new URLSearchParams(urlObj.hash.replace('#', ''))
          const access_token = hash.get('access_token')
          const refresh_token = hash.get('refresh_token')
          if (access_token && refresh_token) {
            await supabase.auth.setSession({ access_token, refresh_token })
            // setSession は PASSWORD_RECOVERY を発火しないため、リンクの種類から判定する
            if (hash.get('type') === 'recovery') startPasswordRecovery()
          }
        }
      }).then(h => {
        handle = h
        if (cleanedUp) h.remove()
      }).catch(() => {})
    })
    return () => {
      cleanedUp = true
      handle?.remove()
    }
  }, [startPasswordRecovery])

  // ローディング完了 & 5秒経過したらフェードアウト開始 → 600ms後に非表示
  useEffect(() => {
    if (!authLoading && dataLoaded && splashDone) {
      const t = setTimeout(() => setSplashVisible(false), 600)
      return () => clearTimeout(t)
    }
  }, [authLoading, dataLoaded, splashDone])

  // Load data whenever auth state settles or user changes
  useEffect(() => {
    if (authLoading) return
    // サーバーからの読み込みの開始を表示する（読み込み自体が外部とのやり取りなので effect の中で行う）
    // oxlint-disable-next-line react/set-state-in-effect
    setSyncState('syncing')
    // oxlint-disable-next-line react/set-state-in-effect
    setServerLoaded(false)
    let cancelled = false
    const timeout = setTimeout(() => {
      setSyncState('offline')
      setDataLoaded(true)
    }, 8000)
    resetLocalFallback()
    // 本の候補の表は全部を読み込まず、打った文字でサーバーに探す（Issue #253。管理の画面だけは全部を読む）
    Promise.all([getBooks(), getSessions(), getReadingNotes()])
      .then(([b, s, n]) => {
        clearTimeout(timeout)
        setBooks(b)
        setSessions(s)
        setNotes(n)
        // サーバーに届かず端末の記録を出したときは「オフライン」にして、押すと読み込み直せるようにする
        setSyncState(usedLocalFallback() ? 'offline' : 'synced')
        // 前の利用者の読み込みが遅れて届いたときは、読めた印を付けない
        if (!cancelled) setServerLoaded(!usedLocalFallback())
        setDataLoaded(true)
        if (shouldShowTutorial()) setShowTutorial(true)
        const allTexts = [
          ...[...getRecentPicks(), ...SUGGEST_BOOKS, ...getUserSuggestions()].flatMap(x => [x.title, x.author]),
          ...b.flatMap(x => [x.title, x.author]),
        ]
        buildReadingIndex(allTexts)
      })
      .catch(() => { clearTimeout(timeout); setSyncState('offline'); setDataLoaded(true) })
    return () => { cancelled = true }
  }, [authLoading, user, reloadKey])

  useEffect(() => {
    const root = document.documentElement
    if (theme === 'system') {
      root.removeAttribute('data-theme')
    } else {
      root.setAttribute('data-theme', theme)
    }
    localStorage.setItem('pr_theme', theme)
  }, [theme])

  // 保存は 1 つずつ順に送る（同じ本や記録への保存が前後して、古い値で上書きされないように）
  const [saveQueue] = useState(createSerialQueue)
  // 保存できたか（サーバーで断られて投げたら false。届かず端末に保存したときは true で、あとで送り直す）
  const withSync = useCallback(async (fn: () => Promise<void>): Promise<boolean> => {
    setSyncState('syncing')
    try {
      // 「端末に保存した」の印は、順番が来た保存ごとに数え直す
      const fellBack = await saveQueue(async () => {
        resetLocalFallback()
        await fn()
        return usedLocalFallback()
      })
      // サーバーに届かず端末に保存したときは「オフライン」にする（次の起動・ログインで送り直す）
      setSyncState(fellBack ? 'offline' : 'synced')
      return true
    } catch {
      setSyncState('offline')
      return false
    }
  }, [saveQueue])

  const handleAddBook = useCallback((book: Book) => {
    setBooks(prev => [...prev, book])
    withSync(() => saveBook(book))
  }, [withSync])

  const handleUpdateBook = useCallback((updated: Book) => {
    bookChanged(books.find(b => b.id === updated.id), updated, sessions)
    setBooks(prev => prev.map(b => b.id === updated.id ? updated : b))
    withSync(() => saveBook(updated))
  }, [withSync, books, sessions, bookChanged])

  const handleDeleteBook = useCallback((id: string) => {
    setBooks(prev => prev.filter(b => b.id !== id))
    // その本のメモも消える（サーバーと端末からは deleteBook が消す）
    setNotes(prev => prev.filter(n => n.bookId !== id))
    withSync(() => deleteBook(id))
  }, [withSync])

  const handleSessionComplete = useCallback((bookId: string, session: Session) => {
    sessionAdded(sessions, session)
    setBooks(prev => prev.map(b => b.id === bookId ? { ...b, sessions: b.sessions + 1 } : b))
    setSessions(prev => [...prev, session])
    withSync(async () => {
      await saveSession(session)
      const updatedBook = books.find(b => b.id === bookId)
      if (updatedBook) await saveBook({ ...updatedBook, sessions: updatedBook.sessions + 1 })
    })
  }, [withSync, books, sessions, sessionAdded])

  // 集中のあとのカードで「記録」したとき（Issue #223）。その回のページ、本のいまのページ・状態、メモを保存する
  const handleRecordProgress = useCallback((sessionId: string, endPage: number, body: string): boolean => {
    const result = recordProgress({ sessions, books, notes }, sessionId, endPage, body, new Date().toISOString())
    if (!result) return false
    const before = books.find(b => b.id === result.book.id)
    // 総ページ数に届いて読了になったら、お祝いを出す（設定でオンのとき）
    bookChanged(before, result.book, sessions)
    setSessions(prev => prev.map(s => s.id === result.session.id ? result.session : s))
    setBooks(prev => prev.map(b => b.id === result.book.id ? result.book : b))
    if (result.note) {
      const note = result.note
      setNotes(prev => [...prev.filter(n => n.id !== note.id), note])
    }
    // 本の保存が失敗しても、記録とメモは送る（メモだけ消えないように）
    const note = result.note
    withSync(() => settleAll([
      () => saveSession(result.session),
      () => saveBook(result.book),
      ...(note ? [() => saveReadingNote(note)] : []),
    ]))
    return true
  }, [withSync, books, sessions, notes, bookChanged])

  // 本の画面で、回の「何ページまで」を入れた・直したとき（Issue #235）
  const handleSetPage = useCallback((sessionId: string, endPage: number) => {
    const result = setSessionPage({ sessions, books, notes }, sessionId, endPage)
    if (!result) return
    const before = books.find(b => b.id === result.book.id)
    bookChanged(before, result.book, sessions)
    setSessions(prev => prev.map(s => s.id === result.session.id ? result.session : s))
    setBooks(prev => prev.map(b => b.id === result.book.id ? result.book : b))
    const note = result.note
    if (note) setNotes(prev => prev.map(n => n.id === note.id ? note : n))
    const bookMoved = before !== result.book
    withSync(() => settleAll([
      () => saveSession(result.session),
      ...(bookMoved ? [() => saveBook(result.book)] : []),
      ...(note ? [() => saveReadingNote(note)] : []),
    ]))
  }, [withSync, books, sessions, notes, bookChanged])

  const handleSaveNote = useCallback((note: ReadingNote) => {
    setNotes(prev => [...prev.filter(n => n.id !== note.id), note])
    withSync(() => saveReadingNote(note))
  }, [withSync])

  // iPhone の共有から送られたメモを取り込む（Issue #319）。新しい本は保存が終わるのを待ち、
  // 失敗したら本棚から外す（メモは置き場所に残り、次に開いたときにやり直す。Issue #321）
  const handleImportBook = useCallback(async (book: Book): Promise<boolean> => {
    setBooks(prev => [...prev, book])
    const ok = await withSync(() => saveBook(book))
    if (!ok) setBooks(prev => prev.filter(b => b.id !== book.id))
    return ok
  }, [withSync])
  // ログアウトしたら、まだ扱っていないウィジェットの頼みを捨てる（次にログインした人の画面で始まらないように）
  // oxlint-disable-next-line react/set-state-in-effect
  useEffect(() => { if (!user) setWidgetStart(null) }, [user])
  useWidgetSync({ loggedIn: !!user, ready: serverLoaded, books, sessions, snapshot: timerSnapshot })
  const shareInbox = useShareInbox({ loggedIn: !!user, ready: serverLoaded, books, onAddBook: handleImportBook, onSaveNote: handleSaveNote })

  const handleDeleteNote = useCallback((id: string) => {
    setNotes(prev => prev.filter(n => n.id !== id))
    withSync(() => deleteReadingNote(id))
  }, [withSync])

  const handleStatusChange = useCallback((bookId: string, status: Book['status']) => {
    const before = books.find(b => b.id === bookId)
    if (before) bookChanged(before, { ...before, status }, sessions)
    setBooks(prev => {
      const updated = prev.map(b => b.id === bookId ? { ...b, status } : b)
      withSync(() => saveAllBooks(updated))
      return updated
    })
  }, [withSync, books, sessions, bookChanged])

  if (splashVisible) {
    return <SplashScreen exiting={!authLoading && dataLoaded && splashDone} />
  }

  // タブの置き場所: iPhone・iPad のアプリでは画面の下、ブラウザでは画面の上（ヘッダーのすぐ下）
  const native = isNativeApp()
  const barKind = tabBarKind(native, nativeBarActive)
  const tabProps = { tab, onChange: setTab, timerRunning, isAdmin: role === 'admin', feedbackUnread }

  return (
    <div className={`app ${native ? 'app-native' : 'app-web'}`}>
      <div className="app-top">
      <header className="app-header">
        <h1 className="app-title">PomoRead</h1>
        <SyncIndicator state={syncState} isLoggedIn={!!user} onRetry={() => setReloadKey(k => k + 1)} />
      </header>
      {barKind === 'top' && <TopTabNav {...tabProps} />}
      </div>

      <main className="app-main">
        {/* タイマーは他のタブを開いている間も動き続けるよう、消さずに隠すだけにする */}
        <div hidden={tab !== 'timer'}>
          <TimerTab books={books} sessions={sessions} onSessionComplete={handleSessionComplete} onStatusChange={handleStatusChange} onRunningChange={setTimerRunning} onRecordProgress={handleRecordProgress} onSnapshot={setTimerSnapshot} startRequest={user && serverLoaded ? widgetStart : null} />
        </div>
        {tab === 'bookshelf' && (
          <BookshelfTab
            books={books}
            onAdd={handleAddBook}
            onUpdate={handleUpdateBook}
            onDelete={handleDeleteBook}
            sessions={sessions}
            notes={notes}
            onSaveNote={handleSaveNote}
            onDeleteNote={handleDeleteNote}
            onSetPage={handleSetPage}
          />
        )}
        {tab === 'stats' && (
          <StatsTab books={books} sessions={sessions} />
        )}
        {tab === 'settings' && (
          <SettingsTab
            theme={theme}
            onThemeChange={setTheme}
            user={user}
            onOpenAuth={() => setShowAuthModal(true)}
            onSignOut={async () => { /* handled in SettingsTab via useAuth */ }}
            onShowTutorial={() => setShowTutorial(true)}
            timerRunning={timerRunning}
          />
        )}
        {tab === 'admin' && role === 'admin' && <AdminTab key={adminView.key} initialSection={adminView.section} />}
      </main>

      {barKind === 'bottom' && <TabBar {...tabProps} />}

      {showAuthModal && <AuthModal onClose={() => setShowAuthModal(false)} />}
      <CelebrationLayer
        celebration={celebration}
        hidden={showTutorial}
        books={books}
        sessions={sessions}
        notes={notes}
        onDismiss={dismissCelebration}
        onUpdateBook={handleUpdateBook}
      />
      {showTutorial && <TutorialOverlay nativeTabBar={nativeBarActive} onDone={() => setShowTutorial(false)} onTabChange={setTab} />}
      {feedbackAlert && (
        <div className="feedback-toast" role="status">
          <IconMessageCircle size={18} className="feedback-toast-icon" />
          <div className="feedback-toast-text">
            <strong>新しいフィードバック</strong>
            <span>{feedbackAlert.content.trim().split('\n')[0].slice(0, 60)}</span>
          </div>
          <button className="feedback-toast-open" onClick={() => { dismissAlert(); openAdminFeedback() }}>見る</button>
          <button className="feedback-toast-close" onClick={dismissAlert} aria-label="閉じる">×</button>
        </div>
      )}
      {shareInbox.message && (
        <div className="feedback-toast share-toast" role="status">
          <IconMessageCircle size={18} className="feedback-toast-icon" />
          <div className="feedback-toast-text"><span className="share-toast-text">{shareInbox.message}</span></div>
          <button className="feedback-toast-close" onClick={shareInbox.dismiss} aria-label="閉じる">×</button>
        </div>
      )}
      {bannedError && (
        <div className="banned-toast">
          <span>{bannedError}</span>
          <button onClick={clearBannedError}>×</button>
        </div>
      )}
    </div>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <AppInner />
      <SpeedInsights />
    </AuthProvider>
  )
}
