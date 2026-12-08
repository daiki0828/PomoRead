// 通信などの操作に時間切れを付ける（Issue #165）。
// 時間切れになっても、元の操作は止まらずに続くことがある（Supabase の通信は途中で取り消せないため）。

export class TimeoutError extends Error {
  constructor(message = '時間切れになりました') {
    super(message)
    this.name = 'TimeoutError'
  }
}

/** 決まった時間内に終わらなければ、TimeoutError で失敗にする */
export function withTimeout<T>(promise: PromiseLike<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError()), ms)
    Promise.resolve(promise).then(
      v => { clearTimeout(timer); resolve(v) },
      e => { clearTimeout(timer); reject(e) },
    )
  })
}

/** 失敗したときに画面に出す文 */
export function errorText(e: unknown): string {
  if (e instanceof TimeoutError) {
    return '時間がかかっています。通信の状態を確かめて、もう一度お試しください'
  }
  return 'うまくいきませんでした。もう一度お試しください'
}

/** 通信を待つ時間のめやす */
export const TIMEOUT_MS = 15000
