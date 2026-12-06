import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext.jsx';

const OPTIONS = [
  { value: 'system', label: 'Как в системе', icon: Monitor },
  { value: 'light', label: 'Светлая', icon: Sun },
  { value: 'dark', label: 'Тёмная', icon: Moon },
];

// Переключатель темы в профиле: системная настройка, светлая или тёмная
export default function ThemeSwitch() {
  const { mode, setMode } = useTheme();
  return (
    <div className="segmented segmented--flush" role="radiogroup" aria-label="Тема оформления">
      {OPTIONS.map(({ value, label, icon: Icon }) => (
        <button key={value} type="button" role="radio" aria-checked={mode === value} className={mode === value ? 'is-active' : ''} onClick={() => setMode(value)}>
          <Icon size={16} /> {label}
        </button>
      ))}
    </div>
  );
}
