
/**
 * Vercel Serverless Function: Staffing Planner Forecast
 * Path: /api/planner/forecast.js
 * 
 * Logic:
 * 1. Scans last 14 days of historical analytics for a specific queue.
 * 2. Uses 'nAnswered' and 'tHandle' to model demand.
 * 3. Aggregates data by Baghdad Hour (UTC+3) and DOW.
 * 4. Business Day Shift: Hours 00:00, 01:00, 02:00 are mapped to the previous DOW.
 * 5. Operating Window: 09:00 -> 03:00 (+1d).
 * 6. Calculation: Intensity = (Answered * AHT) / 3600.
 * 7. Staffing: ceil(Intensity * 1.3) [30% Shrinkage].
 */

export default async function handler(req, res) {
  const { queueId } = req.query;
  const REGION = 'mec1.pure.cloud';
  const clientId = process.env.GENESYS_CLIENT_ID;
  const clientSecret = process.env.GENESYS_CLIENT_SECRET;

  if (!queueId) return res.status(400).json({ error: 'queueId is required' });
  if (!clientId || !clientSecret) return res.status(500).json({ error: 'Credentials missing' });

  try {
    // 1. OAuth
    const authHeader = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const authRes = await fetch(`https://login.${REGION}/oauth/token`, {
      method: 'POST',
      headers: { 'Authorization': `Basic ${authHeader}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials'
    });
    
    if (!authRes.ok) throw new Error('OAuth failure');
    const { access_token } = await authRes.json();

    // 2. Interval: Last 15 days to ensure we cover 14 full Baghdad business cycles
    const now = new Date();
    const start = new Date(now.getTime() - (15 * 24 * 60 * 60 * 1000));
    const interval = `${start.toISOString().split('.')[0]}Z/${now.toISOString().split('.')[0]}Z`;

    // 3. Aggregate Query for Answered calls and Handle Time
    const query = {
      interval: interval,
      groupBy: ["queueId"],
      granularity: "PT1H",
      filter: { type: "and", clauses: [{ type: "and", predicates: [{ dimension: "queueId", value: queueId }] }] },
      metrics: ["nAnswered", "tHandle"]
    };

    const aggRes = await fetch(`https://api.${REGION}/api/v2/analytics/conversations/aggregates/query`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(query)
    });

    if (!aggRes.ok) throw new Error('Analytics Query failed');
    const data = await aggRes.json();
    const results = data.results?.[0]?.data || [];

    // 4. Map-Reduce into [DayOfWeek][Hour]
    const stats = {}; // key: "dow-hour"

    results.forEach(bucket => {
      const utcDate = new Date(bucket.interval.split('/')[0]);
      // Convert to Baghdad Time (UTC+3)
      const bagDate = new Date(utcDate.getTime() + (3 * 60 * 60 * 1000));
      
      const hour = bagDate.getUTCHours();
      let dow = bagDate.getUTCDay();

      // BUSINESS RULE: 00:00 - 02:59 belongs to the previous business day
      if (hour < 3) {
        dow = (dow + 6) % 7; 
      }

      const metrics = bucket.metrics || [];
      const answered = metrics.find(m => m.metric === 'nAnswered')?.stats?.count || 0;
      const tHandle = metrics.find(m => m.metric === 'tHandle')?.stats?.sum || 0;
      const countHandle = metrics.find(m => m.metric === 'tHandle')?.stats?.count || 0;
      
      // Calculate AHT for this specific bucket
      const aht = countHandle > 0 ? (tHandle / 1000) / countHandle : 0;

      const key = `${dow}-${hour}`;
      if (!stats[key]) stats[key] = { answered: [], ahts: [] };
      stats[key].answered.push(answered);
      stats[key].ahts.push(aht);
    });

    // 5. Build 7-day forecast (Operating hours: 09:00 -> 02:59 next day)
    const forecast = [];
    const validHours = [9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,0,1,2];

    for (let d = 0; d < 7; d++) {
      for (const h of validHours) {
        const key = `${d}-${h}`;
        const s = stats[key] || { answered: [0], ahts: [0] };
        
        // Day-of-week matching: Average historical data for this DOW/Hour
        const avgAnswered = s.answered.reduce((a, b) => a + b, 0) / s.answered.length;
        const avgAht = s.ahts.reduce((a, b) => a + b, 0) / s.ahts.length;

        // Intensity Logic: (Calls * AHT) / 3600
        const intensity = (avgAnswered * avgAht) / 3600;
        
        // Final required agents: ceiling(intensity * 1.3) [Shrinkage buffer]
        const required = Math.ceil(intensity * 1.3);

        forecast.push({
          hour: h,
          dayOfWeek: d,
          requiredAgents: Math.max(required, 1), // Floor at 1 for safety
          avgCalls: Math.round(avgAnswered * 10) / 10,
          avgAht: Math.round(avgAht)
        });
      }
    }

    return res.status(200).json({
      intervals: forecast,
      generatedAt: new Date().toISOString()
    });

  } catch (err) {
    console.error('Planner API Error:', err);
    return res.status(500).json({ error: 'Forecast generation failed', details: err.message });
  }
}
