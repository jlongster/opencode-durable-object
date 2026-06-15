const encoder = new TextEncoder()
const decoder = new TextDecoder()

const base64url = (bytes: Uint8Array) => {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")
}

const decodeBase64url = (value: string) => {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/")
  const binary = atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4))
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}

const keyMaterial = (secret: string) => crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"])

const derive = async (secret: string, purpose: string, algorithm: HmacImportParams | AesKeyAlgorithm, usages: KeyUsage[]) =>
  crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: encoder.encode("fieldart-v1"), info: encoder.encode(purpose) },
    await keyMaterial(secret),
    algorithm,
    false,
    usages,
  )

export const userKey = async (issuer: string, subject: string) =>
  base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(`${issuer}:${subject}`))))

export const createSession = async (secret: string, userID: string) => {
  const payload = base64url(encoder.encode(JSON.stringify({ userID, exp: Date.now() + 30 * 24 * 60 * 60 * 1000 })))
  const key = await derive(secret, "session", { name: "HMAC", hash: "SHA-256" }, ["sign"])
  const signature = base64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(payload))))
  return `${payload}.${signature}`
}

export const verifySession = async (secret: string, token: string) => {
  const [payload, signature] = token.split(".")
  if (!payload || !signature) return
  const key = await derive(secret, "session", { name: "HMAC", hash: "SHA-256" }, ["verify"])
  if (!(await crypto.subtle.verify("HMAC", key, decodeBase64url(signature), encoder.encode(payload)))) return
  const value = JSON.parse(decoder.decode(decodeBase64url(payload))) as { userID?: unknown; exp?: unknown }
  return typeof value.userID === "string" && typeof value.exp === "number" && value.exp > Date.now()
    ? value.userID
    : undefined
}

export const encrypt = async (secret: string, value: unknown) => {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await derive(secret, "credential", { name: "AES-GCM", length: 256 }, ["encrypt"])
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(JSON.stringify(value)))
  return `${base64url(iv)}.${base64url(new Uint8Array(encrypted))}`
}

export const decrypt = async <A>(secret: string, value: string): Promise<A> => {
  const [encodedIV, encodedCiphertext] = value.split(".")
  if (!encodedIV || !encodedCiphertext) throw new Error("Invalid encrypted credential")
  const key = await derive(secret, "credential", { name: "AES-GCM", length: 256 }, ["decrypt"])
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: decodeBase64url(encodedIV) },
    key,
    decodeBase64url(encodedCiphertext),
  )
  return JSON.parse(decoder.decode(decrypted)) as A
}
