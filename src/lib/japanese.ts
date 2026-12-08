import type kuromoji from 'kuromoji'
import { normalize } from '../suggestBooks'
import { SUGGEST_READINGS } from '../data/suggestReadings'

type Tokenizer = kuromoji.Tokenizer<kuromoji.IpadicFeatures>

let tokenizer: Tokenizer | null = null
let loadPromise: Promise<Tokenizer> | null = null

// iPhone・Android のアプリでは辞書（約 18MB）を読み込まない。重く、読み込めないこともあるため（Issue #164）。
// アプリでは、同梱の読み（src/data/suggestReadings.ts）とデータベースに保存された読みで探す
const isNativeApp = () => (globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() === true

function loadTokenizer(): Promise<Tokenizer> {
  if (tokenizer) return Promise.resolve(tokenizer)
  if (isNativeApp()) return Promise.reject(new Error('読み方の辞書はアプリでは使わない'))
  if (loadPromise) return loadPromise
  loadPromise = import('kuromoji').then(({ default: k }) =>
    new Promise<Tokenizer>((resolve, reject) => {
      k.builder({ dicPath: '/dict' }).build((err, built) => {
        if (err) { reject(err); return }
        tokenizer = built
        resolve(built)
      })
    })
  ).catch(err => {
    loadPromise = null
    return Promise.reject(err)
  })
  return loadPromise
}

function katakanaToHiragana(s: string): string {
  return s.replace(/[ァ-ン]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
}

async function toReading(text: string): Promise<string> {
  const t = await loadTokenizer()
  return katakanaToHiragana(
    t.tokenize(text)
      .map((tok: { reading?: string; surface_form: string }) => tok.reading ?? tok.surface_form)
      .join('')
  )
}

// normalized original text → hiragana reading
const readingIndex = new Map<string, string>()

// 読みが増えたことを知らせる相手（入力中の文字でサジェストを出し直すため）
const listeners = new Set<() => void>()

/** 読みの一覧が増えたときに呼ばれる関数を登録する。戻り値を呼ぶと登録を外す */
export function onReadingsUpdated(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export async function buildReadingIndex(texts: string[]): Promise<void> {
  try {
    await loadTokenizer()
  } catch (err) {
    if (!isNativeApp()) console.warn('読み方の辞書を読み込めなかった:', err)
    return
  }
  const before = readingIndex.size
  await Promise.all(
    texts.map(async text => {
      const key = normalize(text)
      if (readingIndex.has(key)) return
      try {
        readingIndex.set(key, await toReading(text))
      } catch {
        // ignore individual failures
      }
    })
  )
  if (readingIndex.size > before) listeners.forEach(l => l())
}

/**
 * 1 つの文字列の読み（ひらがな）を作る。管理画面でサジェストを保存するときに、データベースに入れる読みとして使う。
 * 同梱の読みがあればそれを使い、なければ辞書で作る。作れなければ undefined
 */
export async function readingFor(text: string): Promise<string | undefined> {
  if (SUGGEST_READINGS[text]) return SUGGEST_READINGS[text]
  try {
    await loadTokenizer()
    return await toReading(text)
  } catch {
    return undefined
  }
}

export function getReading(text: string): string | undefined {
  return readingIndex.get(normalize(text))
}
