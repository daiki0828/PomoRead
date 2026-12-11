import { IconBook, IconBookmark, IconCheck } from '@tabler/icons-react'
import type { BookStatus } from '../types'

const STATUS_OPTIONS: { value: BookStatus; label: string; desc: string; icon: React.ReactNode }[] = [
  { value: 'want',    label: '読みたい', desc: '積読・予定',    icon: <IconBookmark size={18} /> },
  { value: 'reading', label: '読書中',   desc: '現在読んでいる', icon: <IconBook size={18} /> },
  { value: 'done',    label: '読了',     desc: '読み終えた',    icon: <IconCheck size={18} /> },
]

// 本の状態（読みたい・読書中・読了）を選ぶボタン
export default function StatusPicker({ value, onChange }: { value: BookStatus; onChange: (s: BookStatus) => void }) {
  return (
    <div className="status-picker">
      {STATUS_OPTIONS.map(opt => (
        <button
          key={opt.value}
          type="button"
          className={`status-pick-btn${value === opt.value ? ' active' : ''} ${opt.value}`}
          onClick={() => onChange(opt.value)}
        >
          <span className="status-pick-icon">{opt.icon}</span>
          <span className="status-pick-label">{opt.label}</span>
          <span className="status-pick-desc">{opt.desc}</span>
        </button>
      ))}
    </div>
  )
}
