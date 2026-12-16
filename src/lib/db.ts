import type { Book, Session, ReadingNote, Profile, UserRole, AdminAction, AdminActionType, SuggestBookDB, SuggestStatus, Feedback, FeedbackStatus } from '../types'
import { cleanChapter } from './noteChapter'
export { NOTE_CHAPTER_MAX, cleanChapter } from './noteChapter'
import { getBooks as lsGetBooks, saveBooks as lsSaveBooks, getSessions as lsGetSessions, saveSessions as lsSaveSessions, getReadingNotes as lsGetNotes, saveReadingNotes as lsSaveNotes } from '../storage'
import { supabase } from './supabase'
import { readingFor } from './japanese'
import { isbnKey, type NdlBook } from '../../supabase/functions/_shared/ndlBook.ts'
import { isIsbnConflict } from '../../supabase/functions/_shared/suggestRegister.ts'
import type { NdlQuery, NdlResult } from './ndlClient'

// ---- DB row types ----

interface BookRow {
  id: string; user_id: string; title: string; author: string; publisher: string
  genre: string; total_pages: number; current_page: number; sessions: number
  status: string; created_at: string; isbn: string; c_code: string
  catalog_number: string; ndc: string; memo: string
}

interface SessionRow {
  id: string; user_id: string; book_id: string; book_title: string
  date: string; duration: number
  end_page?: number | null; ended_at?: string | null
}

interface ReadingNoteRow {
  id: string; book_id: string; session_id: string | null; page: number | null
  body: string; created_at: string; updated_at: string
  starred?: boolean | null; chapter?: string | null
}

interface ProfileRow {
  id: string; email: string; role: string; banned: boolean; created_at: string
}

interface AdminActionRow {
  id: string; admin_id: string; target_user_id: string; action_type: string
  previous_value: string; new_value: string; reason: string; created_at: string
}

interface SuggestBookRow {
  id: string; title: string; author: string; genre: string; publisher: string
  total_pages: number; isbn?: string; ccode?: string; catalog_number?: string; ndc?: string
  status?: string; created_by?: string | null; created_at?: string
  title_reading?: string | null; author_reading?: string | null
}

interface FeedbackRow {
  id: string; user_id: string | null; content: string; status: string; created_at: string
  issue_url?: string | null
}

// ---- helpers ----

function toRow(book: Book, userId: string) {
  return {
    id: book.id,
    user_id: userId,
    title: book.title,
    author: book.author,
    publisher: book.publisher ?? '',
    genre: book.genre,
    total_pages: book.totalPages,
    current_page: book.currentPage,
    sessions: book.sessions,
    status: book.status,
    created_at: book.createdAt,
    isbn: book.isbn ?? '',
    c_code: book.ccode ?? '',
    catalog_number: book.catalogNumber ?? '',
    ndc: book.ndc ?? '',
    memo: book.memo ?? '',
  }
}

function fromRow(row: BookRow): Book {
  return {
    id: row.id,
    title: row.title,
    author: row.author,
    publisher: row.publisher,
    genre: row.genre as Book['genre'],
    totalPages: row.total_pages,
    currentPage: row.current_page,
    sessions: row.sessions,
    status: row.status as Book['status'],
    createdAt: row.created_at,
    isbn: row.isbn || undefined,
    ccode: row.c_code || undefined,
    catalogNumber: row.catalog_number || undefined,
    ndc: row.ndc || undefined,
    memo: row.memo || undefined,
  }
}

function sessionToRow(s: Session, userId: string) {
  return {
    id: s.id,
    user_id: userId,
    book_id: s.bookId,
    book_title: s.bookTitle,
    date: s.date,
    duration: s.duration,
    end_page: s.endPage ?? null,
    ended_at: s.endedAt ?? null,
  }
}

function sessionFromRow(row: SessionRow): Session {
  const s: Session = {
    id: row.id,
    bookId: row.book_id,
    bookTitle: row.book_title,
    date: row.date,
    duration: row.duration,
  }
  if (row.end_page != null) s.endPage = row.end_page
  if (row.ended_at != null) s.endedAt = row.ended_at
  return s
}

/**
 * メモの行。サーバーのトリガーが、消した印のある行に書き込むかを決める（Issue #242）。
 * - resend: 送り直し。端末で書いた時刻を送り、消した時刻より新しいときだけ書き込ませる
 * - それ以外: つながっているときの保存。書いた時刻を空で送り、いつも書き込ませる（印も外れる）
 */
function noteToRow(n: ReadingNote, userId: string, resend = false) {
  return {
    id: n.id,
    user_id: userId,
    book_id: n.bookId,
    session_id: n.sessionId ?? null,
    page: n.page ?? null,
    body: n.body,
    created_at: n.createdAt,
    updated_at: resend ? n.updatedAt : null,
    deleted_at: null,
    starred: n.starred ?? false,
    chapter: cleanChapter(n.chapter),
  }
}

/** メモを消すときに送る中身。消した時刻はサーバーが入れ直す */
function noteTombstone() {
  return { deleted_at: new Date().toISOString(), body: '' }
}

function noteFromRow(row: ReadingNoteRow): ReadingNote {
  const n: ReadingNote = { id: row.id, bookId: row.book_id, body: row.body, createdAt: row.created_at, updatedAt: row.updated_at }
  if (row.session_id != null) n.sessionId = row.session_id
  if (row.page != null) n.page = row.page
  if (row.starred) n.starred = true
  if (row.chapter) n.chapter = row.chapter
  return n
}

/** 同じ id があれば置きかえ、なければ足す（端末の保存用） */
function upsertById<T extends { id: string }>(list: T[], item: T): T[] {
  return list.some(x => x.id === item.id) ? list.map(x => (x.id === item.id ? item : x)) : [...list, item]
}

// ---- books ----

// 直前の読み書きで、ログインしているのにサーバーに届かず、端末の記録で代わりにしたか（Issue #165）。
// 同期の表示を「同期済み」ではなく「オフライン」にするのに使う
let fellBack = false
export const usedLocalFallback = () => fellBack
export const resetLocalFallback = () => { fellBack = false }

/** ログインの確認が、ログインしていないからではなく、通信の失敗で終わったか */
function isNetworkAuthError(error: { name?: string } | null): boolean {
  return !!error && error.name !== 'AuthSessionMissingError'
}

// Supabase は 1 回の読み込みで返す行の数に上限がある（はじめは 1000 行）。
// 1000 行ずつ分けて、全部読む。途中で失敗したら、半端な一覧は返さずに失敗を返す。
// 分けて読むので、並び順は id まで決めて、行が抜けたり重なったりしないようにする
const PAGE_SIZE = 1000
type Page = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>
async function fetchAll(page: (from: number, to: number) => Page): Promise<{ data: unknown[]; error: { message: string } | null }> {
  const all: unknown[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1)
    if (error) return { data: [], error }
    const rows = data ?? []
    all.push(...rows)
    if (rows.length < PAGE_SIZE) return { data: all, error: null }
  }
}

export async function getBooks(): Promise<Book[]> {
  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (!user) {
    if (isNetworkAuthError(userError)) fellBack = true
    return lsGetBooks()
  }

  const { data, error } = await fetchAll((from, to) => supabase
    .from('books')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to))
  if (error) { fellBack = true; return lsGetBooks() }
  return data.map(r => fromRow(r as unknown as BookRow))
}

export async function saveBook(book: Book): Promise<void> {
  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (!user) {
    if (isNetworkAuthError(userError)) fellBack = true
    const books = lsGetBooks()
    const idx = books.findIndex(b => b.id === book.id)
    if (idx >= 0) books[idx] = book; else books.push(book)
    lsSaveBooks(books)
    return
  }
  const { error } = await supabase.from('books').upsert(toRow(book, user.id))
  if (error) throw new Error(error.message)
}

export async function saveAllBooks(books: Book[]): Promise<void> {
  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (!user) {
    if (isNetworkAuthError(userError)) fellBack = true
    lsSaveBooks(books)
    return
  }
  const { error } = await supabase.from('books').upsert(books.map(b => toRow(b, user.id)))
  if (error) throw new Error(error.message)
}

export async function deleteBook(id: string): Promise<void> {
  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (!user) {
    if (isNetworkAuthError(userError)) fellBack = true
    lsSaveBooks(lsGetBooks().filter(b => b.id !== id))
    lsSaveNotes(lsGetNotes().filter(n => n.bookId !== id))
    return
  }
  // 本を消したら、その本の読書メモも消す（集中の記録は残す）。行は残して消した印を入れる（送り直しで戻らないように。Issue #242）
  // メモを先に消す。メモが消せないときは本も残し、もう一度消せるようにする（本だけ消えると、メモを探せなくなる）
  const { error: noteError } = await supabase.from('reading_notes').update(noteTombstone()).eq('book_id', id).eq('user_id', user.id)
  if (noteError) throw new Error(noteError.message)
  const { error } = await supabase.from('books').delete().eq('id', id).eq('user_id', user.id)
  if (error) throw new Error(error.message)
  lsSaveNotes(lsGetNotes().filter(n => n.bookId !== id))
}

// ---- sessions ----

export async function getSessions(): Promise<Session[]> {
  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (!user) {
    if (isNetworkAuthError(userError)) fellBack = true
    return lsGetSessions()
  }

  const { data, error } = await fetchAll((from, to) => supabase
    .from('sessions')
    .select('*')
    .eq('user_id', user.id)
    .order('date', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to))
  if (error) { fellBack = true; return lsGetSessions() }
  const sessions = data.map(r => sessionFromRow(r as unknown as SessionRow))
  // 送れずに端末に残っている記録も、送り直すまでの間は一覧に出す（送れた分は二重に出さない）
  const ids = new Set(sessions.map(s => s.id))
  return [...sessions, ...lsGetSessions().filter(s => !ids.has(s.id))]
}

export async function saveSession(session: Session): Promise<void> {
  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (!user) {
    if (isNetworkAuthError(userError)) fellBack = true
    lsSaveSessions(upsertById(lsGetSessions(), session))
    return
  }
  const { error } = await supabase.from('sessions').upsert(sessionToRow(session, user.id))
  if (error) {
    // 送れなかった記録は端末に残し、次の起動・ログインのとき（migrateLocalDataToSupabase）に送り直す
    fellBack = true
    lsSaveSessions(upsertById(lsGetSessions(), session))
  }
}

// ---- reading_notes（読書メモ） ----

export async function getReadingNotes(): Promise<ReadingNote[]> {
  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (!user) {
    if (isNetworkAuthError(userError)) fellBack = true
    return lsGetNotes()
  }
  const { data, error } = await fetchAll((from, to) => supabase
    .from('reading_notes')
    .select('*')
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .order('id', { ascending: true })
    .range(from, to))
  if (error) { fellBack = true; return lsGetNotes() }
  const notes = data.map(r => noteFromRow(r as unknown as ReadingNoteRow))
  // 送れずに端末に残っているメモも、送り直すまでの間は出す（端末のほうが新しいので、同じ id は端末の分を使う）
  const local = lsGetNotes()
  const localIds = new Set(local.map(n => n.id))
  return [...notes.filter(n => !localIds.has(n.id)), ...local]
}

export async function saveReadingNote(note: ReadingNote): Promise<void> {
  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (!user) {
    if (isNetworkAuthError(userError)) fellBack = true
    lsSaveNotes(upsertById(lsGetNotes(), note))
    return
  }
  const { error } = await supabase.from('reading_notes').upsert(noteToRow(note, user.id))
  if (error) {
    // 送れなかったメモは端末に残し、次のログインのとき（migrateLocalDataToSupabase）に送り直す
    fellBack = true
    lsSaveNotes(upsertById(lsGetNotes(), note))
    return
  }
  // 前に送れずに残っていた同じメモは、送れたので端末から消す
  if (lsGetNotes().some(n => n.id === note.id)) lsSaveNotes(lsGetNotes().filter(n => n.id !== note.id))
}

export async function deleteReadingNote(id: string): Promise<void> {
  lsSaveNotes(lsGetNotes().filter(n => n.id !== id))
  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (!user) {
    if (isNetworkAuthError(userError)) fellBack = true
    return
  }
  // 行は残して消した印を入れる（ほかの端末に残っていたメモの送り直しで戻らないように。Issue #242）
  const { error } = await supabase.from('reading_notes').update(noteTombstone()).eq('id', id).eq('user_id', user.id)
  if (error) throw new Error(error.message)
}

// ---- user_settings（端末をまたいでそろえる設定） ----

/** お祝いの画面のオン・オフ。まだ行がなければ null */
export interface RemoteSettings {
  celebrate: boolean
  focusMin: number | null
  breakMin: number | null
  /** 長い休憩まで（何回の集中ごと。0 はなし）。null はサーバーにまだ値がない */
  longBreakEvery: number | null
  /** 長い休憩の長さ（分） */
  longBreakMin: number | null
  /** 今日の目標（集中の回数。0 はなし） */
  dailyGoal: number | null
}

export type SettingsPatch = {
  celebrate?: boolean
  focusMin?: number
  breakMin?: number
  longBreakEvery?: number
  longBreakMin?: number
  dailyGoal?: number
}

interface UserSettingsRow {
  celebrate: boolean
  focus_min: number | null
  break_min: number | null
  long_break_every?: number | null
  long_break_min?: number | null
  daily_goal?: number | null
}

/** 端末をまたいでそろえる設定。行がなければ null */
export async function getUserSettings(userId: string): Promise<RemoteSettings | null> {
  const { data, error } = await supabase.from('user_settings').select('celebrate, focus_min, break_min, long_break_every, long_break_min, daily_goal').eq('user_id', userId)
  if (error) throw new Error(error.message)
  const row = (data as UserSettingsRow[] | null)?.[0]
  if (!row) return null
  return {
    celebrate: row.celebrate,
    focusMin: row.focus_min ?? null,
    breakMin: row.break_min ?? null,
    longBreakEvery: row.long_break_every ?? null,
    longBreakMin: row.long_break_min ?? null,
    dailyGoal: row.daily_goal ?? null,
  }
}

/** 渡した項目だけを書き換える（行がなければ作る）。渡していない列は送らない */
export async function saveUserSettings(userId: string, patch: SettingsPatch): Promise<void> {
  const row: Record<string, unknown> = { user_id: userId, updated_at: new Date().toISOString() }
  if (patch.celebrate !== undefined) row.celebrate = patch.celebrate
  if (patch.focusMin !== undefined) row.focus_min = patch.focusMin
  if (patch.breakMin !== undefined) row.break_min = patch.breakMin
  if (patch.longBreakEvery !== undefined) row.long_break_every = patch.longBreakEvery
  if (patch.longBreakMin !== undefined) row.long_break_min = patch.longBreakMin
  if (patch.dailyGoal !== undefined) row.daily_goal = patch.dailyGoal
  const { error } = await supabase.from('user_settings').upsert(row, { onConflict: 'user_id' })
  if (error) throw new Error(error.message)
}

// ---- profiles ----

function profileFromRow(row: ProfileRow): Profile {
  return {
    id: row.id,
    email: row.email ?? '',
    role: (row.role as UserRole) ?? 'user',
    banned: row.banned ?? false,
    createdAt: row.created_at,
  }
}

export async function getMyProfile(userId?: string): Promise<Profile | null> {
  const id = userId ?? (await supabase.auth.getSession()).data.session?.user.id
  if (!id) return null
  const { data, error } = await supabase.from('profiles').select('*').eq('id', id).single()
  if (error) return null
  if (!data) return null
  return profileFromRow(data as unknown as ProfileRow)
}

export async function getAllProfiles(): Promise<Profile[]> {
  const { data, error } = await fetchAll((from, to) => supabase
    .from('profiles').select('*').order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, to))
  if (error) throw new Error(error.message)
  return data.map(r => profileFromRow(r as unknown as ProfileRow))
}

export async function updateUserRole(userId: string, role: UserRole): Promise<void> {
  const { error } = await supabase.from('profiles').update({ role }).eq('id', userId)
  if (error) throw new Error(error.message)
}

export async function updateUserBanned(userId: string, banned: boolean): Promise<void> {
  const { error } = await supabase.from('profiles').update({ banned }).eq('id', userId)
  if (error) throw new Error(error.message)
}

// 管理画面用。ユーザー別に集計するため、だれのデータか（user_id）も残す
export type AdminBook = Book & { userId: string }
export type AdminSession = Session & { userId: string }

export async function getAllBooksAdmin(): Promise<AdminBook[]> {
  const { data, error } = await fetchAll((from, to) => supabase
    .from('books').select('*').order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, to))
  if (error) throw new Error(error.message)
  return data.map(r => {
    const row = r as unknown as BookRow & { user_id: string }
    return { ...fromRow(row), userId: row.user_id }
  })
}

export async function getAllSessionsAdmin(): Promise<AdminSession[]> {
  const { data, error } = await fetchAll((from, to) => supabase
    .from('sessions').select('*').order('date', { ascending: true }).order('id', { ascending: true }).range(from, to))
  if (error) throw new Error(error.message)
  return data.map(r => {
    const row = r as unknown as SessionRow & { user_id: string }
    return { ...sessionFromRow(row), userId: row.user_id }
  })
}

// ---- admin actions ----

function adminActionFromRow(row: AdminActionRow): AdminAction {
  return {
    id: row.id,
    adminId: row.admin_id,
    targetUserId: row.target_user_id,
    actionType: row.action_type as AdminActionType,
    previousValue: row.previous_value,
    newValue: row.new_value,
    reason: row.reason,
    createdAt: row.created_at,
  }
}

export async function logAdminAction(
  targetUserId: string,
  actionType: AdminActionType,
  previousValue: string,
  newValue: string,
  reason: string
): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  const { error } = await supabase.from('admin_actions').insert({
    admin_id: user.id,
    target_user_id: targetUserId,
    action_type: actionType,
    previous_value: previousValue,
    new_value: newValue,
    reason,
  })
  if (error) throw new Error(error.message)
}

export async function getAdminActions(): Promise<AdminAction[]> {
  const { data, error } = await supabase
    .from('admin_actions')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? [])
    .map(r => adminActionFromRow(r as unknown as AdminActionRow))
    // サジェストの変更は操作履歴に残さない（以前に記録された分も表示しない）
    .filter(a => a.actionType === 'role_change' || a.actionType === 'ban' || a.actionType === 'unban')
}

export async function revertAdminAction(action: AdminAction): Promise<void> {
  // 戻せなかったときは、「巻き戻した」という履歴を残さずに失敗を伝える
  if (action.actionType === 'role_change') {
    await updateUserRole(action.targetUserId, action.previousValue as UserRole)
  } else {
    await updateUserBanned(action.targetUserId, action.previousValue === 'true')
  }
  await logAdminAction(
    action.targetUserId,
    action.actionType,
    action.newValue,
    action.previousValue,
    `[巻き戻し] ${action.reason}`
  )
}

// ---- suggest books ----

/** 候補の表の 1 行を、アプリの形に直す */
function rowToSuggestBook(r: unknown): SuggestBookDB {
  const row = r as SuggestBookRow
  return {
    id: row.id,
    title: row.title,
    author: row.author,
    genre: row.genre,
    publisher: row.publisher,
    totalPages: row.total_pages,
    isbn: row.isbn || undefined,
    ccode: row.ccode || undefined,
    catalogNumber: row.catalog_number || undefined,
    ndc: row.ndc || undefined,
    titleReading: row.title_reading || undefined,
    authorReading: row.author_reading || undefined,
    status: (row.status as SuggestStatus | undefined) ?? 'approved',
    createdBy: row.created_by ?? null,
    createdAt: row.created_at,
  }
}

export async function getSuggestBooks(): Promise<SuggestBookDB[]> {
  const { data, error } = await supabase
    .from('suggest_books')
    .select('*')
    .order('created_at', { ascending: true })
  if (error) return []
  return (data ?? []).map(rowToSuggestBook)
}

/** どの欄で探すか */
export type SuggestField = 'title' | 'author' | 'publisher'

/**
 * 本の候補をサーバーで探し、上位 15 件を返す（Issue #253）。
 * 失敗（つながらない・取り消し・ログインしていない）は null。呼ぶ側が失敗を覚えないように、空の結果（[]）と分ける。
 */
export async function searchSuggestBooksServer(
  q: string,
  field: SuggestField,
  filter: { author?: string; publisher?: string },
  signal?: AbortSignal,
): Promise<SuggestBookDB[] | null> {
  let req = supabase.rpc('search_suggest_books', {
    q, field, author_filter: filter.author ?? '', publisher_filter: filter.publisher ?? '', lim: 15,
  })
  if (signal) req = req.abortSignal(signal)
  try {
    const { data, error } = await req
    if (error || signal?.aborted) return null
    return ((data ?? []) as unknown[]).map(rowToSuggestBook)
  } catch {
    return null
  }
}

export async function updateSuggestStatus(id: string, status: SuggestStatus): Promise<void> {
  const { error } = await supabase.from('suggest_books').update({ status }).eq('id', id)
  if (error) throw new Error(error.message)
}

export async function addSuggestBook(book: Omit<SuggestBookDB, 'id'>): Promise<void> {
  // 同じ本がもうあれば入れない。ISBN は 13 桁にそろえて比べる（Issue #250。関数が入れたのに返事が届かなかったときに重ならないように）
  const key = isbnKey(book.isbn)
  if (key) {
    const { data } = await supabase.from('suggest_books').select('id').eq('isbn_key', key).limit(1)
    if (data?.length) return
  }
  const { data: existing } = await supabase
    .from('suggest_books')
    .select('id')
    .eq('title', book.title)
    .eq('author', book.author)
    .eq('publisher', book.publisher)
    .limit(1)
  if (existing?.length) return
  const [titleReading, authorReading] = await Promise.all([readingFor(book.title), readingFor(book.author)])
  const { error } = await supabase.from('suggest_books').insert({
    title_reading: titleReading ?? null,
    author_reading: authorReading ?? null,
    title: book.title,
    author: book.author,
    genre: book.genre,
    publisher: book.publisher,
    total_pages: book.totalPages,
    isbn: book.isbn || null,
    ccode: book.ccode || null,
    catalog_number: book.catalogNumber || null,
    ndc: book.ndc || null,
  })
  // 同じ ISBN の本が、確かめたあとに入っていた（一意の決まりに当たった）: もうあるので失敗にしない
  if (isIsbnConflict(error)) return
  if (error) throw new Error(error.message)
}

/**
 * 本棚に登録した本を、本の候補に残す（Issue #234）。サーバーの関数が国立国会図書館の情報と照らし合わせ、
 * 中身が同じなら承認済み、違えば承認待ちで入れる。関数を呼べないとき（まだ反映されていないプレビューなど）は、
 * これまでどおり承認待ちで直接入れる。中身がだめ（400）と言われたら何もしない
 */
/**
 * 本を登録したとき、候補に残す（照らし合わせる関数 register-suggest-book を呼ぶ）。
 * builtin: アプリに入っている本。選ばれた回数を数えるために関数は呼ぶが、関数を呼べないときに候補の表へ直接入れない（Issue #253）
 */
export async function registerSuggestBook(book: Omit<SuggestBookDB, 'id'>, opts: { builtin?: boolean } = {}): Promise<void> {
  // iPhone のアプリは読み方の辞書を使わず、保存した読みで探すので、読みも一緒に送る（Issue #164）
  const [titleReading, authorReading] = await Promise.all([readingFor(book.title), readingFor(book.author)])
  const body = {
    titleReading,
    authorReading,
    title: book.title,
    author: book.author,
    publisher: book.publisher,
    totalPages: book.totalPages,
    genre: book.genre,
    isbn: book.isbn || undefined,
    ccode: book.ccode || undefined,
    catalogNumber: book.catalogNumber || undefined,
    ndc: book.ndc || undefined,
  }
  const { error } = await supabase.functions.invoke('register-suggest-book', { body })
  if (!error) return
  const status = (error as { context?: unknown }).context instanceof Response ? ((error as { context: Response }).context.status) : undefined
  if (status === 400 || opts.builtin) return
  await addSuggestBook(book)
}

export async function updateSuggestBook(book: SuggestBookDB): Promise<void> {
  const [titleReading, authorReading] = await Promise.all([readingFor(book.title), readingFor(book.author)])
  const { error } = await supabase.from('suggest_books').update({
    title_reading: titleReading ?? null,
    author_reading: authorReading ?? null,
    title: book.title,
    author: book.author,
    genre: book.genre,
    publisher: book.publisher,
    total_pages: book.totalPages,
    isbn: book.isbn || null,
    ccode: book.ccode || null,
    catalog_number: book.catalogNumber || null,
    ndc: book.ndc || null,
  }).eq('id', book.id)
  if (isIsbnConflict(error)) throw new Error('同じ ISBN の本がもうあります')
  if (error) throw new Error(error.message)
}

export async function deleteSuggestBook(id: string): Promise<void> {
  const { error } = await supabase.from('suggest_books').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

// ---- feedback ----

export async function submitFeedback(content: string, userId: string | null): Promise<void> {
  const insertPromise = supabase.from('feedback').insert({
    user_id: userId ?? null,
    content,
  }).then(({ error }) => { if (error) throw error })
  const timeoutPromise = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('timeout')), 10000)
  )
  await Promise.race([insertPromise, timeoutPromise])
  // 管理者へのメール通知。失敗してもフィードバックの送信自体は成功として扱う
  void supabase.functions.invoke('notify-feedback').catch(() => {})
}

/** 管理者用: フィードバックの件数（中身は読まない） */
export async function getFeedbackCount(): Promise<number> {
  const { count, error } = await supabase.from('feedback').select('id', { count: 'exact', head: true })
  if (error) return 0
  return count ?? 0
}

export async function getFeedbackList(): Promise<Feedback[]> {
  const { data, error } = await supabase
    .from('feedback')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) return []
  return (data ?? []).map((r: unknown) => {
    const row = r as FeedbackRow
    return {
      id: row.id,
      userId: row.user_id,
      content: row.content,
      status: (row.status as FeedbackStatus) ?? 'pending',
      createdAt: row.created_at,
      issueUrl: row.issue_url ?? null,
    }
  })
}

export async function updateFeedbackStatus(id: string, status: FeedbackStatus): Promise<void> {
  const { error } = await supabase.from('feedback').update({ status }).eq('id', id)
  if (error) throw error
}

// ---- account ----

export async function deleteAccount(): Promise<void> {
  const { error } = await supabase.rpc('delete_user_account')
  if (error) throw error
}

// ---- migration ----

// 未ログイン中に端末へ保存した本・記録を、ログインしたアカウントへ送る。
// ログインのたびに呼ばれ、端末に残っている分だけを送る。送れた分だけ端末から消し、
// 失敗した分は端末に残して次回のログインで再挑戦する。
// 既にアカウントにある同じ ID の行は上書きしない（他の端末での更新や削除後の古い内容で戻さないため）。
export async function migrateLocalDataToSupabase(userId: string): Promise<void> {
  // 旧版は「端末ごとに 1 回だけ」移行し、このフラグで以後の移行を止めていた
  localStorage.removeItem('pr_migrated')

  const books = lsGetBooks()
  if (books.length > 0) {
    const { error } = await supabase
      .from('books')
      .upsert(books.map(b => toRow(b, userId)), { onConflict: 'id', ignoreDuplicates: true })
    if (error) return
    // サーバーにすでにある本は上書きしないが、通信が切れている間に進めたページ（集中のあとのカードなど）は入れる。
    // サーバーのほうが進んでいるときは入れない（ほかの端末で先に進めた分を戻さない）
    for (const b of books.filter(x => x.currentPage > 0)) {
      const { error: upError } = await supabase
        .from('books')
        .update({ current_page: b.currentPage, status: b.status })
        .eq('id', b.id)
        .eq('user_id', userId)
        .lt('current_page', b.currentPage)
      if (upError) return
    }
    // 送信中に追加された分は消さない
    const sent = new Set(books.map(b => b.id))
    lsSaveBooks(lsGetBooks().filter(b => !sent.has(b.id)))
  }

  const sessions = lsGetSessions()
  if (sessions.length > 0) {
    const { error } = await supabase
      .from('sessions')
      .upsert(sessions.map(s => sessionToRow(s, userId)), { onConflict: 'id', ignoreDuplicates: true })
    if (error) return
    // サーバーにすでにある記録でも、「何ページまで」がまだ空なら、端末で記録したページを入れる
    for (const x of sessions.filter(v => v.endPage !== undefined && v.endPage !== null)) {
      const { error: upError } = await supabase
        .from('sessions')
        .update({ end_page: x.endPage, ended_at: x.endedAt ?? null })
        .eq('id', x.id)
        .eq('user_id', userId)
        .is('end_page', null)
      if (upError) return
    }
    const sent = new Set(sessions.map(s => s.id))
    lsSaveSessions(lsGetSessions().filter(s => !sent.has(s.id)))
  }

  const notes = lsGetNotes()
  if (notes.length > 0) {
    const { error } = await supabase
      .from('reading_notes')
      // 端末に残るメモは、送れなかった新しい書きかえだけなので、同じ id はサーバーの分を上書きする。
      // ただし、ほかの端末で消したメモは、消した時刻より新しく書いたときだけ戻す（サーバーのトリガーが比べる。Issue #242）
      .upsert(notes.map(n => noteToRow(n, userId, true)), { onConflict: 'id' })
    if (error) return
    const sent = new Set(notes.map(n => n.id))
    lsSaveNotes(lsGetNotes().filter(n => !sent.has(n.id)))
  }
}

/** 関数 ndl-search の返事の本を確かめる。おかしければ null */
function toNdlBooks(value: unknown): NdlBook[] | null {
  if (!Array.isArray(value)) return null
  const books: NdlBook[] = []
  for (const v of value) {
    if (!v || typeof v !== 'object') return null
    const b = v as Record<string, unknown>
    if (typeof b.title !== 'string' || typeof b.author !== 'string' || typeof b.publisher !== 'string') return null
    books.push({
      title: b.title,
      author: b.author,
      publisher: b.publisher,
      ...(typeof b.titleReading === 'string' ? { titleReading: b.titleReading } : {}),
      ...(typeof b.totalPages === 'number' ? { totalPages: b.totalPages } : {}),
      ...(typeof b.isbn === 'string' ? { isbn: b.isbn } : {}),
      ...(typeof b.year === 'number' ? { year: b.year } : {}),
    })
  }
  return books
}

/**
 * サーバーに貯めた国立国会図書館サーチの答えを使って探す（Issue #256）。ログインしているときだけ使う。
 * cacheOnly のときは、国立国会図書館にはたずねず貯めた答えだけを聞く。
 * 関数を使えない・返事の形が違うときは null（呼んだ側が直接たずねる形に戻る）
 */
export async function searchNdlViaServer(q: NdlQuery, signal?: AbortSignal, opts: { cacheOnly: boolean } = { cacheOnly: false }): Promise<NdlResult | null> {
  try {
    const body = { title: q.title, author: q.author, cacheOnly: opts.cacheOnly }
    const { data, error } = await supabase.functions.invoke('ndl-search', { body, signal, timeout: 18000 })
    if (error || !data || typeof data !== 'object') return null
    const d = data as Record<string, unknown>
    if (d.status === 'busy' || d.status === 'failed') return { status: d.status }
    if (d.status !== 'ok') return null
    const books = toNdlBooks(d.books)
    return books ? { status: 'ok', books } : null
  } catch {
    return null
  }
}
