/** Readable message from a failed backend response (FastAPI `detail`). */
export async function backendError(res) {
  const { detail } = await res.json().catch(() => ({}));
  if (typeof detail === 'string') return new Error(detail);
  if (Array.isArray(detail)) return new Error(detail.map((d) => d.msg).join('; '));
  return new Error(`Backend error ${res.status}`);
}
