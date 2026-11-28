import { ArrowUpRight, Plus } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useId, useState } from 'react';

import { cx, EASE, Reveal, SectionHeading } from '../components/fx';
import { useLang } from '../i18n';
import { DOCS_URL } from '../links';

/** 常见问题：手风琴，一次展开一条；高度与透明度过渡，尊重减少动态 */
export function Faq() {
  const { t, lang } = useLang();
  const f = t.faq;
  const reduce = useReducedMotion();
  const baseId = useId();
  const [open, setOpen] = useState<number | null>(0);
  const more = `${DOCS_URL}faq/positioning${lang === 'en' ? '?lang=en' : ''}`;

  return (
    <section id="faq" className="relative scroll-mt-20 py-16 sm:py-24">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <SectionHeading
          eyebrow={f.eyebrow}
          title={[{ text: f.titleA }, { text: f.titleB, gradient: true }]}
          desc={f.desc}
        />
        <Reveal className="mx-auto mt-10 max-w-3xl">
          <ul className="overflow-hidden rounded-3xl border border-line bg-surface">
            {f.items.map((item, i) => {
              const isOpen = open === i;
              const btnId = `${baseId}-q${i}`;
              const panelId = `${baseId}-a${i}`;
              return (
                <li key={item.q} className={cx(i > 0 && 'border-t border-line')}>
                  <h3>
                    <button
                      type="button"
                      id={btnId}
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      onClick={() => setOpen(isOpen ? null : i)}
                      className="group flex min-h-14 w-full items-center gap-4 px-5 py-4 text-left sm:px-7 sm:py-5"
                    >
                      <span
                        className={cx(
                          'flex-1 text-[15px] font-medium leading-snug transition-colors duration-200 sm:text-[16.5px]',
                          isOpen ? 'text-fg' : 'text-fg/85 group-hover:text-fg',
                        )}
                      >
                        {item.q}
                      </span>
                      <span
                        aria-hidden
                        className={cx(
                          'flex size-8 shrink-0 items-center justify-center rounded-full border transition-[transform,border-color,color] duration-300',
                          isOpen
                            ? 'rotate-45 border-line-strong text-agent'
                            : 'border-line text-muted group-hover:border-line-strong group-hover:text-fg',
                        )}
                        style={{ transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)' }}
                      >
                        <Plus className="size-4" strokeWidth={1.75} />
                      </span>
                    </button>
                  </h3>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        id={panelId}
                        role="region"
                        aria-labelledby={btnId}
                        key="panel"
                        initial={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
                        animate={reduce ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
                        exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
                        transition={{ duration: reduce ? 0.14 : 0.32, ease: EASE }}
                        className="overflow-hidden"
                      >
                        <p className="max-w-[62ch] px-5 pb-6 text-[14.5px] leading-relaxed text-muted sm:px-7 sm:text-[15px]">
                          {item.a}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </li>
              );
            })}
          </ul>
          <div className="mt-5 flex justify-center">
            <a
              href={more}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm text-muted transition-colors hover:text-fg"
            >
              {f.more}
              <ArrowUpRight className="size-4" strokeWidth={1.75} />
            </a>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
