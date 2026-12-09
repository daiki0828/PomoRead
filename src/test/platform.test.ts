import { describe, it, expect, afterEach } from 'vitest'
import { isNativeApp } from '../lib/platform'

const w = window as unknown as { Capacitor?: unknown }

afterEach(() => { delete w.Capacitor })

// タブの置き場所を決めるのに使う。ブラウザでは上、iPhone・iPad のアプリでは下
describe('アプリの中で動いているかの判定', () => {
  it('ブラウザで開いたとき（Capacitor がない）は、アプリではない', () => {
    expect(isNativeApp()).toBe(false)
  })

  it('Capacitor があっても、ブラウザ扱い（isNativePlatform が false）ならアプリではない', () => {
    w.Capacitor = { isNativePlatform: () => false }
    expect(isNativeApp()).toBe(false)
  })

  it('iPhone・iPad のアプリの中では、アプリと判定する', () => {
    w.Capacitor = { isNativePlatform: () => true }
    expect(isNativeApp()).toBe(true)
  })
})
