import { useEffect } from 'react';
import { publicationCitations, type PublishedArticle, type PublishingVenue } from '@srh/shared';
import { absoluteUrl } from '@/lib/base-path';
import { resolveApiUrl } from '@/lib/api';

export function PublicationHead({
  venue,
  article,
  lang,
  title,
  canonicalPath,
}: {
  venue?: PublishingVenue | undefined;
  article?: PublishedArticle | undefined;
  lang: 'zh' | 'en';
  title: string;
  canonicalPath?: string;
}) {
  useEffect(() => {
    const original = document.title;
    const description = document.head.querySelector<HTMLMetaElement>('meta[name="description"]');
    const defaultDescription = description?.content ?? '';
    document.title = title;
    if (description)
      description.content =
        article?.abstract ??
        venue?.brief ??
        (lang === 'zh' ? '期刊与会议' : 'Journals and Conferences');
    // The server pre-renders citation tags for direct visits. Keep them in step with client-side navigation.
    document.head.querySelectorAll('meta[name^="citation_"]').forEach((tag) => tag.remove());
    document.head.querySelector('link[rel="canonical"]')?.remove();
    const created: HTMLElement[] = [];
    if (canonicalPath) {
      const canonical = document.createElement('link');
      canonical.rel = 'canonical';
      canonical.href = absoluteUrl(canonicalPath);
      document.head.append(canonical);
      created.push(canonical);
    }
    if (article && venue) {
      const pdf = article.mainFile
        ? absoluteUrl(
            resolveApiUrl(
              '/publishing/venues/' +
                venue.id +
                '/articles/' +
                encodeURIComponent(article.id) +
                '/assets/' +
                article.mainFile.id,
            ),
          )
        : undefined;
      for (const [name, content] of publicationCitations(venue, article, pdf)) {
        const tag = document.createElement('meta');
        tag.name = name;
        tag.content = content;
        document.head.append(tag);
        created.push(tag);
      }
    }
    return () => {
      created.forEach((tag) => tag.remove());
      document.title = original;
      if (description) description.content = defaultDescription;
    };
  }, [article, canonicalPath, lang, title, venue]);
  return null;
}
