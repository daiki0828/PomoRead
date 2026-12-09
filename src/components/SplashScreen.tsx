import { useSlow } from '../hooks/useSlow'
import { SLOW_TEXT } from './Busy'

/** 起動時の画面。ロゴの円が回って読み込み中であることを伝え、長引いたら一言出す（Issue #165） */
export default function SplashScreen({ exiting }: { exiting: boolean }) {
  const slow = useSlow(!exiting, 5000)
  return (
    <div className={`app-splash${exiting ? ' exiting' : ''}`}>
      <div className="app-splash-icon">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="96" height="96">
          <rect width="64" height="64" rx="14" fill="#534AB7"/>
          <circle cx="32" cy="32" r="26" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="3.5"/>
          <g transform="rotate(-90 32 32)">
            <circle className="app-splash-ring" cx="32" cy="32" r="26" fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="3.5"
              strokeDasharray="122.5 40.8" strokeLinecap="round"/>
          </g>
          <path d="M18 22 C18 21 20 20 25 20 C28.5 20 31 21.5 31 22.5 L31 43 C29 42 26 41.5 22 42 C19.5 42.5 18 42 18 41 Z" fill="white"/>
          <path d="M46 22 C46 21 44 20 39 20 C35.5 20 33 21.5 33 22.5 L33 43 C35 42 38 41.5 42 42 C44.5 42.5 46 42 46 41 Z" fill="rgba(255,255,255,0.7)"/>
          <line x1="32" y1="21" x2="32" y2="43" stroke="#534AB7" strokeWidth="1.5" opacity="0.5"/>
          <line x1="21" y1="27" x2="29" y2="26.5" stroke="#534AB7" strokeWidth="1.2" opacity="0.25" strokeLinecap="round"/>
          <line x1="21" y1="30.5" x2="29" y2="30" stroke="#534AB7" strokeWidth="1.2" opacity="0.25" strokeLinecap="round"/>
          <line x1="21" y1="34" x2="27" y2="33.5" stroke="#534AB7" strokeWidth="1.2" opacity="0.25" strokeLinecap="round"/>
        </svg>
      </div>
      <h1 className="app-splash-title">PomoRead</h1>
      <p className="app-splash-sub">読書ポモドーロタイマー</p>
      <p className={`app-splash-slow${slow ? ' visible' : ''}`} role="status" aria-live="polite">
        {slow && <>{SLOW_TEXT}<br /><span className="app-splash-slow-note">通信できないときは、まもなくオフラインで開きます</span></>}
      </p>
    </div>
  )
}
