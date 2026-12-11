import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import SettingsTab from '../components/SettingsTab'

const mocks = vi.hoisted(() => ({
  passwordRecoveryMode: false,
  clearPasswordRecoveryMode: vi.fn(),
  signOut: vi.fn(),
  deleteAccount: vi.fn(),
  updateUser: vi.fn(() => Promise.resolve({ error: null as { message: string } | null })),
  submitFeedback: vi.fn(() => Promise.resolve()),
  saveUserSettings: vi.fn((_userId: string, _patch: { celebrate?: boolean }) => Promise.resolve()),
}))

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    signOut: mocks.signOut,
    deleteAccount: mocks.deleteAccount,
    passwordRecoveryMode: mocks.passwordRecoveryMode,
    clearPasswordRecoveryMode: mocks.clearPasswordRecoveryMode,
  }),
}))

vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: {
      updateUser: mocks.updateUser,
    },
  },
}))

vi.mock('../lib/db', () => ({
  submitFeedback: mocks.submitFeedback,
  saveUserSettings: mocks.saveUserSettings,
  getUserSettings: vi.fn(),
}))

const defaultProps = {
  theme: 'system' as const,
  onThemeChange: vi.fn(),
  user: null,
  onOpenAuth: vi.fn(),
  onSignOut: vi.fn(),
  onShowTutorial: vi.fn(),
  timerRunning: false,
}

describe('passwordRecoveryMode が false の場合', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.passwordRecoveryMode = false
  })

  it('パスワード変更フォームが表示されない', () => {
    render(<SettingsTab {...defaultProps} />)
    expect(screen.queryByText('パスワードを変更')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('新しいパスワード')).not.toBeInTheDocument()
  })
})

describe('passwordRecoveryMode が true の場合', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.passwordRecoveryMode = true
    mocks.updateUser.mockResolvedValue({ error: null })
  })

  it('パスワード変更セクションが表示される', () => {
    render(<SettingsTab {...defaultProps} />)
    expect(screen.getByText('パスワードを変更')).toBeInTheDocument()
  })

  it('新しいパスワードと確認用パスワードのフィールドがある', () => {
    render(<SettingsTab {...defaultProps} />)
    expect(screen.getByPlaceholderText('新しいパスワード（8文字以上）')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('パスワードを再入力')).toBeInTheDocument()
  })

  it('パスワードが一致しない場合はエラーメッセージを表示', async () => {
    render(<SettingsTab {...defaultProps} />)
    fireEvent.change(screen.getByPlaceholderText('新しいパスワード（8文字以上）'), { target: { value: 'password123' } })
    fireEvent.change(screen.getByPlaceholderText('パスワードを再入力'), { target: { value: 'different123' } })
    fireEvent.click(screen.getByRole('button', { name: /パスワードを更新/i }))

    expect(await screen.findByText('パスワードが一致しません')).toBeInTheDocument()
    expect(mocks.updateUser).not.toHaveBeenCalled()
  })

  it('パスワードが8文字未満の場合はエラーメッセージを表示', async () => {
    render(<SettingsTab {...defaultProps} />)
    fireEvent.change(screen.getByPlaceholderText('新しいパスワード（8文字以上）'), { target: { value: 'short' } })
    fireEvent.change(screen.getByPlaceholderText('パスワードを再入力'), { target: { value: 'short' } })
    fireEvent.click(screen.getByRole('button', { name: /パスワードを更新/i }))

    expect(await screen.findByText('パスワードは8文字以上で入力してください')).toBeInTheDocument()
    expect(mocks.updateUser).not.toHaveBeenCalled()
  })

  it('成功時に clearPasswordRecoveryMode が呼ばれる', async () => {
    render(<SettingsTab {...defaultProps} />)
    fireEvent.change(screen.getByPlaceholderText('新しいパスワード（8文字以上）'), { target: { value: 'newpassword123' } })
    fireEvent.change(screen.getByPlaceholderText('パスワードを再入力'), { target: { value: 'newpassword123' } })
    fireEvent.click(screen.getByRole('button', { name: /パスワードを更新/i }))

    await waitFor(() => {
      expect(mocks.updateUser).toHaveBeenCalledWith({ password: 'newpassword123' })
      expect(mocks.clearPasswordRecoveryMode).toHaveBeenCalledTimes(1)
    })
  })

  it('成功時に完了メッセージが表示される', async () => {
    render(<SettingsTab {...defaultProps} />)
    fireEvent.change(screen.getByPlaceholderText('新しいパスワード（8文字以上）'), { target: { value: 'newpassword123' } })
    fireEvent.change(screen.getByPlaceholderText('パスワードを再入力'), { target: { value: 'newpassword123' } })
    fireEvent.click(screen.getByRole('button', { name: /パスワードを更新/i }))

    expect(await screen.findByText('パスワードを変更しました')).toBeInTheDocument()
  })

  it('Supabase エラー時にエラーメッセージを表示', async () => {
    mocks.updateUser.mockResolvedValue({ error: { message: 'Password too weak' } })
    render(<SettingsTab {...defaultProps} />)
    fireEvent.change(screen.getByPlaceholderText('新しいパスワード（8文字以上）'), { target: { value: 'newpassword123' } })
    fireEvent.change(screen.getByPlaceholderText('パスワードを再入力'), { target: { value: 'newpassword123' } })
    fireEvent.click(screen.getByRole('button', { name: /パスワードを更新/i }))

    expect(await screen.findByText('パスワードの変更に失敗しました')).toBeInTheDocument()
    expect(mocks.clearPasswordRecoveryMode).not.toHaveBeenCalled()
  })
})

describe('実行中の表示と時間切れ（Issue #165）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.passwordRecoveryMode = true
  })
  afterEach(() => { vi.useRealTimers() })

  it('パスワードの変更が終わらなければ、15 秒で理由を出して、もう一度押せるようにする', async () => {
    vi.useFakeTimers()
    mocks.updateUser.mockImplementation(() => new Promise(() => {}))
    render(<SettingsTab {...defaultProps} />)
    fireEvent.change(screen.getByPlaceholderText('新しいパスワード（8文字以上）'), { target: { value: 'newpass123' } })
    fireEvent.change(screen.getByPlaceholderText('パスワードを再入力'), { target: { value: 'newpass123' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'パスワードを更新' })) })
    expect(screen.getByText('変更中...')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
    expect(screen.getByRole('alert')).toHaveTextContent(/時間がかかっています/)
    expect(screen.getByRole('button', { name: 'パスワードを更新' })).toBeEnabled()
  })

  it('アカウントの削除が終わらなければ、理由を出して、もう一度押せるようにする', async () => {
    vi.useFakeTimers()
    mocks.passwordRecoveryMode = false
    mocks.deleteAccount.mockImplementation(() => new Promise(() => {}))
    render(<SettingsTab {...defaultProps} user={{ id: 'u1', email: 'a@example.com' } as never} />)
    fireEvent.click(screen.getByRole('button', { name: 'アカウント削除' }))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '削除する' })) })
    expect(screen.getByText('削除中...')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(30000) })
    expect(screen.getByRole('alert')).toHaveTextContent(/時間がかかっています/)
    expect(screen.getByRole('button', { name: '削除する' })).toBeEnabled()
  })

  it('フィードバックを送れたら、チェックの印と「送信しました」を出す', async () => {
    mocks.passwordRecoveryMode = false
    render(<SettingsTab {...defaultProps} />)
    fireEvent.click(screen.getByRole('button', { name: 'フィードバックを送る' }))
    fireEvent.change(screen.getByPlaceholderText('フィードバックを入力してください...'), { target: { value: 'よいアプリです' } })
    fireEvent.click(screen.getByRole('button', { name: '送信' }))
    await waitFor(() => expect(screen.getByText(/送信しました/)).toBeInTheDocument())
    expect(document.querySelector('.feedback-sent-msg .pop-in')).not.toBeNull()
  })
})

describe('チュートリアルをもう一度見る', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.passwordRecoveryMode = false
  })

  it('ボタンを押すと、チュートリアルを開く', () => {
    const onShowTutorial = vi.fn()
    render(<SettingsTab {...defaultProps} onShowTutorial={onShowTutorial} />)
    fireEvent.click(screen.getByRole('button', { name: /チュートリアルをもう一度見る/ }))
    expect(onShowTutorial).toHaveBeenCalledTimes(1)
  })

  it('タイマーが動いている間は押せない（チュートリアルはタブを切り替えるため）', () => {
    render(<SettingsTab {...defaultProps} timerRunning />)
    expect(screen.getByRole('button', { name: /チュートリアルをもう一度見る/ })).toBeDisabled()
    expect(screen.getByText(/タイマーを止めると見られます/)).toBeInTheDocument()
  })
})

describe('お祝いの画面の設定', () => {
  beforeEach(() => { localStorage.clear(); mocks.saveUserSettings.mockClear() })
  it('「お祝いの画面を表示する」は、はじめオン。オフにすると pr_celebrate が off', () => {
    render(<SettingsTab {...defaultProps} />)
    const sw = screen.getByRole('switch', { name: 'お祝いの画面を表示する' })
    expect(sw).toBeChecked()
    fireEvent.click(sw)
    expect(sw).not.toBeChecked()
    expect(localStorage.getItem('pr_celebrate')).toBe('off')
  })

  it('ログインしていれば、切り替えをサーバーにも送る', async () => {
    render(<SettingsTab {...defaultProps} user={{ id: 'u1', email: 'a@example.com' } as never} />)
    fireEvent.click(screen.getByRole('switch', { name: 'お祝いの画面を表示する' }))
    await waitFor(() => expect(mocks.saveUserSettings).toHaveBeenCalledWith('u1', expect.objectContaining({ celebrate: false })))
  })

  it('ログインしていなければ、サーバーには送らない', () => {
    render(<SettingsTab {...defaultProps} />)
    fireEvent.click(screen.getByRole('switch', { name: 'お祝いの画面を表示する' }))
    expect(mocks.saveUserSettings).not.toHaveBeenCalled()
  })
})

describe('タイマーの設定', () => {
  beforeEach(() => { localStorage.clear() })
  it('「タイマーが動いている間は画面を消さない」は、はじめオン。オフにすると端末に覚える', () => {
    render(<SettingsTab {...defaultProps} />)
    const sw = screen.getByRole('switch', { name: 'タイマーが動いている間は画面を消さない' })
    expect(sw).toBeChecked()
    fireEvent.click(sw)
    expect(sw).not.toBeChecked()
    expect(localStorage.getItem('pr_keep_awake')).toBe('0')
  })
})

describe('法的情報 — 国立国会図書館サーチの出どころ（Issue #234）', () => {
  it('出どころの文と、ライセンスへのリンクがある', () => {
    render(<SettingsTab {...defaultProps} />)
    expect(screen.getByText(/国立国会図書館サーチの API から取得した国立国会図書館蔵書/)).toBeInTheDocument()
    const link = screen.getByRole('link', { name: /クリエイティブ・コモンズ 表示 4\.0 国際/ })
    expect(link).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/deed.ja')
  })
})
