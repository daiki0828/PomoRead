import { useState } from 'react'
import type { Book, ReadingNote, Session } from '../types'
import type { Celebration } from '../lib/celebrations'
import CelebrationModal from './CelebrationModal'
import BookReflection from './BookReflection'

// お祝いの画面と、読了のお祝いから開く感想の画面（Issue #275）。App から切り出して、流れをテストできるようにする

interface Props {
  celebration: Celebration | null
  /** チュートリアルの間などは、どちらも出さない */
  hidden: boolean
  books: Book[]
  sessions: Session[]
  notes: ReadingNote[]
  onDismiss: () => void
  onUpdateBook: (book: Book) => void
}

export default function CelebrationLayer({ celebration, hidden, books, sessions, notes, onDismiss, onUpdateBook }: Props) {
  const [reflectionBookId, setReflectionBookId] = useState<string | null>(null)
  // 本が消されていたら、感想の画面は出さない
  const reflectionBook = reflectionBookId ? books.find(b => b.id === reflectionBookId) : undefined
  if (hidden) return null
  return (
    <>
      {celebration && !reflectionBook && (
        <CelebrationModal
          key={JSON.stringify(celebration)}
          celebration={celebration}
          onClose={onDismiss}
          // お祝いは閉じずに隠すだけにして、感想の画面を閉じたら戻す（戻ってから共有できるように）
          onWriteReflection={celebration.kind === 'book' ? () => setReflectionBookId(celebration.bookId) : undefined}
        />
      )}
      {reflectionBook && (
        <BookReflection
          book={reflectionBook}
          sessions={sessions}
          notes={notes}
          onSave={memo => onUpdateBook({ ...reflectionBook, memo })}
          onClose={() => setReflectionBookId(null)}
        />
      )}
    </>
  )
}
