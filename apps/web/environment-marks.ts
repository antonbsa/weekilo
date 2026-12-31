import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import sharp from "sharp"
import type { Plugin } from "vite"

type Environment = { color: string; label: string; name: string }

const ENVIRONMENTS = {
  development: {
    color: "#f59e0b",
    label: "DEV · TEST APP",
    name: "Weekilo Dev",
  },
  preview: {
    color: "#c084fc",
    label: "PREVIEW · TEST APP",
    name: "Weekilo Preview",
  },
} satisfies Record<string, Environment>

const TILE_COLOR = "#111111"

const read = (path: string) =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8")

/** Paints the mark; the favicon source has one color per color scheme. */
const recolor = (svg: string, color: string) =>
  svg.replace(/#58a6ff|#0969da/g, color)

/** The environment a Vite run belongs to, or null for production, which stays unmarked. */
function resolveEnvironment(command: string, mode: string): Environment | null {
  if (command === "serve") {
    return ENVIRONMENTS.development
  }

  return mode === "preview" ? ENVIRONMENTS.preview : null
}

/** Stand-ins for files in `public/`, by path. */
async function buildAssets({ color, name }: Environment) {
  const png = (source: string, size: number) =>
    sharp(Buffer.from(recolor(read(source), color)))
      .resize(size, size)
      .png()
      .toBuffer()
  const manifest = JSON.parse(read("./public/manifest.webmanifest"))

  return new Map<string, { body: Buffer | string; type: string }>([
    [
      "manifest.webmanifest",
      {
        body: JSON.stringify({ ...manifest, name, short_name: name }),
        type: "application/manifest+json",
      },
    ],
    [
      "icon.svg",
      {
        body: recolor(read("./public/icon.svg"), color),
        type: "image/svg+xml",
      },
    ],
    [
      "icons/apple-touch-icon.png",
      { body: await png("./icons/app-icon-full.svg", 180), type: "image/png" },
    ],
    [
      "icons/icon-192.png",
      { body: await png("./icons/app-icon.svg", 192), type: "image/png" },
    ],
    [
      "icons/icon-512.png",
      { body: await png("./icons/app-icon.svg", 512), type: "image/png" },
    ],
    [
      "icons/icon-maskable-512.png",
      { body: await png("./icons/app-icon-full.svg", 512), type: "image/png" },
    ],
  ])
}

const STRIP_HEIGHT = "14px"

const stripStyle = (color: string) =>
  [
    "margin-top:env(safe-area-inset-top,0px)",
    `height:${STRIP_HEIGHT}`,
    `background:${color}`,
    `color:${TILE_COLOR}`,
    "font:700 10px/14px system-ui,sans-serif",
    "letter-spacing:.08em",
    "text-align:center",
    "user-select: none",
  ].join(";")

/** Gives the dev server and the preview build their own icon, name and top strip, so neither is mistaken for production. */
export function environmentMarks(): Plugin {
  let environment: Environment | null = null

  return {
    name: "environment-marks",
    configResolved({ command, mode }) {
      environment = resolveEnvironment(command, mode)
    },
    async configureServer(server) {
      const assets = await buildAssets(ENVIRONMENTS.development)

      server.middlewares.use((req, res, next) => {
        const asset = assets.get(req.url?.split("?")[0].slice(1) ?? "")

        if (!asset) {
          return next()
        }

        res.setHeader("Content-Type", asset.type)
        res.setHeader("Cache-Control", "no-cache")
        res.end(asset.body)
      })
    },
    // Vite copies `public/` before it writes the bundle, so these replace the production files.
    async generateBundle() {
      if (!environment) {
        return
      }

      for (const [fileName, { body }] of await buildAssets(environment)) {
        this.emitFile({ fileName, source: body, type: "asset" })
      }
    },
    transformIndexHtml(html) {
      if (!environment) {
        return
      }

      const { color, label, name } = environment

      return {
        html: html
          .replace("<title>Weekilo<", `<title>${name}<`)
          .replace('title" content="Weekilo"', `title" content="${name}"`),
        tags: [
          {
            // Full-height screens subtract this, so the strip takes its own room (`tokens.css`).
            children: `:root{--environment-strip-height:calc(${STRIP_HEIGHT} + env(safe-area-inset-top,0px))}`,
            injectTo: "head",
            tag: "style",
          },
          {
            attrs: {
              "aria-hidden": "true",
              "data-environment-strip": true,
              style: stripStyle(color),
            },
            children: label,
            injectTo: "body-prepend",
            tag: "div",
          },
        ],
      }
    },
  }
}
