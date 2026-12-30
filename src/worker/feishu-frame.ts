// Zero-dependency Protobuf wire codec for Feishu / Lark WebSocket Long-Connection (`pbbp2.Frame`).
// Reference: larksuite/node-sdk (`ws-client` pbbp2.proto) — enables <10ms binary ACK frames & ping/pong
// without pulling `protobufjs` into Harbor's zero-dependency Orca plugin runtime.

export interface FeishuFrameHeader {
  key: string
  value: string
}

export interface FeishuBinaryFrame {
  seqId: bigint
  logId: bigint
  service: number
  method: number // 0 = CONTROL (ping/pong), 1 = DATA (event/card callback)
  headers: FeishuFrameHeader[]
  payloadEncoding?: string
  payloadType?: string
  payload?: Uint8Array
  logIdNew?: string
}

const utf8Encoder = new TextEncoder()
const utf8Decoder = new TextDecoder()

function encodeVarint(val: bigint): number[] {
  const bytes: number[] = []
  let v = val < 0n ? BigInt.asUintN(64, val) : val
  while (v >= 0x80n) {
    bytes.push(Number((v & 0x7fn) | 0x80n))
    v >>= 7n
  }
  bytes.push(Number(v))
  return bytes
}

function readVarint(buf: Uint8Array, offset: number): [bigint, number] {
  let result = 0n
  let shift = 0n
  let pos = offset
  while (pos < buf.length) {
    const byte = buf[pos++]
    result |= BigInt(byte & 0x7f) << shift
    if ((byte & 0x80) === 0) {
      return [result, pos]
    }
    shift += 7n
    if (shift > 70n) break
  }
  return [result, pos]
}

function pushTag(out: number[], fieldNo: number, wireType: number): void {
  out.push(...encodeVarint(BigInt((fieldNo << 3) | wireType)))
}

function pushBytesField(out: number[], fieldNo: number, data: Uint8Array): void {
  pushTag(out, fieldNo, 2)
  out.push(...encodeVarint(BigInt(data.length)))
  for (let i = 0; i < data.length; i++) out.push(data[i])
}

function pushStringField(out: number[], fieldNo: number, str: string): void {
  pushBytesField(out, fieldNo, utf8Encoder.encode(str))
}

function encodeHeaderMessage(h: FeishuFrameHeader): Uint8Array {
  const out: number[] = []
  pushStringField(out, 1, h.key)
  pushStringField(out, 2, h.value)
  return new Uint8Array(out)
}

function decodeHeaderMessage(buf: Uint8Array): FeishuFrameHeader {
  let pos = 0
  let key = ''
  let value = ''
  while (pos < buf.length) {
    const [tag, nextPos] = readVarint(buf, pos)
    pos = nextPos
    const fieldNo = Number(tag >> 3n)
    const wireType = Number(tag & 7n)
    if (wireType === 2) {
      const [lenBig, bodyStart] = readVarint(buf, pos)
      const end = Math.min(buf.length, bodyStart + Number(lenBig))
      const str = utf8Decoder.decode(buf.subarray(bodyStart, end))
      if (fieldNo === 1) key = str
      else if (fieldNo === 2) value = str
      pos = end
    } else if (wireType === 0) {
      const [, after] = readVarint(buf, pos)
      pos = after
    } else {
      break
    }
  }
  return { key, value }
}

export function encodeFeishuFrame(frame: FeishuBinaryFrame): Uint8Array {
  const out: number[] = []
  pushTag(out, 1, 0)
  out.push(...encodeVarint(frame.seqId))
  pushTag(out, 2, 0)
  out.push(...encodeVarint(frame.logId))
  pushTag(out, 3, 0)
  out.push(...encodeVarint(BigInt(frame.service)))
  pushTag(out, 4, 0)
  out.push(...encodeVarint(BigInt(frame.method)))

  for (const h of frame.headers) {
    pushBytesField(out, 5, encodeHeaderMessage(h))
  }
  if (frame.payloadEncoding) {
    pushStringField(out, 6, frame.payloadEncoding)
  }
  if (frame.payloadType) {
    pushStringField(out, 7, frame.payloadType)
  }
  if (frame.payload && frame.payload.length > 0) {
    pushBytesField(out, 8, frame.payload)
  }
  if (frame.logIdNew) {
    pushStringField(out, 9, frame.logIdNew)
  }
  return new Uint8Array(out)
}

export function decodeFeishuFrame(buf: Uint8Array): FeishuBinaryFrame | null {
  if (!buf || buf.length === 0) return null
  let pos = 0
  const frame: FeishuBinaryFrame = {
    seqId: 0n,
    logId: 0n,
    service: 0,
    method: 0,
    headers: []
  }

  try {
    while (pos < buf.length) {
      const [tag, nextPos] = readVarint(buf, pos)
      pos = nextPos
      const fieldNo = Number(tag >> 3n)
      const wireType = Number(tag & 7n)

      if (wireType === 0) {
        const [val, after] = readVarint(buf, pos)
        pos = after
        if (fieldNo === 1) frame.seqId = val
        else if (fieldNo === 2) frame.logId = val
        else if (fieldNo === 3) frame.service = Number(BigInt.asIntN(32, val))
        else if (fieldNo === 4) frame.method = Number(BigInt.asIntN(32, val))
      } else if (wireType === 2) {
        const [lenBig, bodyStart] = readVarint(buf, pos)
        const len = Number(lenBig)
        if (len < 0 || bodyStart + len > buf.length) return null
        const slice = buf.subarray(bodyStart, bodyStart + len)
        pos = bodyStart + len
        if (fieldNo === 5) frame.headers.push(decodeHeaderMessage(slice))
        else if (fieldNo === 6) frame.payloadEncoding = utf8Decoder.decode(slice)
        else if (fieldNo === 7) frame.payloadType = utf8Decoder.decode(slice)
        else if (fieldNo === 8) frame.payload = new Uint8Array(slice)
        else if (fieldNo === 9) frame.logIdNew = utf8Decoder.decode(slice)
      } else if (wireType === 1) {
        pos += 8
      } else if (wireType === 5) {
        pos += 4
      } else {
        return null
      }
    }
    return frame
  } catch {
    return null
  }
}

export function getFeishuHeader(frame: FeishuBinaryFrame, key: string): string | undefined {
  return frame.headers.find((h) => h.key === key)?.value
}

export function decodeFeishuPayloadText(frame: FeishuBinaryFrame): string {
  if (!frame.payload || frame.payload.length === 0) return ''
  return utf8Decoder.decode(frame.payload)
}

/** Builds a Pong control frame answering a Feishu gateway Ping frame. */
export function buildFeishuPongFrame(pingFrame: FeishuBinaryFrame): Uint8Array {
  return encodeFeishuFrame({
    seqId: pingFrame.seqId,
    logId: pingFrame.logId,
    service: pingFrame.service,
    method: 0,
    headers: [{ key: 'type', value: 'pong' }],
    ...(pingFrame.payload ? { payload: pingFrame.payload } : {})
  })
}

/**
 * Builds the mandatory <3s binary ACK response frame for Feishu interactive card callbacks,
 * optionally returning an inline mobile toast confirmation.
 */
export function buildFeishuAckFrame(
  reqFrame: FeishuBinaryFrame,
  toastText = 'Harbor 已接收远程审批指令'
): Uint8Array {
  const cardResponseJson = JSON.stringify({
    toast: {
      type: 'success',
      content: toastText
    }
  })
  const ackEnvelope = JSON.stringify({
    code: 200,
    headers: {},
    data: Buffer.from(cardResponseJson, 'utf8').toString('base64')
  })
  return encodeFeishuFrame({
    seqId: reqFrame.seqId,
    logId: reqFrame.logId,
    service: reqFrame.service,
    method: reqFrame.method,
    headers: [
      ...reqFrame.headers.filter((h) => h.key !== 'biz_rt'),
      { key: 'biz_rt', value: '2' }
    ],
    payload: utf8Encoder.encode(ackEnvelope),
    ...(reqFrame.logIdNew ? { logIdNew: reqFrame.logIdNew } : {})
  })
}
