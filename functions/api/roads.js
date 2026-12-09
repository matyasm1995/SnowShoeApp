const VEGVESEN_WFS_URL =
  'https://ogckart-sn1.atlas.vegvesen.no/datex_3_1/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=datex_3_1:SituationSimple&outputFormat=application/json';
const DEFAULT_BBOX = '18.2,69.1,20.6,69.9,EPSG:4326';
const USER_AGENT =
  'TOGuides/2.0.0 (https://github.com/matyasm1995/SnowShoeApp; guide@tromsooutdoor.no)';

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const bbox = url.searchParams.get('bbox') || DEFAULT_BBOX;

  const upstream = `${VEGVESEN_WFS_URL}&bbox=${encodeURIComponent(bbox)}`;

  try {
    const res = await fetch(upstream, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
      cf: { cacheTtl: 180, cacheEverything: true },
    });

    return new Response(res.body, {
      status: res.status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=180',
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: 'Failed to reach Statens vegvesen WFS',
        detail: err instanceof Error ? err.message : String(err),
      }),
      {
        status: 502,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
        },
      }
    );
  }
}
