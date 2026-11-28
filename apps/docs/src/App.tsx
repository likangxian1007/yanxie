import { lazy, Suspense, useCallback, useState } from 'react';
import { Header, type NavSection } from './components/Header';
import { SearchDialog, useSearchHotkey } from './components/Search';
import { MobileDrawer, Sidebar } from './components/Sidebar';
import { useLang } from './i18n';
import { findPage, isSection } from './lib/content';
import { useLinkInterceptor, useLocation } from './lib/router';
import { Article } from './pages/Article';
import { Changelog } from './pages/Changelog';
import { Footer, Home } from './pages/Home';
import { NotFound, SectionIndex } from './pages/SectionIndex';

const Gallery = lazy(() => import('./pages/GalleryPage'));

export function App() {
  const { lang, t } = useLang();
  const { route, hash, pathname } = useLocation();
  const [searchOpen, setSearchOpen] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const openSearch = useCallback(() => setSearchOpen(true), []);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  const closeDrawer = useCallback(() => setDrawer(false), []);
  useSearchHotkey(openSearch);
  useLinkInterceptor();
  // 路由变了就收起抽屉（渲染期比较，避免 effect 里同步 setState）
  const [drawerPath, setDrawerPath] = useState(pathname);
  if (drawerPath !== pathname) {
    setDrawerPath(pathname);
    setDrawer(false);
  }

  let active: NavSection | null = null;
  let section: string | null = null;
  let current: string | null = null;
  let content: React.ReactNode;

  if (route.kind === 'home') content = <Home onSearch={openSearch} />;
  else if (route.kind === 'changelog') {
    active = 'changelog';
    section = 'changelog';
    content = <Changelog />;
  } else if (route.kind === 'gallery') {
    content = (
      <Suspense fallback={null}>
        <Gallery />
      </Suspense>
    );
  } else if (route.kind === 'section' && isSection(route.section)) {
    active = route.section;
    section = route.section;
    content = <SectionIndex section={route.section} />;
  } else if (route.kind === 'page' && isSection(route.section)) {
    const page = findPage(lang, route.section, route.slug);
    active = route.section;
    section = route.section;
    current = route.slug;
    content = page ? <Article page={page} hash={hash} /> : <NotFound />;
  } else content = <NotFound />;

  const withSidebar = section !== null && section !== 'changelog';

  return (
    <>
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-lg focus:bg-fg focus:px-3 focus:py-2 focus:text-canvas"
      >
        {t.skip}
      </a>
      <Header
        active={active}
        onSearch={openSearch}
        onMenu={() => setDrawer(true)}
        showMenu={route.kind !== 'home'}
      />
      <div className="mx-auto flex min-h-[calc(100dvh-3.5rem)] max-w-[1440px]">
        {withSidebar && <Sidebar section={section!} current={current} />}
        <main id="content" className="flex min-w-0 flex-1 flex-col">
          {content}
          {route.kind !== 'home' && <div className="mt-auto" />}
        </main>
      </div>
      {route.kind !== 'home' && <Footer />}
      <MobileDrawer open={drawer} onClose={closeDrawer} section={section} current={current} />
      <SearchDialog open={searchOpen} onClose={closeSearch} />
    </>
  );
}
