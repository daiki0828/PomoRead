import { useCallback, useEffect, useRef, useState } from 'react'
import type { Book, ReadingNote } from '../types'
import { importShared, shareBookList } from '../lib/shareInbox'
import { clearSharedNotes, isNativeApp, readSharedNotes, removeSharedNotes, writeShareBooks } from '../lib/native'

interface Options {
  loggedIn: boolean
  /**
   * 今の利用者の本棚をサーバーから読めたか。オフライン・時間切れ・利用者が変わった直後は false にする
   * （本棚が本当でないまま取り込むと、本がないと思ってメモを捨ててしまい、共有の画面の本の一覧も空になる）
   */
  ready: boolean
  books: Book[]
  /** 本を足して保存する。サーバーへの保存に失敗したら false（本は本棚から外す） */
  onAddBook: (b: Book) => Promise<boolean>
  onSaveNote: (n: ReadingNote) => void
}

/**
 * iPhone の共有から送られたメモ（Issue #319）。本の一覧を共有の置き場所へ書き出し、
 * 開いたとき・裏から戻ったときに、送られたメモを読書ノートへ取り込む
 */
export function useShareInbox({ loggedIn, ready, books, onAddBook, onSaveNote }: Options): { message: string | null; dismiss: () => void } {
  const [message, setMessage] = useState<string | null>(null)
  const active = loggedIn && ready
  // 取り込みは、いつも最新の本と保存の処理で行う
  const latest = useRef({ active, books, onAddBook, onSaveNote })
  useEffect(() => { latest.current = { active, books, onAddBook, onSaveNote } })
  const running = useRef(false)

  // 本の一覧を書き出す（ログインしていなければ消す。本棚を読めていない間は前の一覧を残す）
  useEffect(() => {
    if (!loggedIn) void writeShareBooks(null)
    else if (ready) void writeShareBooks(shareBookList(books))
  }, [loggedIn, ready, books])

  // ログアウトしたら、まだ取り込んでいないメモも消す（1 台を何人かで使うとき、前の人のメモが次の人の本棚に入らないように）。
  // 開いた直後のログインの確かめ中も loggedIn は false なので、ログインしていた人がログアウトしたときだけ消す
  const wasLoggedIn = useRef(false)
  useEffect(() => {
    if (loggedIn) { wasLoggedIn.current = true; return }
    if (!wasLoggedIn.current) return
    wasLoggedIn.current = false
    void clearSharedNotes()
  }, [loggedIn])

  const runImport = useCallback(async () => {
    if (!latest.current.active || running.current) return
    running.current = true
    try {
      const { notes: items, dropIds, dirty } = await readSharedNotes()
      if (items.length === 0 && !dirty) return
      const { books: now, onAddBook: add, onSaveNote: save } = latest.current
      const { newBooks, notes } = importShared(items, now)
      // 本の保存が終わってから、その本のメモを保存する。保存できなかった本のメモは置き場所に残し、次に開いたときにやり直す
      const failed = new Set<string>()
      for (const b of newBooks) {
        if (!(await add(b))) failed.add(b.id)
      }
      const saved = notes.filter(n => !failed.has(n.bookId))
      saved.forEach(save)
      const keep = new Set(notes.filter(n => failed.has(n.bookId)).map(n => n.id))
      // 保存を頼んだあとで消す（途中で閉じても、同じ id なので二重にはならない）。読めなかった行も消す
      await removeSharedNotes([...items.map(i => i.id).filter(id => !keep.has(id)), ...dropIds])
      const added = newBooks.length - failed.size
      if (saved.length > 0) {
        const extra = added > 0 ? `（本を ${added} 冊足しました。ページ数などは本の画面の「編集」から入れられます）` : ''
        setMessage(`共有から ${saved.length} 件のメモを入れました${extra}`)
      }
    } finally {
      running.current = false
    }
  }, [])

  // 開いたとき（ログインして本棚を読み終えたとき）
  useEffect(() => {
    if (active) void runImport()
  }, [active, runImport])

  // 裏から戻ったとき
  useEffect(() => {
    if (!isNativeApp()) return
    let handle: { remove: () => void } | null = null
    let cleanedUp = false
    import('@capacitor/app').then(({ App }) =>
      App.addListener('appStateChange', ({ isActive }: { isActive: boolean }) => { if (isActive) void runImport() }),
    ).then(h => {
      handle = h
      if (cleanedUp) h.remove()
    }).catch(() => {})
    return () => {
      cleanedUp = true
      handle?.remove()
    }
  }, [runImport])

  // 知らせは 6 秒で消す
  useEffect(() => {
    if (!message) return
    const t = setTimeout(() => setMessage(null), 6000)
    return () => clearTimeout(t)
  }, [message])

  return { message, dismiss: () => setMessage(null) }
}
