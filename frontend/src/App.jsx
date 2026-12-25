import { useEffect, useState, useCallback, useMemo } from 'react'
import {
  LayoutDashboard,
  Video,
  AlertTriangle,
  Search,
  Activity,
  Settings,
  Sun,
  Moon,
  Bell,
  RefreshCw,
  Upload,
  FileText,
  AlertCircle,
  CheckCircle2,
  Clock,
  Shield,
  Camera,
  X,
  Zap,
  ChevronRight,
  User,
  Radio,
  Sparkles,
  Server,
} from 'lucide-react'
import { api } from './api'

const SEVERITY_MAP = {
  critical: { color: 'var(--red)', bg: 'rgba(240,68,56,0.12)', border: 'rgba(240,68,56,0.32)' },
  high: { color: 'var(--orange)', bg: 'rgba(255,159,67,0.12)', border: 'rgba(255,159,67,0.32)' },
  medium: { color: 'var(--amber)', bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.32)' },
  low: { color: 'var(--teal)', bg: 'var(--teal-soft)', border: 'var(--teal-border)' },
}

const STATUS_MAP = {
  completed: { color: 'var(--green)', bg: 'rgba(53,201,138,0.12)', border: 'rgba(53,201,138,0.32)' },
  failed: { color: 'var(--red)', bg: 'rgba(240,68,56,0.12)', border: 'rgba(240,68,56,0.32)' },
  queued: { color: 'var(--text-secondary)', bg: 'var(--bg-inset)', border: 'var(--border-subtle)' },
  detecting: { color: 'var(--amber)', bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.32)' },
  indexed: { color: 'var(--teal)', bg: 'var(--teal-soft)', border: 'var(--teal-border)' },
}

function Badge({ label, type = 'severity' }) {
  const key = label?.toLowerCase() || ''
  const cfg = (type === 'severity' ? SEVERITY_MAP[key] : STATUS_MAP[key]) || STATUS_MAP.queued
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-mono font-semibold uppercase tracking-wider rounded border"
      style={{ color: cfg.color, backgroundColor: cfg.bg, borderColor: cfg.border }}
    >
      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: cfg.color }} />
      {label || 'unknown'}
    </span>
  )
}

function formatTime(iso) {
  if (!iso) return '—'
  return new Date(iso).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function getInitialTheme() {
  try {
    const saved = localStorage.getItem('argusflow-theme')
    if (saved === 'dark' || saved === 'light') return saved
    if (window.matchMedia?.('(prefers-color-scheme: light)').matches) return 'light'
  } catch {
    // ignore
  }
  return 'dark'
}

/* Pure SVG Operational Readiness Ring */
function ReadinessRing({ percent = 100 }) {
  const r = 40
  const c = 2 * Math.PI * r
  const dash = (Math.max(0, Math.min(100, percent)) / 100) * c
  return (
    <div className="relative w-24 h-24 shrink-0">
      <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--chart-grid)" strokeWidth="8" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="var(--teal)"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c - dash}`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-lg font-semibold leading-none">{percent}%</span>
        <span className="text-[9px] font-mono uppercase mt-1" style={{ color: 'var(--text-muted)' }}>
          Ready
        </span>
      </div>
    </div>
  )
}

/* Pure SVG Latency Trend Chart */
function LatencySparkline({ values = [] }) {
  if (values.length < 2) {
    return (
      <div className="h-28 flex items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
        Need at least 2 completed jobs for latency trend.
      </div>
    )
  }
  const width = 520
  const height = 110
  const pad = 12
  const max = Math.max(...values, 1)
  const min = Math.min(...values, 0)
  const range = max - min || 1
  const pts = values.map((v, i) => ({
    x: pad + (i / (values.length - 1)) * (width - pad * 2),
    y: height - pad - ((v - min) / range) * (height - pad * 2),
  }))
  const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ')
  const area = `${line} L ${width - pad} ${height - pad} L ${pad} ${height - pad} Z`

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-28 overflow-visible">
      <defs>
        <linearGradient id="socTealArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--teal)" stopOpacity="0.26" />
          <stop offset="100%" stopColor="var(--teal)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((f) => (
        <line
          key={f}
          x1={pad}
          x2={width - pad}
          y1={pad + f * (height - pad * 2)}
          y2={pad + f * (height - pad * 2)}
          stroke="var(--chart-grid)"
          strokeDasharray="3 4"
        />
      ))}
      <path d={area} fill="url(#socTealArea)" />
      <path d={line} fill="none" stroke="var(--teal)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      {pts.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r="3" fill="var(--bg-surface)" stroke="var(--teal)" strokeWidth="1.8" />
      ))}
    </svg>
  )
}

/* Pure SVG Severity Donut */
function SeverityDonut({ counts }) {
  const entries = [
    { key: 'critical', label: 'Critical', count: counts.critical || 0, color: 'var(--red)' },
    { key: 'high', label: 'High', count: counts.high || 0, color: 'var(--orange)' },
    { key: 'medium', label: 'Medium', count: counts.medium || 0, color: 'var(--amber)' },
    { key: 'low', label: 'Low', count: counts.low || 0, color: 'var(--teal)' },
  ]
  const total = entries.reduce((sum, e) => sum + e.count, 0)
  const r = 36
  const c = 2 * Math.PI * r
  let offset = 0

  return (
    <div className="flex items-center gap-5">
      <div className="relative w-24 h-24 shrink-0">
        <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
          <circle cx="50" cy="50" r={r} fill="none" stroke="var(--chart-grid)" strokeWidth="9" />
          {total > 0 &&
            entries.map((e) => {
              const dash = (e.count / total) * c
              const el = (
                <circle
                  key={e.key}
                  cx="50"
                  cy="50"
                  r={r}
                  fill="none"
                  stroke={e.color}
                  strokeWidth="9"
                  strokeDasharray={`${dash} ${c - dash}`}
                  strokeDashoffset={-offset}
                />
              )
              offset += dash
              return el
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-lg font-semibold leading-none">{total}</span>
          <span className="text-[9px] font-mono uppercase mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Total
          </span>
        </div>
      </div>

      <div className="flex-1 space-y-1.5">
        {entries.map((e) => {
          const pct = total > 0 ? Math.round((e.count / total) * 100) : 0
          return (
            <div key={e.key} className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: e.color }} />
                {e.label}
              </span>
              <span className="font-mono text-[11px]">
                {e.count} <span style={{ color: 'var(--text-muted)' }}>({pct}%)</span>
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* Surveillance Camera Feed Tile (Live Monitoring hero) */
function CameraTile({ camera, latestJob, previewUrl, onSelect }) {
  const sev = latestJob?.severity?.toLowerCase() || 'low'
  const color = SEVERITY_MAP[sev]?.color || 'var(--teal)'
  const label = latestJob ? latestJob.event_type.replace(/_/g, ' ').toUpperCase() : 'NO MOTION'
  const conf = latestJob?.metadata?.confidence
    ? `${Math.round(latestJob.metadata.confidence * 1000) / 10}%`
    : latestJob?.job_type === 'frame'
      ? 'DECODED'
      : '—'

  return (
    <div
      onClick={() => latestJob && onSelect(latestJob)}
      className="border rounded-xl overflow-hidden flex flex-col cursor-pointer"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      {/* Viewport Header */}
      <div
        className="px-3.5 py-2 border-b flex items-center justify-between text-[11px] font-mono"
        style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-inset)' }}
      >
        <div className="flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full live-pulse" style={{ backgroundColor: 'var(--green)' }} />
          <span className="font-semibold">{camera.id}</span>
          <span style={{ color: 'var(--text-muted)' }}>|</span>
          <span style={{ color: 'var(--text-secondary)' }}>{camera.zone.replace(/_/g, ' ').toUpperCase()}</span>
        </div>
        <span style={{ color: 'var(--green)' }}>LIVE</span>
      </div>

      {/* Simulated CV Feed Canvas */}
      <div
        className="relative h-44 flex items-center justify-center overflow-hidden"
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% 40%, rgba(22,184,166,0.08), transparent 65%), linear-gradient(var(--border-subtle) 1px, transparent 1px), linear-gradient(90deg, var(--border-subtle) 1px, transparent 1px)',
          backgroundSize: '100% 100%, 28px 28px, 28px 28px',
          backgroundColor: 'var(--bg-inset)',
        }}
      >
        
        <img
          src={previewUrl || `/cameras/${camera.id}.jpg`}
          alt={camera.zone}
          className="absolute inset-0 w-full h-full object-cover opacity-55"
        />
        {/* Corner reticle marks */}
        <div className="absolute top-3 left-3 w-3.5 h-3.5 border-t-2 border-l-2" style={{ borderColor: 'var(--border-strong)' }} />
        {/* Corner reticle marks */}
        <div className="absolute top-3 left-3 w-3.5 h-3.5 border-t-2 border-l-2" style={{ borderColor: 'var(--border-strong)' }} />
        <div className="absolute top-3 right-3 w-3.5 h-3.5 border-t-2 border-r-2" style={{ borderColor: 'var(--border-strong)' }} />
        <div className="absolute bottom-3 left-3 w-3.5 h-3.5 border-b-2 border-l-2" style={{ borderColor: 'var(--border-strong)' }} />
        <div className="absolute bottom-3 right-3 w-3.5 h-3.5 border-b-2 border-r-2" style={{ borderColor: 'var(--border-strong)' }} />

        {/* Bounding Box Overlay */}
        <div
          className="relative border-2 rounded-sm px-6 py-8"
          style={{ borderColor: latestJob ? color : 'var(--border-strong)' }}
        >
          <span
            className="absolute -top-5 left-0 text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-t whitespace-nowrap"
            style={{
              backgroundColor: latestJob ? color : 'var(--bg-elevated)',
              color: latestJob ? '#0B1220' : 'var(--text-secondary)',
            }}
          >
            {label} | {conf}
          </span>
          <Camera className="w-6 h-6 opacity-40" style={{ color: latestJob ? color : 'var(--text-muted)' }} />
        </div>

        {/* Bottom Overlay Timestamp */}
        <div
          className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[10px] font-mono"
          style={{ color: 'var(--text-muted)' }}
        >
          <span>YOLOv8 · {camera.fps} FPS</span>
          <span>{latestJob ? formatTime(latestJob.created_at) : 'STANDBY'}</span>
        </div>
      </div>

      {/* Tile Footer */}
      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
        <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
          {latestJob ? latestJob.summary : 'Monitoring active — awaiting event trigger.'}
        </span>
        {latestJob && <Badge label={latestJob.severity} type="severity" />}
      </div>
    </div>
  )
}

const DEFAULT_CAMERAS = [
  { id: 'cam_dock_02', zone: 'loading_dock', fps: 24 },
  { id: 'cam_park_03', zone: 'west_parking', fps: 20 },
  { id: 'cam_lobby_01', zone: 'main_lobby', fps: 30 },
  { id: 'cam_upload_01', zone: 'main_entrance', fps: 15 },
]

const SUGGESTED_QUERIES = [
  'unauthorized vehicle in loading dock',
  'loitering near parking EV chargers',
  'main lobby door held open',
  'frame capture at main entrance',
]

export default function App() {
  const [theme, setTheme] = useState(getInitialTheme)
  const [activeTab, setActiveTab] = useState('overview')
  const [health, setHealth] = useState(null)
  const [metrics, setMetrics] = useState(null)
  const [jobs, setJobs] = useState([])
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [selectedJob, setSelectedJob] = useState(null)
  const [globalSearch, setGlobalSearch] = useState('')
  const [showNotifs, setShowNotifs] = useState(false)

  // Incident Center state
  const [incSeverity, setIncSeverity] = useState('all')
  const [incStatuses, setIncStatuses] = useState({})
  const [incBrief, setIncBrief] = useState(null)
  const [incBriefing, setIncBriefing] = useState(false)

  // Semantic Search state
  const [query, setQuery] = useState('unauthorized vehicle in loading dock')
  const [zoneFilter, setZoneFilter] = useState('')
  const [severityFilter, setSeverityFilter] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [brief, setBrief] = useState(null)
  const [searching, setSearching] = useState(false)
  const [briefing, setBriefing] = useState(false)

  // Upload state
  const [file, setFile] = useState(null)
  const [cameraId, setCameraId] = useState('cam_upload_01')
  const [uploadZone, setUploadZone] = useState('main_entrance')
  const [uploadSeverity, setUploadSeverity] = useState('medium')
  const [uploadMsg, setUploadMsg] = useState('')
  const [previews, setPreviews] = useState({})

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    try {
      localStorage.setItem('argusflow-theme', theme)
    } catch {
      // ignore
    }
  }, [theme])

  const loadData = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true)
    try {
      const [h, m, j] = await Promise.all([api.health(), api.getMetrics(), api.listJobs(50)])
      setHealth(h)
      setMetrics(m)
      setJobs(j)
      setError('')
    } catch (err) {
      setError(err.message || 'Unable to reach backend API')
    } finally {
      if (isManual) setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    loadData()
    const id = setInterval(() => loadData(false), 3000)
    return () => clearInterval(id)
  }, [loadData])

  const analytics = useMemo(() => {
    const severityCounts = { critical: 0, high: 0, medium: 0, low: 0 }
    const zoneCounts = {}
    const cameras = new Set()
    const latencies = []

    for (const j of [...jobs].reverse()) {
      const s = j.severity?.toLowerCase()
      if (s in severityCounts) severityCounts[s] += 1
      if (j.zone) zoneCounts[j.zone] = (zoneCounts[j.zone] || 0) + 1
      if (j.camera_id) cameras.add(j.camera_id)
      if (j.latency_ms != null) latencies.push(j.latency_ms)
    }

    const zones = Object.entries(zoneCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }))

    const total = jobs.length
    const failed = metrics?.failed ?? 0
    const readiness = total > 0 ? Math.round(((total - failed) / total) * 100) : health?.status === 'ok' ? 100 : 0
    const highAlerts = jobs.filter((j) => ['high', 'critical'].includes(j.severity?.toLowerCase()))

    return { severityCounts, zones, cameras: Math.max(cameras.size, 0), latencies, readiness, highAlerts }
  }, [jobs, metrics, health])

  const incidentList = useMemo(() => {
    if (incSeverity === 'all') return jobs
    return jobs.filter((j) => j.severity?.toLowerCase() === incSeverity)
  }, [jobs, incSeverity])

  const handleGlobalSearchSubmit = (e) => {
    e.preventDefault()
    if (!globalSearch.trim()) return
    setQuery(globalSearch.trim())
    setActiveTab('search')
  }

  const handleSearch = async (e, overrideQ) => {
    e?.preventDefault()
    const q = (overrideQ ?? query).trim()
    if (!q) return
    setSearching(true)
    setError('')
    try {
      const res = await api.searchEvents({
        q,
        zone: zoneFilter || undefined,
        severity: severityFilter || undefined,
        limit: 10,
      })
      setSearchResults(res.results || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setSearching(false)
    }
  }

  const handleGenerateBrief = async (target = 'search', customQuery) => {
    const q = (customQuery ?? query).trim()
    if (!q) return
    if (target === 'incident') setIncBriefing(true)
    else setBriefing(true)
    setError('')
    try {
      const res = await api.createBrief({
        query: q,
        zone: target === 'search' ? zoneFilter || undefined : undefined,
        severity: target === 'search' ? severityFilter || undefined : undefined,
        limit: 6,
      })
      if (target === 'incident') setIncBrief(res)
      else setBrief(res)
    } catch (err) {
      setError(err.message)
    } finally {
      if (target === 'incident') setIncBriefing(false)
      else setBriefing(false)
    }
  }

  const handleFrameUpload = async (e) => {
    e.preventDefault()
    if (!file) return
    setUploadMsg('Uploading frame...')
    try {
      const res = await api.ingestFrame(file, {
        camera_id: cameraId,
        zone: uploadZone,
        severity: uploadSeverity,
        event_type: 'frame_capture',
      })
      setPreviews((prev) => ({ ...prev, [cameraId]: URL.createObjectURL(file) }))
      setUploadMsg(`Queued ${res.job_id}`)
      setFile(null)
      e.target.reset()
      loadData(true)
    } catch (err) {
      setUploadMsg(`Error: ${err.message}`)
    }
  }

  const navItems = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'monitoring', label: 'Live Monitoring', icon: Video, badge: DEFAULT_CAMERAS.length },
    { id: 'incidents', label: 'Incident Center', icon: AlertTriangle, badge: analytics.highAlerts.length || null },
    { id: 'search', label: 'Semantic Search', icon: Search },
    { id: 'health', label: 'System Health', icon: Activity },
  ]

  const cardStyle = { backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }
  const insetStyle = { backgroundColor: 'var(--bg-inset)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }

  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}>
      {/* System Command Bar */}
      <header
        className="h-14 px-5 border-b flex items-center justify-between gap-4 sticky top-0 z-30"
        style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-3 w-56 shrink-0">
          <div
            className="w-7 h-7 rounded-md flex items-center justify-center border"
            style={{ backgroundColor: 'var(--teal-soft)', color: 'var(--teal)', borderColor: 'var(--teal-border)' }}
          >
            <Shield className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight leading-none">ArgusFlow</div>
            <div className="text-[10px] font-mono uppercase tracking-widest mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Intelligence SOC
            </div>
          </div>
        </div>

        <form onSubmit={handleGlobalSearchSubmit} className="flex-1 max-w-md hidden sm:block">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="Global semantic search..."
              className="w-full pl-9 pr-3 py-1.5 text-xs border rounded-lg focus:outline-none"
              style={insetStyle}
            />
          </div>
        </form>

        <div className="flex items-center gap-2">
          <div
            className="hidden md:flex items-center gap-2 px-2.5 py-1 rounded-full text-[10px] font-mono border"
            style={{ backgroundColor: 'var(--bg-inset)', borderColor: 'var(--border-subtle)' }}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${health?.status === 'ok' ? 'live-pulse' : ''}`}
              style={{ backgroundColor: health?.status === 'ok' ? 'var(--green)' : 'var(--red)' }}
            />
            <span style={{ color: health?.status === 'ok' ? 'var(--green)' : 'var(--red)' }}>
              {health?.status === 'ok' ? 'SYSTEM LIVE' : 'OFFLINE'}
            </span>
          </div>

          <div className="relative">
            <button
              onClick={() => setShowNotifs((v) => !v)}
              className="p-2 rounded-lg border relative cursor-pointer"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              <Bell className="w-3.5 h-3.5" />
              {analytics.highAlerts.length > 0 && (
                <span className="w-2 h-2 rounded-full absolute top-1 right-1" style={{ backgroundColor: 'var(--red)' }} />
              )}
            </button>
            {showNotifs && (
              <div className="absolute right-0 mt-2 w-72 border rounded-xl p-3 space-y-2 z-50 shadow-xl" style={cardStyle}>
                <div className="text-[10px] font-mono uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  Active Alerts ({analytics.highAlerts.length})
                </div>
                {analytics.highAlerts.length === 0 ? (
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No high or critical alerts.</p>
                ) : (
                  analytics.highAlerts.slice(0, 4).map((a) => (
                    <div
                      key={a.job_id}
                      onClick={() => { setSelectedJob(a); setShowNotifs(false) }}
                      className="p-2 rounded-lg border text-xs cursor-pointer"
                      style={insetStyle}
                    >
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="font-mono text-[10px]">{a.camera_id}</span>
                        <Badge label={a.severity} type="severity" />
                      </div>
                      <p className="truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>{a.summary}</p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <button
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            className="p-2 rounded-lg border cursor-pointer"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>

          <button
            onClick={() => loadData(true)}
            className="p-2 rounded-lg border cursor-pointer"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>

          <div
            className="hidden sm:flex items-center gap-2 pl-2 pr-2.5 py-1 rounded-lg border text-xs"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="w-5 h-5 rounded-full flex items-center justify-center" style={{ backgroundColor: 'var(--teal-soft)', color: 'var(--teal)' }}>
              <User className="w-3 h-3" />
            </div>
            <span className="font-medium text-[11px]">Admin</span>
          </div>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Intelligence Navigation Sidebar */}
        <aside
          className="w-60 shrink-0 border-r flex flex-col justify-between sticky top-14 h-[calc(100vh-3.5rem)]"
          style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
        >
          <nav className="p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon
              const active = activeTab === item.id
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--teal-soft)' : 'transparent',
                    borderColor: active ? 'var(--teal-border)' : 'transparent',
                    color: active ? 'var(--teal)' : 'var(--text-secondary)',
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </span>
                  {item.badge != null && (
                    <span
                      className="font-mono text-[10px] px-1.5 py-0.5 rounded border"
                      style={{
                        backgroundColor: 'var(--bg-inset)',
                        borderColor: 'var(--border-subtle)',
                        color: item.id === 'incidents' ? 'var(--orange)' : 'var(--text-secondary)',
                      }}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>

          <div className="p-3 border-t space-y-1" style={{ borderColor: 'var(--border-subtle)' }}>
            <button
              onClick={() => setActiveTab('health')}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Settings className="w-4 h-4" />
              Settings
            </button>
            <button
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span className="flex items-center gap-2.5">
                {theme === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                Theme
              </span>
              <span className="font-mono text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>
                {theme}
              </span>
            </button>
            <div className="mt-2 p-2.5 rounded-lg border flex items-center gap-2.5" style={insetStyle}>
              <div className="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: 'var(--teal-soft)', color: 'var(--teal)' }}>
                <User className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-medium truncate">SOC Operator</div>
                <div className="text-[10px] font-mono truncate" style={{ color: 'var(--text-muted)' }}>
                  {health?.cloud_mode ? 'Cloud Mode' : 'Local Dev'}
                </div>
              </div>
            </div>
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 p-6 space-y-5 min-w-0">
          {error && (
            <div
              className="flex items-center gap-2 px-4 py-2.5 text-xs rounded-lg border"
              style={{ color: 'var(--red)', backgroundColor: 'rgba(240,68,56,0.1)', borderColor: 'rgba(240,68,56,0.3)' }}
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* 1. OVERVIEW — COMMAND CENTER */}
          {activeTab === 'overview' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="border rounded-xl p-4 space-y-2" style={cardStyle}>
                  <span className="text-[10px] font-mono uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    System Health
                  </span>
                  <div className="text-2xl font-semibold" style={{ color: 'var(--teal)' }}>
                    {analytics.readiness}%
                  </div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-inset)' }}>
                    <div className="h-full rounded-full" style={{ width: `${analytics.readiness}%`, backgroundColor: 'var(--teal)' }} />
                  </div>
                </div>
                <div className="border rounded-xl p-4 space-y-1" style={cardStyle}>
                  <span className="text-[10px] font-mono uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    Active Cameras
                  </span>
                  <div className="text-2xl font-semibold">{String(analytics.cameras).padStart(2, '0')}</div>
                  <div className="text-[11px]" style={{ color: 'var(--teal)' }}>Connected streams</div>
                </div>
                <div className="border rounded-xl p-4 space-y-1" style={cardStyle}>
                  <span className="text-[10px] font-mono uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    Active Incidents
                  </span>
                  <div className="text-2xl font-semibold" style={{ color: 'var(--amber)' }}>
                    {String(jobs.length).padStart(2, '0')}
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Across monitored zones</div>
                </div>
                <div className="border rounded-xl p-4 space-y-1" style={cardStyle}>
                  <span className="text-[10px] font-mono uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    Avg Pipeline Latency
                  </span>
                  <div className="text-2xl font-semibold" style={{ color: 'var(--teal)' }}>
                    {metrics?.avg_latency_ms ?? 0} ms
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Processing performance</div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="border rounded-xl p-5" style={cardStyle}>
                  <div className="text-[11px] font-mono uppercase tracking-wider mb-3" style={{ color: 'var(--text-muted)' }}>
                    Severity Breakdown
                  </div>
                  <SeverityDonut counts={analytics.severityCounts} />
                </div>
                <div className="lg:col-span-2 border rounded-xl p-5" style={cardStyle}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-mono uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                      Pipeline Latency Trend
                    </span>
                    <span className="text-[10px] font-mono" style={{ color: 'var(--teal)' }}>
                      {analytics.latencies.length} jobs
                    </span>
                  </div>
                  <LatencySparkline values={analytics.latencies} />
                </div>
              </div>

              <div className="border rounded-xl overflow-hidden" style={cardStyle}>
                <div className="px-4 py-3 border-b flex items-center justify-between" style={{ borderColor: 'var(--border-subtle)' }}>
                  <h2 className="text-xs font-mono font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                    Recent Intelligence Feed
                  </h2>
                  <button
                    onClick={() => setActiveTab('monitoring')}
                    className="text-[11px] font-medium cursor-pointer"
                    style={{ color: 'var(--teal)' }}
                  >
                    Open Live Monitoring →
                  </button>
                </div>
                {jobs.slice(0, 5).map((job) => (
                  <div
                    key={job.job_id}
                    onClick={() => setSelectedJob(job)}
                    className="px-4 py-3 border-b last:border-b-0 flex items-center justify-between gap-4 text-xs cursor-pointer"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono text-[11px] shrink-0" style={{ color: 'var(--text-muted)' }}>
                        {formatTime(job.created_at)}
                      </span>
                      <Badge label={job.severity} type="severity" />
                      <span className="font-medium shrink-0">{job.camera_id}</span>
                      <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                        {job.summary || job.event_type}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] shrink-0" style={{ color: 'var(--text-muted)' }}>
                      {job.latency_ms != null ? `${job.latency_ms} ms` : '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 2. LIVE MONITORING — VISUAL SURVEILLANCE */}
          {activeTab === 'monitoring' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-mono" style={{ color: 'var(--text-secondary)' }}>
                  <Radio className="w-4 h-4 live-pulse" style={{ color: 'var(--green)' }} />
                  <span>2×2 SURVEILLANCE MATRIX · YOLOv8 DETECTION OVERLAYS</span>
                </div>
                <span className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
                  Click any camera feed to inspect latest event
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {DEFAULT_CAMERAS.map((cam) => {
                  const latest = jobs.find((j) => j.camera_id === cam.id)
                  return <CameraTile
  key={cam.id}
  camera={cam}
  latestJob={latest}
  previewUrl={previews[cam.id]}
  onSelect={setSelectedJob}
/>
                })}
              </div>

              {/* Compact Frame Ingestion Bar */}
              <form onSubmit={handleFrameUpload} className="border rounded-xl p-4 flex flex-wrap items-end gap-3" style={cardStyle}>
                <div>
                  <label className="block text-[10px] font-mono uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-muted)' }}>
                    Upload Camera Frame
                  </label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                    className="block text-xs file:mr-2.5 file:py-1.5 file:px-3 file:rounded file:border-0 file:text-xs file:font-medium file:cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-muted)' }}>Camera ID</label>
                  <input type="text" value={cameraId} onChange={(e) => setCameraId(e.target.value)} className="px-2.5 py-1.5 text-xs border rounded-lg w-36 focus:outline-none" style={insetStyle} />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-muted)' }}>Zone</label>
                  <input type="text" value={uploadZone} onChange={(e) => setUploadZone(e.target.value)} className="px-2.5 py-1.5 text-xs border rounded-lg w-36 focus:outline-none" style={insetStyle} />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-muted)' }}>Severity</label>
                  <select value={uploadSeverity} onChange={(e) => setUploadSeverity(e.target.value)} className="px-2.5 py-1.5 text-xs border rounded-lg focus:outline-none" style={insetStyle}>
                    <option value="low">low</option>
                    <option value="medium">medium</option>
                    <option value="high">high</option>
                    <option value="critical">critical</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={!file}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg disabled:opacity-40 cursor-pointer"
                  style={{ backgroundColor: 'var(--teal)', color: '#0B1220' }}
                >
                  <Upload className="w-3.5 h-3.5" />
                  Ingest Frame
                </button>
                {uploadMsg && <span className="text-xs font-mono" style={{ color: 'var(--green)' }}>{uploadMsg}</span>}
              </form>
            </div>
          )}

          {/* 3. INCIDENT CENTER — THREAT INTELLIGENCE */}
          {activeTab === 'incidents' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {['all', 'critical', 'high', 'medium', 'low'].map((sev) => (
                    <button
                      key={sev}
                      onClick={() => setIncSeverity(sev)}
                      className="px-3 py-1 text-[11px] font-mono uppercase rounded-lg border cursor-pointer"
                      style={{
                        backgroundColor: incSeverity === sev ? 'var(--teal-soft)' : 'var(--bg-surface)',
                        borderColor: incSeverity === sev ? 'var(--teal-border)' : 'var(--border-subtle)',
                        color: incSeverity === sev ? 'var(--teal)' : 'var(--text-secondary)',
                      }}
                    >
                      {sev}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => handleGenerateBrief('incident', 'high severity security anomalies across all zones')}
                  disabled={incBriefing}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer"
                  style={{ backgroundColor: 'var(--teal)', color: '#0B1220' }}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {incBriefing ? 'Analyzing...' : 'Generate AI Incident Brief'}
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                {/* Left: Incident Stream */}
                <div className="lg:col-span-2 border rounded-xl overflow-hidden" style={cardStyle}>
                  <div className="px-4 py-3 border-b flex items-center justify-between" style={{ borderColor: 'var(--border-subtle)' }}>
                    <h2 className="text-xs font-mono font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                      Correlated Security Events ({incidentList.length})
                    </h2>
                  </div>
                  <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                    {incidentList.map((inc) => {
                      const state = incStatuses[inc.job_id] || 'open'
                      return (
                        <div key={inc.job_id} className="p-4 space-y-2" style={{ borderColor: 'var(--border-subtle)' }}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Badge label={inc.severity} type="severity" />
                              <span className="text-xs font-semibold">{inc.event_type}</span>
                              <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                {inc.camera_id} · {inc.zone}
                              </span>
                            </div>
                            <select
                              value={state}
                              onChange={(e) => setIncStatuses((prev) => ({ ...prev, [inc.job_id]: e.target.value }))}
                              className="px-2 py-0.5 text-[10px] font-mono uppercase rounded border focus:outline-none cursor-pointer"
                              style={insetStyle}
                            >
                              <option value="open">Open</option>
                              <option value="investigating">Investigating</option>
                              <option value="resolved">Resolved</option>
                            </select>
                          </div>
                          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                            {inc.summary}
                          </p>
                          <div className="flex items-center justify-between text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
                            <span>{formatTime(inc.created_at)}</span>
                            <button
                              onClick={() => setSelectedJob(inc)}
                              className="cursor-pointer"
                              style={{ color: 'var(--teal)' }}
                            >
                              Inspect payload →
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* Right: AI Incident Brief Panel */}
                <div className="border rounded-xl p-5 h-fit space-y-4" style={cardStyle}>
                  <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
                    <span className="text-xs font-semibold flex items-center gap-2">
                      <FileText className="w-4 h-4" style={{ color: 'var(--teal)' }} />
                      AI Incident Brief
                    </span>
                    {incBrief && (
                      <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded border" style={insetStyle}>
                        {incBrief.engine}
                      </span>
                    )}
                  </div>
                  {!incBrief ? (
                    <p className="text-xs py-10 text-center" style={{ color: 'var(--text-muted)' }}>
                      Click <strong>Generate AI Incident Brief</strong> to synthesize correlated threats via Groq / fallback reasoning.
                    </p>
                  ) : (
                    <div className="space-y-3 text-xs">
                      <div className="flex items-center gap-2">
                        <Badge label={incBrief.severity} type="severity" />
                        <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          {incBrief.timeline?.length || 0} correlated
                        </span>
                      </div>
                      <p className="leading-relaxed">{incBrief.summary}</p>
                      <div className="border rounded-lg p-3" style={insetStyle}>
                        <div className="text-[10px] font-mono uppercase mb-1" style={{ color: 'var(--text-muted)' }}>Probable Cause</div>
                        <p style={{ color: 'var(--text-secondary)' }}>{incBrief.probable_cause}</p>
                      </div>
                      <div className="border rounded-lg p-3" style={insetStyle}>
                        <div className="text-[10px] font-mono uppercase mb-1" style={{ color: 'var(--text-muted)' }}>Recommended Action</div>
                        <p style={{ color: 'var(--text-secondary)' }}>{incBrief.recommended_action}</p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 4. SEMANTIC SEARCH — AI INVESTIGATION WORKSPACE */}
          {activeTab === 'search' && (
            <div className="space-y-5">
              <div className="border rounded-xl p-5 space-y-4" style={cardStyle}>
                <div className="flex items-center gap-2 text-xs font-mono" style={{ color: 'var(--teal)' }}>
                  <Sparkles className="w-4 h-4" />
                  <span>CHROMADB VECTOR RETRIEVAL WORKSPACE</span>
                </div>

                <form onSubmit={handleSearch} className="flex flex-wrap items-end gap-3">
                  <div className="flex-1 min-w-[260px]">
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Find suspicious activity near the parking area..."
                      className="w-full px-3.5 py-2.5 text-sm border rounded-lg focus:outline-none"
                      style={insetStyle}
                    />
                  </div>
                  <select value={zoneFilter} onChange={(e) => setZoneFilter(e.target.value)} className="px-3 py-2.5 text-xs border rounded-lg focus:outline-none" style={insetStyle}>
                    <option value="">All zones</option>
                    <option value="loading_dock">loading_dock</option>
                    <option value="west_parking">west_parking</option>
                    <option value="main_lobby">main_lobby</option>
                    <option value="main_entrance">main_entrance</option>
                  </select>
                  <select value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)} className="px-3 py-2.5 text-xs border rounded-lg focus:outline-none" style={insetStyle}>
                    <option value="">All severities</option>
                    <option value="critical">critical</option>
                    <option value="high">high</option>
                    <option value="medium">medium</option>
                    <option value="low">low</option>
                  </select>
                  <button
                    type="submit"
                    disabled={searching}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-lg cursor-pointer"
                    style={{ backgroundColor: 'var(--teal)', color: '#0B1220' }}
                  >
                    <Search className="w-3.5 h-3.5" />
                    {searching ? 'Querying...' : 'Search'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGenerateBrief('search')}
                    disabled={briefing}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium rounded-lg border cursor-pointer"
                    style={insetStyle}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    {briefing ? 'Drafting...' : 'Brief'}
                  </button>
                </form>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-mono uppercase" style={{ color: 'var(--text-muted)' }}>Try:</span>
                  {SUGGESTED_QUERIES.map((sq) => (
                    <button
                      key={sq}
                      onClick={() => { setQuery(sq); handleSearch(null, sq) }}
                      className="px-2.5 py-1 text-[11px] rounded-md border cursor-pointer"
                      style={insetStyle}
                    >
                      {sq}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2 space-y-3">
                  {searchResults.length === 0 ? (
                    <div className="border rounded-xl p-14 text-center text-xs" style={{ ...cardStyle, color: 'var(--text-muted)' }}>
                      Run a semantic query above to inspect matching vectors and cosine similarity scores.
                    </div>
                  ) : (
                    searchResults.map((r) => {
                      const scorePct = r.score != null ? Math.min(100, Math.max(0, Math.round(r.score * 100))) : 0
                      return (
                        <div key={r.job_id} className="border rounded-xl p-4 space-y-2.5" style={cardStyle}>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Badge label={r.metadata?.severity} type="severity" />
                              <span className="font-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                {r.metadata?.camera_id} · {r.metadata?.zone}
                              </span>
                            </div>
                            <span className="font-mono text-xs font-semibold" style={{ color: 'var(--teal)' }}>
                              {r.score != null ? `${r.score.toFixed(4)} sim` : '—'}
                            </span>
                          </div>
                          <p className="text-xs leading-relaxed">{r.summary}</p>
                          <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-inset)' }}>
                            <div className="h-full rounded-full" style={{ width: `${scorePct}%`, backgroundColor: 'var(--teal)' }} />
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>

                <div className="border rounded-xl p-5 h-fit space-y-3" style={cardStyle}>
                  <div className="text-xs font-semibold border-b pb-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
                    Investigation Summary
                  </div>
                  {!brief ? (
                    <p className="text-xs py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                      Click <strong>Brief</strong> to synthesize search results into a structured report.
                    </p>
                  ) : (
                    <div className="space-y-3 text-xs">
                      <Badge label={brief.severity} type="severity" />
                      <p className="leading-relaxed">{brief.summary}</p>
                      <div className="border rounded-lg p-3" style={insetStyle}>
                        <div className="text-[10px] font-mono uppercase mb-1" style={{ color: 'var(--text-muted)' }}>Recommended Action</div>
                        <p style={{ color: 'var(--text-secondary)' }}>{brief.recommended_action}</p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 5. SYSTEM HEALTH — INFRASTRUCTURE OBSERVABILITY */}
          {activeTab === 'health' && (
            <div className="space-y-5">
              <div className="flex items-center gap-2 text-xs font-mono" style={{ color: 'var(--text-secondary)' }}>
                <Server className="w-4 h-4" style={{ color: 'var(--teal)' }} />
                <span>FASTAPI · ASYNCIO QUEUE · CHROMADB OBSERVABILITY</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <MetricCard label="Queue Depth" value={metrics?.queue_depth ?? 0} icon={Clock} hint="Pending in asyncio.Queue" />
                <MetricCard label="Completed Jobs" value={metrics?.completed ?? 0} icon={CheckCircle2} hint={`Of ${metrics?.total_jobs ?? 0} total`} />
                <MetricCard label="Failed Jobs" value={metrics?.failed ?? 0} icon={AlertCircle} hint="Caught cleanly" />
                <MetricCard label="Avg Latency" value={`${metrics?.avg_latency_ms ?? 0} ms`} icon={Activity} hint="Decode + vector write" />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="border rounded-xl p-5 flex items-center gap-5" style={cardStyle}>
                  <ReadinessRing percent={analytics.readiness} />
                  <div className="space-y-1.5 text-xs">
                    <div className="font-semibold">API Readiness</div>
                    <div style={{ color: 'var(--text-secondary)' }}>Status: {health?.status === 'ok' ? 'Healthy' : 'Offline'}</div>
                    <div className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Mode: {health?.cloud_mode ? 'Render Cloud' : 'Local Dev'}
                    </div>
                  </div>
                </div>
                <div className="lg:col-span-2 border rounded-xl p-5" style={cardStyle}>
                  <div className="text-[11px] font-mono uppercase tracking-wider mb-3" style={{ color: 'var(--text-muted)' }}>
                    Events by Zone
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {analytics.zones.map((z) => {
                      const pct = jobs.length > 0 ? Math.round((z.count / jobs.length) * 100) : 0
                      return (
                        <div key={z.name} className="space-y-1">
                          <div className="flex justify-between text-xs font-mono">
                            <span>{z.name}</span>
                            <span style={{ color: 'var(--text-muted)' }}>{z.count} ({pct}%)</span>
                          </div>
                          <div className="h-2 rounded-full overflow-hidden border" style={insetStyle}>
                            <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: 'var(--teal)' }} />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Job Inspector Drawer */}
      {selectedJob && (
        <div
          className="fixed inset-0 z-50 flex justify-end backdrop-blur-[2px]"
          style={{ backgroundColor: 'var(--drawer-overlay)' }}
          onClick={() => setSelectedJob(null)}
        >
          <div
            className="w-full max-w-md h-full p-5 overflow-y-auto space-y-5 border-l"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b pb-4" style={{ borderColor: 'var(--border-subtle)' }}>
              <div>
                <div className="text-[10px] font-mono uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Job Inspector</div>
                <div className="text-sm font-mono font-semibold mt-0.5">{selectedJob.job_id}</div>
              </div>
              <button onClick={() => setSelectedJob(null)} className="p-1 rounded cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-2">
              <Badge label={selectedJob.severity} type="severity" />
              <Badge label={selectedJob.status} type="status" />
              <span className="ml-auto font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>
                {selectedJob.latency_ms != null ? `${selectedJob.latency_ms} ms` : '—'}
              </span>
            </div>
            <div className="border rounded-lg p-3 space-y-2 text-xs" style={insetStyle}>
              <div className="flex justify-between"><span style={{ color: 'var(--text-muted)' }}>Camera</span><span className="font-mono">{selectedJob.camera_id}</span></div>
              <div className="flex justify-between"><span style={{ color: 'var(--text-muted)' }}>Zone</span><span className="font-mono">{selectedJob.zone}</span></div>
              <div className="flex justify-between"><span style={{ color: 'var(--text-muted)' }}>Type</span><span className="font-mono">{selectedJob.job_type}</span></div>
              <div className="flex justify-between"><span style={{ color: 'var(--text-muted)' }}>Created</span><span className="font-mono">{formatTime(selectedJob.created_at)}</span></div>
            </div>
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-muted)' }}>Summary</div>
              <p className="text-xs border rounded-lg p-3 leading-relaxed" style={insetStyle}>{selectedJob.summary || selectedJob.event_type}</p>
            </div>
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider mb-1.5 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                Raw Metadata <ChevronRight className="w-3 h-3" />
              </div>
              <pre className="text-[11px] font-mono border rounded-lg p-3 overflow-x-auto" style={insetStyle}>
                {JSON.stringify(selectedJob.metadata, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function MetricCard({ label, value, icon: Icon, hint }) {
  return (
    <div className="border rounded-xl p-4" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
      <div className="flex items-center justify-between mb-2" style={{ color: 'var(--text-muted)' }}>
        <span className="text-[10px] font-mono uppercase tracking-wider">{label}</span>
        <Icon className="w-4 h-4" />
      </div>
      <div className="text-2xl font-semibold tracking-tight">{value}</div>
      <div className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>{hint}</div>
    </div>
  )
}