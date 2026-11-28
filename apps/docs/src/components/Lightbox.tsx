import { X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLang } from '../i18n';

/**
 * 正文截图点击放大：事件委托到正文容器，点 figure.shot 里的图片打开，
 * Esc、点遮罩或关闭按钮收起；打开时焦点移到关闭按钮，关上后还给原来的图片。
 */
export function useLightbox(root: React.RefObject<HTMLElement | null>, html: string | null) {
  const [open, setOpen] = useState<{ src: string; alt: string } | null>(null);
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const imgs = [...el.querySelectorAll<HTMLImageElement>('figure.shot img')];
    for (const img of imgs) {
      img.tabIndex = 0;
      img.setAttribute('role', 'button');
      if (img.dataset.darkSrc) img.dataset.lightSrc = img.getAttribute('src') ?? '';
    }
    // 有暗色版（name-dark.webp）的截图跟着主题换
    const applyTheme = () => {
      const dark = document.documentElement.dataset.theme !== 'light';
      for (const img of imgs) {
        const want = dark ? img.dataset.darkSrc : img.dataset.lightSrc;
        if (want && img.getAttribute('src') !== want) img.setAttribute('src', want);
      }
    };
    applyTheme();
    const themeObserver = new MutationObserver(applyTheme);
    themeObserver.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    const show = (img: HTMLImageElement) => {
      opener.current = img;
      setOpen({ src: img.currentSrc || img.src, alt: img.alt });
    };
    const onClick = (e: MouseEvent) => {
      const img = (e.target as HTMLElement).closest<HTMLImageElement>('figure.shot img');
      if (img) show(img);
    };
    const onKey = (e: KeyboardEvent) => {
      const img = (e.target as HTMLElement).closest<HTMLImageElement>('figure.shot img');
      if (img && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        show(img);
      }
    };
    el.addEventListener('click', onClick);
    el.addEventListener('keydown', onKey);
    return () => {
      themeObserver.disconnect();
      el.removeEventListener('click', onClick);
      el.removeEventListener('keydown', onKey);
    };
  }, [root, html]);

  const close = useCallback(() => {
    setOpen(null);
    opener.current?.focus();
  }, []);
  return { open, close };
}

export function Lightbox({
  open,
  onClose,
}: {
  open: { src: string; alt: string } | null;
  onClose: () => void;
}) {
  const { t } = useLang();
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    btn.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={open.alt || t.close}
      className="lightbox fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-3 sm:p-8"
      onClick={onClose}
    >
      <img
        src={open.src}
        alt={open.alt}
        className="max-h-full max-w-full cursor-zoom-out rounded-xl object-contain shadow-2xl"
      />
      <button
        ref={btn}
        type="button"
        onClick={onClose}
        aria-label={t.close}
        className="absolute right-3 top-3 inline-flex size-10 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/80"
      >
        <X className="size-5" />
      </button>
      {open.alt && (
        <p className="pointer-events-none absolute inset-x-0 bottom-3 px-4 text-center text-[13px] text-white/80">
          {open.alt}
        </p>
      )}
    </div>,
    document.body,
  );
}
