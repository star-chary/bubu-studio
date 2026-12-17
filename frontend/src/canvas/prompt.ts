import type { MediaNodeData } from './media'
import { apimartImageDefinition } from '../models/apimartImageDefinitions'
import { apimartVideoDefinition, compatibleVideoMode } from '../models/apimartVideoDefinitions'

// Mirror the provider text built by CompilePrompt. A chip's display name may
// have a very different length from the numbered label sent with the request.
export interface GenerationPrompt {
  length: number
  limit?: number
  labels: Record<string, string>
}

export function providerPromptText(parts: PromptPart[], labels: Record<string, string>) {
  return parts.map(part => part.type === 'text' ? part.text : labels[part.nodeId] ?? '@' + part.name).join('').trim()
}

export function generationPrompt(data: MediaNodeData, parts: PromptPart[], kindOf: (id: string) => string | undefined): GenerationPrompt {
  const selection = data.modelSelection
  const video = data.kind === 'video' ? apimartVideoDefinition(selection?.modelId) : undefined
  const definition = data.kind === 'image' ? apimartImageDefinition(selection?.modelId) : video
  const limit = selection ? definition?.maxPromptCharacters : 2000 // Ark
  const firstFrame = video && compatibleVideoMode(data.videoMode ?? 'reference', video.modes) === 'image'
  const ids = firstFrame && data.firstFrameId ? [data.firstFrameId] : data.referenceIds ?? []
  const labels: Record<string, string> = {}
  const counts = { image: 0, video: 0 }
  for (const id of ids) {
    const kind = kindOf(id)
    if (kind !== 'image' && kind !== 'video') continue
    const tag = kind === 'image' ? video?.referenceTag ?? '图片{n}' : video?.videoReferenceTag ?? '视频{n}'
    labels[id] = tag.replaceAll('{n}', String(++counts[kind]))
  }
  const text = providerPromptText(parts, labels)
  return { length: [...text].length, limit, labels }
}

// Names are fallback display text, never resource identity. Draft references follow
// a node; a later generation adapter must freeze its asset key at submission.
export type PromptPart = { type: 'text'; text: string } | {
  type: 'reference'; nodeId: string; kind: 'image' | 'video'; name: string
}
export interface MentionCandidate {
  id: string
  name: string
  kind: 'image' | 'video'
  url: string
  label: string
  selected: boolean
  error: string
}
export const hasPromptReferences = (parts?: PromptPart[]) => !!parts?.some((part) => part.type === 'reference')
export const promptText = (parts: PromptPart[]) => parts.map((part) => part.type === 'text' ? part.text : `@${part.name}`).join('')
export function normalizeParts(parts: PromptPart[]): PromptPart[] {
  const result: PromptPart[] = []
  for (const part of parts) {
    if (part.type === 'text') {
      if (!part.text) continue
      const last = result.at(-1)
      if (last?.type === 'text') last.text += part.text
      else result.push({ ...part })
    } else result.push({ ...part })
  }
  return result
}
export function draftParts(data: Pick<MediaNodeData, 'prompt' | 'promptParts'>): PromptPart[] {
  return normalizeParts(data.promptParts ?? [{ type: 'text', text: data.prompt ?? '' }])
}
// Logical editor offsets use one unit per chip, independent of its current label.
export const partLength = (part: PromptPart) => part.type === 'text' ? part.text.length : 1
export function sliceParts(parts: PromptPart[], start: number, end = Infinity): PromptPart[] {
  let offset = 0
  return parts.flatMap((part): PromptPart[] => {
    const from = offset
    offset += partLength(part)
    if (offset <= start || from >= end) return []
    return [part.type === 'reference' ? { ...part } : { type: 'text', text: part.text.slice(Math.max(0, start - from), end - from) }]
  })
}
