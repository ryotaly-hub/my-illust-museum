// サーバーとのやりとり。

export class ApiError extends Error {
  constructor(message, status, data = {}) {
    super(message);
    Object.assign(this, { status, data });
  }
}

// body は、画像（Blob）か、JSON にする物
export async function send(method, path, body) {
  const image = body instanceof Blob;
  let res;
  try {
    res = await fetch(`api/${path}`, { method, headers: body && !image ? { 'Content-Type': 'application/json' } : {}, body: image ? body : body && JSON.stringify(body) });
  } catch {
    throw new ApiError('通信できませんでした。入れた内容は残っているので、電波のよい所でもう一度押してください', 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new ApiError(data?.error ?? `うまくいきませんでした（${res.status}）`, res.status, data ?? {});
  return data;
}

// 飾る絵とみっちゃんの紹介。最初の 1 点が登録されるまでと、サーバーのない確認用の配信（404）では、見本の絵を飾る（sample が true）
export async function exhibits({ sample = false } = {}) {
  const get = async (url) => {
    const res = await fetch(url);
    if (res.status === 404 && url.startsWith('api/')) return null;
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    return res.json();
  };
  const [live, stand, portrait] = await Promise.all([sample ? null : get('api/museum'), get('sample/artist.json'),
    fetch('portrait/artist.json').then((r) => (r.ok ? r.json() : null))]); // 本物の肖像は git に入れないので、なければ見本の肖像を飾る
  const empty = !live?.works.length;
  return { live: !!live, sample: empty, works: empty ? await get('sample/works.json') : live.works, rose: live?.rose ?? null, artist: { ...stand, ...portrait, ...live?.artist } };
}
