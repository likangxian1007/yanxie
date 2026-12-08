import { memo, type CSSProperties, type Ref } from 'react';
import type { DeckInfo, SlideModel } from '../model/types';
import { ElementView, pt } from './ElementView';
import { backgroundCss, pageScale } from './SlideRender';
import './slides.css';

export interface AnimatedSlideProps {
  model: SlideModel;
  deck: DeckInfo;
  /** 显示宽度（px） */
  width: number;
  className?: string;
  style?: CSSProperties;
  ref?: Ref<HTMLDivElement>;
}

/**
 * 放映用的单页渲染：与 SlideRender 相同，只是页面背景拆成单独的一层 `[data-sl-bg]`
 * （绝对定位铺满、在所有元素下面），`.sl-page` 本身透明——平滑切换时新页背景可以单独淡入，
 * 盖住下面的旧页。元素仍是 ElementView（`[data-el]`），动画播放器按它找目标。
 */
export const AnimatedSlide = memo(function AnimatedSlide({
  model,
  deck,
  width,
  className,
  style,
  ref,
}: AnimatedSlideProps) {
  const scale = pageScale(deck, width);
  return (
    <div
      ref={ref}
      className={className}
      data-sl-root=""
      style={{
        position: 'relative',
        width,
        height: (width * deck.height) / deck.width,
        overflow: 'hidden',
        ...style,
      }}
    >
      <div
        className="sl-page"
        style={{
          width: pt(deck.width),
          height: pt(deck.height),
          transform: scale === 1 ? undefined : `scale(${scale})`,
          background: 'transparent',
        }}
      >
        <div
          data-sl-bg=""
          aria-hidden
          style={{ position: 'absolute', inset: 0, ...backgroundCss(model.bg, deck) }}
        />
        {model.elements.map((el) => (
          <ElementView key={el.id} el={el} theme={deck.theme} />
        ))}
      </div>
    </div>
  );
});
