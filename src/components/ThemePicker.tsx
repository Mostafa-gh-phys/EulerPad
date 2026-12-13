import React, {useEffect, useRef, useState} from 'react';
import {Check, Monitor, Moon, Palette, Sun} from 'lucide-react';
import type {ThemeMode} from '../types/notebook';
import {THEME_DEFINITIONS, getThemeDefinition, isNightTheme} from '../utils/themes';

interface ThemePickerProps {
  theme: ThemeMode;
  systemDark?: boolean;
  onChange: (next: ThemeMode) => void;
  compact?: boolean;
}

export const ThemePicker: React.FC<ThemePickerProps> = ({
  theme,
  systemDark = false,
  onChange,
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [menuPos, setMenuPos] = useState<{top: number; right: number}>({top: 56, right: 16});

  const current = getThemeDefinition(theme, systemDark);
  const night = isNightTheme(theme, systemDark);

  const toggleOpen = () => {
    if (!open && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect();
      setMenuPos({
        top: rect.bottom + 8,
        right: Math.max(12, window.innerWidth - rect.right),
      });
    }
    setOpen((v) => !v);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const dayThemes = THEME_DEFINITIONS.filter((t) => t.category === 'day');
  const nightThemes = THEME_DEFINITIONS.filter((t) => t.category === 'night');
  const autoTheme = THEME_DEFINITIONS.find((t) => t.category === 'auto')!;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggleOpen}
        aria-label={`Theme: ${theme === 'system' ? 'System Auto' : current.label}`}
        aria-expanded={open}
        title={`Theme: ${theme === 'system' ? 'System Auto' : current.label}`}
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium whitespace-nowrap shrink-0"
      >
        {theme === 'system' ? (
          <Monitor className="w-3.5 h-3.5" />
        ) : night ? (
          <Moon className="w-3.5 h-3.5" />
        ) : (
          <Sun className="w-3.5 h-3.5" />
        )}
        {!compact && (
          <span className="hidden lg:inline">
            {theme === 'system' ? 'Auto' : current.label}
          </span>
        )}
        <span
          className="w-2.5 h-2.5 rounded-full border border-slate-300 dark:border-slate-600 shrink-0"
          style={{backgroundColor: current.swatchAccent}}
        />
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50"
          onClick={() => setOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{top: menuPos.top, right: menuPos.right}}
            className="fixed w-72 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-3 space-y-3 text-xs"
            role="dialog"
            aria-label="Choose Day or Night Theme"
          >
            <div className="flex items-center justify-between px-1">
              <span className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-blue-600" />
                Day &amp; Night Themes
              </span>
            </div>

            {/* Day Themes */}
            <div className="space-y-1">
              <p className="px-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <Sun className="w-3 h-3" />
                Day Themes
              </p>
              {dayThemes.map((t) => {
                const active =
                  theme === t.id || (theme === 'light' && t.id === 'day-paper');
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      onChange(t.id);
                      setOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-colors ${
                      active
                        ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-medium'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-5 h-5 rounded-md border border-slate-300 shrink-0 flex items-center justify-center"
                        style={{backgroundColor: t.swatchBg}}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{backgroundColor: t.swatchAccent}}
                        />
                      </span>
                      <span className="truncate">
                        <span className="block">{t.label}</span>
                        <span className="block text-[10px] opacity-70 truncate font-normal">
                          {t.description}
                        </span>
                      </span>
                    </span>
                    {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>

            {/* Night Themes */}
            <div className="space-y-1">
              <p className="px-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <Moon className="w-3 h-3" />
                Night Themes
              </p>
              {nightThemes.map((t) => {
                const active =
                  theme === t.id ||
                  (theme === 'dark' && t.id === 'night-midnight');
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      onChange(t.id);
                      setOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-colors ${
                      active
                        ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-medium'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-5 h-5 rounded-md border border-slate-600 shrink-0 flex items-center justify-center"
                        style={{backgroundColor: t.swatchBg}}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{backgroundColor: t.swatchAccent}}
                        />
                      </span>
                      <span className="truncate">
                        <span className="block">{t.label}</span>
                        <span className="block text-[10px] opacity-70 truncate font-normal">
                          {t.description}
                        </span>
                      </span>
                    </span>
                    {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>

            {/* System Auto */}
            <div className="pt-1 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  onChange('system');
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-colors ${
                  theme === 'system'
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-medium'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Monitor className="w-4 h-4 shrink-0" />
                  <span>{autoTheme.label}</span>
                </span>
                {theme === 'system' && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
