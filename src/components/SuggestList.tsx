import { Fragment, useCallback, useState, type ReactNode, type KeyboardEvent } from 'react'
import { isImeKey } from '../lib/ime'

/** 入力欄の下に出すサジェストの状態と、矢印キー・Enter・Escape の扱い */
export function useSuggest<T>() {
  const [items, setItems] = useState<T[]>([])
  const [active, setActive] = useState(-1)

  const show = useCallback((list: T[]) => { setItems(list); setActive(-1) }, [])
  const clear = useCallback(() => { setItems([]); setActive(-1) }, [])
  /** 一覧を入れかえる。選んでいる行は、同じ位置に行があれば残す（下に行を足したときに選び直しにならないように） */
  const replace = useCallback((list: T[]) => {
    setItems(list)
    setActive(i => (i < list.length ? i : -1))
  }, [])

  /** キーを扱ったら true。候補が出ていないときは何もしない。変換中のキー（変換を確定する Enter を含む）は、扱ったことにして何もしない */
  const handleKey = (e: KeyboardEvent, pick: (item: T) => void, onEnter?: () => void): boolean => {
    if (isImeKey(e)) return true
    if (items.length === 0) return false
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive(i => Math.min(i + 1, items.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive(i => Math.max(i - 1, -1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (active >= 0) pick(items[active])
      else { clear(); onEnter?.() }
    } else if (e.key === 'Escape') {
      clear()
    } else {
      return false
    }
    return true
  }

  return { items, active, show, clear, replace, handleKey }
}

interface Props<T> {
  items: T[]
  active: number
  onPick: (item: T) => void
  render: (item: T) => ReactNode
  /** 組の名前。前の候補と変わるところに見出しを出す */
  groupOf?: (item: T) => string
  /** 一覧のいちばん下に出す注記（候補がなくても、これがあれば一覧を出す） */
  footer?: ReactNode
}

export function SuggestList<T>({ items, active, onPick, render, groupOf, footer }: Props<T>) {
  if (items.length === 0 && !footer) return null
  // 注記（「探しています…」など）は選べる行ではないので、一覧（listbox）の外に出し、変わったら読み上げる（Issue #250）
  return (
    <div className="suggest-list">
      {items.length > 0 && (
        <ul className="suggest-options" role="listbox">
          {items.map((item, i) => {
            const group = groupOf?.(item)
            return (
              <Fragment key={i}>
                {group && group !== (i > 0 ? groupOf?.(items[i - 1]) : undefined) && (
                  <li className="suggest-group" role="presentation">{group}</li>
                )}
                <li
                  role="option"
                  aria-selected={i === active}
                  className={`suggest-item${i === active ? ' active' : ''}`}
                  // 押した瞬間に入力欄のフォーカスが外れて一覧が消えないよう、mousedown で選ぶ
                  onMouseDown={e => { e.preventDefault(); onPick(item) }}
                >
                  {render(item)}
                </li>
              </Fragment>
            )
          })}
        </ul>
      )}
      {footer && <div className="suggest-footer" role="status">{footer}</div>}
    </div>
  )
}

/** 著者名・出版社の欄の候補: 名前そのものか、その名前の本 */
export type NameOrBook<B> = { kind: 'name'; name: string } | { kind: 'book'; book: B }

export function nameOrBookItems<B>(names: string[], books: B[]): NameOrBook<B>[] {
  return [
    ...names.map(name => ({ kind: 'name' as const, name })),
    ...books.map(book => ({ kind: 'book' as const, book })),
  ]
}
