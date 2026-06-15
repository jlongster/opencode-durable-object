import { accountID, clientID, type Tokens } from "./chatgpt"
import { decrypt, encrypt } from "./crypto"

export type ChatGPTCredential = {
  type: "oauth"
  methodID: "chatgpt-headless"
  access: string
  refresh: string
  expires: number
  accountID?: string
}

export class ChatGPTCredentialManager {
  private refreshing?: Promise<ChatGPTCredential>

  constructor(private readonly storage: DurableObjectStorage, private readonly secret: string) {}

  async current() {
    const encrypted = await this.storage.get<string>("chatgpt-credential")
    if (!encrypted) throw new Error("Connect ChatGPT before sending a prompt")
    let credential = await decrypt<ChatGPTCredential>(this.secret, encrypted)
    if (!credential.accountID) {
      const value = accountID(credential.access)
      if (value) {
        credential = { ...credential, accountID: value }
        await this.storage.put("chatgpt-credential", await encrypt(this.secret, credential))
      }
    }
    if (credential.expires > Date.now() + 60_000) return credential
    return (this.refreshing ??= this.refresh(credential).finally(() => { this.refreshing = undefined }))
  }

  private async refresh(credential: ChatGPTCredential) {
    const response = await fetch("https://auth.openai.com/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "opencode/fieldart" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: credential.refresh, client_id: clientID }),
    })
    if (!response.ok) throw new Error(`ChatGPT token refresh failed: ${response.status}`)
    const tokens = await response.json<Tokens>()
    const next: ChatGPTCredential = {
      ...credential,
      access: tokens.access_token,
      refresh: tokens.refresh_token || credential.refresh,
      expires: Date.now() + (tokens.expires_in ?? 3600) * 1000,
      accountID: accountID(tokens.id_token, tokens.access_token) ?? credential.accountID,
    }
    await this.storage.put("chatgpt-credential", await encrypt(this.secret, next))
    return next
  }
}
