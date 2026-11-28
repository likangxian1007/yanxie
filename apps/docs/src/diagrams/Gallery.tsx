import { DIAGRAMS } from './index';

/** 开发用预览：列出全部示意图（站点在 /docs/__diagrams 由 pages/GalleryPage 挂载同样的列表） */
export function DiagramGallery() {
  return (
    <div className="mx-auto w-full max-w-[900px] space-y-12 px-5 py-10">
      {Object.entries(DIAGRAMS).map(([name, D]) => (
        <section key={name} id={`diagram-${name}`}>
          <h2 className="mb-3 font-mono text-[13px] text-faint">{name}</h2>
          <D />
        </section>
      ))}
    </div>
  );
}
