// Spotify Worker — powers lay-portfolio's spotify widgets
//
// Environment variables (set in Cloudflare dashboard):
//   CLIENT_ID       — Spotify app client ID
//   CLIENT_SECRET   — Spotify app client secret
//   REFRESH_TOKEN   — Long-lived refresh token (obtained via /authorize flow)
//
// Routes:
//   GET  /hello                  — health check
//   GET  /authorize              — start OAuth flow (visit once to get refresh token)
//   GET  /callback               — OAuth callback
//   GET  /get-now-playing        — currently playing track (+ episode support)
//   GET  /get-recently-played    — last N tracks (default 10, max 50)
//   GET  /get-top-tracks         — top tracks (?time_range=short_term|medium_term|long_term, ?limit=5)
//   GET  /get-top-artists        — top artists (same params)
//   GET  /get-spotify-stats      — combined payload: now playing + recent + top tracks + top artists

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const route = url.pathname.replaceAll('/', '')

    try {
      switch (route) {
        case 'hello':
          return new Response('spotify worker alive')
        case 'authorize':
          return handleAuthorization(request, env)
        case 'callback':
          return handleCallback(request, env)
        case 'get-now-playing':
          return handleNowPlaying(request, env)
        case 'get-recently-played':
          return handleRecentlyPlayed(request, env)
        case 'get-top-tracks':
          return handleTopItems(request, env, 'tracks')
        case 'get-top-artists':
          return handleTopItems(request, env, 'artists')
        case 'get-spotify-stats':
          return handleCombinedStats(request, env)
        default:
          return json({ error: 'unsupported route', route }, 404)
      }
    } catch (err) {
      return json({ error: err.message }, 500)
    }
  },
}

// ---------- Helpers ----------

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET',
  'Access-Control-Max-Age': '86400',
  'Content-Type': 'application/json',
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), { status, headers: corsHeaders })
}

async function getAccessToken(env) {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + btoa(`${env.CLIENT_ID}:${env.CLIENT_SECRET}`),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: `grant_type=refresh_token&refresh_token=${env.REFRESH_TOKEN}`,
  })
  const data = await res.json()
  if (!data.access_token) throw new Error('Failed to refresh access token')
  return data.access_token
}

async function spotifyGet(endpoint, token) {
  const res = await fetch(`https://api.spotify.com/v1${endpoint}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (res.status === 204) return null // no content (nothing playing)
  const text = await res.text()
  if (!text) return null
  return JSON.parse(text)
}

// ---------- OAuth ----------

function handleAuthorization(request, env) {
  const url = new URL(request.url)
  const callback = `${url.protocol}//${url.hostname}/callback`
  const scope = [
    'user-read-currently-playing',
    'user-read-recently-played',
    'user-read-playback-state',
    'user-top-read',
  ].join(' ')

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: env.CLIENT_ID,
    scope,
    redirect_uri: callback,
    state: 'SPOTIFY_WIDGET',
  })

  return Response.redirect(`https://accounts.spotify.com/authorize?${params}`, 302)
}

async function handleCallback(request, env) {
  const url = new URL(request.url)
  const callback = `${url.protocol}//${url.hostname}/callback`
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')

  if (state !== 'SPOTIFY_WIDGET') {
    return new Response('state mismatch — retry authorization', { status: 400 })
  }

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + btoa(`${env.CLIENT_ID}:${env.CLIENT_SECRET}`),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: `code=${code}&redirect_uri=${callback}&grant_type=authorization_code`,
  })

  if (res.status !== 200) {
    return new Response('token exchange failed — retry', { status: 400 })
  }

  const data = await res.json()
  return new Response(
    `<h2>your new refresh token</h2><pre>${data.refresh_token}</pre><p>update REFRESH_TOKEN in Cloudflare.</p>`,
    { headers: { 'Content-Type': 'text/html' } }
  )
}

// ---------- Data handlers ----------

async function handleNowPlaying(request, env) {
  const token = await getAccessToken(env)
  // additional_types=episode so podcast episodes also populate `item`
  const data = await spotifyGet(
    '/me/player/currently-playing?additional_types=track,episode',
    token
  )
  return json(data ?? { is_playing: false, item: null })
}

async function handleRecentlyPlayed(request, env) {
  const url = new URL(request.url)
  const limit = url.searchParams.get('limit') || '10'
  const token = await getAccessToken(env)
  const data = await spotifyGet(`/me/player/recently-played?limit=${limit}`, token)
  return json(data)
}

async function handleTopItems(request, env, type) {
  const url = new URL(request.url)
  const timeRange = url.searchParams.get('time_range') || 'medium_term'
  const limit = url.searchParams.get('limit') || '5'
  const token = await getAccessToken(env)
  const data = await spotifyGet(
    `/me/top/${type}?time_range=${timeRange}&limit=${limit}`,
    token
  )
  return json(data)
}

async function handleCombinedStats(request, env) {
  const token = await getAccessToken(env)

  const [
    nowPlaying,
    recentlyPlayed,
    topTracksMonthly,
    topTracksSixMonth,
    topTracksAllTime,
    topArtistsMonthly,
    topArtistsSixMonth,
    topArtistsAllTime,
  ] = await Promise.all([
    spotifyGet('/me/player/currently-playing?additional_types=track,episode', token),
    spotifyGet('/me/player/recently-played?limit=10', token),
    spotifyGet('/me/top/tracks?time_range=short_term&limit=5', token),
    spotifyGet('/me/top/tracks?time_range=medium_term&limit=5', token),
    spotifyGet('/me/top/tracks?time_range=long_term&limit=5', token),
    spotifyGet('/me/top/artists?time_range=short_term&limit=5', token),
    spotifyGet('/me/top/artists?time_range=medium_term&limit=5', token),
    spotifyGet('/me/top/artists?time_range=long_term&limit=5', token),
  ])

  return json({
    nowPlaying: nowPlaying ?? { is_playing: false, item: null },
    recentlyPlayed: recentlyPlayed?.items ?? [],
    topTracks: {
      monthly: topTracksMonthly?.items ?? [],
      sixMonth: topTracksSixMonth?.items ?? [],
      allTime: topTracksAllTime?.items ?? [],
    },
    topArtists: {
      monthly: topArtistsMonthly?.items ?? [],
      sixMonth: topArtistsSixMonth?.items ?? [],
      allTime: topArtistsAllTime?.items ?? [],
    },
  })
}
