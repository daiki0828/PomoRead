// メモの入力欄にうすく出す、きっかけの問いかけ（Issue #223）。何を書けばいいか迷うときのため
export const NOTE_PROMPTS = [
  'いちばん印象に残った一文は？',
  'どこで手が止まりましたか？',
  '次に気になっていることは？',
  '新しく知ったことは？',
  '誰かに話したくなったことは？',
] as const

/** 数（開いた回数など）に応じて、問いかけを順に選ぶ */
export function pickNotePrompt(seed: number): string {
  const n = NOTE_PROMPTS.length
  return NOTE_PROMPTS[((Math.trunc(seed) % n) + n) % n]
}
