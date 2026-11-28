import { DIAGRAMS } from '../diagrams';

/** 开发用：/docs/__diagrams 列出全部示意图 */
export default function GalleryPage() {
  return (
    <div className="mx-auto w-full max-w-[900px] space-y-12 px-5 py-10">
      {Object.entries(DIAGRAMS).map(([name, D]) => (
        <section key={name}>
          <h2 className="mb-3 font-mono text-[13px] text-faint">{name}</h2>
          <D />
        </section>
      ))}
    </div>
  );
}
