import { Bento } from './sections/Bento';
import { Capabilities } from './sections/Capabilities';
import { CapabilityMarquee } from './sections/CapabilityMarquee';
import { Compare } from './sections/Compare';
import { ExternalAgents } from './sections/ExternalAgents';
import { Faq } from './sections/Faq';
import { FinalCta } from './sections/FinalCta';
import { Footer } from './sections/Footer';
import { Hero } from './sections/Hero';
import { Hybrid } from './sections/Hybrid';
import { Mobile } from './sections/Mobile';
import { Nav } from './sections/Nav';
import { Pricing } from './sections/Pricing';
import { Results } from './sections/Results';
import { SelfHost } from './sections/SelfHost';
import { Story } from './sections/Story';
import { type Lang, LangProvider } from './i18n';

export function App({ initialLang }: { initialLang?: Lang } = {}) {
  return (
    <LangProvider initial={initialLang}>
      <div className="relative min-h-screen overflow-x-clip bg-canvas text-fg">
        <Nav />
        <main>
          <Hero />
          <CapabilityMarquee />
          <Compare />
          <Story />
          <Results />
          <div id="features" className="scroll-mt-20">
            <Bento />
            <Capabilities />
          </div>
          <Hybrid />
          <ExternalAgents />
          <Mobile />
          <SelfHost />
          <Pricing />
          <Faq />
          <FinalCta />
        </main>
        <Footer />
      </div>
    </LangProvider>
  );
}
