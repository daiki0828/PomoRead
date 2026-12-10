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
  accentDim: '#EEEDFA',
}
const PAD = 80
const CARD_W = W - PAD * 2

function card(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save()
  ctx.shadowColor = 'rgba(83,74,183,0.10)'
  ctx.shadowBlur = 40
  ctx.shadowOffsetY = 8
  ctx.fillStyle = C.surface
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 32); ctx.fill()
  ctx.restore()
  ctx.strokeStyle = C.border
  ctx.lineWidth = 2
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 32); ctx.stroke()
}

/** 「5時間20分」のように、数字を大きく、単位を小さく左から並べて描く */
function drawMixed(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, big: number, small: number, color: string) {
  ctx.textAlign = 'left'
  ctx.fillStyle = color
  let cx = x
  for (const part of text.match(/\d+|\D+/g) ?? []) {
    const isNum = /^\d/.test(part)
    ctx.font = `${isNum ? 800 : 700} ${isNum ? big : small}px ${FONT}`
    ctx.fillText(part, cx, y)
    cx += ctx.measureText(part).width + (isNum ? 6 : 10)
  }
}

function text(ctx: CanvasRenderingContext2D, t: string, x: number, y: number, size: number, weight: number, color: string, align: CanvasTextAlign = 'left') {
  ctx.textAlign = align
  ctx.fillStyle = color
  ctx.font = `${weight} ${size}px ${FONT}`
  ctx.fillText(t, x, y)
}

function drawBars(ctx: CanvasRenderingContext2D, s: ShareSummary, top: number) {
  const x0 = PAD + 56
  const w = CARD_W - 112
  const chartTop = top + 100
  const chartH = 120
  text(ctx, s.period === 'year' ? '月ごとの読書時間' : '日ごとの読書時間', x0, top + 60, 28, 500, C.muted)
  const n = s.bars.length
  const slot = w / n
  const barW = Math.min(64, slot * 0.6)
  const max = Math.max(1, ...s.bars.map(b => b.min))
  s.bars.forEach((b, i) => {
    const h = b.min > 0 ? Math.max(10, (b.min / max) * chartH) : 6
    const x = x0 + slot * i + (slot - barW) / 2
    ctx.fillStyle = b.min > 0 ? C.accent : C.accentDim
    ctx.beginPath(); ctx.roundRect(x, chartTop + chartH - h, barW, h, Math.min(8, barW / 2)); ctx.fill()
    // 今月は日が多いので、1・5・10…と最後の日だけ書く
    const showLabel = s.period !== 'month' || i === 0 || i === n - 1 || (i + 1) % 5 === 0
    if (showLabel) text(ctx, b.label, x + barW / 2, chartTop + chartH + 40, 24, 500, C.muted, 'center')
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

  // アプリの名前とマーク
  ctx.fillStyle = C.accent
  ctx.beginPath(); ctx.roundRect(PAD, 72, 56, 56, 16); ctx.fill()
  ctx.strokeStyle = '#FFFFFF'
  ctx.lineWidth = 5
  ctx.beginPath(); ctx.arc(PAD + 28, 100, 12, 0, Math.PI * 2); ctx.stroke()
  text(ctx, 'PomoRead', PAD + 76, 118, 46, 800, C.accent)

  text(ctx, `${s.label}の読書`, PAD, 205, 40, 700, C.text)
  text(ctx, s.rangeText, PAD, 255, 30, 400, C.muted)

  // 読書の時間
  card(ctx, PAD, 290, CARD_W, 200)
  drawMixed(ctx, formatMinutes(s.totalMin), PAD + 56, 420, 120, 56, C.accent)
  text(ctx, '集中した時間', PAD + 58, 466, 30, 400, C.muted)

  let y = 515
  if (s.bars.length > 0) {
    card(ctx, PAD, y, CARD_W, 290)
    drawBars(ctx, s, y)
    y += 290 + 24
  }

  // 回数・読み終えた本・連続日数
  const gap = 24
  const boxW = (CARD_W - gap * 2) / 3
  const boxes: [string, string][] = [
    [`${s.sessionCount}回`, '集中の回数'],
    [`${s.finishedBooks}冊`, '読み終えた本'],
    [`${s.streak}日`, '連続で読書'],
  ]
  boxes.forEach(([value, label], i) => {
    const x = PAD + (boxW + gap) * i
    card(ctx, x, y, boxW, 160)
    drawMixed(ctx, value, x + 36, y + 86, 60, 30, C.text)
    text(ctx, label, x + 38, y + 130, 26, 400, C.muted)
  })
  y += 160 + gap

  // 読んだ本（入る分だけ。入らない分は「ほか N 冊」にまとめる）
  const bottom = H - 120
  const lineH = 60
  const maxLines = Math.floor((bottom - y - 110) / lineH) + 1
  if (maxLines >= 1 && s.books.length > 0) {
    const total = s.books.length + s.moreBooks
    let shown = Math.min(s.books.length, maxLines)
    if (shown < total && shown === maxLines) shown = Math.max(1, maxLines - 1)
    const rest = total - shown
    const lines = shown + (rest > 0 ? 1 : 0)
    const h = 100 + lineH * (lines - 1) + 40
    card(ctx, PAD, y, CARD_W, h)
    text(ctx, '読んだ本', PAD + 56, y + 56, 28, 500, C.muted)
    ctx.font = `600 34px ${FONT}`
    const measure = (t: string) => ctx.measureText(t).width
    s.books.slice(0, shown).forEach((title, i) => {
      // かっこは残して、タイトルだけを短くする
      text(ctx, `『${ellipsize(title, CARD_W - 112 - measure('『』'), measure)}』`, PAD + 50, y + 110 + i * lineH, 34, 600, C.text)
    })
    if (rest > 0) text(ctx, `ほか ${rest} 冊`, PAD + 56, y + 110 + shown * lineH, 30, 500, C.muted)
  }

  text(ctx, '#PomoRead', PAD, H - 62, 30, 400, C.muted)
  text(ctx, 'pomoread.com', W - PAD, H - 62, 30, 400, C.muted, 'right')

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
