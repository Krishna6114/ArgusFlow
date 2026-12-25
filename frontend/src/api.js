const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/$/, '')
const API_KEY = import.meta.env.VITE_API_KEY || ''

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'X-API-Key': API_KEY,
      ...(options.headers || {}),
    },
  })

  if (!res.ok) {
    const text = await res.text()
    throw new Error(`API ${res.status}: ${text || res.statusText}`)
  }

  return res.json()
}

export const api = {
  health: () =>
    fetch(`${API_BASE}/health`).then((r) => {
      if (!r.ok) throw new Error('Health check failed')
      return r.json()
    }),

  getMetrics: () => request('/api/v1/metrics'),

  listJobs: (limit = 50) => request(`/api/v1/jobs?limit=${limit}`),

  ingestEvent: (payload) =>
    request('/api/v1/ingest/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  ingestFrame: (file, { camera_id, zone, severity, event_type }) => {
    const form = new FormData()
    form.append('file', file)
    form.append('camera_id', camera_id)
    form.append('zone', zone)
    form.append('severity', severity)
    form.append('event_type', event_type)
    return request('/api/v1/ingest/frame', {
      method: 'POST',
      body: form,
    })
  },

  searchEvents: ({ q, zone, severity, limit = 10 }) => {
    const params = new URLSearchParams({ q, limit: String(limit) })
    if (zone) params.set('zone', zone)
    if (severity) params.set('severity', severity)
    return request(`/api/v1/search?${params.toString()}`)
  },

  createBrief: ({ query, zone, severity, limit = 6 }) =>
    request('/api/v1/brief', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query,
        zone: zone || null,
        severity: severity || null,
        limit,
      }),
    }),
}