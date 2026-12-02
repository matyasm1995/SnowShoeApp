function escapeXml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeFilenameStem(raw) {
  const cleaned = String(raw || 'to-guides-activity')
    .replace(/\.gpx$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return cleaned || 'to-guides-activity';
}

function base64UrlToUint8Array(str) {
  const normalized = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function inflateRawToString(bytes) {
  const MAX_DECODED_BYTES = 512 * 1024;
  const stream = new Response(bytes).body.pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_DECODED_BYTES) {
      throw new Error('Decoded GPX payload exceeds limit');
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}

function buildGpxFromCompactPayload(payload) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.p) || payload.p.length < 2) {
    throw new Error('Track must contain at least 2 points');
  }

  const name = String(payload.n || 'TO Guides Activity').slice(0, 120);
  const type = String(payload.t || 'hiking').slice(0, 40);
  const startSec = Number(payload.s);
  if (!Number.isFinite(startSec) || startSec <= 0) {
    throw new Error('Invalid start timestamp');
  }

  const startIso = new Date(Math.round(startSec * 1000)).toISOString();
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="TO Guides" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <metadata>',
    `    <name>${escapeXml(name)}</name>`,
    `    <time>${startIso}</time>`,
    '  </metadata>',
    '  <trk>',
    `    <name>${escapeXml(name)}</name>`,
    `    <type>${escapeXml(type)}</type>`,
    '    <trkseg>',
  ];

  let latInt = 0;
  let lonInt = 0;
  let curSec = Math.round(startSec);

  for (let i = 0; i < payload.p.length; i++) {
    const row = payload.p[i];
    if (!Array.isArray(row) || row.length < 4) continue;
    const dLat = Number(row[0]);
    const dLon = Number(row[1]);
    const ele = row[2];
    const dtSec = Number(row[3]);
    if (!Number.isFinite(dLat) || !Number.isFinite(dLon) || !Number.isFinite(dtSec)) continue;

    if (i === 0) {
      latInt = dLat;
      lonInt = dLon;
      curSec = Math.round(startSec) + Math.max(0, Math.round(dtSec));
    } else {
      latInt += dLat;
      lonInt += dLon;
      curSec += Math.max(1, Math.round(dtSec));
    }

    const lat = latInt / 1e5;
    const lon = lonInt / 1e5;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;

    const eleTag =
      ele !== null && ele !== undefined && Number.isFinite(Number(ele))
        ? `<ele>${Math.round(Number(ele))}</ele>`
        : '';
    const timeIso = new Date(curSec * 1000).toISOString();
    lines.push(
      `      <trkpt lat="${lat.toFixed(5)}" lon="${lon.toFixed(5)}">${eleTag}<time>${timeIso}</time></trkpt>`
    );
  }

  lines.push('    </trkseg>', '  </trk>', '</gpx>', '');
  return {
    gpx: lines.join('\n'),
    filename: `${sanitizeFilenameStem(payload.f)}.gpx`,
  };
}

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const encoded = (url.searchParams.get('d') || '').trim();

  if (!encoded) {
    return new Response('Missing GPX track payload (?d=...).', {
      status: 400,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  try {
    const compressed = base64UrlToUint8Array(encoded);
    const jsonText = await inflateRawToString(compressed);
    const payload = JSON.parse(jsonText);
    const { gpx, filename } = buildGpxFromCompactPayload(payload);

    return new Response(gpx, {
      status: 200,
      headers: {
        'Content-Type': 'application/gpx+xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid GPX payload';
    return new Response(`Could not build GPX: ${msg}`, {
      status: 400,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}
