// Custom Editor Document Sync Layer for `.harbor.yaml` / `.harbor.json` Visual Pipeline Canvas.
// Performs deterministic YAML/JSON encode-decode and ID-based 3-way conflict merging (`mergePipelineSpecs`).

import type { EditorContent } from 'orca/frame'
import type { HarborPipelineSpec } from '../src/shared/types'
import { createDefaultPipelineSpec } from '../src/shared/default-pipeline'
import {
  mergePipelineSpecs,
  normalizePipelineSpec,
  parseYamlOrJson,
  stringifyYaml
} from '../src/shared/yaml-lite'

export interface PipelineDocumentModel {
  format: 'yaml' | 'json'
  spec: HarborPipelineSpec
}

export function decodePipelineDocument(content: EditorContent): PipelineDocumentModel {
  if (content.kind !== 'text') {
    return { format: 'yaml', spec: createDefaultPipelineSpec() }
  }
  const rawText = content.text.trim()
  if (!rawText) {
    return { format: 'yaml', spec: createDefaultPipelineSpec() }
  }
  const format: 'yaml' | 'json' = rawText.startsWith('{') ? 'json' : 'yaml'
  try {
    const parsed = parseYamlOrJson<Partial<HarborPipelineSpec>>(rawText)
    return { format, spec: normalizePipelineSpec(parsed) }
  } catch {
    return { format, spec: createDefaultPipelineSpec() }
  }
}

export function encodePipelineDocument(model: PipelineDocumentModel): EditorContent {
  if (model.format === 'json') {
    return { kind: 'text', text: `${JSON.stringify(model.spec, null, 2)}\n` }
  }
  return { kind: 'text', text: `${stringifyYaml(model.spec)}\n` }
}

export function mergePipelineDocuments(
  base: PipelineDocumentModel,
  outside: PipelineDocumentModel,
  mine: PipelineDocumentModel
): PipelineDocumentModel {
  return {
    format: outside.format,
    spec: mergePipelineSpecs(base.spec, outside.spec, mine.spec)
  }
}

export function start() {
  const documentApi = orca.document
  if (!documentApi) {
    throw new Error('Harbor Pipeline Canvas must run inside an Orca custom editor frame')
  }
  return documentApi.session<PipelineDocumentModel>({
    decode: decodePipelineDocument,
    encode: encodePipelineDocument,
    merge: mergePipelineDocuments,
    debounceMs: 180
  })
}
