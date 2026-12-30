type Entry = { expiration?: number; metadata?: unknown; value: string }

type ListOptions = { cursor?: string; limit?: number; prefix?: string }

type PutOptions = {
  expiration?: number
  expirationTtl?: number
  metadata?: unknown
}

/** A KV stand-in that expires keys by `Date.now()`, so a test moves time with fake timers. */
export function createMemoryKv(): KVNamespace {
  const entries = new Map<string, Entry>()
  const now = () => Math.floor(Date.now() / 1000)

  function read(key: string) {
    const entry = entries.get(key)

    if (entry?.expiration !== undefined && entry.expiration <= now()) {
      entries.delete(key)
      return undefined
    }

    return entry
  }

  const kv = {
    async delete(key: string) {
      entries.delete(key)
    },

    async get(key: string, options?: "json" | { type?: "json" }) {
      const entry = read(key)
      const type = typeof options === "string" ? options : options?.type

      if (!entry) return null

      return type === "json" ? JSON.parse(entry.value) : entry.value
    },

    async list({ cursor, limit = 1000, prefix = "" }: ListOptions) {
      const names = [...entries.keys()]
        .filter((name) => name.startsWith(prefix) && read(name))
        .sort()
      // The cursor is the last name seen, so deleting between pages skips nothing.
      const rest = names.filter((name) => !cursor || name > cursor)
      const page = rest.slice(0, limit)
      const keys = page.map((name) => ({
        expiration: entries.get(name)!.expiration,
        metadata: entries.get(name)!.metadata,
        name,
      }))

      return page.length < rest.length
        ? { cursor: page.at(-1)!, keys, list_complete: false }
        : { keys, list_complete: true }
    },

    async put(key: string, value: string, options: PutOptions = {}) {
      const expiration =
        options.expiration ??
        (options.expirationTtl === undefined
          ? undefined
          : now() + options.expirationTtl)

      entries.set(key, { expiration, metadata: options.metadata, value })
    },
  }

  return kv as unknown as KVNamespace
}
