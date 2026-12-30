// Serverless Mobile IM Approval Bridges (Zero Cloud Server, Zero Public IP).
// Per-platform dedicated credential slots, keyring presence reporting (`savedFields`),
// clear/disconnect support, and interactive card delivery across:
// - Feishu / Lark (WebSocket Long-Connection + Interactive Card)
// - DingTalk (Stream Mode + ActionCard Webhook)
// - Telegram Bot (Long-Polling + Inline Keyboard)
// - Slack (Socket Mode + Block Kit)
// - WeCom (Markdown Webhook)

import type { SecretsApi } from 'orca/host'
import type { ImBridgeStatus, ImPlatform, OrcaAgentKind, PendingHumanGate } from '../shared/types'
import {
  buildFeishuAckFrame,
  buildFeishuPongFrame,
  decodeFeishuFrame,
  decodeFeishuPayloadText,
  getFeishuHeader
} from './feishu-frame'

export interface MobileGateDecision {
  gateId: string
  decision: 'approve' | 'reject' | 'request_info'
  overrideAgent?: OrcaAgentKind
  actor: string
}

export type MobileDecisionHandler = (decision: MobileGateDecision) => Promise<void>

const PLATFORM_SECRET_KEYS: Record<ImPlatform, readonly string[]> = {
  feishu: ['im.feishu.appId', 'im.feishu.appSecret', 'im.feishu.chatId'],
  dingtalk: ['im.dingtalk.clientId', 'im.dingtalk.clientSecret', 'im.dingtalk.webhookUrl'],
  telegram: ['im.telegram.botToken', 'im.telegram.chatId'],
  slack: ['im.slack.appToken', 'im.slack.botToken', 'im.slack.channelId'],
  wecom: ['im.wecom.webhookUrl']
}

export class HarborImBridgeManager {
  private telegramAbort: AbortController | null = null
  private telegramOffset = 0
  private slackSocket: WebSocket | null = null
  private dingtalkSocket: WebSocket | null = null
  private feishuSocket: WebSocket | null = null
  private readonly reconnectTimers = new Map<ImPlatform, ReturnType<typeof setTimeout>>()
  private readonly reconnectAttempts = new Map<ImPlatform, number>()
  private active = false

  private readonly statuses = new Map<ImPlatform, ImBridgeStatus>([
    [
      'feishu',
      { platform: 'feishu', enabled: false, configured: false, connected: false, mode: 'websocket', savedFields: [] }
    ],
    [
      'dingtalk',
      { platform: 'dingtalk', enabled: false, configured: false, connected: false, mode: 'stream', savedFields: [] }
    ],
    [
      'telegram',
      { platform: 'telegram', enabled: false, configured: false, connected: false, mode: 'long_polling', savedFields: [] }
    ],
    [
      'slack',
      { platform: 'slack', enabled: false, configured: false, connected: false, mode: 'socket_mode', savedFields: [] }
    ],
    [
      'wecom',
      { platform: 'wecom', enabled: false, configured: false, connected: false, mode: 'webhook', savedFields: [] }
    ]
  ])

  constructor(
    private readonly secrets: SecretsApi,
    private readonly onDecision: MobileDecisionHandler,
    private readonly log: (msg: string) => void
  ) {}

  async refreshSavedKeyringPresence(): Promise<ImBridgeStatus[]> {
    for (const [platform, keys] of Object.entries(PLATFORM_SECRET_KEYS) as Array<
      [ImPlatform, readonly string[]]
    >) {
      const savedFields: string[] = []
      for (const k of keys) {
        const val = await this.secrets.get(k)
        if (val && val.trim()) {
          savedFields.push(k.split('.').pop() ?? k)
        }
      }
      const isConfigured =
        platform === 'dingtalk'
          ? savedFields.includes('webhookUrl') ||
            (savedFields.includes('clientId') && savedFields.includes('clientSecret'))
          : savedFields.length >= keys.length
      this.updateStatus(platform, {
        savedFields,
        configured: isConfigured
      })
    }
    return this.getStatuses()
  }

  getStatuses(): ImBridgeStatus[] {
    return [...this.statuses.values()]
  }

  async clearPlatformSecrets(platform: ImPlatform): Promise<void> {
    for (const key of PLATFORM_SECRET_KEYS[platform]) {
      await this.secrets.delete(key)
    }
    this.updateStatus(platform, {
      enabled: false,
      configured: false,
      connected: false,
      savedFields: [],
      error: undefined
    })
  }

  async startConfiguredBridges(masterEnabled: boolean): Promise<void> {
    this.stopAll()
    await this.refreshSavedKeyringPresence()
    if (!masterEnabled) return
    this.active = true

    const [
      tgToken,
      tgChatId,
      slackAppToken,
      dingClientId,
      dingSecret,
      dingWebhook,
      feishuId,
      feishuSecret,
      wecomUrl
    ] = await Promise.all([
      this.secrets.get('im.telegram.botToken'),
      this.secrets.get('im.telegram.chatId'),
      this.secrets.get('im.slack.appToken'),
      this.secrets.get('im.dingtalk.clientId'),
      this.secrets.get('im.dingtalk.clientSecret'),
      this.secrets.get('im.dingtalk.webhookUrl'),
      this.secrets.get('im.feishu.appId'),
      this.secrets.get('im.feishu.appSecret'),
      this.secrets.get('im.wecom.webhookUrl')
    ])

    if (tgToken && tgChatId) {
      this.updateStatus('telegram', { enabled: true, connected: true, error: undefined })
      void this.runTelegramLongPolling(tgToken)
    }
    if (slackAppToken) {
      this.updateStatus('slack', { enabled: true, connected: false })
      void this.connectSlackSocketMode(slackAppToken)
    }
    if (dingClientId && dingSecret) {
      this.updateStatus('dingtalk', { enabled: true, connected: false })
      void this.connectDingTalkStream(dingClientId, dingSecret)
    } else if (dingWebhook) {
      this.updateStatus('dingtalk', { enabled: true, connected: true })
    }
    if (feishuId && feishuSecret) {
      this.updateStatus('feishu', { enabled: true, connected: false })
      void this.connectFeishuWs(feishuId, feishuSecret)
    }
    if (wecomUrl) {
      this.updateStatus('wecom', { enabled: true, connected: true })
    }
  }

  stopAll(): void {
    this.active = false
    for (const timer of this.reconnectTimers.values()) {
      clearTimeout(timer)
    }
    this.reconnectTimers.clear()
    this.reconnectAttempts.clear()
    if (this.telegramAbort) {
      this.telegramAbort.abort()
      this.telegramAbort = null
    }
    for (const ws of [this.slackSocket, this.dingtalkSocket, this.feishuSocket]) {
      if (ws) {
        try {
          ws.close()
        } catch {
          // ignore
        }
      }
    }
    this.slackSocket = null
    this.dingtalkSocket = null
    this.feishuSocket = null
    for (const platform of this.statuses.keys()) {
      this.updateStatus(platform, { enabled: false, connected: false })
    }
  }

  private scheduleReconnect(platform: ImPlatform, reconnectFn: () => Promise<void>): void {
    if (!this.active) return
    const prevTimer = this.reconnectTimers.get(platform)
    if (prevTimer) clearTimeout(prevTimer)
    const attempt = (this.reconnectAttempts.get(platform) ?? 0) + 1
    this.reconnectAttempts.set(platform, attempt)
    const baseDelay = Math.min(30_000, 1_000 * 2 ** Math.min(attempt - 1, 5))
    const jitter = Math.floor(Math.random() * 400)
    const timer = setTimeout(() => {
      this.reconnectTimers.delete(platform)
      if (this.active) void reconnectFn()
    }, baseDelay + jitter)
    this.reconnectTimers.set(platform, timer)
  }

  private updateStatus(platform: ImPlatform, patch: Partial<ImBridgeStatus>): void {
    const cur = this.statuses.get(platform)
    if (cur) {
      this.statuses.set(platform, { ...cur, ...patch })
    }
  }

  async pushGateCard(gate: PendingHumanGate): Promise<void> {
    const summaryText = this.formatGateCardMarkdown(gate)

    const [
      tgToken,
      tgChatId,
      slackBotToken,
      slackChannel,
      feishuId,
      feishuSecret,
      feishuChatId,
      dingWebhook,
      wecomUrl
    ] = await Promise.all([
      this.secrets.get('im.telegram.botToken'),
      this.secrets.get('im.telegram.chatId'),
      this.secrets.get('im.slack.botToken'),
      this.secrets.get('im.slack.channelId'),
      this.secrets.get('im.feishu.appId'),
      this.secrets.get('im.feishu.appSecret'),
      this.secrets.get('im.feishu.chatId'),
      this.secrets.get('im.dingtalk.webhookUrl'),
      this.secrets.get('im.wecom.webhookUrl')
    ])

    if (tgToken && tgChatId) {
      await this.sendTelegramGate(tgToken, tgChatId, gate, summaryText).catch((err) =>
        this.log(`Telegram push error: ${String(err)}`)
      )
    }
    if (slackBotToken && slackChannel) {
      await this.sendSlackGate(slackBotToken, slackChannel, gate, summaryText).catch((err) =>
        this.log(`Slack push error: ${String(err)}`)
      )
    }
    if (feishuId && feishuSecret && feishuChatId) {
      await this.sendFeishuGate(feishuId, feishuSecret, feishuChatId, gate, summaryText).catch(
        (err) => this.log(`Feishu push error: ${String(err)}`)
      )
    }
    if (dingWebhook) {
      await this.sendDingTalkGate(dingWebhook, gate, summaryText).catch((err) =>
        this.log(`DingTalk push error: ${String(err)}`)
      )
    }
    if (wecomUrl) {
      await fetch(wecomUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ msgtype: 'markdown', markdown: { content: summaryText } })
      }).catch(() => undefined)
    }
  }

  async sendTestCard(platform: ImPlatform): Promise<{ sent: boolean; detail: string }> {
    const fakeGate: PendingHumanGate = {
      gateId: 'test_gate',
      runId: 'test_run',
      nodeId: 'node_human_plan',
      issueKey: 'github:demo/repo#1',
      issueTitle: 'Harbor Serverless Mobile IM Connectivity Check',
      issueUrl: 'https://github.com/frank6com/orca-harbor',
      gateType: 'triage_approval',
      createdAt: Date.now(),
      suggestedRepos: ['shared-protocol', 'cloud-gateway'],
      suggestedAgent: 'codex'
    }
    try {
      const md = this.formatGateCardMarkdown(fakeGate)
      if (platform === 'telegram') {
        const token = await this.secrets.get('im.telegram.botToken')
        const chatId = await this.secrets.get('im.telegram.chatId')
        if (!token || !chatId) return { sent: false, detail: '请先填写并保存 Telegram Bot Token 与 Chat ID' }
        await this.sendTelegramGate(token, chatId, fakeGate, md)
        return { sent: true, detail: 'Telegram 交互审批卡片已送达' }
      }
      if (platform === 'slack') {
        const token = await this.secrets.get('im.slack.botToken')
        const channel = await this.secrets.get('im.slack.channelId')
        if (!token || !channel) return { sent: false, detail: '请先填写并保存 Slack Bot Token 与 Channel ID' }
        await this.sendSlackGate(token, channel, fakeGate, md)
        return { sent: true, detail: 'Slack Block Kit 卡片已送达' }
      }
      if (platform === 'feishu') {
        const appId = await this.secrets.get('im.feishu.appId')
        const appSecret = await this.secrets.get('im.feishu.appSecret')
        const chatId = await this.secrets.get('im.feishu.chatId')
        if (!appId || !appSecret || !chatId) {
          return { sent: false, detail: '请先填写并保存飞书 App ID、App Secret 与接收群/会话 Chat ID' }
        }
        await this.sendFeishuGate(appId, appSecret, chatId, fakeGate, md)
        return { sent: true, detail: '飞书交互审批卡片已送达' }
      }
      if (platform === 'dingtalk') {
        const webhook = await this.secrets.get('im.dingtalk.webhookUrl')
        if (!webhook) return { sent: false, detail: '请先填写并保存钉钉群机器人 Webhook 地址' }
        await this.sendDingTalkGate(webhook, fakeGate, md)
        return { sent: true, detail: '钉钉审批卡片已送达' }
      }
      if (platform === 'wecom') {
        const url = await this.secrets.get('im.wecom.webhookUrl')
        if (!url) return { sent: false, detail: '请先填写并保存企业微信群机器人 Webhook URL' }
        const resp = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ msgtype: 'markdown', markdown: { content: md } })
        })
        return { sent: resp.ok, detail: resp.ok ? '企业微信通知已送达' : `HTTP ${resp.status}` }
      }
      return { sent: false, detail: `Unsupported platform: ${platform}` }
    } catch (err) {
      return { sent: false, detail: String(err) }
    }
  }

  private formatGateCardMarkdown(gate: PendingHumanGate): string {
    const header =
      gate.gateType === 'triage_approval'
        ? '[Harbor] 初审完成 · 等待方案复审拍板'
        : gate.gateType === 'final_merge_approval'
          ? '[Harbor] 异构复核通过 · 等待终审合入'
          : '[Harbor] 自动打回达轮次上限 · 需人工裁决'

    const lines = [
      `**${header}**`,
      `Issue: \`${gate.issueKey}\` — ${gate.issueTitle}`,
      `Sub-Repos: \`${gate.suggestedRepos.join(', ') || 'auto'}\``,
      `Agent: \`${gate.suggestedAgent}\``
    ]
    if (gate.triageReport) {
      lines.push(`Risk: **${gate.triageReport.riskLevel.toUpperCase()}**`)
      lines.push(`Plan: ${gate.triageReport.internalSummary.slice(0, 260)}`)
    }
    if (gate.reviewReport) {
      lines.push(
        `Review (${gate.reviewReport.reviewerAgent}): **${gate.reviewReport.verdict}** | Release: \`${gate.reviewReport.suggestedReleaseLevel}\``
      )
    }
    return lines.join('\n')
  }

  private async sendDingTalkGate(
    webhookUrl: string,
    gate: PendingHumanGate,
    markdownText: string
  ): Promise<void> {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        msgtype: 'actionCard',
        actionCard: {
          title: `Harbor: ${gate.issueKey}`,
          text: markdownText,
          btnOrientation: '0',
          btns: [
            { title: '打开 GitHub Issue 查看', actionURL: gate.issueUrl }
          ]
        }
      })
    })
  }

  private async sendTelegramGate(
    botToken: string,
    chatId: string,
    gate: PendingHumanGate,
    text: string
  ): Promise<void> {
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        reply_markup: {
          inline_keyboard: [
            [
              { text: 'Approve (Codex)', callback_data: `harbor:approve:${gate.gateId}:codex` },
              { text: 'Approve (Antigravity)', callback_data: `harbor:approve:${gate.gateId}:antigravity` }
            ],
            [
              { text: 'Ask Reporter', callback_data: `harbor:request_info:${gate.gateId}` },
              { text: 'Reject / Close', callback_data: `harbor:reject:${gate.gateId}` }
            ]
          ]
        }
      })
    })
  }

  private async runTelegramLongPolling(botToken: string): Promise<void> {
    this.telegramAbort = new AbortController()
    const signal = this.telegramAbort.signal

    while (this.active && !signal.aborted) {
      try {
        const url = `https://api.telegram.org/bot${botToken}/getUpdates?timeout=20&offset=${this.telegramOffset}`
        const resp = await fetch(url, { signal })
        if (!resp.ok) {
          this.updateStatus('telegram', { connected: false, error: `HTTP ${resp.status}` })
          await sleepAbortable(5_000, signal)
          continue
        }
        this.updateStatus('telegram', { connected: true, lastEventAt: Date.now(), error: undefined })
        const payload = (await resp.json()) as {
          result?: Array<{
            update_id: number
            callback_query?: {
              id: string
              from?: { username?: string; first_name?: string }
              data?: string
            }
          }>
        }
        for (const upd of payload.result ?? []) {
          this.telegramOffset = Math.max(this.telegramOffset, upd.update_id + 1)
          const cb = upd.callback_query
          if (cb?.data?.startsWith('harbor:')) {
            const parsed = parseActionToken(
              cb.data,
              cb.from?.username || cb.from?.first_name || 'telegram'
            )
            if (parsed) {
              await this.onDecision(parsed)
              await fetch(`https://api.telegram.org/bot${botToken}/answerCallbackQuery`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  callback_query_id: cb.id,
                  text: `Harbor: ${parsed.decision} dispatched`
                })
              }).catch(() => undefined)
            }
          }
        }
      } catch {
        if (signal.aborted) break
        await sleepAbortable(5_000, signal)
      }
    }
  }

  private async sendSlackGate(
    botToken: string,
    channel: string,
    gate: PendingHumanGate,
    text: string
  ): Promise<void> {
    await fetch('https://slack.com/api/chat.postMessage', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${botToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        channel,
        text,
        blocks: [
          { type: 'section', text: { type: 'mrkdwn', text } },
          {
            type: 'actions',
            elements: [
              {
                type: 'button',
                style: 'primary',
                text: { type: 'plain_text', text: 'Approve (Codex)' },
                value: `harbor:approve:${gate.gateId}:codex`
              },
              {
                type: 'button',
                text: { type: 'plain_text', text: 'Approve (Antigravity)' },
                value: `harbor:approve:${gate.gateId}:antigravity`
              },
              {
                type: 'button',
                style: 'danger',
                text: { type: 'plain_text', text: 'Reject' },
                value: `harbor:reject:${gate.gateId}`
              }
            ]
          }
        ]
      })
    })
  }

  private async connectSlackSocketMode(appToken: string): Promise<void> {
    try {
      const resp = await fetch('https://slack.com/api/apps.connections.open', {
        method: 'POST',
        headers: { Authorization: `Bearer ${appToken}` }
      })
      const data = (await resp.json()) as { ok?: boolean; url?: string; error?: string }
      if (!data.ok || !data.url) {
        this.updateStatus('slack', { connected: false, error: data.error || 'Socket open failed' })
        return
      }
      const ws = new WebSocket(data.url)
      this.slackSocket = ws
      ws.addEventListener('open', () => {
        this.reconnectAttempts.set('slack', 0)
        this.updateStatus('slack', { connected: true, lastEventAt: Date.now(), error: undefined })
      })
      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            envelope_id?: string
            type?: string
            payload?: {
              user?: { username?: string }
              actions?: Array<{ value?: string }>
            }
          }
          if (msg.type === 'disconnect') {
            ws.close()
            return
          }
          if (msg.envelope_id) {
            ws.send(JSON.stringify({ envelope_id: msg.envelope_id }))
          }
          const actionVal = msg.payload?.actions?.[0]?.value
          if (actionVal?.startsWith('harbor:')) {
            const parsed = parseActionToken(actionVal, msg.payload?.user?.username || 'slack')
            if (parsed) void this.onDecision(parsed)
          }
        } catch {
          // ignore
        }
      })
      ws.addEventListener('close', () => {
        this.updateStatus('slack', { connected: false })
        this.scheduleReconnect('slack', () => this.connectSlackSocketMode(appToken))
      })
    } catch (err) {
      this.updateStatus('slack', { connected: false, error: String(err) })
      this.scheduleReconnect('slack', () => this.connectSlackSocketMode(appToken))
    }
  }

  private async sendFeishuGate(
    appId: string,
    appSecret: string,
    chatId: string,
    gate: PendingHumanGate,
    text: string
  ): Promise<void> {
    const tokenResp = await fetch(
      'https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ app_id: appId, app_secret: appSecret })
      }
    )
    const tokenData = (await tokenResp.json()) as { tenant_access_token?: string }
    if (!tokenData.tenant_access_token) return

    await fetch('https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=chat_id', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenData.tenant_access_token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        receive_id: chatId,
        msg_type: 'interactive',
        content: JSON.stringify({
          header: { title: { tag: 'plain_text', content: `Harbor Gate: ${gate.issueKey}` } },
          elements: [
            { tag: 'markdown', content: text },
            {
              tag: 'action',
              actions: [
                {
                  tag: 'button',
                  type: 'primary',
                  text: { tag: 'plain_text', content: '批准 (Codex)' },
                  value: { action: `harbor:approve:${gate.gateId}:codex` }
                },
                {
                  tag: 'button',
                  type: 'default',
                  text: { tag: 'plain_text', content: '批准 (Antigravity)' },
                  value: { action: `harbor:approve:${gate.gateId}:antigravity` }
                },
                {
                  tag: 'button',
                  type: 'danger',
                  text: { tag: 'plain_text', content: '驳回/关单' },
                  value: { action: `harbor:reject:${gate.gateId}` }
                }
              ]
            }
          ]
        })
      })
    })
  }

  private async connectFeishuWs(appId: string, appSecret: string): Promise<void> {
    try {
      const resp = await fetch('https://open.feishu.cn/callback/ws/endpoint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ AppID: appId, AppSecret: appSecret })
      })
      const data = (await resp.json()) as { data?: { URL?: string }; msg?: string }
      const wsUrl = data.data?.URL
      if (!wsUrl) {
        this.updateStatus('feishu', { connected: false, error: data.msg || 'No WS URL' })
        return
      }
      const ws = new WebSocket(wsUrl)
      ws.binaryType = 'arraybuffer'
      this.feishuSocket = ws
      ws.addEventListener('open', () => {
        this.reconnectAttempts.set('feishu', 0)
        this.updateStatus('feishu', { connected: true, lastEventAt: Date.now(), error: undefined })
      })
      ws.addEventListener('message', (ev) => {
        // Support both official Feishu binary Protobuf `pbbp2.Frame` packets AND plain text test frames
        if (ev.data instanceof ArrayBuffer || ArrayBuffer.isView(ev.data)) {
          const bytes =
            ev.data instanceof ArrayBuffer
              ? new Uint8Array(ev.data)
              : new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength)
          const frame = decodeFeishuFrame(bytes)
          if (!frame) return
          const msgType = getFeishuHeader(frame, 'type')
          if (frame.method === 0) {
            if (msgType === 'ping') {
              try {
                ws.send(buildFeishuPongFrame(frame))
              } catch {
                // ignore
              }
            }
            return
          }
          const payloadText = decodeFeishuPayloadText(frame)
          // Immediately ACK within Feishu's 3-second SLA before running async agent orchestration!
          try {
            ws.send(buildFeishuAckFrame(frame))
          } catch {
            // ignore
          }
          this.updateStatus('feishu', { lastEventAt: Date.now() })
          const match = payloadText.match(/harbor:(?:approve|reject|request_info):[a-zA-Z0-9_:-]+/)
          if (match) {
            const parsed = parseActionToken(match[0], 'feishu-mobile')
            if (parsed) void this.onDecision(parsed)
          }
          return
        }

        const raw = typeof ev.data === 'string' ? ev.data : ''
        const match = raw.match(/harbor:(?:approve|reject|request_info):[a-zA-Z0-9_:-]+/)
        if (match) {
          const parsed = parseActionToken(match[0], 'feishu-mobile')
          if (parsed) void this.onDecision(parsed)
        }
      })
      ws.addEventListener('close', () => {
        this.updateStatus('feishu', { connected: false })
        this.scheduleReconnect('feishu', () => this.connectFeishuWs(appId, appSecret))
      })
    } catch (err) {
      this.updateStatus('feishu', { connected: false, error: String(err) })
      this.scheduleReconnect('feishu', () => this.connectFeishuWs(appId, appSecret))
    }
  }

  private async connectDingTalkStream(clientId: string, clientSecret: string): Promise<void> {
    try {
      const resp = await fetch('https://api.dingtalk.com/v1.0/gateway/connections/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          clientSecret,
          subscriptions: [{ type: 'CALLBACK', topic: '/v1.0/card/instances/callback' }]
        })
      })
      const data = (await resp.json()) as { endpoint?: string; ticket?: string }
      if (!data.endpoint || !data.ticket) {
        this.updateStatus('dingtalk', { connected: false, error: 'Stream ticket refused' })
        return
      }
      const ws = new WebSocket(`${data.endpoint}?ticket=${encodeURIComponent(data.ticket)}`)
      this.dingtalkSocket = ws
      ws.addEventListener('open', () => {
        this.reconnectAttempts.set('dingtalk', 0)
        this.updateStatus('dingtalk', { connected: true, lastEventAt: Date.now(), error: undefined })
      })
      ws.addEventListener('message', (ev) => {
        try {
          const pkt = JSON.parse(String(ev.data)) as {
            type?: string
            headers?: { messageId?: string; topic?: string }
            data?: string
          }
          if (pkt.type === 'SYSTEM' && pkt.headers?.topic === 'disconnect') {
            ws.close()
            return
          }
          if (pkt.headers?.messageId) {
            ws.send(
              JSON.stringify({
                code: 200,
                headers: { contentType: 'application/json', messageId: pkt.headers.messageId },
                message: 'OK',
                data: '{}'
              })
            )
          }
          this.updateStatus('dingtalk', { lastEventAt: Date.now() })
          const match = (pkt.data ?? '').match(
            /harbor:(?:approve|reject|request_info):[a-zA-Z0-9_:-]+/
          )
          if (match) {
            const parsed = parseActionToken(match[0], 'dingtalk-mobile')
            if (parsed) void this.onDecision(parsed)
          }
        } catch {
          // ignore
        }
      })
      ws.addEventListener('close', () => {
        this.updateStatus('dingtalk', { connected: false })
        this.scheduleReconnect('dingtalk', () => this.connectDingTalkStream(clientId, clientSecret))
      })
    } catch (err) {
      this.updateStatus('dingtalk', { connected: false, error: String(err) })
      this.scheduleReconnect('dingtalk', () => this.connectDingTalkStream(clientId, clientSecret))
    }
  }
}

export function parseActionToken(token: string, actor: string): MobileGateDecision | null {
  const parts = token.split(':')
  if (parts[0] !== 'harbor' || parts.length < 3) return null
  const decisionRaw = parts[1]
  if (decisionRaw !== 'approve' && decisionRaw !== 'reject' && decisionRaw !== 'request_info') {
    return null
  }
  const gateId = parts[2]
  const agentRaw = parts[3] as OrcaAgentKind | undefined
  return {
    gateId,
    decision: decisionRaw,
    ...(agentRaw ? { overrideAgent: agentRaw } : {}),
    actor
  }
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        resolve()
      },
      { once: true }
    )
  })
}
