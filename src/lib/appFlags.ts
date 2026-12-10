// アプリの機能を、新しいビルドを出さずにオン・オフするための値（Supabase の app_flags。Issue #202）
import { supabase } from './supabase'
import { withTimeout } from './withTimeout'

/** 読むのを待つ時間。起動を長く止めないように短くする */
const FLAG_TIMEOUT_MS = 3000

/**
 * iPhone アプリで本物のタブバーを使うか。
 * 失敗・時間切れ・行がないときは、安全なほう（使わない）にする
 */
export async function fetchNativeTabBarFlag(): Promise<boolean> {
  try {
    const { data, error } = await withTimeout(
      supabase.from('app_flags').select('enabled').eq('key', 'native_tab_bar').maybeSingle(),
      FLAG_TIMEOUT_MS,
    )
    if (error || !data) return false
    return data.enabled === true
  } catch {
    return false
  }
}
