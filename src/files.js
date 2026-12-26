/** Files that people upload to us: what we accept, and how we hand them back. */
export const mimeOf = (b) => (!Buffer.isBuffer(b) || b.length < 100 ? null : b.subarray(0, 5).toString() === '%PDF-' ? 'application/pdf' : b[0] === 255 && b[1] === 216 && b[2] === 255 ? 'image/jpeg' : b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'image/png' : null);
/** Always a download with a fixed name, so a file can never run as a page of ours. */
export function sendFile(res, name, read) {
  try { const f = read(); res.set({ 'Content-Type': f.mime, 'Content-Disposition': `attachment; filename="${name(f)}.${{ 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }[f.mime]}"`, 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; sandbox" }).send(f.body); } catch (e) { if (!e.status) throw e; res.status(e.status).send(e.message); }
}
