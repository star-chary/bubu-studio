import type { MediaDimensions, MediaKind } from './media'

// Verify the new file locally without changing the visible node. The caller
// owns the returned object URL and revokes it when it is no longer needed.
export function previewReplacement(file: File, kind: MediaKind, signal: AbortSignal): Promise<{ url: string; dimensions: MediaDimensions }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const element = kind === 'image' ? new Image() : document.createElement(kind === 'video' ? 'video' : 'audio')
    let settled = false
    const timer = setTimeout(() => finish(new Error('读取新素材超时，请检查文件后重试。')), 30_000)

    function finish(error?: Error, dimensions?: MediaDimensions) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      element.onerror = null
      if (element instanceof HTMLImageElement) element.onload = null
      else {
        element.onloadedmetadata = null
        element.removeAttribute('src')
        element.load()
      }
      if (error || !dimensions) {
        URL.revokeObjectURL(url)
        reject(error ?? new Error('无法读取新素材。'))
      } else resolve({ url, dimensions })
    }

    function cancel() { finish(new Error('已取消替换。')) }
    signal.addEventListener('abort', cancel, { once: true })
    if (signal.aborted) { cancel(); return }
    element.onerror = () => finish(new Error('无法预览新文件，请检查文件格式是否受浏览器支持。'))
    if (element instanceof HTMLImageElement) {
      element.onload = () => element.naturalWidth && element.naturalHeight
        ? finish(undefined, { width: element.naturalWidth, height: element.naturalHeight })
        : finish(new Error('无法读取图片尺寸。'))
    } else {
      element.preload = 'metadata'
      element.onloadedmetadata = () => {
        const durationSeconds = element.duration
        if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) { finish(new Error('无法读取素材时长。')); return }
        if (element instanceof HTMLVideoElement) {
          if (!element.videoWidth || !element.videoHeight) { finish(new Error('无法读取视频尺寸。')); return }
          finish(undefined, { width: element.videoWidth, height: element.videoHeight, durationSeconds })
        } else finish(undefined, { width: 0, height: 0, durationSeconds })
      }
    }
    element.src = url
  })
}
