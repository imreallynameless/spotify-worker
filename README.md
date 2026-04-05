# spotify-worker

Cloudflare Worker powering the Spotify widgets on [lay-portfolio](https://github.com/imreallynameless/lay-portfolio).

## Routes

| Route | Description |
|-------|-------------|
| `GET /hello` | Health check |
| `GET /authorize` | Start OAuth flow (visit once to get a refresh token) |
| `GET /callback` | OAuth callback |
| `GET /get-now-playing` | Currently playing track or podcast episode |
| `GET /get-recently-played?limit=10` | Last N played tracks (max 50) |
| `GET /get-top-tracks?time_range=short_term&limit=5` | Top tracks |
| `GET /get-top-artists?time_range=medium_term&limit=5` | Top artists |
| `GET /get-spotify-stats` | Combined payload: now playing + recent + top tracks + top artists (monthly / 6 month / all time) |

`time_range` options: `short_term` (~4 weeks), `medium_term` (~6 months), `long_term` (years)

## Setup

### 1. Create Spotify App
1. Go to https://developer.spotify.com/dashboard
2. Create a new app
3. Add redirect URI: `https://spotify.leiwuhoo.workers.dev/callback`
4. Note the Client ID and Client Secret

### 2. Install and authenticate wrangler
```bash
npm install
npx wrangler login
```

### 3. Set secrets in Cloudflare
```bash
npx wrangler secret put CLIENT_ID
npx wrangler secret put CLIENT_SECRET
npx wrangler secret put REFRESH_TOKEN  # placeholder, will update after OAuth
```

### 4. Deploy
```bash
npm run deploy
```

### 5. Get refresh token
1. Visit `https://spotify.leiwuhoo.workers.dev/authorize`
2. Sign in and approve
3. Copy the refresh token shown
4. Update the secret:
   ```bash
   npx wrangler secret put REFRESH_TOKEN
   ```

## Auto-deploy via GitHub Actions

Add these secrets to the repo (`Settings → Secrets and variables → Actions`):

- `CLOUDFLARE_API_TOKEN` — Create at https://dash.cloudflare.com/profile/api-tokens (use "Edit Cloudflare Workers" template)
- `CLOUDFLARE_ACCOUNT_ID` — From the Cloudflare dashboard sidebar

On push to `main`, the worker deploys automatically.

## Scopes

The worker requests these Spotify OAuth scopes:

- `user-read-currently-playing`
- `user-read-recently-played`
- `user-read-playback-state`
- `user-top-read`

If you update the scope list, you'll need to re-run `/authorize` and update `REFRESH_TOKEN`.
