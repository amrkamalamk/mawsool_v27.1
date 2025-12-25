
import React, { useState, useEffect, useRef } from 'react';
import { fetchMonitorRecordings, MonitorRecording } from '../services/genesysService';

const MonitorView: React.FC = () => {
  const [recordings, setRecordings] = useState<MonitorRecording[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchData = async () => {
    try {
      const data = await fetchMonitorRecordings();
      setRecordings(data);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Polling failure');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    pollTimerRef.current = setInterval(fetchData, 10000);
    return () => { if (pollTimerRef.current) clearInterval(pollTimerRef.current); };
  }, []);

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <div className="bg-indigo-600 p-6 md:p-8 rounded-[2rem] text-white shadow-xl shadow-indigo-500/20 flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 bg-white/20 rounded-2xl flex items-center justify-center">
            <i className="fa-solid fa-satellite-dish animate-pulse"></i>
          </div>
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest opacity-70">Diagnostic Terminal</p>
            <h3 className="text-xl font-black uppercase tracking-tight">Live Recording Monitor</h3>
          </div>
        </div>
        <div className="flex gap-4">
          <div className="px-4 py-2 bg-white/10 rounded-xl border border-white/20 text-center min-w-[100px]">
            <p className="text-[8px] font-black uppercase opacity-60">Status</p>
            <p className="text-xs font-bold">{loading ? 'Scanning...' : 'Active'}</p>
          </div>
          <div className="px-4 py-2 bg-white/10 rounded-xl border border-white/20 text-center min-w-[100px]">
            <p className="text-[8px] font-black uppercase opacity-60">Verified Playable</p>
            <p className="text-xs font-bold">{recordings.length}</p>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-2xl text-red-500 text-xs font-bold flex items-center gap-3">
          <i className="fa-solid fa-circle-exclamation"></i>
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {recordings.length === 0 ? (
          <div className="col-span-full py-20 bg-slate-50 dark:bg-slate-800/40 rounded-[2rem] border-2 border-dashed border-slate-200 dark:border-slate-800 text-center space-y-4">
            <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
            <p className="text-xs font-black uppercase tracking-widest text-slate-400">
              No API-ready recordings detected yet. Polling…
            </p>
          </div>
        ) : (
          recordings.map((rec) => (
            <div 
              key={rec.id} // Stable key to prevent re-creation
              className="bg-white dark:bg-slate-900 p-6 rounded-[2rem] border border-slate-100 dark:border-slate-800 shadow-sm hover:shadow-md transition-shadow flex flex-col gap-4"
            >
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[9px] font-black uppercase text-indigo-500 tracking-tighter">API-Ready Signal</p>
                  <p className="text-sm font-black text-slate-900 dark:text-white truncate max-w-[180px]">{rec.subject}</p>
                </div>
                <div className="text-right">
                  <p className="text-[8px] font-bold text-slate-400 uppercase">{new Date(rec.startTime).toLocaleString('en-IQ', { timeZone: 'Asia/Baghdad' })}</p>
                  <p className="text-[8px] font-black text-emerald-500 uppercase">Baghdad Sync</p>
                </div>
              </div>

              {/* Stable Audio Control */}
              <div className="relative">
                <audio 
                  controls 
                  preload="none"
                  className="w-full h-10 outline-none"
                  onError={(e) => {
                    const parent = e.currentTarget.parentElement;
                    if (parent) {
                      const msg = parent.querySelector('.audio-error');
                      if (msg) msg.classList.remove('hidden');
                    }
                  }}
                >
                  <source src={`/api/recordings/${rec.conversationId}`} type="audio/mpeg" />
                </audio>
                <p className="audio-error hidden mt-2 text-[8px] font-bold text-red-500 uppercase text-center">
                  Playback failure. Signal might be restricted or metadata expired.
                </p>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="p-6 bg-slate-50 dark:bg-slate-800/40 rounded-[2rem] border border-slate-100 dark:border-slate-800">
        <p className="text-[8px] font-black uppercase text-slate-400 mb-2">Technical assumptions</p>
        <ul className="text-[10px] space-y-2 text-slate-500 dark:text-slate-400">
          <li>• Scan interval: 10 seconds (Last 48 hours sliding window).</li>
          <li>• Media Resolution: Only returning <span className="text-emerald-500">AVAILABLE</span> status with validated media URIs.</li>
          <li>• Baghdad Time: All timestamps adjusted to UTC+3 (Baghdad Standard).</li>
          <li>• Playback Stability: Controls are persistent; source is proxied via secure serverless bridge.</li>
        </ul>
      </div>
    </div>
  );
};

export default MonitorView;
