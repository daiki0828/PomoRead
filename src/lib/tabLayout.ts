// タブの帯の出し方を決める小さな決まり（Issue #202）
import type { Tab } from '../components/TabBar'

/** ブラウザは上のタブ、アプリは下の Web の帯、アプリで本物のタブバーを使えるときは Web の帯を出さない */
export function tabBarKind(nativeApp: boolean, nativeBarActive: boolean): 'top' | 'bottom' | 'native' {
  if (!nativeApp) return 'top'
  return nativeBarActive ? 'native' : 'bottom'
}

/** 管理を開いたまま管理者でなくなったら（ログアウトなど）、タイマーに戻す */
export function tabForRole(tab: Tab, isAdmin: boolean): Tab {
  return tab === 'admin' && !isAdmin ? 'timer' : tab
}
