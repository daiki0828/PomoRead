// iPhone・iPad のアプリ（Capacitor）の中で動いているか。ブラウザで開いたときは false
export const isNativeApp = (): boolean =>
  (globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() === true
