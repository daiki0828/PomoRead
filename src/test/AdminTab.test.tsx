import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'admin1' } }) }))

const db = vi.hoisted(() => ({
  getAllProfiles: vi.fn(),
  getAllBooksAdmin: vi.fn(),
  getAllSessionsAdmin: vi.fn(),
  getAdminActions: vi.fn(),
  getSuggestBooks: vi.fn(),
  getFeedbackList: vi.fn(),
  updateUserRole: vi.fn(),
  updateUserBanned: vi.fn(),
  logAdminAction: vi.fn(),
  revertAdminAction: vi.fn(),
  addSuggestBook: vi.fn(),
  updateSuggestBook: vi.fn(),
  updateSuggestStatus: vi.fn(),
  deleteSuggestBook: vi.fn(),
  updateFeedbackStatus: vi.fn(),
}))
vi.mock('../lib/db', () => db)
// iOS の確認画面。null は Web（いままでどおりアプリの確認画面）
const nativeConfirm = vi.hoisted(() => vi.fn(async (): Promise<boolean | null> => null))
vi.mock('../lib/native', () => ({ nativeConfirm: () => nativeConfirm() }))

import AdminTab from '../components/AdminTab'

const profiles = [
  { id: 'u1', email: 'a@example.com', role: 'user', banned: false, createdAt: '2026-11-01' },
  { id: 'u2', email: 'b@example.com', role: 'user', banned: true, createdAt: '2026-11-02' },
]
const book = (id: string, userId: string) => ({ id, userId, title: id, author: 'x', genre: '小説', totalPages: 100, currentPage: 0, sessions: 0, status: 'reading', createdAt: '2026-11-01' })
const sess = (id: string, userId: string) => ({ id, userId, bookId: 'b1', bookTitle: 'b1', date: '2026-12-01', duration: 1500 })

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  db.getAllProfiles.mockResolvedValue(profiles)
  db.getAllBooksAdmin.mockResolvedValue([book('b1', 'u1'), book('b2', 'u1'), book('b3', 'u2')])
  db.getAllSessionsAdmin.mockResolvedValue([sess('s1', 'u1')])
  db.getAdminActions.mockResolvedValue([
    { id: 'a1', adminId: 'admin1', targetUserId: 'u2', actionType: 'ban', previousValue: 'false', newValue: 'true', reason: 'スパム', createdAt: '2026-12-01T00:00:00Z' },
  ])
  db.getSuggestBooks.mockResolvedValue([])
  db.getFeedbackList.mockResolvedValue([])
  db.updateUserRole.mockResolvedValue(undefined)
  db.updateUserBanned.mockResolvedValue(undefined)
  db.logAdminAction.mockResolvedValue(undefined)
  db.revertAdminAction.mockResolvedValue(undefined)
})

async function card(email: string) {
  return (await screen.findByText(email)).closest('.admin-user-card') as HTMLElement
}

function confirmWithReason(reason: string, label: string) {
  fireEvent.change(screen.getByPlaceholderText('変更理由を入力してください...'), { target: { value: reason } })
  fireEvent.click(screen.getByRole('button', { name: label }))
}

describe('ユーザー管理', () => {
  beforeEach(() => { render(<AdminTab />) })

  it('ユーザーごとに、本の冊数と記録の数を出す', async () => {
    expect(within(await card('a@example.com')).getByText(/2 冊 · 1 セッション/)).toBeInTheDocument()
    expect(within(await card('b@example.com')).getByText(/1 冊 · 0 セッション/)).toBeInTheDocument()
  })

  it('理由を書くまで、ロールの変更は実行できない', async () => {
    fireEvent.change(within(await card('a@example.com')).getByRole('combobox'), { target: { value: 'admin' } })
    expect(screen.getByText('a@example.com のロールを「管理者」に変更しますか？')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '変更する' })).toBeDisabled()
  })

  it('ロールを変えると、理由といっしょに履歴に残し、一覧にも反映する', async () => {
    const c = await card('a@example.com')
    fireEvent.change(within(c).getByRole('combobox'), { target: { value: 'admin' } })
    confirmWithReason('運営の手伝い', '変更する')
    await waitFor(() => expect(db.logAdminAction).toHaveBeenCalledWith('u1', 'role_change', 'user', 'admin', '運営の手伝い'))
    expect(db.updateUserRole).toHaveBeenCalledWith('u1', 'admin')
    await waitFor(() => expect(screen.queryByText(/変更しますか/)).not.toBeInTheDocument())
    expect((within(c).getByRole('combobox') as HTMLSelectElement).value).toBe('admin')
  })

  it('ロールの変更に失敗したら、確認画面にエラーを出し、一覧は変えず、履歴も残さない', async () => {
    db.updateUserRole.mockRejectedValue(new Error('Failed to fetch'))
    const c = await card('a@example.com')
    fireEvent.change(within(c).getByRole('combobox'), { target: { value: 'admin' } })
    confirmWithReason('運営の手伝い', '変更する')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByText(/変更しますか/)).toBeInTheDocument()
    expect(db.logAdminAction).not.toHaveBeenCalled()
    expect((within(c).getByRole('combobox') as HTMLSelectElement).value).toBe('user')
  })

  it('BAN 中のユーザーは「解除」で BAN を解ける', async () => {
    fireEvent.click(within(await card('b@example.com')).getByRole('button', { name: /解除/ }))
    expect(screen.getByText('b@example.com のBANを解除しますか？')).toBeInTheDocument()
    confirmWithReason('誤り', '解除する')
    await waitFor(() => expect(db.updateUserBanned).toHaveBeenCalledWith('u2', false))
    expect(db.logAdminAction).toHaveBeenCalledWith('u2', 'unban', 'true', 'false', '誤り')
  })
})

describe('操作履歴', () => {
  it('履歴を巻き戻すと、読み込み直す', async () => {
    render(<AdminTab initialSection="history" />)
    expect(await screen.findByText('b@example.com をBAN')).toBeInTheDocument()
    fireEvent.click(screen.getByTitle('この変更を巻き戻す'))
    expect(screen.getByText(/BAN解除に戻す/)).toBeInTheDocument()
    confirmWithReason('取り消し', '巻き戻す')
    await waitFor(() => expect(db.revertAdminAction).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1', reason: '取り消し' })))
    await waitFor(() => expect(db.getAllProfiles).toHaveBeenCalledTimes(2))
  })
})

describe('読み込みの失敗', () => {
  it('読み込めなかったら、再試行のボタンを出し、押すと読み込み直す', async () => {
    db.getAllProfiles.mockRejectedValueOnce(new Error('Failed to fetch'))
    render(<AdminTab />)
    const retry = await screen.findByRole('button', { name: /再試行/ })
    fireEvent.click(retry)
    expect(await screen.findByText('a@example.com')).toBeInTheDocument()
  })
})


describe('iOS の確認画面で「はい」のあとに失敗したとき', () => {
  it('画面の上に重ねてエラーを出し、「閉じる」で消せる', async () => {
    nativeConfirm.mockResolvedValue(true)
    db.getSuggestBooks.mockResolvedValue([{ id: 'sg1', title: 'テスト本', author: '', status: 'approved', createdAt: '2026-12-01T00:00:00Z' }])
    db.deleteSuggestBook.mockRejectedValue(new Error('network down'))
    render(<AdminTab />)
    fireEvent.click(await screen.findByRole('button', { name: /サジェスト/ }))
    fireEvent.click(await screen.findByRole('button', { name: /削除/ }))
    const alert = await screen.findByRole('alert')
    expect(alert.closest('.admin-toast')).not.toBeNull()
    fireEvent.click(within(alert.closest('.admin-toast') as HTMLElement).getByRole('button', { name: '閉じる' }))
    expect(document.querySelector('.admin-toast')).toBeNull()
  })
})
