// iPhone アプリの本物のタブバー（iOS の UITabBar）とやりとりする窓口（Issue #202）。
// iPhone 側は ios/App/App/NativeTabBarPlugin.swift。名前・引数・戻り値のキーをそろえること。
import { Capacitor, registerPlugin } from '@capacitor/core'
import type { Tab } from '../components/TabBar'
import type { Theme } from '../App'

/** タブの左右の位置（Web の画面の左はしからの CSS ピクセル） */
export interface TabFrame { tab: Tab; left: number; width: number }

export interface NativeTabBarState {
  tab: Tab
  timerRunning: boolean
  isAdmin: boolean
  feedbackUnread: number
  theme: Theme
}

export interface NativeTabBarPlugin {
  isAvailable(): Promise<{ available: boolean }>
  setState(s: NativeTabBarState): Promise<void>
  setVisible(o: { visible: boolean }): Promise<void>
  setInteractive(o: { interactive: boolean }): Promise<void>
  getTabFrames(): Promise<{ frames: TabFrame[] }>
  getHeight(): Promise<{ height: number }>
  addListener(e: 'tabSelected', cb: (d: { tab: Tab }) => void): Promise<{ remove(): Promise<void> }>
}

export const NativeTabBar = registerPlugin<NativeTabBarPlugin>('NativeTabBar')

/** iPhone アプリで、本物のタブバーが使えるか（iOS 26 以上で、プラグインが入っている版） */
export async function isNativeTabBarAvailable(): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'ios') return false
  try {
    const { available } = await NativeTabBar.isAvailable()
    return available === true
  } catch {
    // プラグインの入っていない古い版のアプリでは、ここで失敗する
    return false
  }
}
