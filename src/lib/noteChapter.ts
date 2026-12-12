// 読書メモの章（Issue #229）。保存（db.ts）と画面（BookDetail）で同じ切り方を使う

/** 章の長さの上限（表の制約 reading_notes_chapter_len と同じ。Issue #229） */
export const NOTE_CHAPTER_MAX = 50

/** 章を前後の空白を除いて上限で切る。空なら null */
export function cleanChapter(chapter: string | undefined): string | null {
  const c = [...(chapter ?? '').trim()].slice(0, NOTE_CHAPTER_MAX).join('').trim()
  return c || null
}
