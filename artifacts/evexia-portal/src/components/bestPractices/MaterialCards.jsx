import { useEffect, useRef, useState } from 'react';
import { BookOpen, FileText, Film, Play } from 'lucide-react';

const FILTERS = [
  ['all', 'All', null, 'material'],
  ['videos', 'Videos', ['video_link', 'video_upload'], 'videos'],
  ['documents', 'Documents', ['pdf', 'faq'], 'documents'],
];
const filterFor = (value) => FILTERS.find(([key]) => key === value) || FILTERS[0];

export const matchesKindFilter = (kind, value) => {
  const kinds = filterFor(value)[2];
  return !kinds || kinds.includes(kind);
};
export const filterNoun = (value) => filterFor(value)[3];
export const countLabel = (count) => `${count} ${count === 1 ? 'item' : 'items'}`;

export function KindFilter({ value, onChange }) {
  return <div className="bp-segments" role="group" aria-label="Filter by type">
    {FILTERS.map(([key, label]) => <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>{label}</button>)}
  </div>;
}

/* Previews are private, so they arrive as blobs through the signed-in request
   helpers. They live only as long as the page that asked for them. */
function createThumbnailStore(read) {
  const controller = new AbortController();
  const cache = new Map();
  const urls = [];
  const queue = [];
  let active = 0;
  const next = () => {
    while (active < 2 && queue.length && !controller.signal.aborted) { active += 1; queue.shift()(); }
  };
  return {
    load(item) {
      const key = item.revisionId;
      if (!cache.has(key)) {
        cache.set(key, new Promise((resolve) => {
          queue.push(() => read(item, controller.signal).then((blob) => {
            if (controller.signal.aborted) return resolve('');
            const url = URL.createObjectURL(blob);
            urls.push(url);
            return resolve(url);
          }).catch(() => { cache.delete(key); resolve(''); })
            .finally(() => { active -= 1; next(); }));
          next();
        }));
      }
      return cache.get(key);
    },
    dispose() {
      controller.abort();
      urls.forEach((url) => URL.revokeObjectURL(url));
    },
  };
}

export function useThumbnails(read) {
  const [store, setStore] = useState(null);
  useEffect(() => {
    const created = createThumbnailStore(read);
    setStore(created);
    return () => created.dispose();
  }, [read]);
  return store;
}

function VideoThumbnail({ item, store }) {
  const [image, setImage] = useState({ status: 'loading', url: '' });
  const frame = useRef(null);
  useEffect(() => {
    if (!store) return undefined;
    let current = true;
    setImage({ status: 'loading', url: '' });
    const load = () => store.load(item).then((url) => { if (current) setImage({ status: url ? 'ready' : 'missing', url }); });
    let observer;
    if (typeof IntersectionObserver === 'undefined') load();
    else {
      observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) { observer.disconnect(); load(); }
      }, { rootMargin: '200px' });
      observer.observe(frame.current);
    }
    return () => { current = false; observer?.disconnect(); };
  }, [store, item.revisionId]);
  return <div ref={frame} className={`bp-card-media bp-card-media--video is-${image.status}`} aria-hidden="true">
    {image.status === 'ready'
      ? <><img src={image.url} alt="" onError={() => setImage({ status: 'missing', url: '' })} /><span className="bp-card-play"><Play size={18} /></span></>
      : <span className="bp-card-graphic"><Film /></span>}
  </div>;
}

export function MaterialMedia({ item, store }) {
  if (item.kind === 'video_link' || item.kind === 'video_upload') return <VideoThumbnail item={item} store={store} />;
  const faq = item.kind === 'faq';
  return <div className={`bp-card-media bp-card-media--${faq ? 'faq' : 'pdf'}`} aria-hidden="true">
    <span className="bp-card-graphic">{faq ? <BookOpen /> : <FileText />}<small>{faq ? 'FAQ' : 'PDF'}</small></span>
  </div>;
}
