import express from "express"
import QRCode from "qrcode-terminal"
import { Client, LocalAuth } from "whatsapp-web.js"

// Config
const PORT = Number(process.env.WHATSAPP_BOT_PORT || 4001)
const HOST = process.env.WHATSAPP_BOT_HOST || "0.0.0.0"
const AUTH_TOKEN = process.env.WHATSAPP_BOT_TOKEN || ""

// Simple in-memory queue with retry/backoff until client is ready
class MessageQueue {
  constructor(sendFn) {
    this.queue = []
    this.sending = false
    this.sendFn = sendFn
  }
  enqueue(item) {
    this.queue.push({ ...item, attempts: 0, nextAt: Date.now() })
    this.process()
  }
  async process() {
    if (this.sending) return
    this.sending = true
    try {
      while (this.queue.length > 0) {
        const now = Date.now()
        // Find the first item ready to send
        const idx = this.queue.findIndex((it) => it.nextAt <= now)
        if (idx === -1) {
          // No item is ready; wait a bit
          await new Promise((r) => setTimeout(r, 500))
          continue
        }
        const item = this.queue.splice(idx, 1)[0]
        try {
          await this.sendFn(item)
        } catch (e) {
          item.attempts += 1
          const backoff = Math.min(30000, 500 * Math.pow(2, item.attempts)) // up to 30s
          item.nextAt = Date.now() + backoff
          console.warn("[BOT] Send failed, requeuing", { to: item.to, attempts: item.attempts, backoff })
          this.queue.push(item)
        }
      }
    } finally {
      this.sending = false
    }
  }
}

// WhatsApp client
const client = new Client({
  authStrategy: new LocalAuth({ clientId: "tintu-whatsapp-bot" }),
  puppeteer: {
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
    ],
  },
})

let ready = false
client.on("qr", (qr) => {
  console.log("[BOT] Scan this QR code with WhatsApp:")
  QRCode.generate(qr, { small: true })
})
client.on("ready", () => {
  ready = true
  console.log("[BOT] WhatsApp client is ready")
})
client.on("authenticated", () => console.log("[BOT] Authenticated"))
client.on("auth_failure", (m) => console.error("[BOT] Auth failure", m))
client.on("disconnected", (r) => {
  ready = false
  console.warn("[BOT] Disconnected", r)
})
client.initialize()

// Message send function (called by queue)
async function sendMessage({ to, message }) {
  if (!ready) throw new Error("Client not ready")
  if (!to || !message) throw new Error("Missing to/message")
  // Ensure in E.164 with country code; expect the caller to pass digits only like 9198xxxxxx
  const jid = to.endsWith("@c.us") ? to : `${to}@c.us`
  console.log("[BOT] Sending", { to })
  await client.sendMessage(jid, message)
  console.log("[BOT] Sent", { to })
}

const queue = new MessageQueue(sendMessage)

// Express API
const app = express()
app.use(express.json())

// auth middleware
app.use((req, res, next) => {
  if (!AUTH_TOKEN) return next()
  const h = req.headers["authorization"] || ""
  const ok = typeof h === "string" && h.startsWith("Bearer ") && h.slice(7) === AUTH_TOKEN
  if (!ok) return res.status(401).json({ error: "Unauthorized" })
  next()
})

app.get("/health", (_req, res) => {
  res.json({ ok: true, ready })
})

// POST /send { to: "<digits-with-country-code>", message: "..." }
app.post("/send", (req, res) => {
  try {
    const { to, message } = req.body || {}
    if (!to || !message) return res.status(400).json({ error: "to and message required" })
    queue.enqueue({ to: String(to), message: String(message) })
    return res.json({ ok: true, queued: true })
  } catch (e) {
    console.error(e)
    return res.status(500).json({ error: "Internal Error" })
  }
})

app.listen(PORT, HOST, () => {
  console.log(`[BOT] WhatsApp Bot listening on http://${HOST}:${PORT}`)
})
