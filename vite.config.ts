import { defineConfig, loadEnv, type Plugin } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import {
  handleSimilarSearch,
  handleTrackSearch,
} from "./scripts/youtube-similar-handler.ts"
import {
  createDevShare,
  getDevShare,
} from "./scripts/share-dev-store.ts"
import { seedDevApi } from "./scripts/seed-dev-api.ts"
import { handleCharts } from "./functions/_lib/charts.ts"
import { handleEraCharts } from "./functions/_lib/eraCharts.ts"
import { handleYouTubeOEmbed } from "./functions/_lib/youtubeOembed.ts"
import {
  htmlForShare,
  renderShareMissingHtml,
} from "./functions/_lib/shareLanding.ts"

/** Dev-only /api/youtube/similar, /api/youtube/search, and /api/youtube/oembed. */
function youtubeSimilarDevApi(env: {
  YOUTUBE_API_KEY?: string
  YOUTUBE_DISCOVERY_ENABLED?: string
}): Plugin {
  return {
    name: "youtube-similar-dev-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || req.method !== "GET") {
          next()
          return
        }
        const path = req.url.split("?")[0]
        if (
          path !== "/api/youtube/similar" &&
          path !== "/api/youtube/search" &&
          path !== "/api/youtube/oembed"
        ) {
          next()
          return
        }

        try {
          const host = req.headers.host ?? "localhost"
          const url = new URL(req.url, `http://${host}`)
          const result =
            path === "/api/youtube/similar"
              ? await handleSimilarSearch(url.searchParams, env)
              : path === "/api/youtube/search"
                ? await handleTrackSearch(url.searchParams, env)
                : await handleYouTubeOEmbed(url.searchParams)
          res.statusCode = result.status
          res.setHeader("Content-Type", "application/json; charset=utf-8")
          if (result.cacheControl) {
            res.setHeader("Cache-Control", result.cacheControl)
          }
          res.end(JSON.stringify(result.body))
        } catch (err) {
          console.error("[youtube-similar-dev-api]", err)
          res.statusCode = 500
          res.setHeader("Content-Type", "application/json; charset=utf-8")
          res.end(
            JSON.stringify({
              error: "Internal discovery error",
              code: "upstream",
            }),
          )
        }
      })
    },
  }
}

/** Dev-only /api/era-charts so decade and scene shelves work without wrangler. */
function eraChartsDevApi(): Plugin {
  return {
    name: "era-charts-dev-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || req.method !== "GET") {
          next()
          return
        }
        const path = req.url.split("?")[0]
        if (path !== "/api/era-charts") {
          next()
          return
        }
        try {
          const host = req.headers.host ?? "localhost"
          const shelf = new URL(req.url, `http://${host}`).searchParams.get("shelf")
          const result = await handleEraCharts(shelf)
          res.statusCode = result.status
          res.setHeader("Content-Type", "application/json; charset=utf-8")
          if (result.cacheControl) {
            res.setHeader("Cache-Control", result.cacheControl)
          }
          res.end(JSON.stringify(result.body))
        } catch (err) {
          console.error("[era-charts-dev-api]", err)
          res.statusCode = 500
          res.setHeader("Content-Type", "application/json; charset=utf-8")
          res.end(
            JSON.stringify({
              error: "That chart is unavailable right now.",
              code: "upstream",
            }),
          )
        }
      })
    },
  }
}

/** Dev-only /api/charts so the Best right now rail works without wrangler. */
function chartsDevApi(env: { X_BEARER_TOKEN?: string }): Plugin {
  return {
    name: "charts-dev-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || req.method !== "GET") {
          next()
          return
        }
        if (req.url.split("?")[0] !== "/api/charts") {
          next()
          return
        }
        try {
          const result = await handleCharts(env)
          res.statusCode = result.status
          res.setHeader("Content-Type", "application/json; charset=utf-8")
          if (result.cacheControl) {
            res.setHeader("Cache-Control", result.cacheControl)
          }
          res.end(JSON.stringify(result.body))
        } catch (err) {
          console.error("[charts-dev-api]", err)
          res.statusCode = 500
          res.setHeader("Content-Type", "application/json; charset=utf-8")
          res.end(
            JSON.stringify({
              error: "Charts are unavailable right now.",
              code: "upstream",
            }),
          )
        }
      })
    },
  }
}

/** Dev-only short share store (in-memory stand-in for Cloudflare KV). */
function shareDevApi(): Plugin {
  return {
    name: "share-dev-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url) {
          next()
          return
        }
        const path = req.url.split("?")[0] ?? ""

        // POST /api/share
        if (path === "/api/share" && req.method === "POST") {
          try {
            const chunks: Buffer[] = []
            for await (const chunk of req) {
              chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk)
            }
            const raw = Buffer.concat(chunks).toString("utf8")
            let body: { encoded?: string } = {}
            try {
              body = JSON.parse(raw) as { encoded?: string }
            } catch {
              res.statusCode = 400
              res.setHeader("Content-Type", "application/json; charset=utf-8")
              res.end(JSON.stringify({ error: "Invalid JSON body." }))
              return
            }
            const result = createDevShare(body.encoded ?? "")
            if (!result.ok) {
              res.statusCode = result.status
              res.setHeader("Content-Type", "application/json; charset=utf-8")
              res.end(JSON.stringify({ error: result.error }))
              return
            }
            res.statusCode = 201
            res.setHeader("Content-Type", "application/json; charset=utf-8")
            res.end(JSON.stringify({ id: result.id }))
          } catch (err) {
            console.error("[share-dev-api]", err)
            res.statusCode = 500
            res.setHeader("Content-Type", "application/json; charset=utf-8")
            res.end(JSON.stringify({ error: "Internal share error" }))
          }
          return
        }

        // GET /api/share/:id
        const match = path.match(/^\/api\/share\/([a-zA-Z0-9_-]{4,32})$/)
        if (match && req.method === "GET") {
          const result = getDevShare(match[1]!)
          if (!result.ok) {
            res.statusCode = result.status
            res.setHeader("Content-Type", "application/json; charset=utf-8")
            res.end(JSON.stringify({ error: result.error }))
            return
          }
          res.statusCode = 200
          res.setHeader("Content-Type", "application/json; charset=utf-8")
          res.end(JSON.stringify({ encoded: result.encoded }))
          return
        }

        // GET /s/:id — social landing (OG + bounce into the vault)
        const social = path.match(/^\/s\/([a-zA-Z0-9_-]{4,32})$/)
        if (social && req.method === "GET") {
          const host = req.headers.host ?? "localhost:5173"
          const proto = host.startsWith("localhost") ? "http" : "https"
          const origin = `${proto}://${host}`
          const id = social[1]!
          const result = getDevShare(id)
          if (!result.ok) {
            res.statusCode = result.status === 400 ? 404 : result.status
            res.setHeader("Content-Type", "text/html; charset=utf-8")
            res.end(renderShareMissingHtml(origin))
            return
          }
          res.statusCode = 200
          res.setHeader("Content-Type", "text/html; charset=utf-8")
          res.end(htmlForShare(origin, id, result.encoded))
          return
        }

        next()
      })
    },
  }
}

// Hosted at https://jasonreis.dev/djvault/ (Cloudflare Pages publish root = dist/)
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "")
  return {
    base: "/djvault/",
    plugins: [
      react(),
      tailwindcss(),
      youtubeSimilarDevApi({
        YOUTUBE_API_KEY: env.YOUTUBE_API_KEY,
        YOUTUBE_DISCOVERY_ENABLED: env.YOUTUBE_DISCOVERY_ENABLED,
      }),
      chartsDevApi({
        X_BEARER_TOKEN: env.X_BEARER_TOKEN,
      }),
      eraChartsDevApi(),
      shareDevApi(),
      seedDevApi({
        SEED_ADMIN_SECRET: env.SEED_ADMIN_SECRET,
      }),
    ],
    build: {
      outDir: "dist/djvault",
      emptyOutDir: true,
    },
  }
})
