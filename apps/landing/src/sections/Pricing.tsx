import { ArrowUpRight, Check, Coins, Gift, Server, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { cx, Reveal, SectionHeading } from '../components/fx';
import { useLang } from '../i18n';
import { APP_URL, OPENROUTER_MODELS, REPO_URL } from '../links';

interface PlanProps {
  icon: LucideIcon;
  name: string;
  tag: string;
  amount: string;
  unit?: string;
  note: string;
  points: string[];
  cta: string;
  href: string;
  external?: boolean;
  featured?: boolean;
  extra?: ReactNode;
  /** 放在说明下方、要点上方的主体内容（如充值档位） */
  lead?: ReactNode;
}

function Plan({
  icon: Icon,
  name,
  tag,
  amount,
  unit,
  note,
  points,
  cta,
  href,
  external,
  featured,
  extra,
  lead,
}: PlanProps) {
  return (
    <div
      className={cx(
        'flex h-full flex-col rounded-3xl border bg-surface p-6 sm:p-7',
        featured ? 'border-accent/60' : 'border-line',
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl border border-line-strong bg-raised text-agent">
            <Icon className="size-5" />
          </span>
          <h3 className="text-lg font-semibold whitespace-nowrap text-fg">{name}</h3>
        </div>
        <span
          className={cx(
            'shrink-0 rounded-full border px-2.5 py-0.5 text-xs',
            featured ? 'border-accent/40 text-agent' : 'border-line text-muted',
          )}
        >
          {tag}
        </span>
      </div>

      <p className="mt-6 flex items-baseline gap-1.5">
        <span className="text-[34px] leading-none font-semibold tracking-[-0.03em] text-fg">
          {amount}
        </span>
        {unit ? <span className="text-sm text-muted">{unit}</span> : null}
      </p>
      <p className="mt-2.5 text-sm leading-6 text-muted">{note}</p>

      {lead ? <div className="mt-5">{lead}</div> : null}

      <ul className="mt-6 flex flex-col gap-2.5 border-t border-line pt-6">
        {points.map((p) => (
          <li key={p} className="flex gap-2.5 text-sm leading-6 text-fg/90">
            <Check className="mt-1 size-4 shrink-0 text-agent" />
            <span>{p}</span>
          </li>
        ))}
      </ul>

      {extra ? <div className="mt-5">{extra}</div> : null}

      <div className="mt-auto pt-7">
        <a
          href={href}
          {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          className={cx(
            'group flex h-11 w-full items-center justify-center gap-1.5 rounded-xl text-sm font-medium',
            featured
              ? 'btn-primary'
              : 'border border-line-strong bg-canvas text-fg transition-colors hover:bg-raised',
          )}
        >
          {cta}
          <ArrowUpRight className="size-4 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </a>
      </div>
    </div>
  );
}

export function Pricing() {
  const { t } = useLang();
  const p = t.pricing;
  return (
    <section id="pricing" className="relative scroll-mt-20 py-16 sm:py-24">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <SectionHeading
          eyebrow={p.eyebrow}
          title={[{ text: p.titleA }, { text: p.titleB, gradient: true }]}
          desc={p.desc}
        />
        <div className="mx-auto mt-10 grid max-w-xl gap-4 lg:max-w-none lg:grid-cols-3">
          <Reveal className="h-full">
            <Plan
              featured
              icon={Gift}
              {...p.free}
              href={APP_URL}
              extra={
                <div>
                  <p className="text-xs text-faint">{p.free.modelsLabel}</p>
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {OPENROUTER_MODELS.map((m) => (
                      <li
                        key={m}
                        className="rounded-md border border-line bg-canvas/60 px-2 py-0.5 font-mono text-[11px] text-muted"
                      >
                        {m}
                      </li>
                    ))}
                  </ul>
                </div>
              }
            />
          </Reveal>
          <Reveal delay={0.08} className="h-full">
            <Plan
              icon={Server}
              {...p.selfhost}
              href={REPO_URL}
              external
              extra={
                <code className="block truncate rounded-lg border border-line bg-canvas/60 px-3 py-1.5 font-mono text-[11px] text-faint">
                  github.com/likangxian1007/yanxie
                </code>
              }
            />
          </Reveal>
          <Reveal delay={0.16} className="h-full">
            <Plan
              icon={Coins}
              {...p.credits}
              href={APP_URL}
              lead={
                <div>
                  <p className="text-xs text-faint">{p.credits.packsLabel}</p>
                  <ul className="mt-2 divide-y divide-line overflow-hidden rounded-xl border border-line bg-canvas/60">
                    {p.credits.packs.map(([price, credits]) => (
                      <li key={price} className="flex items-center justify-between px-3.5 py-2">
                        <span className="font-mono text-sm text-fg">{price}</span>
                        <span className="text-sm text-muted">
                          <span className="font-mono text-fg">{credits}</span> {p.credits.unitShort}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              }
            />
          </Reveal>
        </div>
      </div>
    </section>
  );
}
