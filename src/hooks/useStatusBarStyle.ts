import { useEffect } from 'react'
import { setStatusBarStyle } from '../lib/native'
import type { Theme } from '../App'

/**
 * iPhone アプリのステータスバー（時計・電池の表示）の文字の色を、アプリの明るさの設定に合わせる（Issue #207）。
 * 合わせないと、iPhone 本体がダークのままアプリをライトにしたとき、明るい画面に白い文字が出て読みにくい
 */
export function useStatusBarStyle(theme: Theme): void {
  useEffect(() => { setStatusBarStyle(theme) }, [theme])
}
