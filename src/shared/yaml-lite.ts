// Zero-dependency structured YAML / JSON codec for .harbor/workspace.yaml and pipeline.harbor.yaml.
// Runs identically inside Node trusted-worker and browser-sandboxed custom editors (connect-src 'none').

import type { HarborPipelineSpec, PipelineEdge, PipelineNode } from './types'

function parseScalar(raw: string): unknown {
  const s = raw.trim()
  if (s === '' || s === 'null' || s === '~') return null
  if (s === 'true') return true
  if (s === 'false') return false
  if (/^-?\d+$/.test(s)) return Number.parseInt(s, 10)
  if (/^-?\d+\.\d+$/.test(s)) return Number.parseFloat(s)
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    const inner = s.slice(1, -1)
    return s.startsWith('"')
      ? inner.replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\')
      : inner.replace(/''/g, "'")
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    return parseInlineArray(s.slice(1, -1))
  }
  if (s.startsWith('{') && s.endsWith('}')) {
    return parseInlineObject(s.slice(1, -1))
  }
  return s
}

function splitTopLevel(input: string, sep: string): string[] {
  const parts: string[] = []
  let depthBrace = 0
  let depthBracket = 0
  let quote: '"' | "'" | null = null
  let cur = ''
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (quote) {
      cur += ch
      if (ch === quote && input[i - 1] !== '\\') quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      cur += ch
      continue
    }
    if (ch === '{') depthBrace++
    else if (ch === '}') depthBrace--
    else if (ch === '[') depthBracket++
    else if (ch === ']') depthBracket--

    if (ch === sep && depthBrace === 0 && depthBracket === 0) {
      parts.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  if (cur.trim() !== '' || parts.length > 0) parts.push(cur)
  return parts
}

function parseInlineArray(inner: string): unknown[] {
  if (inner.trim() === '') return []
  return splitTopLevel(inner, ',').map((item) => parseScalar(item))
}

function parseInlineObject(inner: string): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (inner.trim() === '') return out
  for (const part of splitTopLevel(inner, ',')) {
    const idx = part.indexOf(':')
    if (idx === -1) continue
    const key = part.slice(0, idx).trim().replace(/^['"]|['"]$/g, '')
    const val = part.slice(idx + 1).trim()
    out[key] = parseScalar(val)
  }
  return out
}

interface LineToken {
  indent: number
  text: string
}

function stripComment(line: string): string {
  let quote: '"' | "'" | null = null
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quote) {
      if (ch === quote && line[i - 1] !== '\\') quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i).trimEnd()
    }
  }
  return line.trimEnd()
}

function tokenize(source: string): LineToken[] {
  const rawLines = source.replace(/\r\n/g, '\n').split('\n')
  const tokens: LineToken[] = []
  let idx = 0

  while (idx < rawLines.length) {
    const rawLine = rawLines[idx]
    const cleaned = stripComment(rawLine)
    if (cleaned.trim() === '') {
      idx++
      continue
    }
    const indent = cleaned.match(/^ */)?.[0].length ?? 0
    const text = cleaned.slice(indent)

    // Support YAML literal (`|`, `|-`, `|+`) and folded (`>`, `>-`, `>+`) multi-line block scalars
    const blockMatch = text.match(/^([^:]+):\s*([|>])([-+]?)\s*$/)
    if (blockMatch) {
      const keyPart = blockMatch[1].trim()
      const style = blockMatch[2]
      const chomp = blockMatch[3]
      idx++
      const blockRawLines: string[] = []
      let blockIndent: number | null = null

      while (idx < rawLines.length) {
        const nextRaw = rawLines[idx]
        if (nextRaw.trim() === '') {
          blockRawLines.push('')
          idx++
          continue
        }
        const nextIndent = nextRaw.match(/^ */)?.[0].length ?? 0
        if (nextIndent <= indent) break
        if (blockIndent === null) blockIndent = nextIndent
        blockRawLines.push(nextRaw.slice(Math.min(nextIndent, blockIndent)))
        idx++
      }

      while (
        chomp !== '+' &&
        blockRawLines.length > 0 &&
        blockRawLines[blockRawLines.length - 1] === ''
      ) {
        blockRawLines.pop()
      }

      let joined = ''
      if (style === '|') {
        joined = blockRawLines.join('\n')
      } else {
        const paragraphs: string[] = []
        let curPara: string[] = []
        for (const bl of blockRawLines) {
          if (bl === '') {
            if (curPara.length > 0) {
              paragraphs.push(curPara.join(' '))
              curPara = []
            }
            paragraphs.push('')
          } else {
            curPara.push(bl)
          }
        }
        if (curPara.length > 0) paragraphs.push(curPara.join(' '))
        joined = paragraphs.join('\n').replace(/\n{2,}/g, '\n\n')
      }
      if (chomp === '' && joined.length > 0) joined += '\n'
      if (chomp === '-') joined = joined.replace(/\n+$/, '')

      tokens.push({
        indent,
        text: `${keyPart}: ${JSON.stringify(joined)}`
      })
      continue
    }

    tokens.push({ indent, text })
    idx++
  }

  return tokens
}

function parseBlock(tokens: LineToken[], startIdx: number, baseIndent: number): [unknown, number] {
  if (startIdx >= tokens.length) return [{}, startIdx]
  const first = tokens[startIdx]
  if (first.text.startsWith('- ') || first.text === '-') {
    const arr: unknown[] = []
    let i = startIdx
    while (i < tokens.length && tokens[i].indent === baseIndent) {
      const t = tokens[i]
      if (!t.text.startsWith('- ') && t.text !== '-') break
      const rest = t.text === '-' ? '' : t.text.slice(2).trim()
      if (rest === '') {
        i++
        if (i < tokens.length && tokens[i].indent > baseIndent) {
          const [child, nextIdx] = parseBlock(tokens, i, tokens[i].indent)
          arr.push(child)
          i = nextIdx
        } else {
          arr.push(null)
        }
      } else if (
        !rest.startsWith('{') &&
        !rest.startsWith('[') &&
        !rest.startsWith('"') &&
        !rest.startsWith("'") &&
        rest.includes(':')
      ) {
        // Inline map start inside array item, e.g. `- id: node_1`
        const itemIndent = baseIndent + 2
        const synthetic: LineToken[] = [{ indent: itemIndent, text: rest }]
        i++
        while (i < tokens.length && tokens[i].indent > baseIndent) {
          synthetic.push(tokens[i])
          i++
        }
        const [itemObj] = parseBlock(synthetic, 0, itemIndent)
        arr.push(itemObj)
      } else {
        arr.push(parseScalar(rest))
        i++
      }
    }
    return [arr, i]
  }

  const obj: Record<string, unknown> = {}
  let i = startIdx
  while (i < tokens.length && tokens[i].indent === baseIndent) {
    const t = tokens[i]
    if (t.text.startsWith('- ') || t.text === '-') break
    const colonIdx = t.text.indexOf(':')
    if (colonIdx === -1) {
      i++
      continue
    }
    const key = t.text.slice(0, colonIdx).trim().replace(/^['"]|['"]$/g, '')
    const rest = t.text.slice(colonIdx + 1).trim()
    i++
    if (rest === '') {
      if (i < tokens.length && tokens[i].indent > baseIndent) {
        const [child, nextIdx] = parseBlock(tokens, i, tokens[i].indent)
        obj[key] = child
        i = nextIdx
      } else {
        obj[key] = {}
      }
    } else {
      obj[key] = parseScalar(rest)
    }
  }
  return [obj, i]
}

export function parseYamlOrJson<T = Record<string, unknown>>(text: string): T {
  const trimmed = text.trim()
  if (trimmed === '') return {} as T
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return JSON.parse(trimmed) as T
  }
  const tokens = tokenize(trimmed)
  if (tokens.length === 0) return {} as T
  const [parsed] = parseBlock(tokens, 0, tokens[0].indent)
  return parsed as T
}

function formatScalar(val: unknown): string {
  if (val === null || val === undefined) return 'null'
  if (typeof val === 'boolean' || typeof val === 'number') return String(val)
  const str = String(val)
  if (
    str === '' ||
    str === 'true' ||
    str === 'false' ||
    str === 'null' ||
    /^[-?:,\[\]{}#&*!|>'"%@`\s]/.test(str) ||
    str.includes(': ') ||
    str.includes('\n') ||
    str.includes('#')
  ) {
    return JSON.stringify(str)
  }
  return str
}

export function stringifyYaml(value: unknown, indent = 0): string {
  const pad = ' '.repeat(indent)
  if (value === null || value === undefined || typeof value !== 'object') {
    return `${pad}${formatScalar(value)}`
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return `${pad}[]`
    if (value.every((v) => v === null || typeof v !== 'object')) {
      return `${pad}[${value.map((v) => formatScalar(v)).join(', ')}]`
    }
    const lines: string[] = []
    for (const item of value) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const entries = Object.entries(item as Record<string, unknown>)
        if (entries.length === 0) {
          lines.push(`${pad}- {}`)
          continue
        }
        const [firstKey, firstVal] = entries[0]
        if (firstVal === null || typeof firstVal !== 'object') {
          lines.push(`${pad}- ${firstKey}: ${formatScalar(firstVal)}`)
        } else {
          lines.push(`${pad}- ${firstKey}:`)
          lines.push(stringifyYaml(firstVal, indent + 4))
        }
        for (let k = 1; k < entries.length; k++) {
          const [key, val] = entries[k]
          if (
            val &&
            typeof val === 'object' &&
            !Array.isArray(val) &&
            Object.keys(val as object).length === 2 &&
            'x' in (val as object) &&
            'y' in (val as object)
          ) {
            const pos = val as { x: number; y: number }
            lines.push(`${pad}  ${key}: { x: ${Math.round(pos.x)}, y: ${Math.round(pos.y)} }`)
          } else if (val === null || typeof val !== 'object') {
            lines.push(`${pad}  ${key}: ${formatScalar(val)}`)
          } else if (Array.isArray(val) && val.every((x) => typeof x !== 'object')) {
            lines.push(`${pad}  ${key}: [${val.map((x) => formatScalar(x)).join(', ')}]`)
          } else if (val && typeof val === 'object' && Object.keys(val as object).length === 0) {
            lines.push(`${pad}  ${key}: {}`)
          } else {
            lines.push(`${pad}  ${key}:`)
            lines.push(stringifyYaml(val, indent + 4))
          }
        }
      } else {
        lines.push(`${pad}- ${formatScalar(item)}`)
      }
    }
    return lines.join('\n')
  }

  const entries = Object.entries(value as Record<string, unknown>)
  if (entries.length === 0) return `${pad}{}`
  const lines: string[] = []
  for (const [k, v] of entries) {
    if (v === undefined) continue
    if (v === null || typeof v !== 'object') {
      lines.push(`${pad}${k}: ${formatScalar(v)}`)
    } else if (Array.isArray(v) && v.length === 0) {
      lines.push(`${pad}${k}: []`)
    } else if (Array.isArray(v) && v.every((x) => x === null || typeof x !== 'object')) {
      lines.push(`${pad}${k}: [${v.map((x) => formatScalar(x)).join(', ')}]`)
    } else if (!Array.isArray(v) && Object.keys(v).length === 0) {
      lines.push(`${pad}${k}: {}`)
    } else {
      lines.push(`${pad}${k}:`)
      lines.push(stringifyYaml(v, indent + 2))
    }
  }
  return lines.join('\n')
}

export function normalizePipelineSpec(raw: Partial<HarborPipelineSpec> | null | undefined): HarborPipelineSpec {
  const nodes: PipelineNode[] = Array.isArray(raw?.nodes)
    ? raw.nodes
        .filter((n): n is PipelineNode => Boolean(n && typeof n.id === 'string'))
        .map((n, idx) => ({
          id: n.id,
          kind: n.kind ?? 'readonly_agent',
          label: typeof n.label === 'string' && n.label.trim() ? n.label : n.id,
          position: {
            x: Number.isFinite(Number(n.position?.x)) ? Number(n.position.x) : 100 + idx * 240,
            y: Number.isFinite(Number(n.position?.y)) ? Number(n.position.y) : 180
          },
          config: n.config && typeof n.config === 'object' ? { ...n.config } : {}
        }))
    : []

  const edges: PipelineEdge[] = Array.isArray(raw?.edges)
    ? raw.edges
        .filter((e): e is PipelineEdge => Boolean(e && typeof e.from === 'string' && typeof e.to === 'string'))
        .map((e, idx) => ({
          id: typeof e.id === 'string' && e.id ? e.id : `edge_${idx + 1}`,
          from: e.from,
          to: e.to,
          ...(e.label ? { label: String(e.label) } : {})
        }))
    : []

  return {
    version: typeof raw?.version === 'number' ? raw.version : 1,
    name: typeof raw?.name === 'string' && raw.name.trim() ? raw.name : 'Harbor Delivery Pipeline',
    description: typeof raw?.description === 'string' ? raw.description : '',
    nodes,
    edges
  }
}

/** ID-based 3-way merge for visual pipeline canvas edits vs concurrent file/agent writes. */
export function mergePipelineSpecs(
  base: HarborPipelineSpec,
  outside: HarborPipelineSpec,
  mine: HarborPipelineSpec
): HarborPipelineSpec {
  const baseNodes = new Map(base.nodes.map((n) => [n.id, JSON.stringify(n)]))
  const outsideNodes = new Map(outside.nodes.map((n) => [n.id, n]))
  const myNodes = new Map(mine.nodes.map((n) => [n.id, n]))

  const allNodeIds = new Set<string>([
    ...outside.nodes.map((n) => n.id),
    ...mine.nodes.map((n) => n.id)
  ])

  const mergedNodes: PipelineNode[] = []
  for (const id of allNodeIds) {
    const baseStr = baseNodes.get(id)
    const outNode = outsideNodes.get(id)
    const myNode = myNodes.get(id)

    if (myNode && !outNode) {
      // If existed in base and deleted outside, respect outside deletion unless I modified it
      if (baseStr && JSON.stringify(myNode) === baseStr) continue
      mergedNodes.push(myNode)
    } else if (outNode && !myNode) {
      // If existed in base and I deleted it, respect my deletion unless outside modified it
      if (baseStr && JSON.stringify(outNode) === baseStr) continue
      mergedNodes.push(outNode)
    } else if (myNode && outNode) {
      // Both have it: if mine changed relative to base, keep mine; otherwise take outside
      if (baseStr && JSON.stringify(myNode) === baseStr) {
        mergedNodes.push(outNode)
      } else {
        mergedNodes.push(myNode)
      }
    }
  }

  const baseEdges = new Map(base.edges.map((e) => [e.id, JSON.stringify(e)]))
  const outsideEdges = new Map(outside.edges.map((e) => [e.id, e]))
  const myEdges = new Map(mine.edges.map((e) => [e.id, e]))
  const validNodeSet = new Set(mergedNodes.map((n) => n.id))
  const allEdgeIds = new Set<string>([
    ...outside.edges.map((e) => e.id),
    ...mine.edges.map((e) => e.id)
  ])

  const mergedEdges: PipelineEdge[] = []
  for (const id of allEdgeIds) {
    const baseStr = baseEdges.get(id)
    const outEdge = outsideEdges.get(id)
    const myEdge = myEdges.get(id)
    let chosen: PipelineEdge | undefined
    if (myEdge && !outEdge) {
      if (!baseStr || JSON.stringify(myEdge) !== baseStr) chosen = myEdge
    } else if (outEdge && !myEdge) {
      if (!baseStr || JSON.stringify(outEdge) !== baseStr) chosen = outEdge
    } else if (myEdge && outEdge) {
      chosen = baseStr && JSON.stringify(myEdge) === baseStr ? outEdge : myEdge
    }
    if (chosen && validNodeSet.has(chosen.from) && validNodeSet.has(chosen.to)) {
      mergedEdges.push(chosen)
    }
  }

  return {
    version: Math.max(outside.version, mine.version),
    name: mine.name !== base.name ? mine.name : outside.name,
    description: mine.description !== base.description ? mine.description : outside.description,
    nodes: mergedNodes,
    edges: mergedEdges
  }
}
