import { Moon, Sun } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useLang } from '../i18n';
import { href as toHref, navigate } from '../lib/router';

export function cx(...c: (string | false | null | undefined)[]): string {
  return c.filter(Boolean).join(' ');
}

export const EASE = [0.16, 1, 0.3, 1] as const;

type Theme = 'dark' | 'light';
const THEME_COLOR: Record<Theme, string> = { dark: '#0a0a0a', light: '#ffffff' };

function currentTheme(): Theme {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

export function ThemeToggle({ className }: { className?: string }) {
  const { t } = useLang();
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const toggle = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[next]);
    try {
      localStorage.setItem('theme', next);
    } catch {
      // 隐私模式下只在本次生效
    }
    setTheme(next);
  };
  const label = theme === 'dark' ? t.toLight : t.toDark;
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      className={cx(
        'inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-raised hover:text-fg md:size-9',
        className,
      )}
    >
      {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}

export function LangToggle({ className }: { className?: string }) {
  const { lang, setLang, t } = useLang();
  return (
    <button
      type="button"
      onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
      aria-label={t.langAria}
      title={t.langAria}
      lang={lang === 'zh' ? 'en' : 'zh-CN'}
      className={cx(
        'inline-flex h-10 min-w-10 shrink-0 items-center justify-center rounded-lg px-1.5 text-[12.5px] font-semibold text-muted transition-colors hover:bg-raised hover:text-fg md:h-9 md:min-w-9',
        className,
      )}
    >
      {t.langSwitch}
    </button>
  );
}

/** 站内链接：前端路由 + 悬停预取 */
export function Link({
  to,
  children,
  className,
  onHover,
  onClick,
  ...rest
}: {
  to: string;
  children: ReactNode;
  className?: string;
  onHover?: () => void;
  onClick?: () => void;
} & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'onClick'>) {
  const target = toHref(to);
  return (
    <a
      {...rest}
      href={target}
      className={className}
      onMouseEnter={onHover}
      onFocus={onHover}
      onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        onClick?.();
        navigate(target);
      }}
    >
      {children}
    </a>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-md border border-line-strong bg-surface px-1.5 py-px font-mono text-[11px] text-muted">
      {children}
    </kbd>
  );
}

export function isApple(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/u.test(navigator.platform || navigator.userAgent)
  );
}
