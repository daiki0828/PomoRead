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

/** ふり返りの画像（1080 × 1350 の PNG）を描く */
export async function drawSummaryImage(s: ShareSummary): Promise<Blob> {
  const { canvas, ctx } = background()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  const cx = W / 2

  ctx.fillStyle = '#FFFFFF'
  ctx.font = `700 56px ${FONT}`
  ctx.fillText('PomoRead', cx, 150)

  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ctx.font = `600 44px ${FONT}`
  ctx.fillText(`${s.label}の読書`, cx, 260)
  ctx.font = `400 36px ${FONT}`
  ctx.fillText(s.rangeText, cx, 315)

  ctx.fillStyle = '#FFFFFF'
  ctx.font = `800 150px ${FONT}`
  ctx.fillText(formatMinutes(s.totalMin), cx, 540)
  ctx.fillStyle = 'rgba(255,255,255,0.8)'
  ctx.font = `500 38px ${FONT}`
  ctx.fillText('集中した時間', cx, 610)

  // セッション数と連続日数
  const boxY = 690
  const boxW = 420
  const boxH = 180
  for (const [i, [value, label]] of ([[`${s.sessionCount}回`, 'セッション'], [`${s.streak}日`, '連続日数']] as const).entries()) {
    const x = cx - boxW - 20 + i * (boxW + 40)
    ctx.fillStyle = 'rgba(255,255,255,0.14)'
    ctx.beginPath(); ctx.roundRect(x, boxY, boxW, boxH, 32); ctx.fill()
    ctx.fillStyle = '#FFFFFF'
    ctx.font = `700 72px ${FONT}`
    ctx.fillText(value, x + boxW / 2, boxY + 100)
    ctx.fillStyle = 'rgba(255,255,255,0.8)'
    ctx.font = `500 32px ${FONT}`
    ctx.fillText(label, x + boxW / 2, boxY + 150)
  }

  // 本のタイトル
  ctx.font = `500 40px ${FONT}`
  const measure = (t: string) => ctx.measureText(t).width
  // かっこは残して、タイトルだけを短くする
  const lines = s.books.map(t => `『${ellipsize(t, W - 200 - measure('『』'), measure)}』`)
  if (s.moreBooks > 0) lines.push(`ほか ${s.moreBooks} 冊`)
  ctx.fillStyle = '#FFFFFF'
  lines.forEach((t, i) => ctx.fillText(t, cx, 1000 + i * 62))

  ctx.fillStyle = 'rgba(255,255,255,0.7)'
  ctx.font = `600 34px ${FONT}`
  ctx.fillText('pomoread.com', cx, H - 70)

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
