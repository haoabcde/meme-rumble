export interface ImageLoadFile {
  url: string;
  state: 'queued' | 'loading' | 'decoding' | 'ready' | 'failed';
  loadedBytes: number;
  totalBytes: number | null;
  attempt: number;
}
export interface ImageLoadSnapshot { files: ImageLoadFile[] }

interface Entry {
  image: HTMLImageElement;
  source: string;
  file: ImageLoadFile;
  managed: boolean;
  task?: Promise<void>;
  listeners: Set<() => void>;
}
const images = new Map<string, HTMLImageElement>();
const entries = new WeakMap<HTMLImageElement, Entry>();
const groups = new Map<string, Set<HTMLImageElement>>();
const queue: { entry: Entry; begin: () => void }[] = [];
let active = 0;
let observe: ((entry: Entry) => void) | undefined;

function entryFor(image: HTMLImageElement, source: string, managed: boolean) {
  const entry: Entry = { image, source, managed, listeners: new Set(), file: {
    url: source.startsWith('data:') ? '内嵌图片 ' + (images.size + 1) : source,
    state: 'queued', loadedBytes: 0, totalBytes: null, attempt: 0
  }};
  entries.set(image, entry);
  return entry;
}

// Registration is cheap and does not start a request. Reused URLs share pixels and transfer state.
export function assetImage(source: string, group?: string): HTMLImageElement {
  let image = images.get(source);
  if (!image) {
    image = new Image();
    entryFor(image, source, true);
    images.set(source, image);
  }
  if (group) {
    if (!groups.has(group)) groups.set(group, new Set());
    groups.get(group)!.add(image);
  }
  return image;
}
export function prepareImageGroup(group: string) {
  return Promise.all(Array.from(groups.get(group) ?? [], decodeImage));
}

export function trackImageLoads<T>(start: () => Promise<T>, onProgress: (snapshot: ImageLoadSnapshot) => void): Promise<T> {
  const watched = new Set<Entry>();
  const publish = () => onProgress({ files: Array.from(watched, entry => ({ ...entry.file })) });
  const previous = observe;
  observe = entry => {
    previous?.(entry);
    watched.add(entry);
    entry.listeners.add(publish);
  };
  let work: Promise<T>;
  try { work = start(); }
  catch (error) { work = Promise.reject(error); }
  finally { observe = previous; }
  publish();
  // A group can reject while sibling transfers are still active. Keep reporting
  // their actual state so the failed panel and its retry show the same files.
  void Promise.allSettled(Array.from(watched, entry => entry.task)).then(() => {
    for (const entry of watched) entry.listeners.delete(publish);
  });
  return work;
}

function notify(entry: Entry) { for (const listener of entry.listeners) listener(); }

async function readImage(entry: Entry, signal: AbortSignal, received: () => void) {
  const response = await fetch(entry.source, { signal });
  received();
  if (!response.ok) throw new Error('HTTP ' + response.status + ' ' + entry.file.url);
  const length = response.headers.get('Content-Length');
  entry.file.totalBytes = length && !response.headers.get('Content-Encoding') ? Number(length) : null;
  let blob: Blob;
  if (response.body) {
    const reader = response.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        received();
        chunks.push(value as Uint8Array<ArrayBuffer>);
        entry.file.loadedBytes += value.byteLength;
        notify(entry);
      }
    } finally { reader.releaseLock(); }
    blob = new Blob(chunks, { type: response.headers.get('Content-Type') || '' });
  } else blob = await response.blob();
  entry.file.loadedBytes = entry.file.totalBytes = blob.size;
  return blob;
}

async function run(entry: Entry) {
  const { image, file, source } = entry;
  let objectUrl: string | undefined;
  try {
    for (let attempt = 1; ; attempt++) {
      file.attempt = attempt;
      try {
        if (entry.managed && !source.startsWith('data:') && !objectUrl) {
          file.state = 'loading';
          file.loadedBytes = 0;
          file.totalBytes = null;
          notify(entry);
          const controller = new AbortController();
          let timer: ReturnType<typeof setTimeout>;
          const received = () => {
            clearTimeout(timer);
            timer = setTimeout(() => controller.abort(), 90_000);
          };
          received();
          try { objectUrl = URL.createObjectURL(await readImage(entry, controller.signal, received)); }
          finally { clearTimeout(timer!); }
        }
        if (entry.managed) image.src = objectUrl ?? source;
        else if (attempt > 1) image.src = source;
        file.state = 'decoding';
        notify(entry);
        if (entry.managed) {
          // The bytes are local by this point. A stalled decoder must release its slot.
          let decoderTimer: ReturnType<typeof setTimeout> | undefined;
          try {
            await Promise.race([image.decode(), new Promise<never>((_, reject) => {
              decoderTimer = setTimeout(() => reject(new Error('图片解码超时')), 60_000);
            })]);
          } finally { clearTimeout(decoderTimer); }
        } else await image.decode();
        if (!image.naturalWidth || !image.naturalHeight) throw new Error('image has no pixels');
        file.state = 'ready';
        notify(entry);
        return;
      } catch (error) {
        if (attempt === 3) throw error;
        await new Promise(resolve => setTimeout(resolve, 250 * attempt));
      }
    }
  } catch (error) {
    file.state = 'failed';
    notify(entry);
    throw error;
  } finally { if (objectUrl) URL.revokeObjectURL(objectUrl); }
}

export function decodeImage(image: HTMLImageElement): Promise<void> {
  const entry = entries.get(image) ?? entryFor(image, image.currentSrc || image.src, false);
  observe?.(entry);
  if (entry.task) return entry.task;
  Object.assign(entry.file, { state: 'queued', loadedBytes: 0, totalBytes: null, attempt: 0 });
  entry.task = new Promise<void>((resolve, reject) => {
    const begin = () => {
      active++;
      void run(entry).then(resolve, error => { entry.task = undefined; reject(error); }).finally(() => {
        active--;
        const selected = queue.findIndex(job => job.entry.listeners.size > 0);
        queue.splice(Math.max(0, selected), 1)[0]?.begin();
      });
    };
    if (active < 4) begin(); else queue.push({ entry, begin });
  });
  return entry.task;
}
