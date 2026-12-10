import { ellipsize, formatMinutes, type ShareSummary } from './shareStats'
import type { Celebration } from './celebrations'

const W = 1080
const H = 1350
const FONT = '-apple-system, BlinkMacSystemFont, "Hiragino Sans", "Noto Sans JP", sans-serif'

/** 紫のグラデーションと飾りの円を描いた canvas を用意する */
function background(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('画像を作れませんでした')

  const bg = ctx.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#6B62D9')
  bg.addColorStop(1, '#3B3390')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)

  // うすい円の飾り
  ctx.fillStyle = 'rgba(255,255,255,0.06)'
  ctx.beginPath(); ctx.arc(W - 120, 160, 260, 0, Math.PI * 2); ctx.fill()
  ctx.beginPath(); ctx.arc(80, H - 140, 200, 0, Math.PI * 2); ctx.fill()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  return { canvas, ctx }
}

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

function drawBars(ctx: CanvasRenderingContext2D, s: ShareSummary, top: number, h: number) {
  const x0 = PAD + IN
  const w = CARD_W - IN * 2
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
    // 今月は日が多いので、1・5・10…と最後の日だけ書く
    const showLabel = s.period !== 'month' || i === 0 || last || (i + 1) % 5 === 0
    if (showLabel) text(ctx, b.label, x + barW / 2, baseY + 44, 24, last ? 700 : 500, last ? C.accent : C.muted, 'center')
  })
}

/** ふり返りの画像（1080 × 1350 の PNG）を、アプリの画面に合わせた形で描く */
export async function drawSummaryImage(s: ShareSummary): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('画像を作れませんでした')
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, W, H)

  // 上: アプリのマークと名前、右に期間
  ctx.fillStyle = C.accent
  ctx.beginPath(); ctx.roundRect(PAD, 70, 48, 48, 14); ctx.fill()
  ctx.strokeStyle = '#FFFFFF'
  ctx.lineWidth = 4.5
  ctx.beginPath(); ctx.arc(PAD + 24, 94, 10, 0, Math.PI * 2); ctx.stroke()
  text(ctx, 'PomoRead', PAD + 64, 107, 36, 800, C.accent)
  pill(ctx, s.rangeText, W - PAD, 105, 26, C.accent, C.accentDim)

  // 先に高さを決める。中身が少ない（今日など）ときは、時間のカードを大きくし、残りは上下にならす
  const gap = 24
  const barsH = s.bars.length > 0 ? 300 : 0
  const boxH = 150
  const lineH = 58
  const firstLine = 112
  const total = s.books.length + s.moreBooks
  const booksH = (shownLines: number) => firstLine + lineH * (shownLines - 1) + 44
  const top = 160
  const bottom = H - 120
  const titleH = 108 // 「〇〇の読書」の行
  const fixed = titleH + (barsH ? barsH + gap : 0) + boxH + gap
  const minHero = 216
  // 本の行は、入る分だけ（入らない分は「ほか N 冊」）
  const spaceForBooks = bottom - top - fixed - minHero - gap
  const maxLines = Math.floor((spaceForBooks - firstLine - 44) / lineH) + 1
  let shown = Math.min(s.books.length, Math.max(0, maxLines))
  if (shown < total && shown === maxLines) shown = Math.max(1, maxLines - 1)
  const rest = total - shown
  const bookLines = shown > 0 ? shown + (rest > 0 ? 1 : 0) : 0
  const booksBlock = bookLines > 0 ? booksH(bookLines) + gap : 0
  const spare = Math.max(0, bottom - top - fixed - minHero - booksBlock)
  const heroH = minHero + Math.min(spare, 140)
  const offset = Math.floor((spare - Math.min(spare, 140)) / 2)

  let y = top + offset
  text(ctx, `${s.label}の読書`, PAD, y + 68, 64, 800, C.text)
  y += titleH

  // 集中した時間（いちばん目立たせる）
  const heroY = y
  const grad = ctx.createLinearGradient(PAD, heroY, PAD + CARD_W, heroY + heroH)
  grad.addColorStop(0, C.accentLight)
  grad.addColorStop(1, C.accent)
  ctx.save()
  ctx.shadowColor = 'rgba(83,74,183,0.25)'
  ctx.shadowBlur = 40
  ctx.shadowOffsetY = 12
  ctx.fillStyle = grad
  ctx.beginPath(); ctx.roundRect(PAD, heroY, CARD_W, heroH, 36); ctx.fill()
  ctx.restore()
  ctx.save()
  ctx.beginPath(); ctx.roundRect(PAD, heroY, CARD_W, heroH, 36); ctx.clip()
  ctx.fillStyle = 'rgba(255,255,255,0.07)'
  ctx.beginPath(); ctx.arc(PAD + CARD_W - 40, heroY + 30, 150 + (heroH - minHero) / 2, 0, Math.PI * 2); ctx.fill()
  ctx.restore()
  text(ctx, '集中した時間', PAD + IN, heroY + 66, 28, 600, 'rgba(255,255,255,0.85)')
  const countText = `${s.sessionCount}回の集中`
  ctx.font = `700 32px ${FONT}`
  const room = CARD_W - IN * 2 - ctx.measureText(countText).width - 32
  // 時間が長くて右の回数に重なりそうなら、数字を小さくする
  let big = 120 + Math.round((heroH - minHero) / 140 * 40)
  while (big > 64 && measureMixed(ctx, formatMinutes(s.totalMin), big, big * 0.42) > room) big -= 8
  const heroBase = heroY + heroH - 40
  drawMixed(ctx, formatMinutes(s.totalMin), PAD + IN - 4, heroBase, big, big * 0.42, '#FFFFFF')
  text(ctx, countText, PAD + CARD_W - IN, heroBase, 32, 700, 'rgba(255,255,255,0.9)', 'right')
  y = heroY + heroH + 28

  if (barsH) {
    card(ctx, PAD, y, CARD_W, barsH)
    drawBars(ctx, s, y, barsH)
    y += barsH + gap
  }

  // 読み終えた本・連続日数
  const boxW = (CARD_W - gap) / 2
  const boxes: [string, string][] = [[`${s.finishedBooks}冊`, '読み終えた本'], [`${s.streak}日`, '連続で読書']]
  boxes.forEach(([value, label], i) => {
    const x = PAD + (boxW + gap) * i
    card(ctx, x, y, boxW, boxH)
    text(ctx, label, x + IN, y + 54, 26, 600, C.muted)
    drawMixed(ctx, value, x + IN - 2, y + 122, 64, 30, C.text)
  })
  y += boxH + gap

  // 読んだ本
  if (bookLines > 0) {
    card(ctx, PAD, y, CARD_W, booksH(bookLines))
    text(ctx, '読んだ本', PAD + IN, y + 58, 28, 600, C.text)
    s.books.slice(0, shown).forEach((title, i) => {
      const base = y + firstLine + i * lineH
      // 番号の丸
      ctx.fillStyle = C.accentDim
      ctx.beginPath(); ctx.arc(PAD + IN + 18, base - 11, 18, 0, Math.PI * 2); ctx.fill()
      text(ctx, `${i + 1}`, PAD + IN + 18, base - 2, 22, 800, C.accent, 'center')
      let right = PAD + CARD_W - IN
      if (s.booksFinished[i]) right -= pill(ctx, '読了', right, base - 2, 22, '#FFFFFF', C.accent) + 16
      ctx.font = `600 32px ${FONT}`
      const measure = (t: string) => ctx.measureText(t).width
      const left = PAD + IN + 52
      // かっこは残して、タイトルだけを短くする
      text(ctx, `『${ellipsize(title, right - left - measure('『』'), measure)}』`, left - 10, base, 32, 600, C.text)
    })
    if (rest > 0) text(ctx, `ほか ${rest} 冊`, PAD + IN + 52, y + firstLine + shown * lineH, 28, 500, C.muted)
  }

  text(ctx, '#PomoRead  ·  pomoread.com', W / 2, H - 60, 26, 500, C.muted, 'center')

  return await toPng(canvas)
}

/** お祝いの画像（1080 × 1350 の PNG）を描く */
export async function drawCelebrationImage(c: Celebration): Promise<Blob> {
  const { canvas, ctx } = background()
  const cx = W / 2
  ctx.fillStyle = '#FFFFFF'
  ctx.font = `700 56px ${FONT}`
  ctx.fillText('PomoRead', cx, 150)

  if (c.kind === 'book') {
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    ctx.font = `600 52px ${FONT}`
    ctx.fillText('読了しました', cx, 400)
    ctx.fillStyle = '#FFFFFF'
    ctx.font = `800 72px ${FONT}`
    const measure = (t: string) => ctx.measureText(t).width
    ctx.fillText(`『${ellipsize(c.title, W - 160 - measure('『』'), measure)}』`, cx, 560)
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    ctx.font = `500 44px ${FONT}`
    ctx.fillText(`集中した時間 ${formatMinutes(c.totalMin)}`, cx, 760)
    ctx.fillText(`${c.sessionCount}回のセッション`, cx, 830)
  } else {
    ctx.fillStyle = '#FFFFFF'
    ctx.font = `800 260px ${FONT}`
    ctx.fillText(`${c.days}`, cx, 680)
    ctx.font = `700 72px ${FONT}`
    ctx.fillText('日連続で読書', cx, 820)
  }

  ctx.fillStyle = 'rgba(255,255,255,0.7)'
  ctx.font = `600 34px ${FONT}`
  ctx.fillText('pomoread.com', cx, H - 70)
  return await toPng(canvas)
}
