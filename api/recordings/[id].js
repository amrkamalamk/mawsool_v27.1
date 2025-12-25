
/**
 * Vercel Serverless Function: Recording Stream Proxy
 * Path: /api/recordings/[id].js
 */

export default async function handler(req, res) {
  const { id } = req.query; 
  const REGION = 'mec1.pure.cloud';
  const clientId = process.env.GENESYS_CLIENT_ID;
  const clientSecret = process.env.GENESYS_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    return res.status(500).json({ error: 'OAuth failure', message: 'Credentials missing in environment.' });
  }

  try {
    const authHeader = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const authRes = await fetch(`https://login.${REGION}/oauth/token`, {
      method: 'POST',
      headers: { 'Authorization': `Basic ${authHeader}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials'
    });

    if (!authRes.ok) return res.status(500).json({ error: 'OAuth failure' });
    const { access_token } = await authRes.json();

    // Fetch recording metadata
    const recsRes = await fetch(`https://api.${REGION}/api/v2/conversations/${id}/recordings`, {
      headers: { 'Authorization': `Bearer ${access_token}` }
    });

    if (!recsRes.ok) return res.status(200).json({ status: "processing", message: "Metadata lookup failed" });

    const recordings = await recsRes.json();
    const recList = Array.isArray(recordings) ? recordings : [recordings];
    const recording = recList.find(r => r.state === 'AVAILABLE' && r.media === 'AUDIO');

    if (!recording) {
      return res.status(200).json({ status: "processing", message: "Recording still processing or metadata pending" });
    }

    // Resolve media URI
    const mediaRes = await fetch(`https://api.${REGION}/api/v2/conversations/${id}/recordings/${recording.id}?format=MP3&download=true`, {
      headers: { 'Authorization': `Bearer ${access_token}` }
    });

    if (!mediaRes.ok) {
      return res.status(200).json({ status: "processing", message: "Media resolution in progress (202 prepared)" });
    }

    const mediaData = await mediaRes.json();
    const mediaUri = mediaData.mediaUri || (mediaData.mediaUris && Object.values(mediaData.mediaUris)[0]?.uri);

    if (!mediaUri) return res.status(200).json({ status: "processing", message: "Media link resolution pending" });

    // Stream the audio
    const audioStreamRes = await fetch(mediaUri);
    if (!audioStreamRes.ok) throw new Error('Upstream audio source unreachable');

    const contentType = audioStreamRes.headers.get('content-type') || 'audio/mpeg';
    const contentLength = audioStreamRes.headers.get('content-length');

    res.setHeader('Content-Type', contentType);
    if (contentLength) res.setHeader('Content-Length', contentLength);
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Access-Control-Allow-Origin', '*');

    const arrayBuffer = await audioStreamRes.arrayBuffer();
    return res.send(Buffer.from(arrayBuffer));

  } catch (error) {
    return res.status(500).json({ error: 'Internal Error', message: error.message });
  }
}
