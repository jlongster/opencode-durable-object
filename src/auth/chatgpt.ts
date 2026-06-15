import { createRemoteJWKSet, jwtVerify } from "jose"

export const clientID = "app_EMoamEEZ73f0CkXaXp7hrann"
const issuers = ["https://auth.openai.com", "https://auth0.openai.com/"]
const jwks = createRemoteJWKSet(new URL("https://auth.openai.com/.well-known/jwks.json"))

export type Tokens = {
  id_token: string
  access_token: string
  refresh_token: string
  expires_in?: number
}

export const verifyIdentity = async (idToken: string) => {
  const { payload } = await jwtVerify(idToken, jwks, {
    issuer: issuers,
    audience: clientID,
    algorithms: ["RS256", "PS256"],
  })
  if (!payload.sub) throw new Error("OpenAI ID token is missing sub")
  return { issuer: payload.iss!, subject: payload.sub, email: typeof payload.email === "string" ? payload.email : undefined }
}

export const accountID = (...tokens: string[]) => {
  for (const token of tokens) {
    const encoded = token.split(".")[1]
    if (!encoded) continue
    try {
      const normalized = encoded.replaceAll("-", "+").replaceAll("_", "/")
      const claims = JSON.parse(atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4))) as {
        chatgpt_account_id?: string
        organizations?: Array<{ id?: string }>
        "https://api.openai.com/auth"?: { chatgpt_account_id?: string }
      }
      const value = claims.chatgpt_account_id ?? claims["https://api.openai.com/auth"]?.chatgpt_account_id ?? claims.organizations?.[0]?.id
      if (value) return value
    } catch {}
  }
}
