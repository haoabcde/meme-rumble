// Share retries for the same image so a transient fetch/decode error does not
// permanently poison character selection or repeatedly restart an in-flight load.
const pending = new WeakMap<HTMLImageElement, Promise<void>>();

export function decodeImage(image: HTMLImageElement): Promise<void> {
  const existing = pending.get(image);
  if (existing) return existing;
  const original = image.currentSrc || image.src;
  const task = (async () => {
    let last: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) {
        await new Promise(resolve => setTimeout(resolve, attempt * 250));
        image.removeAttribute('src');
        if (/^https?:/i.test(original)) {
          const url = new URL(original);
          url.searchParams.set('_asset_retry', String(Date.now()) + '-' + attempt);
          image.src = url.href;
        } else image.src = original;
      }
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          image.decode(),
          new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error('image decode timed out')), 8000); })
        ]);
        if (!image.naturalWidth || !image.naturalHeight) throw new Error('image has no pixels');
        return;
      } catch (error) { last = error; }
      finally { if (timeout !== undefined) clearTimeout(timeout); }
    }
    throw last instanceof Error ? last : new Error('image decode failed');
  })();
  pending.set(image, task);
  void task.finally(() => { if (pending.get(image) === task) pending.delete(image); }).catch(() => {});
  return task;
}
