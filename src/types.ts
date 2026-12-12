export type BookStatus = 'want' | 'reading' | 'done'
export type UserRole = 'user' | 'admin'

export interface Profile {
  id: string
  email: string
  role: UserRole
  banned: boolean
  createdAt: string
}

export type Genre = '小説' | 'ビジネス' | '自己啓発' | '技術' | '歴史' | 'その他'

export interface Book {
  id: string
  title: string
  author: string
  publisher?: string
  totalPages: number
  currentPage: number
  genre: Genre
  status: BookStatus
  sessions: number
  createdAt: string
  isbn?: string
  ccode?: string
  catalogNumber?: string
  ndc?: string
  memo?: string
}

export interface Session {
  id: string
  bookId: string
  bookTitle: string
  date: string
  duration: number
  /** その集中で、何ページまで読んだか（集中のあとのカードで記録する。記録していない回は空） */
  endPage?: number
  /** その集中が終わった時刻（ISO 文字列）。古い記録は空 */
  endedAt?: string
}

/** 読書メモ。1 回の集中に 1 つ（sessionId あり）、集中と関係のないメモ（sessionId なし）は本ごとにいくつでも */
export interface ReadingNote {
  id: string
  bookId: string
  sessionId?: string
  page?: number
  /** 書式の記号（見出し・太字・マーカーなど）を含んだままの文章 */
  body: string
  /** お気に入りの星（Issue #229） */
  starred?: boolean
  /** 章（「第 3 章」など。50 文字まで。Issue #229） */
  chapter?: string
  createdAt: string
  updatedAt: string
}

export interface SuggestBookDB {
  id: string
  title: string
  author: string
  genre: string
  publisher: string
  totalPages: number
  isbn?: string
  ccode?: string
  catalogNumber?: string
  ndc?: string
  /** タイトル・著者の読み（ひらがな）。辞書が使えない iPhone でも、ひらがなで探せるようにする（Issue #164） */
  titleReading?: string
  authorReading?: string
  /** 承認状態。DB から読んだものだけが持つ（approved: 全員に公開 / pending: 承認待ち / hidden: 非表示） */
  status?: SuggestStatus
  createdBy?: string | null
  createdAt?: string
}

export type SuggestStatus = 'approved' | 'pending' | 'hidden'

export type AdminActionType = 'role_change' | 'ban' | 'unban'

export type FeedbackStatus = 'pending' | 'in_progress' | 'done' | 'rejected'

export interface Feedback {
  id: string
  userId: string | null
  content: string
  status: FeedbackStatus
  createdAt: string
  /** このフィードバックから作成した GitHub Issue の URL */
  issueUrl?: string | null
}

export interface AdminAction {
  id: string
  adminId: string
  targetUserId: string
  actionType: AdminActionType
  previousValue: string
  newValue: string
  reason: string
  createdAt: string
}
