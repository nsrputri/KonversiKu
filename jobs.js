const LEGACY_STORE = 'konversiku.tugas';
const PREFIX = LEGACY_STORE + '.';
const POLL_MS = 1500;

export const CODE_RE = /^[A-Za-z0-9_-]{43}$/;
export const PENDING = ['memuat', 'queued', 'processing'];

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function parse(value) {
  try { return JSON.parse(value); } catch { return null; }
}

function valid(job) {
  return job && typeof job.kode === 'string' && CODE_RE.test(job.kode)
    && typeof job.source === 'string' && typeof job.target === 'string';
}

function legacyJobs() {
  const list = parse(localStorage.getItem(LEGACY_STORE));
  return Array.isArray(list) ? list.filter(valid) : [];
}

export function loadJobs() {
  try {
    const records = new Map(legacyJobs().map(job => [job.kode, job]));
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(PREFIX)) continue;
      const job = parse(localStorage.getItem(key));
      if (valid(job) && key === PREFIX + job.kode) records.set(job.kode, job);
    }
    return [...records.values()].map(({kode, nama, source, target, dibuat}) => ({
      kode, nama: typeof nama === 'string' ? nama : '', source, target,
      dibuat: typeof dibuat === 'string' ? dibuat : '', status: 'memuat',
    })).sort((a, b) => b.dibuat.localeCompare(a.dibuat));
  } catch { return []; }
}

// Satu entri per kode supaya unggahan dari dua tab tidak saling menimpa.
export function saveJob({kode, nama, source, target, dibuat}) {
  try {
    localStorage.setItem(PREFIX + kode, JSON.stringify({kode, nama, source, target, dibuat}));
    return true;
  } catch { return false; }
}

export function removeJob(kode) {
  try {
    const legacy = legacyJobs();
    if (legacy.some(job => job.kode === kode)) {
      localStorage.setItem(LEGACY_STORE, JSON.stringify(legacy.filter(job => job.kode !== kode)));
    }
    localStorage.removeItem(PREFIX + kode);
    return true;
  } catch { return false; }
}

export function historyChanged(event) {
  return event.key === null || event.key === LEGACY_STORE || event.key.startsWith(PREFIX);
}

export async function copyCode(kode, message) {
  try {
    await navigator.clipboard.writeText(kode);
    message('Kode tugas disalin.');
  } catch { message('Salin manual kode ini: ' + kode); }
}

async function request(endpoint, kode, fallback) {
  const response = await fetch('/api/jobs/' + endpoint, {
    headers: {'X-Kode-Tugas': kode}, cache: 'no-store',
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(typeof data?.detail === 'string' ? data.detail : fallback, response.status);
  }
  return response;
}

export async function fetchStatus(kode) {
  try {
    const response = await request('status', kode, 'Status gagal dimuat.');
    const data = await response.json();
    const serverTime = Date.parse(response.headers.get('Date'));
    const remaining = Date.parse(data.kedaluwarsa) - (Number.isFinite(serverTime) ? serverTime : Date.now());
    return {...data, deadline: performance.now() + remaining,
      catatan: Array.isArray(data.catatan) ? data.catatan.filter(x => typeof x === 'string') : []};
  } catch (error) {
    if (error.status === 404) {
      // Setelah server membuang catatan, riwayat baru tidak perlu memeriksa kode ini lagi.
      try { localStorage.removeItem(PREFIX + kode); } catch {}
      return {status: 'hilang', pesan: 'Kode tidak ditemukan atau hasil sudah dihapus.'};
    }
    throw error;
  }
}

export async function downloadJob(job) {
  const response = await request('hasil', job.kode, 'Hasil gagal diunduh.');
  const blob = new Blob([await response.arrayBuffer()], {type: 'application/octet-stream'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = (job.nama ? job.nama.replace(/\.[^.]+$/, '') + '_hasil' : 'hasil') + '.' + job.target;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function expireJob(job, error) {
  if (error?.status === 404) {
    job.status = 'hilang';
    job.pesan = error.message;
  } else {
    job.status = 'expired';
    job.pesan = error?.message || 'Hasil sudah kedaluwarsa dan dihapus.';
  }
}

function nextCheck(job) {
  if (PENDING.includes(job.status)) return POLL_MS;
  if (job.status === 'success') return job.deadline - performance.now();
  return Infinity;
}

export function watchJobs(getJobs, update, onError) {
  let timer, polling = false;
  async function refresh() {
    if (polling) return;
    clearTimeout(timer);
    if (document.hidden) return;
    polling = true;
    try {
      for (const job of getJobs()) {
        if (PENDING.includes(job.status)) {
          try { Object.assign(job, await fetchStatus(job.kode)); }
          catch (error) { onError(job, error); continue; }
        } else if (job.status !== 'success') continue;
        if (nextCheck(job) <= 0) expireJob(job);
        update(job);
      }
    } finally {
      polling = false;
      const delay = Math.min(Infinity, ...getJobs().map(nextCheck).filter(Number.isFinite));
      if (Number.isFinite(delay)) timer = setTimeout(refresh, Math.max(0, delay));
    }
  }
  document.addEventListener('visibilitychange', refresh);
  return refresh;
}
