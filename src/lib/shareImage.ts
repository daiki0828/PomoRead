import { ellipsize, formatMinutes, showBarLabel, type ShareSummary } from './shareStats'
import type { Celebration } from './celebrations'
import type { NoteShareKind } from './noteShare'

const W = 1080
const H = 1350
const FONT = '-apple-system, BlinkMacSystemFont, "Hiragino Sans", "Noto Sans JP", sans-serif'

function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('画像を作れませんでした'))), 'image/png')
  })
}

// アプリのライトの色（src/index.css の :root）
const C = {
  bg: '#F7F7FB',
  surface: '#FFFFFF',
  border: '#E2E1F0',
  text: '#1A1A2E',
  muted: '#6B6B8A',
  accent: '#534AB7',
  accentLight: '#7C75D4',
  accentSoft: '#C9C5F0',
  accentDim: '#EEEDFA',
}
const PAD = 72
const CARD_W = W - PAD * 2
const IN = 48 // カードの内側の余白

function card(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save()
  ctx.shadowColor = 'rgba(83,74,183,0.08)'
  ctx.shadowBlur = 36
  ctx.shadowOffsetY = 8
  ctx.fillStyle = C.surface
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 32); ctx.fill()
  ctx.restore()
  ctx.strokeStyle = C.border
  ctx.lineWidth = 1.5
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 32); ctx.stroke()
}

/** 「5時間20分」のように、数字を大きく、単位を小さく左から並べて描く。描いた幅を返す */
function drawMixed(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, big: number, small: number, color: string): number {
  ctx.textAlign = 'left'
  ctx.fillStyle = color
  let cx = x
  for (const part of value.match(/\d+|\D+/g) ?? []) {
    const isNum = /^\d/.test(part)
    ctx.font = `${isNum ? 800 : 700} ${isNum ? big : small}px ${FONT}`
    ctx.fillText(part, cx, y)
    cx += ctx.measureText(part).width + (isNum ? 4 : 12)
  }
  return cx - x
}

function measureMixed(ctx: CanvasRenderingContext2D, value: string, big: number, small: number): number {
  let w = 0
  for (const part of value.match(/\d+|\D+/g) ?? []) {
    const isNum = /^\d/.test(part)
    ctx.font = `${isNum ? 800 : 700} ${isNum ? big : small}px ${FONT}`
    w += ctx.measureText(part).width + (isNum ? 4 : 12)
  }
  return w
}

function text(ctx: CanvasRenderingContext2D, t: string, x: number, y: number, size: number, weight: number, color: string, align: CanvasTextAlign = 'left') {
  ctx.textAlign = align
  ctx.fillStyle = color
  ctx.font = `${weight} ${size}px ${FONT}`
  ctx.fillText(t, x, y)
}

function pill(ctx: CanvasRenderingContext2D, t: string, right: number, baseline: number, size: number, fg: string, bg: string): number {
  ctx.font = `600 ${size}px ${FONT}`
  const w = ctx.measureText(t).width + size * 1.2
  const h = size * 1.75
  ctx.fillStyle = bg
  ctx.beginPath(); ctx.roundRect(right - w, baseline - size * 1.22, w, h, h / 2); ctx.fill()
  text(ctx, t, right - w / 2, baseline, size, 600, fg, 'center')
  return w
}

function drawBars(ctx: CanvasRenderingContext2D, s: ShareSummary, left: number, top: number, cardW: number, h: number) {
  const x0 = left + IN
  const w = cardW - IN * 2
  const max = Math.max(1, ...s.bars.map(b => b.min))
  text(ctx, s.period === 'year' ? '月ごとの読書時間' : '日ごとの読書時間', x0, top + 62, 28, 600, C.text)
  text(ctx, `いちばん長い${s.period === 'year' ? '月' : '日'} ${formatMinutes(max)}`, x0 + w, top + 62, 24, 500, C.muted, 'right')

  const chartTop = top + 100
  const baseY = top + h - 76
  const chartH = baseY - chartTop
  ctx.strokeStyle = C.border
  ctx.lineWidth = 2
  ctx.beginPath(); ctx.moveTo(x0, baseY + 1); ctx.lineTo(x0 + w, baseY + 1); ctx.stroke()

  const n = s.bars.length
  const slot = w / n
  const barW = Math.min(56, slot * 0.62)
  s.bars.forEach((b, i) => {
    const last = i === n - 1
    const bh = b.min > 0 ? Math.max(12, (b.min / max) * chartH) : 6
    const x = x0 + slot * i + (slot - barW) / 2
    ctx.fillStyle = b.min === 0 ? C.accentDim : last ? C.accent : C.accentSoft
    ctx.beginPath(); ctx.roundRect(x, baseY - bh, barW, bh, [Math.min(10, barW / 2), Math.min(10, barW / 2), 0, 0]); ctx.fill()
    if (showBarLabel(s.period, i, n)) text(ctx, b.label, x + barW / 2, baseY + 44, 24, last ? 700 : 500, last ? C.accent : C.muted, 'center')
  })
}

export type ImageShape = 'portrait' | 'landscape'

function newCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('画像を作れませんでした')
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, w, h)
  return { canvas, ctx }
}

/** 左上のアプリのマークと名前。baseline は名前の文字の下の線 */
function brand(ctx: CanvasRenderingContext2D, x: number, baseline: number) {
  ctx.fillStyle = C.accent
  ctx.beginPath(); ctx.roundRect(x, baseline - 37, 48, 48, 14); ctx.fill()
  ctx.strokeStyle = '#FFFFFF'
  ctx.lineWidth = 4.5
  ctx.beginPath(); ctx.arc(x + 24, baseline - 13, 10, 0, Math.PI * 2); ctx.stroke()
  text(ctx, 'PomoRead', x + 64, baseline, 36, 800, C.accent)
}

/** 集中した時間の紫のカード */
function hero(ctx: CanvasRenderingContext2D, s: ShareSummary, x: number, y: number, w: number, h: number, baseBig: number) {
  purpleCard(ctx, x, y, w, h)
  text(ctx, '集中した時間', x + IN, y + 66, 28, 600, 'rgba(255,255,255,0.85)')
  const countText = `${s.sessionCount}回の集中`
  ctx.font = `700 32px ${FONT}`
  const room = w - IN * 2 - ctx.measureText(countText).width - 32
  // 時間が長くて右の回数に重なりそうなら、数字を小さくする
  let big = baseBig
  while (big > 36 && measureMixed(ctx, formatMinutes(s.totalMin), big, big * 0.42) > room) big -= 8
  const base = y + h - 40
  drawMixed(ctx, formatMinutes(s.totalMin), x + IN - 4, base, big, big * 0.42, '#FFFFFF')
  text(ctx, countText, x + w - IN, base, 32, 700, 'rgba(255,255,255,0.9)', 'right')
}

/** 数字と名前の白いカードを横に 2 つ並べる */
function boxes(ctx: CanvasRenderingContext2D, items: [string, string][], x: number, y: number, w: number, h: number, gap: number) {
  const boxW = (w - gap) / 2
  items.forEach(([value, label], i) => {
    const bx = x + (boxW + gap) * i
    card(ctx, bx, y, boxW, h)
    text(ctx, label, bx + IN, y + 54, 26, 600, C.muted)
    // 数字のない値（「すべて達成」など）は、ふつうの太字で描く
    if (/\d/.test(value)) drawMixed(ctx, value, bx + IN - 2, y + 122, 64, 30, C.text)
    else text(ctx, value, bx + IN, y + 118, 48, 800, C.text)
  })
}

/** 読み終えた本・連続日数の 2 つのカード */
function statBoxes(ctx: CanvasRenderingContext2D, s: ShareSummary, x: number, y: number, w: number, h: number, gap: number) {
  boxes(ctx, [[`${s.finishedBooks}冊`, '読み終えた本'], [`${s.streak}日`, '連続で読書']], x, y, w, h, gap)
}

/** 紫のグラデーションのカード（飾りの円つき） */
function purpleCard(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const grad = ctx.createLinearGradient(x, y, x + w, y + h)
  grad.addColorStop(0, C.accentLight)
  grad.addColorStop(1, C.accent)
  ctx.save()
  ctx.shadowColor = 'rgba(83,74,183,0.25)'
  ctx.shadowBlur = 40
  ctx.shadowOffsetY = 12
  ctx.fillStyle = grad
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 36); ctx.fill()
  ctx.restore()
  ctx.save()
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 36); ctx.clip()
  ctx.fillStyle = 'rgba(255,255,255,0.07)'
  ctx.beginPath(); ctx.arc(x + w - 40, y + 30, Math.max(150, h * 0.7), 0, Math.PI * 2); ctx.fill()
  ctx.restore()
}

const NO_LINE_START = '）)」』】、。，．・ー！？!?'

/** 文字を幅 maxW で折り返す。maxLines を超える分は最後の行を「…」で切る */
function wrapLines(ctx: CanvasRenderingContext2D, t: string, maxW: number, maxLines: number): string[] {
  const chars = Array.from(t)
  const lines: string[] = []
  let cur = ''
  for (let i = 0; i < chars.length; i++) {
    // 閉じかっこや句読点は、行の頭に来ないように前の行に残す
    if (cur && ctx.measureText(cur + chars[i]).width > maxW && !NO_LINE_START.includes(chars[i])) {
      if (lines.length === maxLines - 1) {
        const measure = (u: string) => ctx.measureText(u).width
        lines.push(ellipsize(chars.slice(i - Array.from(cur).length).join(''), maxW, measure))
        return lines
      }
      lines.push(cur)
      cur = ''
    }
    cur += chars[i]
  }
  if (cur) lines.push(cur)
  return lines
}

const BOOK_LINE_H = 58
const BOOK_FIRST = 112
const booksCardH = (lines: number) => BOOK_FIRST + BOOK_LINE_H * (lines - 1) + 44

/** 高さ space に入る本の行の数を決める。入らない分は「ほか N 冊」の 1 行にまとめる */
function fitBooks(s: ShareSummary, space: number): { shown: number; rest: number; lines: number } {
  const total = s.books.length + s.moreBooks
  const maxLines = Math.floor((space - BOOK_FIRST - 44) / BOOK_LINE_H) + 1
  let shown = Math.min(s.books.length, Math.max(0, maxLines))
  if (shown < total && shown === maxLines) shown = Math.max(1, maxLines - 1)
  if (maxLines < 1) shown = 0
  const rest = total - shown
  return { shown, rest, lines: shown > 0 ? shown + (rest > 0 ? 1 : 0) : 0 }
}

/** 読んだ本のカード */
function booksCard(ctx: CanvasRenderingContext2D, s: ShareSummary, x: number, y: number, w: number, fit: { shown: number; rest: number; lines: number }, h = booksCardH(fit.lines)) {
  card(ctx, x, y, w, h)
  text(ctx, '読んだ本', x + IN, y + 58, 28, 600, C.text)
  s.books.slice(0, fit.shown).forEach((title, i) => {
    const base = y + BOOK_FIRST + i * BOOK_LINE_H
    // 番号の丸
    ctx.fillStyle = C.accentDim
    ctx.beginPath(); ctx.arc(x + IN + 18, base - 11, 18, 0, Math.PI * 2); ctx.fill()
    text(ctx, `${i + 1}`, x + IN + 18, base - 2, 22, 800, C.accent, 'center')
    let right = x + w - IN
    if (s.booksFinished[i]) right -= pill(ctx, '読了', right, base - 2, 22, '#FFFFFF', C.accent) + 16
    ctx.font = `600 32px ${FONT}`
    const measure = (t: string) => ctx.measureText(t).width
    const left = x + IN + 52
    // かっこは残して、タイトルだけを短くする
    text(ctx, quotedTitle(title, right - left, measure), left - 10, base, 32, 600, C.text)
  })
  if (fit.rest > 0) text(ctx, `ほか ${fit.rest} 冊`, x + IN + 52, y + BOOK_FIRST + fit.shown * BOOK_LINE_H, 28, 500, C.muted)
}

/** ふり返りの画像を描く。縦長は 1080 × 1350（Instagram など）、横長は 1600 × 900（X など） */
export async function drawSummaryImage(s: ShareSummary, shape: ImageShape = 'portrait'): Promise<Blob> {
  return shape === 'landscape' ? drawLandscape(s) : drawPortrait(s)
}

/** 横長（1600 × 900）。左に題と時間、右に棒グラフと本 */
async function drawLandscape(s: ShareSummary): Promise<Blob> {
  const LW = 1600
  const LH = 900
  const pad = 64
  const gap = 24
  const { canvas, ctx } = newCanvas(LW, LH)
  const leftW = 640
  const rightX = pad + leftW + 32
  const rightW = LW - pad - rightX

  brand(ctx, pad, 107)
  pill(ctx, s.rangeText, LW - pad, 105, 26, C.accent, C.accentDim)
  text(ctx, `${s.label}の読書`, pad, 222, 60, 800, C.text)

  const top = 262
  const bottom = LH - 104
  const boxH = 150
  const hasBars = s.bars.length > 0
  // 右の列は、左の題の行にそろえて上から始める
  let y = 150
  if (hasBars) {
    // 左: 時間と数。右: 棒グラフと本
    const heroH = bottom - top - boxH - gap
    hero(ctx, s, pad, top, leftW, heroH, 128)
    statBoxes(ctx, s, pad, top + heroH + gap, leftW, boxH, gap)
    const barsH = 300
    card(ctx, rightX, y, rightW, barsH)
    drawBars(ctx, s, rightX, y, rightW, barsH)
    y += barsH + gap
  } else {
    // 棒グラフのない今日は、左を時間だけにして、数を右の上に移す
    hero(ctx, s, pad, top, leftW, bottom - top, 150)
    statBoxes(ctx, s, rightX, y, rightW, boxH, gap)
    y += boxH + gap
  }
  const space = bottom - y
  const fit = fitBooks(s, space)
  if (fit.lines > 0) booksCard(ctx, s, rightX, y, rightW, fit, space)

  text(ctx, '#PomoRead  ·  pomoread.com', LW - pad, LH - 50, 26, 500, C.muted, 'right')
  return await toPng(canvas)
}

/** 縦長（1080 × 1350）。上から題・時間・棒グラフ・数・本 */
async function drawPortrait(s: ShareSummary): Promise<Blob> {
  const { canvas, ctx } = newCanvas(W, H)
  brand(ctx, PAD, 107)
  pill(ctx, s.rangeText, W - PAD, 105, 26, C.accent, C.accentDim)

  // 先に高さを決める。中身が少ない（今日など）ときは、時間のカードを大きくし、残りは上下にならす
  const gap = 24
  const barsH = s.bars.length > 0 ? 300 : 0
  const boxH = 150
  const top = 160
  const bottom = H - 120
  const titleH = 108 // 「〇〇の読書」の行
  const fixed = titleH + (barsH ? barsH + gap : 0) + boxH + gap
  const minHero = 216
  const fit = fitBooks(s, bottom - top - fixed - minHero - gap)
  const booksBlock = fit.lines > 0 ? booksCardH(fit.lines) + gap : 0
  const spare = Math.max(0, bottom - top - fixed - minHero - booksBlock)
  const grow = Math.min(spare, 140)
  const heroH = minHero + grow
  const offset = Math.floor((spare - grow) / 2)

  let y = top + offset
  text(ctx, `${s.label}の読書`, PAD, y + 68, 64, 800, C.text)
  y += titleH
  hero(ctx, s, PAD, y, CARD_W, heroH, 120 + Math.round(grow / 140 * 40))
  y += heroH + 28

  if (barsH) {
    card(ctx, PAD, y, CARD_W, barsH)
    drawBars(ctx, s, PAD, y, CARD_W, barsH)
    y += barsH + gap
  }
  statBoxes(ctx, s, PAD, y, CARD_W, boxH, gap)
  y += boxH + gap
  if (fit.lines > 0) booksCard(ctx, s, PAD, y, CARD_W, fit)

  text(ctx, '#PomoRead  ·  pomoread.com', W / 2, H - 60, 26, 500, C.muted, 'center')
  return await toPng(canvas)
}

const MILESTONE_NEXT: Record<number, number | null> = { 7: 30, 30: 100, 100: 365, 365: null }

/** お祝いの画像（1080 × 1350 の PNG）を描く。ふり返りの画像と同じ、アプリの色とカードの形 */
export async function drawCelebrationImage(c: Celebration): Promise<Blob> {
  const { canvas, ctx } = newCanvas(W, H)
  brand(ctx, PAD, 107)
  pill(ctx, c.kind === 'book' ? '読了' : c.kind === 'goal' ? '今日の目標' : '連続記録', W - PAD, 105, 26, C.accent, C.accentDim)

  const gap = 24
  const boxH = 150
  const heroH = 640
  // 題・紫のカード・2 つのカードを、上下のまんなかにそろえる
  const blockH = 108 + heroH + gap + boxH
  let y = 160 + Math.floor((H - 120 - 160 - blockH) / 2)

  if (c.kind === 'book') {
    text(ctx, '本を読み終えました', PAD, y + 68, 64, 800, C.text)
    y += 108
    purpleCard(ctx, PAD, y, CARD_W, heroH)
    text(ctx, '読み終えた本', PAD + IN, y + 66, 28, 600, 'rgba(255,255,255,0.85)')
    ctx.font = `800 76px ${FONT}`
    const lines = wrapLines(ctx, `『${c.title}』`, CARD_W - IN * 2, 3)
    // 本の名前を、カードの上下のまんなかに置く
    const lineH = 104
    const startY = y + 96 + (heroH - 96 - lines.length * lineH) / 2 + 76
    lines.forEach((line, i) => text(ctx, line, PAD + IN - 6, startY + i * lineH, 76, 800, '#FFFFFF'))
    y += heroH + gap
    boxes(ctx, [[formatMinutes(c.totalMin), '集中した時間'], [`${c.sessionCount}回`, '集中の回数']], PAD, y, CARD_W, boxH, gap)
  } else if (c.kind === 'goal') {
    // 今日の目標（#224）。連続日数の画像と同じ配置で、大きく今日の回数を出す
    text(ctx, '今日の目標を達成', PAD, y + 68, 64, 800, C.text)
    y += 108
    purpleCard(ctx, PAD, y, CARD_W, heroH)
    text(ctx, '今日の集中', PAD + IN, y + 66, 28, 600, 'rgba(255,255,255,0.85)')
    const value = `${c.count}回`
    const w = measureMixed(ctx, value, 300, 110)
    drawMixed(ctx, value, PAD + (CARD_W - w) / 2, y + heroH / 2 + 130, 300, 110, '#FFFFFF')
    text(ctx, 'おめでとうございます', PAD + CARD_W / 2, y + heroH - 56, 36, 700, 'rgba(255,255,255,0.9)', 'center')
    y += heroH + gap
    boxes(ctx, [[`${c.goal}回`, '今日の目標'], [formatMinutes(c.totalMin), '集中した時間']], PAD, y, CARD_W, boxH, gap)
  } else {
    text(ctx, '連続読書の記録', PAD, y + 68, 64, 800, C.text)
    y += 108
    purpleCard(ctx, PAD, y, CARD_W, heroH)
    text(ctx, '連続で読書', PAD + IN, y + 66, 28, 600, 'rgba(255,255,255,0.85)')
    const value = `${c.days}日`
    const w = measureMixed(ctx, value, 300, 110)
    drawMixed(ctx, value, PAD + (CARD_W - w) / 2, y + heroH / 2 + 130, 300, 110, '#FFFFFF')
    text(ctx, 'おめでとうございます', PAD + CARD_W / 2, y + heroH - 56, 36, 700, 'rgba(255,255,255,0.9)', 'center')
    y += heroH + gap
    const [, m, d] = c.startDate.split('-').map(Number)
    const next = MILESTONE_NEXT[c.days]
    boxes(ctx, [[`${m}月${d}日`, '読み始めた日'], [next ? `${next}日` : 'すべて達成', '次の目標']], PAD, y, CARD_W, boxH, gap)
  }

  text(ctx, '#PomoRead  ·  pomoread.com', W / 2, H - 60, 26, 500, C.muted, 'center')
  return await toPng(canvas)
}

// ---- 読書メモの画像（Issue #274）----

/** メモの言葉の字の大きさ。大きい順に試し、全部が収まるいちばん大きい字を使う */
export const NOTE_SIZES = [72, 60, 48, 40] as const
const NOTE_LINE_H = 1.5

/**
 * 1 つの段落を幅 maxW で折り返す。閉じかっこや句読点は行の頭に来ないよう、前の字といっしょに次の行へ送る
 * （前の行にはみ出させると、カードの外に字が出るため）
 */
function wrapParagraph(t: string, maxW: number, size: number, measure: (s: string, size: number) => number): string[] {
  const lines: string[] = []
  let cur: string[] = []
  for (const ch of Array.from(t)) {
    if (cur.length > 0 && measure(cur.join('') + ch, size) > maxW) {
      // 行の頭に来てはいけない字なら、前の行の終わりの字（それも句読点ならさらに前の字まで）を次の行へ送る
      let carry = 0
      if (NO_LINE_START.includes(ch)) {
        carry = 1
        while (carry < cur.length - 1 && NO_LINE_START.includes(cur[cur.length - carry])) carry++
        if (carry >= cur.length) carry = 0
      }
      lines.push(cur.slice(0, cur.length - carry).join(''))
      cur = cur.slice(cur.length - carry)
    }
    cur.push(ch)
  }
  lines.push(cur.join(''))
  return lines
}

/**
 * 言葉を幅 maxW・高さ maxH に収める字の大きさと行を決める。行の高さは字の 1.5 倍、改行は段落の区切り。
 * いちばん小さい字でも入らなければ、入る行数まで残して最後の行の終わりを「…」にする
 */
/** 本の名前を『』で囲む。入らなければ名前だけを切り、閉じかっこ 』は残す（#280） */
export function quotedTitle(title: string, maxW: number, measure: (s: string) => number): string {
  return `『${ellipsize(title, maxW - measure('『』'), measure)}』`
}

export function fitText(t: string, maxW: number, maxH: number, measure: (s: string, size: number) => number): { size: number; lines: string[] } {
  const paragraphs = t.split('\n')
  for (const size of NOTE_SIZES) {
    const maxLines = Math.max(1, Math.floor(maxH / (size * NOTE_LINE_H)))
    const lines = paragraphs.flatMap(p => wrapParagraph(p, maxW, size, measure))
    if (lines.length <= maxLines || size === NOTE_SIZES[NOTE_SIZES.length - 1]) {
      if (lines.length <= maxLines) return { size, lines }
      const kept = lines.slice(0, maxLines - 1)
      const rest = lines.slice(maxLines - 1).join('')
      kept.push(ellipsize(rest, maxW, s => measure(s, size)))
      return { size, lines: kept }
    }
  }
  return { size: NOTE_SIZES[0], lines: [] }
}

export interface NoteCard {
  kind: NoteShareKind
  text: string
  page?: number
  title: string
  author: string
}

/** 読書メモの画像。縦長 1080 × 1350・横長 1600 × 900。紫のカードに引用か一言、その下に本の名前と著者 */
export async function drawNoteImage(card: NoteCard, shape: ImageShape = 'portrait'): Promise<Blob> {
  const wide = shape === 'landscape'
  const cw = wide ? 1600 : W
  const ch = wide ? 900 : H
  const pad = wide ? 64 : PAD
  const { canvas, ctx } = newCanvas(cw, ch)
  brand(ctx, pad, 107)
  pill(ctx, '読書メモ', cw - pad, 105, 26, C.accent, C.accentDim)

  const cardW = cw - pad * 2
  const cardH = wide ? 490 : 820
  // カードとその下の本の名前・著者のまとまりを、上のマークと下の文字のあいだの上下のまんなかに置く
  const blockH = cardH + (wide ? 70 + 48 : 84 + 56)
  const top = 150
  const bottom = ch - (wide ? 90 : 110)
  const cardY = Math.max(top, Math.round(top + (bottom - top - blockH) / 2))
  purpleCard(ctx, pad, cardY, cardW, cardH)
  text(ctx, card.kind === 'quote' ? '本の言葉' : 'ひとこと', pad + IN, cardY + 66, 28, 600, 'rgba(255,255,255,0.85)')

  const areaTop = cardY + 110
  const areaH = cardH - 110 - 56
  const maxW = cardW - IN * 2
  const measure = (s: string, size: number) => {
    ctx.font = `700 ${size}px ${FONT}`
    return ctx.measureText(s).width
  }
  const words = card.kind === 'quote' ? `「${card.text}」` : card.text
  const fit = fitText(words, maxW, areaH, measure)
  const lineH = fit.size * NOTE_LINE_H
  // 行のまとまりを、言葉の場所の上下のまんなかに置く
  const startY = areaTop + (areaH - fit.lines.length * lineH) / 2 + fit.size
  fit.lines.forEach((line, i) => text(ctx, line, pad + IN, startY + i * lineH, fit.size, 700, '#FFFFFF'))

  // カードの下に、ページ・本の名前・著者
  let y = cardY + cardH + (wide ? 70 : 84)
  ctx.font = `800 40px ${FONT}`
  const title = quotedTitle(card.title, cardW, s => ctx.measureText(s).width)
  text(ctx, title, pad, y, 40, 800, C.text)
  y += wide ? 48 : 56
  const sub = [card.author.trim(), card.kind === 'quote' && card.page !== undefined ? `p.${card.page}` : ''].filter(Boolean).join('  ·  ')
  if (sub) {
    ctx.font = `500 30px ${FONT}`
    text(ctx, ellipsize(sub, cardW, s => ctx.measureText(s).width), pad, y, 30, 500, C.muted)
  }

  text(ctx, '#PomoRead  ·  pomoread.com', cw / 2, ch - (wide ? 44 : 60), 26, 500, C.muted, 'center')
  return await toPng(canvas)
}
