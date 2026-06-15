const allowed = new Set([
  "__cf_bm",
  "__cflb",
  "__cfruid",
  "__cfseq",
  "__cfwaitingroom",
  "_cfuvid",
  "cf_clearance",
  "cf_ob_info",
  "cf_use_ob",
])

const permitted = (name: string) => allowed.has(name) || name.startsWith("cf_chl_")

export class ChatGPTCloudflareCookies {
  private readonly key = "chatgpt-cloudflare-cookies"

  constructor(private readonly storage: DurableObjectStorage) {}

  async header() {
    const cookies = (await this.storage.get<Record<string, string>>(this.key)) ?? {}
    const values = Object.entries(cookies).filter(([name]) => permitted(name))
    return values.length > 0 ? values.map(([name, value]) => `${name}=${value}`).join("; ") : undefined
  }

  async capture(response: Response) {
    const current = (await this.storage.get<Record<string, string>>(this.key)) ?? {}
    let changed = false
    const captured: string[] = []
    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(";", 1)[0]
      const index = pair.indexOf("=")
      if (index < 1) continue
      const name = pair.slice(0, index).trim()
      if (!permitted(name)) continue
      const value = pair.slice(index + 1).trim()
      captured.push(name)
      if (current[name] !== value) {
        current[name] = value
        changed = true
      }
    }
    if (changed) await this.storage.put(this.key, current)
    return { changed, captured }
  }

  async fetch(input: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers)
    const cookie = await this.header()
    if (cookie) headers.set("cookie", cookie)
    const first = await fetch(input, { ...init, headers })
    const captured = await this.capture(first)
    if (!captured.changed || first.status !== 403) return first

    const retryHeaders = new Headers(init.headers)
    const retryCookie = await this.header()
    if (retryCookie) retryHeaders.set("cookie", retryCookie)
    return fetch(input, { ...init, headers: retryHeaders })
  }
}
