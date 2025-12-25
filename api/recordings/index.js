
/**
 * Vercel Serverless Function: Recording Discovery (Monitor Mode)
 * Path: /api/recordings/index.js
 */

export default async function handler(req, res) {
  const { testMode } = req.query;
  const REGION = 'mec1.pure.cloud';
  const clientId = process.env.GENESYS_CLIENT_ID;
  const clientSecret = process.env.GENESYS_CLIENT_SECRET;

  if (testMode !== 'true') {
    return res.status(400).json({ error: 'Endpoint restricted to testMode only.' });
  }

  // Robust check for Vercel Environment Variables
  if (!clientId || !clientSecret) {
    return res.status(500).json({ 
      error: 'Credentials missing', 
      message: 'GENESYS_CLIENT_ID or GENESYS_CLIENT_SECRET not found in environment.' 
    });
  }

  try {
    // 1. OAuth
    const authHeader = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const authRes = await fetch(`https://login.${REGION}/oauth/token`, {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${authHeader}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: 'grant_type=client_credentials'
    });
    if (!authRes.ok) throw new Error('OAuth authentication failed with Genesys Cloud.');
    const { access_token } = await authRes.json();

    // 2. Query last 48 hours (sliding window)
    const now = new Date();
    const fortyEightHoursAgo = new Date(now.getTime() - (48 * 60 * 60 * 1000));
    const interval = `${fortyEightHoursAgo.toISOString().split('.')[0]}Z/${now.toISOString().split('.')[0]}Z`;

    const analyticsRes = await fetch(`https://api.${REGION}/api/v2/analytics/conversations/details/query`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        interval: interval,
        paging: { pageSize: 20, pageNumber: 1 },
        order: "desc",
        orderBy: "conversationStart"
      })
    });

    if (!analyticsRes.ok) throw new Error('Failed to query conversation analytics.');
    const analyticsData = await analyticsRes.json();
    const conversations = analyticsData.conversations || [];

    // 3. Resolve and filter for AVAILABLE audio recordings
    const playableResults = [];
    
    // Process in parallel for speed
    await Promise.all(conversations.map(async (conv) => {
      try {
        const recsRes = await fetch(`https://api.${REGION}/api/v2/conversations/${conv.conversationId}/recordings`, {
          headers: { 'Authorization': `Bearer ${access_token}` }
        });
        
        if (recsRes.ok) {
          const recordings = await recsRes.json();
          const list = Array.isArray(recordings) ? recordings : [recordings];
          
          list.forEach(r => {
            // Requirement: Only AVAILABLE, mediaUris must exist, must be audio
            const hasMedia = r.mediaUris && Object.keys(r.mediaUris).length > 0;
            if (r.state === 'AVAILABLE' && r.id && hasMedia) {
              playableResults.push({
                id: r.id,
                conversationId: conv.conversationId,
                subject: conv.participants?.find(p => p.purpose === 'customer' || p.purpose === 'external')?.sessions?.[0]?.ani || 'Trunk/External',
                startTime: conv.conversationStart,
                state: r.state
              });
            }
          });
        }
      } catch (err) {
        // Skip individual errors to maintain feed stability
      }
    }));

    // Return exact flat array structure requested
    return res.status(200).json(playableResults.sort((a,b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()).slice(0, 15));

  } catch (error) {
    return res.status(500).json({ error: 'Genesys API error', message: error.message });
  }
}
