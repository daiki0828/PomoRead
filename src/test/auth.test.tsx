import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import React from 'react'
import { AuthProvider, useAuth } from '../auth/AuthContext'
import { getMyProfile } from '../lib/db'
import { syncSettingsOnLogin, forgetSettingsUser } from '../lib/settingsSync'

const mocks = vi.hoisted(() => ({
  isNativePlatform: vi.fn(() => false),
  resetPasswordForEmail: vi.fn(() =>
    Promise.resolve({ error: null as { message: string } | null })
  ),
  socialLoginInitialize: vi.fn(() => Promise.resolve()),
  socialLoginLogin: vi.fn(),
  supabaseSignInWithIdToken: vi.fn(() => Promise.resolve({ error: null })),
  onAuthStateChange: vi.fn((..._args: unknown[]) => ({
    data: { subscription: { unsubscribe: vi.fn() } },
  })),
}))

vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: {
      onAuthStateChange: mocks.onAuthStateChange,
      resetPasswordForEmail: mocks.resetPasswordForEmail,
      signInWithPassword: vi.fn(),
      signUp: vi.fn(),
      signInWithIdToken: mocks.supabaseSignInWithIdToken,
      signInWithOAuth: vi.fn(),
      signOut: vi.fn(),
    },
  },
}))

vi.mock('@capgo/capacitor-social-login', () => ({
  SocialLogin: {
    initialize: mocks.socialLoginInitialize,
    login: mocks.socialLoginLogin,
  },
}))

vi.mock('../lib/settingsSync', () => ({ syncSettingsOnLogin: vi.fn().mockResolvedValue(undefined), forgetSettingsUser: vi.fn() }))

vi.mock('../lib/db', () => ({
  migrateLocalDataToSupabase: vi.fn().mockResolvedValue(undefined),
  getMyProfile: vi.fn(),
  deleteAccount: vi.fn(),
}))

// Wire window.Capacitor to mocks.isNativePlatform so isNative() in AuthContext reads the mock
beforeEach(() => {
  Object.defineProperty(window, 'Capacitor', {
    value: { isNativePlatform: mocks.isNativePlatform },
    writable: true,
    configurable: true,
  })
})

// AuthProvider はロック外で処理するため onAuthStateChange の処理を setTimeout で遅らせる。その完了を待つ
async function flushAuthEvents() {
  for (let i = 0; i < 3; i++) await new Promise(r => setTimeout(r, 0))
}

function wrapper({ children }: { children: React.ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>
}

describe('resetPassword', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.resetPasswordForEmail.mockResolvedValue({ error: null })
    mocks.socialLoginInitialize.mockResolvedValue(undefined)
    mocks.onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    })
  })

  it('ネイティブではカスタム URL スキームでリダイレクトする', async () => {
    mocks.isNativePlatform.mockReturnValue(true)
    const { result } = renderHook(() => useAuth(), { wrapper })

    await act(async () => {
      await result.current.resetPassword('test@example.com')
    })

    expect(mocks.resetPasswordForEmail).toHaveBeenCalledWith(
      'test@example.com',
      { redirectTo: 'com.readingpomodoro.app://' }
    )
  })

  it('Web では window.location.origin でリダイレクトする', async () => {
    mocks.isNativePlatform.mockReturnValue(false)
    const { result } = renderHook(() => useAuth(), { wrapper })

    await act(async () => {
      await result.current.resetPassword('test@example.com')
    })

    expect(mocks.resetPasswordForEmail).toHaveBeenCalledWith(
      'test@example.com',
      { redirectTo: window.location.origin }
    )
  })

  it('エラーがあればメッセージを返す', async () => {
    mocks.isNativePlatform.mockReturnValue(false)
    mocks.resetPasswordForEmail.mockResolvedValue({
      error: { message: 'email rate limit exceeded' },
    })
    const { result } = renderHook(() => useAuth(), { wrapper })

    let err: string | null = null
    await act(async () => {
      err = await result.current.resetPassword('test@example.com')
    })

    expect(err).toBe('email rate limit exceeded')
  })

  it('成功時は null を返す', async () => {
    mocks.isNativePlatform.mockReturnValue(false)
    const { result } = renderHook(() => useAuth(), { wrapper })

    let err: string | null = 'sentinel'
    await act(async () => {
      err = await result.current.resetPassword('test@example.com')
    })

    expect(err).toBeNull()
  })
})

describe('SocialLogin.initialize', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.socialLoginInitialize.mockResolvedValue(undefined)
    mocks.onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    })
  })

  it('ネイティブでは google オプションで初期化される', async () => {
    mocks.isNativePlatform.mockReturnValue(true)
    renderHook(() => useAuth(), { wrapper })

    await vi.waitFor(() => {
      expect(mocks.socialLoginInitialize).toHaveBeenCalledWith(
        expect.objectContaining({
          google: expect.objectContaining({ iOSClientId: expect.any(String) }),
        })
      )
    })
  })

  it('Web では SocialLogin.initialize を呼ばない', () => {
    mocks.isNativePlatform.mockReturnValue(false)
    renderHook(() => useAuth(), { wrapper })

    expect(mocks.socialLoginInitialize).not.toHaveBeenCalled()
  })
})

describe('signInWithGoogle (native)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client-id')
    mocks.socialLoginInitialize.mockResolvedValue(undefined)
    mocks.supabaseSignInWithIdToken.mockResolvedValue({ error: null })
    mocks.onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('SocialLogin.login を呼んで idToken で Supabase にログインする', async () => {
    mocks.isNativePlatform.mockReturnValue(true)
    mocks.socialLoginLogin.mockResolvedValue({
      provider: 'google',
      result: {
        responseType: 'online',
        idToken: 'google-id-token-123',
        accessToken: null,
        profile: { email: null, familyName: null, givenName: null, id: null, name: null, imageUrl: null },
      },
    })

    const { result } = renderHook(() => useAuth(), { wrapper })
    await act(async () => { await new Promise(r => setTimeout(r, 0)) })
    let error: string | null = 'sentinel'
    await act(async () => {
      error = await result.current.signInWithGoogle()
    })

    expect(mocks.socialLoginLogin).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'google',
        options: expect.objectContaining({ nonce: expect.stringMatching(/^[0-9a-f]{64}$/) }),
      })
    )
    expect(mocks.supabaseSignInWithIdToken).toHaveBeenCalledWith({
      provider: 'google',
      token: 'google-id-token-123',
      nonce: expect.stringMatching(/^[0-9a-f]{32}$/),
    })
    expect(error).toBeNull()
  })

  it('idToken が null のとき日本語エラーを返す', async () => {
    mocks.isNativePlatform.mockReturnValue(true)
    mocks.socialLoginLogin.mockResolvedValue({
      provider: 'google',
      result: { responseType: 'online', idToken: null, accessToken: null, profile: null },
    })

    const { result } = renderHook(() => useAuth(), { wrapper })
    await act(async () => { await new Promise(r => setTimeout(r, 0)) })
    let error: string | null = null
    await act(async () => {
      error = await result.current.signInWithGoogle()
    })

    expect(error).toBe('Google ログインに失敗しました')
  })
})

describe('signInWithApple (native)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.socialLoginInitialize.mockResolvedValue(undefined)
    mocks.supabaseSignInWithIdToken.mockResolvedValue({ error: null })
    mocks.onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    })
  })

  it('nonce を生成して SocialLogin.login を呼び idToken で Supabase にログインする', async () => {
    mocks.isNativePlatform.mockReturnValue(true)
    mocks.socialLoginLogin.mockResolvedValue({
      provider: 'apple',
      result: {
        idToken: 'apple-id-token-456',
        accessToken: null,
        profile: { user: 'apple-user-id', email: null, givenName: null, familyName: null },
      },
    })

    const { result } = renderHook(() => useAuth(), { wrapper })
    let error: string | null = 'sentinel'
    await act(async () => {
      error = await result.current.signInWithApple()
    })

    expect(mocks.socialLoginLogin).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'apple',
        options: expect.objectContaining({ nonce: expect.any(String) }),
      })
    )
    expect(mocks.supabaseSignInWithIdToken).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'apple',
        token: 'apple-id-token-456',
        nonce: expect.any(String),
      })
    )

    // PKCE invariant: rawNonce (→ Supabase) ≠ hashedNonce (→ SocialLogin)
    const hashedNonceUsed = (mocks.socialLoginLogin.mock.calls[0][0] as { options: { nonce: string } }).options.nonce
    const rawNonceUsed = ((mocks.supabaseSignInWithIdToken.mock.calls as unknown as unknown[][])[0][0] as { nonce: string }).nonce
    expect(rawNonceUsed).not.toBe(hashedNonceUsed)
    expect(rawNonceUsed).toHaveLength(32)    // hex(Uint8Array(16))
    expect(hashedNonceUsed).toHaveLength(64) // hex(SHA-256)

    expect(error).toBeNull()
  })

  it('idToken が null のとき日本語エラーを返す', async () => {
    mocks.isNativePlatform.mockReturnValue(true)
    mocks.socialLoginLogin.mockResolvedValue({
      provider: 'apple',
      result: { idToken: null, accessToken: null, profile: { user: '', email: null, givenName: null, familyName: null } },
    })

    const { result } = renderHook(() => useAuth(), { wrapper })
    let error: string | null = null
    await act(async () => {
      error = await result.current.signInWithApple()
    })

    expect(error).toBe('Apple ログインに失敗しました')
  })
})

describe('PASSWORD_RECOVERY と socialLoginInitError', () => {
  let fireAuthState: ((event: string, session: unknown) => Promise<void>) | null = null

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.socialLoginInitialize.mockResolvedValue(undefined)
    mocks.onAuthStateChange.mockImplementation((...args: unknown[]) => {
      fireAuthState = args[0] as (event: string, session: unknown) => Promise<void>
      return { data: { subscription: { unsubscribe: vi.fn() } } }
    })
  })

  it('PASSWORD_RECOVERY イベントで passwordRecoveryMode が true になる', async () => {
    mocks.isNativePlatform.mockReturnValue(false)
    const { result } = renderHook(() => useAuth(), { wrapper })

    await act(async () => {
      await fireAuthState?.('PASSWORD_RECOVERY', null)
      await flushAuthEvents()
    })

    expect(result.current.passwordRecoveryMode).toBe(true)
  })

  it('clearPasswordRecoveryMode で passwordRecoveryMode が false に戻る', async () => {
    mocks.isNativePlatform.mockReturnValue(false)
    const { result } = renderHook(() => useAuth(), { wrapper })

    await act(async () => {
      await fireAuthState?.('PASSWORD_RECOVERY', null)
      await flushAuthEvents()
    })
    expect(result.current.passwordRecoveryMode).toBe(true)

    act(() => {
      result.current.clearPasswordRecoveryMode()
    })

    expect(result.current.passwordRecoveryMode).toBe(false)
  })

  it('PASSWORD_RECOVERY イベントでリンクのユーザーがログイン状態になる', async () => {
    mocks.isNativePlatform.mockReturnValue(false)
    const { result } = renderHook(() => useAuth(), { wrapper })

    await act(async () => {
      await fireAuthState?.('PASSWORD_RECOVERY', { user: { id: 'user-recover-1' } })
      await flushAuthEvents()
    })

    expect(result.current.user?.id).toBe('user-recover-1')
  })

  it('startPasswordRecovery で passwordRecoveryMode が true になる（アプリのディープリンク用）', () => {
    mocks.isNativePlatform.mockReturnValue(false)
    const { result } = renderHook(() => useAuth(), { wrapper })

    act(() => {
      result.current.startPasswordRecovery()
    })

    expect(result.current.passwordRecoveryMode).toBe(true)
  })

  it('コールバックは Supabase の処理を待たずにすぐ戻る（ロック保持中のデッドロック防止）', async () => {
    mocks.isNativePlatform.mockReturnValue(false)
    vi.mocked(getMyProfile).mockImplementation(() => new Promise(() => {}))
    renderHook(() => useAuth(), { wrapper })

    const ret = (fireAuthState as unknown as (e: string, s: unknown) => unknown)('USER_UPDATED', { user: { id: 'user-1' } })

    expect(ret).toBeUndefined()
    await act(async () => { await flushAuthEvents() })
  })

  it('SocialLogin init 失敗後に signInWithGoogle が日本語エラーを返す', async () => {
    mocks.isNativePlatform.mockReturnValue(true)
    mocks.socialLoginInitialize.mockRejectedValue(new Error('serverClientId missing'))
    const { result } = renderHook(() => useAuth(), { wrapper })

    await act(async () => {
      await new Promise(r => setTimeout(r, 0))
    })

    let error: string | null = null
    await act(async () => {
      error = await result.current.signInWithGoogle()
    })

    expect(error).toBe('Google 認証の初期化に失敗しました（設定を確認してください）')
  })
})

describe('admin role loading', () => {
  let fireAuthState: ((event: string, session: unknown) => Promise<void>) | null = null

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.socialLoginInitialize.mockResolvedValue(undefined)
    mocks.onAuthStateChange.mockImplementation((...args: unknown[]) => {
      fireAuthState = args[0] as (event: string, session: unknown) => Promise<void>
      return { data: { subscription: { unsubscribe: vi.fn() } } }
    })
  })

  it('getMyProfile が admin プロフィールを返すと SIGNED_IN 後に role が admin になる', async () => {
    mocks.isNativePlatform.mockReturnValue(false)
    vi.mocked(getMyProfile).mockResolvedValueOnce({
      id: 'user-admin-123',
      email: 'admin@example.com',
      role: 'admin',
      banned: false,
      createdAt: '2024-01-01T00:00:00Z',
    })

    const { result } = renderHook(() => useAuth(), { wrapper })

    await act(async () => {
      await fireAuthState?.('SIGNED_IN', { user: { id: 'user-admin-123' } })
      await flushAuthEvents()
    })

    expect(result.current.role).toBe('admin')
  })

  it('getMyProfile が null を返すと SIGNED_IN 後も role は null（RLS ブロック時の挙動）', async () => {
    mocks.isNativePlatform.mockReturnValue(false)
    vi.mocked(getMyProfile).mockResolvedValueOnce(null)

    const { result } = renderHook(() => useAuth(), { wrapper })

    await act(async () => {
      await fireAuthState?.('SIGNED_IN', { user: { id: 'user-123' } })
      await flushAuthEvents()
    })

    expect(result.current.role).toBeNull()
  })
})

describe('signInWithApple - error 1000 ハンドリング', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.socialLoginInitialize.mockResolvedValue(undefined)
    mocks.onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    })
  })

  it('ASAuthorizationError error 1000 はユーザーフレンドリーなメッセージを返す', async () => {
    mocks.isNativePlatform.mockReturnValue(true)
    mocks.socialLoginLogin.mockRejectedValue(
      new Error("The operation couldn't be completed. (com.apple.AuthenticationServices.AuthorizationError error 1000.)")
    )

    const { result } = renderHook(() => useAuth(), { wrapper })
    let error: string | null = null
    await act(async () => {
      error = await result.current.signInWithApple()
    })

    expect(error).toBe('Apple ログインに失敗しました。しばらくしてから再試行してください。')
  })

  it('ASAuthorizationError error 1001（キャンセル）は null を返す', async () => {
    mocks.isNativePlatform.mockReturnValue(true)
    mocks.socialLoginLogin.mockRejectedValue(
      new Error("The operation couldn't be completed. (com.apple.AuthenticationServices.AuthorizationError error 1001.)")
    )

    const { result } = renderHook(() => useAuth(), { wrapper })
    let error: string | null = 'sentinel'
    await act(async () => {
      error = await result.current.signInWithApple()
    })

    expect(error).toBeNull()
  })
})

describe('BAN ハンドリング', () => {
  let fireAuthState: ((event: string, session: unknown) => Promise<void>) | null = null

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.socialLoginInitialize.mockResolvedValue(undefined)
    mocks.onAuthStateChange.mockImplementation((...args: unknown[]) => {
      fireAuthState = args[0] as (event: string, session: unknown) => Promise<void>
      return { data: { subscription: { unsubscribe: vi.fn() } } }
    })
  })

  it('BAN済み admin ユーザーが SIGNED_IN したとき bannedError が設定され role は null のまま', async () => {
    mocks.isNativePlatform.mockReturnValue(false)
    vi.mocked(getMyProfile).mockResolvedValueOnce({
      id: 'user-banned-123',
      email: 'banned-admin@example.com',
      role: 'admin',
      banned: true,
      createdAt: '2024-01-01T00:00:00Z',
    })

    const { result } = renderHook(() => useAuth(), { wrapper })

    await act(async () => {
      await fireAuthState?.('SIGNED_IN', { user: { id: 'user-banned-123' } })
      await flushAuthEvents()
    })

    expect(result.current.bannedError).toBe('このアカウントは利用が停止されています。')
    expect(result.current.role).toBeNull()
    expect(result.current.user).toBeNull()
  })

  it('bannedError は clearBannedError で解除できる', async () => {
    mocks.isNativePlatform.mockReturnValue(false)
    vi.mocked(getMyProfile).mockResolvedValueOnce({
      id: 'user-banned-123',
      email: 'banned-admin@example.com',
      role: 'admin',
      banned: true,
      createdAt: '2024-01-01T00:00:00Z',
    })

    const { result } = renderHook(() => useAuth(), { wrapper })

    await act(async () => {
      await fireAuthState?.('SIGNED_IN', { user: { id: 'user-banned-123' } })
      await flushAuthEvents()
    })
    expect(result.current.bannedError).not.toBeNull()

    act(() => {
      result.current.clearBannedError()
    })

    expect(result.current.bannedError).toBeNull()
  })
})

describe('signInWithGoogle - clientId 未設定', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.socialLoginInitialize.mockResolvedValue(undefined)
    mocks.onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('VITE_GOOGLE_CLIENT_ID が未設定のとき SocialLogin.login を呼ばずにエラーを返す', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '')
    mocks.isNativePlatform.mockReturnValue(true)

    const { result } = renderHook(() => useAuth(), { wrapper })
    let error: string | null = null
    await act(async () => {
      error = await result.current.signInWithGoogle()
    })

    expect(error).toBe('Google ログインが設定されていません')
    expect(mocks.socialLoginLogin).not.toHaveBeenCalled()
  })
})

describe('signInWithGoogle (Android)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.socialLoginInitialize.mockResolvedValue(undefined)
    mocks.supabaseSignInWithIdToken.mockResolvedValue({ error: null })
    mocks.onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    })
    mocks.isNativePlatform.mockReturnValue(true)
    Object.defineProperty(window, 'Capacitor', {
      value: { isNativePlatform: mocks.isNativePlatform, getPlatform: () => 'android' },
      writable: true,
      configurable: true,
    })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('Web クライアント ID があれば scopes を付けずに SocialLogin.login を呼ぶ', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '')
    vi.stubEnv('VITE_GOOGLE_SERVER_CLIENT_ID', 'web-client-id')
    mocks.socialLoginLogin.mockResolvedValue({
      provider: 'google',
      result: { responseType: 'online', idToken: 'android-id-token', accessToken: null, profile: null },
    })

    const { result } = renderHook(() => useAuth(), { wrapper })
    await act(async () => { await new Promise(r => setTimeout(r, 0)) })
    let error: string | null = 'sentinel'
    await act(async () => {
      error = await result.current.signInWithGoogle()
    })

    const call = mocks.socialLoginLogin.mock.calls[0][0]
    expect(call.provider).toBe('google')
    expect(call.options).not.toHaveProperty('scopes')
    expect(call.options.nonce).toMatch(/^[0-9a-f]{64}$/)
    expect(mocks.supabaseSignInWithIdToken).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'google', token: 'android-id-token' })
    )
    expect(error).toBeNull()
  })

  it('Web クライアント ID が未設定のとき SocialLogin.login を呼ばずにエラーを返す', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'ios-client-id')
    vi.stubEnv('VITE_GOOGLE_SERVER_CLIENT_ID', '')

    const { result } = renderHook(() => useAuth(), { wrapper })
    await act(async () => { await new Promise(r => setTimeout(r, 0)) })
    let error: string | null = null
    await act(async () => {
      error = await result.current.signInWithGoogle()
    })

    expect(mocks.socialLoginLogin).not.toHaveBeenCalled()
    expect(error).toBe('Google ログインが設定されていません')
  })
})

describe('ログインしたとき、お祝いのオン・オフをそろえる', () => {
  let fireAuthState: ((event: string, session: unknown) => Promise<void>) | null = null

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.isNativePlatform.mockReturnValue(false)
    mocks.socialLoginInitialize.mockResolvedValue(undefined)
    mocks.onAuthStateChange.mockImplementation((...args: unknown[]) => {
      fireAuthState = args[0] as (event: string, session: unknown) => Promise<void>
      return { data: { subscription: { unsubscribe: vi.fn() } } }
    })
    vi.mocked(getMyProfile).mockResolvedValue(null)
  })

  it('起動したときにログインしていれば、そろえる', async () => {
    renderHook(() => useAuth(), { wrapper })
    await act(async () => {
      await fireAuthState?.('INITIAL_SESSION', { user: { id: 'u1' } })
      await flushAuthEvents()
    })
    expect(syncSettingsOnLogin).toHaveBeenCalledWith('u1')
  })

  it('あとからログインしたときも、そろえる', async () => {
    renderHook(() => useAuth(), { wrapper })
    await act(async () => {
      await fireAuthState?.('INITIAL_SESSION', null)
      await fireAuthState?.('SIGNED_IN', { user: { id: 'u2' } })
      await flushAuthEvents()
    })
    expect(syncSettingsOnLogin).toHaveBeenCalledWith('u2')
  })

  it('利用が止められたアカウントでは、そろえない', async () => {
    vi.mocked(getMyProfile).mockResolvedValue({ id: 'u3', email: '', role: 'user', banned: true, createdAt: '' })
    renderHook(() => useAuth(), { wrapper })
    await act(async () => {
      await fireAuthState?.('INITIAL_SESSION', { user: { id: 'u3' } })
      await flushAuthEvents()
    })
    expect(syncSettingsOnLogin).not.toHaveBeenCalled()
  })

  // ログアウトしたあとに長さを変えても、前の人のサーバーに送らない
  it('ログアウトしたら、そろえる相手を忘れる', async () => {
    renderHook(() => useAuth(), { wrapper })
    await act(async () => {
      await fireAuthState?.('INITIAL_SESSION', { user: { id: 'u1' } })
      await fireAuthState?.('SIGNED_OUT', null)
      await flushAuthEvents()
    })
    expect(forgetSettingsUser).toHaveBeenCalled()
  })
})

describe('アカウント削除（Issue #348）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.socialLoginInitialize.mockResolvedValue(undefined)
    mocks.onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    })
  })

  it('削除のあと、端末に残ったログインの情報も消す（読み込み直してもログインしたままにならない）', async () => {
    const { supabase } = await import('../lib/supabase')
    const { deleteAccount } = await import('../lib/db')
    vi.mocked(deleteAccount).mockResolvedValueOnce(undefined)
    vi.mocked(supabase.auth.signOut).mockResolvedValueOnce({ error: null })

    const { result } = renderHook(() => useAuth(), { wrapper })
    await act(async () => { await result.current.deleteAccount() })

    // アカウントはもうないので、サーバーにはたずねず端末の分だけを消す
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(result.current.user).toBeNull()
  })

  it('削除に失敗したときは、ログインの情報を消さない', async () => {
    const { supabase } = await import('../lib/supabase')
    const { deleteAccount } = await import('../lib/db')
    vi.mocked(deleteAccount).mockRejectedValueOnce(new Error('fail'))

    const { result } = renderHook(() => useAuth(), { wrapper })
    await act(async () => { await expect(result.current.deleteAccount()).rejects.toThrow('fail') })

    expect(supabase.auth.signOut).not.toHaveBeenCalled()
  })
})
