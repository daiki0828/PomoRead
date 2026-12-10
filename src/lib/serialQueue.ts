// 保存の順番を守るための小さな道具（Issue #223 のレビューで足した）

/**
 * 渡した処理を 1 つずつ順に動かす。前の処理が終わる（失敗も含む）まで、次は始めない。
 * 同じ本や記録への保存が、通信の速さで前後して古い値で上書きされないようにする
 */
export function createSerialQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve()
  return <T>(task: () => Promise<T>) => {
    const run = tail.then(task, task)
    tail = run.catch(() => undefined)
    return run
  }
}

/** いくつかの保存を、ひとつが失敗してもすべて送る。全部終わってから、最初の失敗を伝える */
export async function settleAll(tasks: (() => Promise<unknown>)[]): Promise<void> {
  const results = await Promise.allSettled(tasks.map(t => t()))
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
  if (failed) throw failed.reason
}
