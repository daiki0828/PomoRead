import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js'
const isNative = () => (window as any).Capacitor?.isNativePlatform?.() === true
const isAndroid = () => (window as any).Capacitor?.getPlatform?.() === 'android'
import { supabase } from '../lib/supabase'
import { migrateLocalDataToSupabase, getMyProfile, deleteAccount } from '../lib/db'
import { forgetSettingsUser, syncSettingsOnLogin } from '../lib/settingsSync'
import { unregisterAdminPush } from '../lib/adminPush'
import type { UserRole } from '../types'
import { APP_URL_SCHEME } from '../lib/constants'

function generateRawNonce(): string {
  const array = new Uint8Array(16)
  crypto.getRandomValues(array)
  return Array.from(array).map(b => b.toString(16).padStart(2, '0')).join('')
}

async function sha256(value: string): Promise<string> {
  const data = new TextEncoder().encode(value)
  const hashBuffer = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(hashBuffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
}

interface AuthContextValue {
  user: User | null
  role: UserRole | null
  loading: boolean
  bannedError: string | null
  clearBannedError: () => void
  signUp: (email: string, password: string) => Promise<string | null>
  signIn: (email: string, password: string) => Promise<string | null>
  signInWithGoogle: () => Promise<string | null>
  signInWithApple: () => Promise<string | null>
  signOut: () => Promise<void>
  deleteAccount: () => Promise<void>
  resetPassword: (email: string) => Promise<string | null>
  passwordRecoveryMode: boolean
  startPasswordRecovery: () => void
  clearPasswordRecoveryMode: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [role, setRole] = useState<UserRole | null>(null)
  const [loading, setLoading] = useState(true)
  const [bannedError, setBannedError] = useState<string | null>(null)
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState(false)
  const socialLoginInitError = useRef<Error | null>(null)

  const startPasswordRecovery = useCallback(() => setPasswordRecoveryMode(true), [])
  const clearPasswordRecoveryMode = () => setPasswordRecoveryMode(false)

  useEffect(() => {
    if (!isNative()) return
    import('@capgo/capacitor-social-login').then(({ SocialLogin }) => {
      SocialLogin.initialize({
        google: {
          iOSClientId: import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '',
          webClientId: import.meta.env.VITE_GOOGLE_SERVER_CLIENT_ID ?? '',
        },
      }).catch((err) => {
        console.error('[SocialLogin] initialize failed:', err)
        socialLoginInitError.current = err instanceof Error ? err : new Error(String(err))
      })
    })
  }, [])

  const clearBannedError = () => setBannedError(null)

  const checkBan = async (userId: string): Promise<boolean> => {
    try {
      const profile = await getMyProfile(userId)
      if (profile?.banned) {
        await supabase.auth.signOut()
        setBannedError('このアカウントは利用が停止されています。')
        return true
      }
      setRole(profile?.role ?? null)
    } catch {
      setRole(null)
    }
    return false
  }

  useEffect(() => {
    let initialDone = false

    const handleAuthEvent = async (event: AuthChangeEvent, session: Session | null) => {
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecoveryMode(true)
        setUser(session?.user ?? null)
        setLoading(false)
        initialDone = true
        return
      }

      const newUser = session?.user ?? null

      if (!initialDone) {
        initialDone = true
        setLoading(false)
        if (newUser) {
          const banned = await checkBan(newUser.id)
          if (!banned) {
            setUser(newUser)
            // 前回送れずに端末に残った記録があれば、起動時にも再挑戦する
            void migrateLocalDataToSupabase(newUser.id).catch(() => {})
            // お祝いのオン・オフとタイマーの長さを、ほかの端末とそろえる（失敗しても端末の値のまま）
            void syncSettingsOnLogin(newUser.id)
          }
        }
        return
      }

      if (newUser) {
        const banned = await checkBan(newUser.id)
        if (!banned) {
          // 未ログイン中の記録を先に送ってから user を設定し、直後の一覧読み込みに含める（最大 5 秒待つ）
          await Promise.race([
            migrateLocalDataToSupabase(newUser.id).catch(() => {}),
            new Promise(resolve => setTimeout(resolve, 5000)),
          ])
          setUser(newUser)
          void syncSettingsOnLogin(newUser.id)
        }
      } else {
        setUser(null)
        setRole(null)
        forgetSettingsUser()
      }
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      // Supabase は内部ロックを保持したままこのコールバックを呼ぶ。ここで Supabase の
      // 呼び出し（checkBan など）を await すると同じロックを待ってデッドロックするので、ロック解放後に処理する
      setTimeout(() => { void handleAuthEvent(event, session) }, 0)
    })

    const timeout = setTimeout(() => {
      if (!initialDone) {
        initialDone = true
        setLoading(false)
      }
    }, 3000)

    return () => {
      subscription.unsubscribe()
      clearTimeout(timeout)
    }
  }, [])

  const signUp = async (email: string, password: string): Promise<string | null> => {
    const { error } = await supabase.auth.signUp({ email, password })
    return error?.message ?? null
  }

  const signIn = async (email: string, password: string): Promise<string | null> => {
    // 時間切れは、ログインの画面（AuthModal）の側で付ける
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return error?.message ?? null
  }

  const signInWithGoogle = async (): Promise<string | null> => {
    try {
      if (isNative()) {
        if (socialLoginInitError.current) {
          return 'Google 認証の初期化に失敗しました（設定を確認してください）'
        }
        // Android は Web クライアント ID、iOS は iOS クライアント ID で認証する
        const android = isAndroid()
        const clientId = (android
          ? import.meta.env.VITE_GOOGLE_SERVER_CLIENT_ID
          : import.meta.env.VITE_GOOGLE_CLIENT_ID) as string | undefined
        if (!clientId) {
          return 'Google ログインが設定されていません'
        }
        // Supabase は生の nonce を SHA-256 して ID トークン内の nonce と照合する
        const rawNonce = generateRawNonce()
        const hashedNonce = await sha256(rawNonce)
        const { SocialLogin } = await import('@capgo/capacitor-social-login')
        const { result } = await SocialLogin.login({
          provider: 'google',
          // Android のプラグインは MainActivity を改造しない限り scopes 指定を拒否する（email / profile は既定で付与される）
          options: android
            ? { nonce: hashedNonce }
            : { scopes: ['email', 'profile'], nonce: hashedNonce },
        })
        if (result.responseType !== 'online') return 'Google ログインに失敗しました'
        const { idToken } = result
        if (!idToken) return 'Google ログインに失敗しました'
        const { error } = await supabase.auth.signInWithIdToken({
          provider: 'google',
          token: idToken,
          nonce: rawNonce,
        })
        return error?.message ?? null
      } else {
        const { error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: window.location.origin },
        })
        return error?.message ?? null
      }
    } catch (e) {
      if (e instanceof Error && /cancel|dismiss|interrupt|USER_CANCELLED/i.test(e.message)) return null
      return e instanceof Error ? e.message : 'Google ログインに失敗しました'
    }
  }

  const signInWithApple = async (): Promise<string | null> => {
    try {
      if (isNative()) {
        const rawNonce = generateRawNonce()
        const hashedNonce = await sha256(rawNonce)
        const { SocialLogin } = await import('@capgo/capacitor-social-login')
        const { result } = await SocialLogin.login({
          provider: 'apple',
          options: {
            scopes: ['name', 'email'],
            nonce: hashedNonce,
          },
        })
        const { idToken } = result
        if (!idToken) return 'Apple ログインに失敗しました'
        const { error } = await supabase.auth.signInWithIdToken({
          provider: 'apple',
          token: idToken,
          nonce: rawNonce,
        })
        return error?.message ?? null
      } else {
        const { error } = await supabase.auth.signInWithOAuth({
          provider: 'apple',
          options: { redirectTo: window.location.origin },
        })
        return error?.message ?? null
      }
    } catch (e) {
      if (e instanceof Error && /cancel|1001|USER_CANCELLED/i.test(e.message)) return null
      if (e instanceof Error && /error 1000\b/.test(e.message)) return 'Apple ログインに失敗しました。しばらくしてから再試行してください。'
      return e instanceof Error ? e.message : 'Apple ログインに失敗しました'
    }
  }

  const signOut = async () => {
    // この端末にログアウトした人あての通知が届かないよう、先に登録を外す（待つのは最大 3 秒）
    await Promise.race([unregisterAdminPush(), new Promise(r => setTimeout(r, 3000))])
    await supabase.auth.signOut()
  }

  const handleDeleteAccount = async () => {
    await deleteAccount()
    // 端末に残ったログインの情報も消す。消さないと、読み込み直したときにその情報で
    // 消したアカウントにログインしたままの表示になる（Issue #348）。
    // アカウントはもうないので、サーバーにはたずねず端末の分だけを消す（失敗しても先へ進む）
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
    setUser(null)
    setRole(null)
  }

  const resetPassword = async (email: string): Promise<string | null> => {
    const redirectTo = isNative()
      ? APP_URL_SCHEME
      : window.location.origin
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo })
    return error?.message ?? null
  }

  return (
    <AuthContext.Provider value={{ user, role, loading, bannedError, clearBannedError, signUp, signIn, signInWithGoogle, signInWithApple, signOut, deleteAccount: handleDeleteAccount, resetPassword, passwordRecoveryMode, startPasswordRecovery, clearPasswordRecoveryMode }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
