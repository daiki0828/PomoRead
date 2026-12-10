import { describe, it, expect } from 'vitest'
import { createSerialQueue, settleAll } from '../lib/serialQueue'

describe('保存を 1 つずつ順に送る', () => {
  it('前の保存が終わってから、次の保存を始める', async () => {
    const order: string[] = []
    let releaseFirst = () => {}
    const queue = createSerialQueue()
    const a = queue(() => new Promise<void>(r => { releaseFirst = () => { order.push('a'); r() } }))
    const b = queue(async () => { order.push('b') })
    await Promise.resolve()
    expect(order).toEqual([])
    releaseFirst()
    await Promise.all([a, b])
    expect(order).toEqual(['a', 'b'])
  })

  it('前の保存が失敗しても、次の保存は送る', async () => {
    const queue = createSerialQueue()
    const a = queue(async () => { throw new Error('x') })
    let ran = false
    const b = queue(async () => { ran = true })
    await expect(a).rejects.toThrow('x')
    await b
    expect(ran).toBe(true)
  })
})

describe('いくつかの保存を、ひとつが失敗してもすべて送る', () => {
  it('全部送ってから、最初の失敗を伝える', async () => {
    const done: string[] = []
    await expect(settleAll([
      async () => { done.push('a') },
      async () => { throw new Error('b') },
      async () => { done.push('c') },
    ])).rejects.toThrow('b')
    expect(done).toEqual(['a', 'c'])
  })
})
