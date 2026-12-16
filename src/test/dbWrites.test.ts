import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// 本物の supabase と同じく、await（then）されたときに初めて結果を返す偽物。
// 呼ばれた順に [テーブル, 操作, 引数] を calls に残す
type Result = { data?: unknown; error: { message: string; code?: string } | null }
const calls: [string, string, unknown[]][] = []
let failOn: string | null = null // 'books.delete' のように、失敗させる操作
let failCode: string | undefined // 失敗させるときのエラーの番号（'23505' など）
let user: { id: string } | null = { id: 'u1' }
let rows: Record<string, unknown[]> = {} // 読み込み（select）で返す行
const invokeMock = vi.fn()

function builder(table: string) {
  let op = 'select'
  let single = false
  const b: Record<string, unknown> = {}
  for (const name of ['select', 'insert', 'upsert', 'update', 'delete', 'eq', 'is', 'order', 'range', 'limit', 'maybeSingle']) {
    b[name] = (...args: unknown[]) => {
      if (['select', 'insert', 'upsert', 'update', 'delete'].includes(name)) op = name
      if (name === 'maybeSingle') single = true
      calls.push([table, name, args])
      return b
    }
  }
  // 本物と同じく await されたときに結果を返すため、わざと then を持たせる
  // oxlint-disable-next-line unicorn/no-thenable
  b.then = (resolve: (r: Result) => unknown) =>
    resolve(failOn === `${table}.${op}` ? { data: null, error: { message: failCode === '23505' ? 'duplicate key value violates unique constraint "suggest_books_isbn_key_unique"' : 'Failed to fetch', code: failCode } } : { data: single ? ((rows[table] ?? [])[0] ?? null) : (rows[table] ?? []), error: null })
  return b
}

vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: {
      getUser: () => Promise.resolve({ data: { user }, error: user ? null : { name: 'AuthSessionMissingError' } }),
    },
    from: (t: string) => builder(t),
    functions: { invoke: (...args: unknown[]) => invokeMock(...args) },
  },
}))
const readingForMock = vi.hoisted(() => vi.fn((_s: string): Promise<string | undefined> => Promise.resolve(undefined)))
vi.mock('../lib/japanese', () => ({ readingFor: (s: string) => readingForMock(s) }))

import { saveSession, getSessions, usedLocalFallback, resetLocalFallback, deleteBook, updateUserRole, updateUserBanned, revertAdminAction, deleteSuggestBook, logAdminAction, getUserSettings, saveUserSettings, getReadingNotes, saveReadingNote, deleteReadingNote, registerSuggestBook, searchNdlViaServer, addSuggestBook, updateSuggestBook } from '../lib/db'
import type { AdminAction, ReadingNote, Session } from '../types'

const session: Session = { id: 's1', bookId: 'b1', bookTitle: '本', date: '2026-12-09', duration: 1500 }
const action: AdminAction = {
  id: 'a1', adminId: 'u1', targetUserId: 'u2', actionType: 'role_change',
  previousValue: 'user', newValue: 'admin', reason: '確認', createdAt: '2026-12-09T00:00:00Z',
}

beforeEach(() => { calls.length = 0; failOn = null; user = { id: 'u1' }; rows = {}; localStorage.clear(); resetLocalFallback() })

// 通信に失敗したのに何も起きなかったことにすると、画面は「同期済み」「変更した」と出たまま、
// 実際には保存されていない。失敗は呼び出し元に伝え、画面で「オフライン」やエラーを出せるようにする
describe('サーバーへの書き込みに失敗したら、失敗を伝える', () => {
  it('本の削除', async () => {
    failOn = 'books.delete'
    await expect(deleteBook('b1')).rejects.toThrow('Failed to fetch')
  })

  it('ロールの変更', async () => {
    failOn = 'profiles.update'
    await expect(updateUserRole('u2', 'admin')).rejects.toThrow('Failed to fetch')
  })

  it('BAN の切り替え', async () => {
    failOn = 'profiles.update'
    await expect(updateUserBanned('u2', true)).rejects.toThrow('Failed to fetch')
  })

  it('操作履歴の記録', async () => {
    failOn = 'admin_actions.insert'
    await expect(logAdminAction('u2', 'ban', 'false', 'true', '確認')).rejects.toThrow('Failed to fetch')
  })

  it('サジェストの削除', async () => {
    failOn = 'suggest_books.delete'
    await expect(deleteSuggestBook('sb1')).rejects.toThrow('Failed to fetch')
  })

  it('巻き戻しに失敗したら、「巻き戻した」という履歴を残さない', async () => {
    failOn = 'profiles.update'
    await expect(revertAdminAction(action)).rejects.toThrow('Failed to fetch')
    expect(calls.some(([t]) => t === 'admin_actions')).toBe(false)
  })
})

// 集中の記録は、送れなかったら消えてしまうので、端末に残して次の起動・ログインで送り直す
describe('集中の記録を送れなかったとき', () => {
  it('端末に残し、送れなかったことを覚えておく（画面は「オフライン」になる）', async () => {
    failOn = 'sessions.upsert'
    await saveSession(session)
    expect(JSON.parse(localStorage.getItem('pr_sessions') ?? '[]')).toEqual([session])
    expect(usedLocalFallback()).toBe(true)
  })

  it('端末に残った記録も、送り直すまでの間、一覧に出す', async () => {
    rows = { sessions: [{ id: 's0', user_id: 'u1', book_id: 'b1', book_title: '本', date: '2026-12-08', duration: 1500 }] }
    localStorage.setItem('pr_sessions', JSON.stringify([session]))
    expect((await getSessions()).map(s => s.id)).toEqual(['s0', 's1'])
  })

  it('もう送れた記録が端末に残っていても、二重には出さない', async () => {
    rows = { sessions: [{ id: 's1', user_id: 'u1', book_id: 'b1', book_title: '本', date: '2026-12-09', duration: 1500 }] }
    localStorage.setItem('pr_sessions', JSON.stringify([session]))
    expect((await getSessions()).map(s => s.id)).toEqual(['s1'])
  })
})

describe('書き込みが成功したとき', () => {
  it('集中の記録は、ログインしている人の記録として送る', async () => {
    await saveSession(session)
    const up = calls.find(([t, op]) => t === 'sessions' && op === 'upsert')
    expect(up?.[2][0]).toEqual({ id: 's1', user_id: 'u1', book_id: 'b1', book_title: '本', date: '2026-12-09', duration: 1500, end_page: null, ended_at: null })
  })

  it('本の削除は、自分の本だけに絞る', async () => {
    await deleteBook('b1')
    const eqs = calls.filter(([t, op]) => t === 'books' && op === 'eq').map(c => c[2])
    expect(eqs).toEqual([['id', 'b1'], ['user_id', 'u1']])
  })

  it('巻き戻すと、前の値に戻し、新旧を入れかえた履歴を残す', async () => {
    await revertAdminAction(action)
    expect(calls.find(([t, op]) => t === 'profiles' && op === 'update')?.[2][0]).toEqual({ role: 'user' })
    expect(calls.find(([t, op]) => t === 'admin_actions' && op === 'insert')?.[2][0]).toEqual({
      admin_id: 'u1', target_user_id: 'u2', action_type: 'role_change',
      previous_value: 'admin', new_value: 'user', reason: '[巻き戻し] 確認',
    })
  })

  it('BAN の巻き戻しは、前の値（文字の true/false）を真偽値に直して戻す', async () => {
    await revertAdminAction({ ...action, actionType: 'ban', previousValue: 'false', newValue: 'true' })
    expect(calls.find(([t, op]) => t === 'profiles' && op === 'update')?.[2][0]).toEqual({ banned: false })
  })
})

describe('ログインしていないとき', () => {
  it('集中の記録と本の削除は、端末に保存する', async () => {
    user = null
    localStorage.setItem('pr_books', JSON.stringify([{ id: 'b1' }, { id: 'b2' }]))
    localStorage.removeItem('pr_sessions')
    await saveSession(session)
    await deleteBook('b1')
    expect(JSON.parse(localStorage.getItem('pr_sessions') ?? '[]')).toEqual([session])
    expect(JSON.parse(localStorage.getItem('pr_books') ?? '[]').map((b: { id: string }) => b.id)).toEqual(['b2'])
    expect(calls.some(([t]) => t === 'books' || t === 'sessions')).toBe(false)
  })
})

describe('端末をまたいでそろえる設定（user_settings）', () => {
  it('行がなければ null を返す', async () => {
    rows = { user_settings: [] }
    await expect(getUserSettings('u1')).resolves.toBeNull()
  })

  it('行があれば、お祝いと長さを返す（長さが空なら null）', async () => {
    rows = { user_settings: [{ celebrate: false, focus_min: 40, break_min: null }] }
    await expect(getUserSettings('u1')).resolves.toEqual({
      celebrate: false, focusMin: 40, breakMin: null, longBreakEvery: null, longBreakMin: null, dailyGoal: null,
    })
  })

  it('長い休憩まで・長い休憩の分・今日の目標の列も読む（#224）', async () => {
    rows = { user_settings: [{ celebrate: true, focus_min: 25, break_min: 5, long_break_every: 0, long_break_min: 20, daily_goal: 6 }] }
    await expect(getUserSettings('u1')).resolves.toEqual({
      celebrate: true, focusMin: 25, breakMin: 5, longBreakEvery: 0, longBreakMin: 20, dailyGoal: 6,
    })
    const sel = calls.find(([t, op]) => t === 'user_settings' && op === 'select')
    expect(String(sel?.[2][0])).toContain('long_break_every')
    expect(String(sel?.[2][0])).toContain('long_break_min')
    expect(String(sel?.[2][0])).toContain('daily_goal')
  })

  it('古い行（新しい列が null）は null のまま返す（#224）', async () => {
    rows = { user_settings: [{ celebrate: true, focus_min: 25, break_min: 5, long_break_every: null, long_break_min: null, daily_goal: null }] }
    const r = await getUserSettings('u1')
    expect(r).toMatchObject({ longBreakEvery: null, longBreakMin: null, dailyGoal: null })
  })

  it('渡した新しい項目だけを送る（#224）', async () => {
    await saveUserSettings('u1', { dailyGoal: 3 })
    const up = calls.find(([t, op]) => t === 'user_settings' && op === 'upsert')
    expect(up?.[2][0]).toMatchObject({ user_id: 'u1', daily_goal: 3 })
    expect(up?.[2][0]).not.toHaveProperty('long_break_every')
    expect(up?.[2][0]).not.toHaveProperty('long_break_min')
  })

  it('長い休憩の 2 つも、渡せば送る（#224）', async () => {
    await saveUserSettings('u1', { longBreakEvery: 0, longBreakMin: 20 })
    const up = calls.find(([t, op]) => t === 'user_settings' && op === 'upsert')
    expect(up?.[2][0]).toMatchObject({ long_break_every: 0, long_break_min: 20 })
  })

  it('読み込みに失敗したら、失敗を伝える', async () => {
    failOn = 'user_settings.select'
    await expect(getUserSettings('u1')).rejects.toThrow('Failed to fetch')
  })

  it('長さだけを保存するときは、お祝いの列を送らない', async () => {
    await saveUserSettings('u1', { focusMin: 30, breakMin: 10 })
    const up = calls.find(([t, op]) => t === 'user_settings' && op === 'upsert')
    expect(up?.[2][0]).toMatchObject({ user_id: 'u1', focus_min: 30, break_min: 10 })
    expect(up?.[2][0]).not.toHaveProperty('celebrate')
    expect(up?.[2][1]).toMatchObject({ onConflict: 'user_id' })
  })

  it('お祝いだけを保存するときは、長さの列を送らない', async () => {
    await saveUserSettings('u1', { celebrate: false })
    const up = calls.find(([t, op]) => t === 'user_settings' && op === 'upsert')
    expect(up?.[2][0]).toMatchObject({ user_id: 'u1', celebrate: false })
    expect(up?.[2][0]).not.toHaveProperty('focus_min')
    expect(up?.[2][0]).not.toHaveProperty('break_min')
  })

  it('保存に失敗したら、失敗を伝える', async () => {
    failOn = 'user_settings.upsert'
    await expect(saveUserSettings('u1', { celebrate: true })).rejects.toThrow('Failed to fetch')
  })
})

const note: ReadingNote = { id: 'n1', bookId: 'b1', sessionId: 's1', page: 120, body: '**大事**', createdAt: '2026-12-10T12:00:00.000Z', updatedAt: '2026-12-10T12:05:00.000Z' }

describe('読書メモと、集中の記録のページ・時刻（#223）', () => {
  it('集中の記録に、何ページまでと終わった時刻も送る', async () => {
    await saveSession({ ...session, endPage: 120, endedAt: '2026-12-10T12:30:00.000Z' })
    const up = calls.find(([t, op]) => t === 'sessions' && op === 'upsert')
    expect(up?.[2][0]).toMatchObject({ end_page: 120, ended_at: '2026-12-10T12:30:00.000Z' })
  })

  it('読み込んだ集中の記録に、何ページまでと時刻が入る（空なら入らない）', async () => {
    rows = { sessions: [
      { id: 's1', book_id: 'b1', book_title: '本', date: '2026-12-10', duration: 25, end_page: 120, ended_at: '2026-12-10T12:30:00+00:00' },
      { id: 's2', book_id: 'b1', book_title: '本', date: '2026-12-09', duration: 25, end_page: null, ended_at: null },
    ] }
    const list = await getSessions()
    expect(list[0]).toMatchObject({ endPage: 120, endedAt: '2026-12-10T12:30:00+00:00' })
    expect(list[1].endPage).toBeUndefined()
    expect(list[1].endedAt).toBeUndefined()
  })

  // つながっているときの保存は、ほかの端末で消したメモでも書き込む（書いた時刻を空で送ると、サーバーが今の時刻で埋めて消した印を外す。Issue #242）
  it('メモを保存すると、本人の行として upsert する（書いた時刻は空、消した印は外す）', async () => {
    await saveReadingNote(note)
    const up = calls.find(([t, op]) => t === 'reading_notes' && op === 'upsert')
    expect(up?.[2][0]).toEqual({ id: 'n1', user_id: 'u1', book_id: 'b1', session_id: 's1', page: 120, body: '**大事**', created_at: '2026-12-10T12:00:00.000Z', updated_at: null, deleted_at: null, starred: false, chapter: null })
  })

  it('メモの星と章を送る（章は前後の空白を除いて 50 文字まで・空なら null。Issue #229）', async () => {
    await saveReadingNote({ ...note, starred: true, chapter: ' ' + 'あ'.repeat(60) })
    let up = calls.filter(([t, op]) => t === 'reading_notes' && op === 'upsert').slice(-1)[0]
    expect(up?.[2][0]).toMatchObject({ starred: true, chapter: 'あ'.repeat(50) })
    await saveReadingNote({ ...note, chapter: '  ' })
    up = calls.filter(([t, op]) => t === 'reading_notes' && op === 'upsert').slice(-1)[0]
    expect(up?.[2][0]).toMatchObject({ starred: false, chapter: null })
  })

  it('読み込んだ行の星と章をメモにする（星がないときと章が空のときは項目を付けない）', async () => {
    rows = { reading_notes: [
      { id: 'n1', book_id: 'b1', session_id: null, page: null, body: 'a', created_at: 'c', updated_at: 'u', starred: true, chapter: '第3章' },
      { id: 'n2', book_id: 'b1', session_id: null, page: null, body: 'b', created_at: 'c', updated_at: 'u', starred: false, chapter: null },
    ] }
    expect(await getReadingNotes()).toEqual([
      { id: 'n1', bookId: 'b1', body: 'a', createdAt: 'c', updatedAt: 'u', starred: true, chapter: '第3章' },
      { id: 'n2', bookId: 'b1', body: 'b', createdAt: 'c', updatedAt: 'u' },
    ])
  })

  it('集中と関係のないメモは、session_id と page を空で送る', async () => {
    await saveReadingNote({ ...note, sessionId: undefined, page: undefined })
    const up = calls.find(([t, op]) => t === 'reading_notes' && op === 'upsert')
    expect(up?.[2][0]).toMatchObject({ session_id: null, page: null })
  })

  it('メモを読み込む（自分の分だけ）', async () => {
    rows = { reading_notes: [{ id: 'n1', book_id: 'b1', session_id: null, page: null, body: 'a', created_at: 'c', updated_at: 'u' }] }
    expect(await getReadingNotes()).toEqual([{ id: 'n1', bookId: 'b1', body: 'a', createdAt: 'c', updatedAt: 'u' }])
    expect(calls.some(([t, op, a]) => t === 'reading_notes' && op === 'eq' && a[0] === 'user_id' && a[1] === 'u1')).toBe(true)
  })

  it('消した印のあるメモは読み込まない', async () => {
    await getReadingNotes()
    expect(calls.some(([t, op, a]) => t === 'reading_notes' && op === 'is' && a[0] === 'deleted_at' && a[1] === null)).toBe(true)
  })

  // 行を消すと、ほかの端末に残っていたメモの送り直しで戻ってくる。行は残して消した印を入れる（Issue #242）
  it('メモを消すときは、行を消さずに消した印を入れる（自分のメモだけ）', async () => {
    await deleteReadingNote('n1')
    expect(calls.some(([t, op]) => t === 'reading_notes' && op === 'delete')).toBe(false)
    const up = calls.find(([t, op]) => t === 'reading_notes' && op === 'update')
    expect(up?.[2][0]).toEqual({ deleted_at: expect.any(String), body: '' })
    const eqs = calls.filter(([t, op]) => t === 'reading_notes' && op === 'eq').map(c => c[2])
    expect(eqs).toEqual([['id', 'n1'], ['user_id', 'u1']])
  })

  it('本を消すと、その本のメモに消した印を入れる', async () => {
    await deleteBook('b1')
    expect(calls.some(([t, op]) => t === 'reading_notes' && op === 'delete')).toBe(false)
    const up = calls.find(([t, op]) => t === 'reading_notes' && op === 'update')
    expect(up?.[2][0]).toEqual({ deleted_at: expect.any(String), body: '' })
    const eqs = calls.filter(([t, op]) => t === 'reading_notes' && op === 'eq').map(c => c[2])
    expect(eqs).toEqual([['book_id', 'b1'], ['user_id', 'u1']])
  })

  it('メモの保存に失敗したら、端末に残して、送れなかったことを覚えておく', async () => {
    failOn = 'reading_notes.upsert'
    await saveReadingNote(note)
    expect(usedLocalFallback()).toBe(true)
    expect(JSON.parse(localStorage.getItem('pr_reading_notes') ?? '[]')).toEqual([note])
  })

  it('ログインしていないときは、メモを端末に保存する（同じ id は置きかえる）', async () => {
    user = null
    await saveReadingNote(note)
    await saveReadingNote({ ...note, body: '直した' })
    expect(JSON.parse(localStorage.getItem('pr_reading_notes') ?? '[]')).toEqual([{ ...note, body: '直した' }])
    expect(await getReadingNotes()).toEqual([{ ...note, body: '直した' }])
    await deleteReadingNote('n1')
    expect(JSON.parse(localStorage.getItem('pr_reading_notes') ?? '[]')).toEqual([])
  })

  it('本を消すときは、先にメモを消す（メモが消せなければ本も消さず、あとでやり直せるようにする）', async () => {
    failOn = 'reading_notes.update'
    await expect(deleteBook('b1')).rejects.toThrow('Failed to fetch')
    expect(calls.some(([t, op]) => t === 'books' && op === 'delete')).toBe(false)
  })

  it('ログインしていないときに本を消すと、その本のメモも端末から消す', async () => {
    user = null
    await saveReadingNote(note)
    await saveReadingNote({ ...note, id: 'n2', bookId: 'b2', sessionId: undefined })
    await deleteBook('b1')
    expect(JSON.parse(localStorage.getItem('pr_reading_notes') ?? '[]').map((n: ReadingNote) => n.id)).toEqual(['n2'])
  })
})

describe('registerSuggestBook（Issue #234）', () => {
  const book = { title: '博士の本棚', author: '小川洋子', publisher: '新潮社', totalPages: 253, genre: 'その他', isbn: '978-4-10-401305-0' }
  beforeEach(() => {
    calls.length = 0
    failOn = null
    rows = {}
    invokeMock.mockReset()
  })

  it('照らし合わせる関数を呼ぶ', async () => {
    invokeMock.mockResolvedValue({ data: { result: 'approved' }, error: null })
    await registerSuggestBook(book)
    expect(invokeMock).toHaveBeenCalledWith('register-suggest-book', { body: expect.objectContaining(book) })
    expect(calls.some(([t, op]) => t === 'suggest_books' && op === 'insert')).toBe(false)
  })

  it('タイトルと著者のひらがなの読みも送る', async () => {
    invokeMock.mockResolvedValue({ data: { result: 'pending' }, error: null })
    readingForMock.mockImplementation((s: string) => Promise.resolve(s === '小川洋子' ? 'おがわようこ' : 'はかせのほんだな'))
    await registerSuggestBook(book)
    readingForMock.mockImplementation(() => Promise.resolve(undefined))
    expect(invokeMock).toHaveBeenCalledWith('register-suggest-book', { body: expect.objectContaining({ titleReading: 'はかせのほんだな', authorReading: 'おがわようこ' }) })
  })

  it('関数を呼べないときは、これまでどおり候補の表に入れる', async () => {
    invokeMock.mockResolvedValue({ data: null, error: { name: 'FunctionsFetchError', message: 'Failed to send a request', context: undefined } })
    await registerSuggestBook(book)
    expect(calls.some(([t, op]) => t === 'suggest_books' && op === 'insert')).toBe(true)
  })

  it('中身がだめ（400）と言われたら、何もしない', async () => {
    invokeMock.mockResolvedValue({ data: null, error: { name: 'FunctionsHttpError', message: 'Edge Function returned a non-2xx status code', context: new Response('{}', { status: 400 }) } })
    await registerSuggestBook(book)
    expect(calls.some(([t, op]) => t === 'suggest_books' && op === 'insert')).toBe(false)
  })
})

describe('addSuggestBook — 重ならないように入れる（Issue #250）', () => {
  const book = { title: '博士の本棚', author: '小川洋子', publisher: '新潮社', totalPages: 253, genre: 'その他', isbn: '4-10-101305-0' }
  beforeEach(() => { calls.length = 0; failOn = null; failCode = undefined; rows = {} })
  afterEach(() => { failOn = null; failCode = undefined })

  it('13 桁にそろえた ISBN が同じ本がもうあれば、入れない', async () => {
    rows = { suggest_books: [{ id: 'x' }] }
    await addSuggestBook(book)
    expect(calls).toContainEqual(['suggest_books', 'eq', ['isbn_key', '9784101013053']])
    expect(calls.some(([t, op]) => t === 'suggest_books' && op === 'insert')).toBe(false)
  })

  it('同じ本が 2 行あっても、入れ直さない', async () => {
    rows = { suggest_books: [{ id: 'x' }, { id: 'y' }] }
    await addSuggestBook({ ...book, isbn: undefined })
    expect(calls.some(([t, op]) => t === 'suggest_books' && op === 'insert')).toBe(false)
  })

  it('入れるときに同じ ISBN の決まりに当たっても、失敗にしない', async () => {
    failOn = 'suggest_books.insert'
    failCode = '23505'
    await expect(addSuggestBook(book)).resolves.toBeUndefined()
  })

  it('管理の画面で直した ISBN が、ほかの本と同じなら分かる言葉で知らせる', async () => {
    failOn = 'suggest_books.update'
    failCode = '23505'
    await expect(updateSuggestBook({ ...book, id: 's1' })).rejects.toThrow('同じ ISBN の本がもうあります')
  })

  it('ほかの失敗は、これまでどおり知らせる', async () => {
    failOn = 'suggest_books.insert'
    await expect(addSuggestBook(book)).rejects.toThrow('Failed to fetch')
  })
})

describe('registerSuggestBook — アプリに入っている本（Issue #253）', () => {
  const book = { title: 'こころ', author: '夏目漱石', publisher: '岩波書店', totalPages: 256, genre: '小説' }
  beforeEach(() => { calls.length = 0; failOn = null; rows = {}; invokeMock.mockReset() })

  it('関数を呼べないとき、アプリに入っている本は候補の表に入れない', async () => {
    invokeMock.mockResolvedValue({ data: null, error: { name: 'FunctionsFetchError', message: 'Failed to send a request', context: undefined } })
    await registerSuggestBook(book, { builtin: true })
    expect(calls.some(([t, op]) => t === 'suggest_books' && op === 'insert')).toBe(false)
  })
})

describe('searchNdlViaServer（Issue #256）', () => {
  beforeEach(() => invokeMock.mockReset())
  const q = { title: '三四郎', author: '夏目' }
  const books = [{ title: '三四郎', author: '夏目漱石', publisher: '新潮社' }]

  it('関数 ndl-search を呼び、答えを返す', async () => {
    invokeMock.mockResolvedValue({ data: { status: 'ok', books, cached: true }, error: null })
    const ac = new AbortController()
    expect(await searchNdlViaServer(q, ac.signal)).toEqual({ status: 'ok', books })
    expect(invokeMock).toHaveBeenCalledWith('ndl-search', { body: { ...q, cacheOnly: false }, signal: ac.signal, timeout: 18000 })
    await searchNdlViaServer(q, undefined, { cacheOnly: true })
    expect(invokeMock).toHaveBeenLastCalledWith('ndl-search', expect.objectContaining({ body: { ...q, cacheOnly: true } }))
  })

  it('「混んでいる」「つながらない」はそのまま返す', async () => {
    invokeMock.mockResolvedValue({ data: { status: 'busy' }, error: null })
    expect(await searchNdlViaServer(q)).toEqual({ status: 'busy' })
    invokeMock.mockResolvedValue({ data: { status: 'failed' }, error: null })
    expect(await searchNdlViaServer(q)).toEqual({ status: 'failed' })
  })

  it('関数のエラー・例外・形の違う返事は null', async () => {
    invokeMock.mockResolvedValue({ data: null, error: new Error('401') })
    expect(await searchNdlViaServer(q)).toBeNull()
    invokeMock.mockRejectedValue(new Error('network'))
    expect(await searchNdlViaServer(q)).toBeNull()
    invokeMock.mockResolvedValue({ data: { status: 'ok', books: 'x' }, error: null })
    expect(await searchNdlViaServer(q)).toBeNull()
    invokeMock.mockResolvedValue({ data: { status: 'ok', books: [{ title: 3 }] }, error: null })
    expect(await searchNdlViaServer(q)).toBeNull()
  })
})
