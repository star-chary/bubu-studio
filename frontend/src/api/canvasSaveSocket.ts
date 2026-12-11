import { auth, expireSession } from '../auth/session'
import { PersistenceError, type CanvasSnapshot } from './persistence'

export class SaveConnectionError extends Error {}

/** One connection per canvas session. flush() serializes its requests. */
export class CanvasSaveSocket {
  private socket?: WebSocket

  constructor(private canvasId: string) {}

  close() {
    this.socket?.close()
    this.socket = undefined
  }

  async save(requestId: string, version: number, snapshot: CanvasSnapshot): Promise<{ version: number }> {
    const csrfToken = auth.csrfToken
    const payload = { version, snapshot }
    if (new Blob([JSON.stringify(payload)]).size > 2 * 1024 * 1024) {
      throw new PersistenceError('画布快照超过 2 MiB，请减少内容后保存。', 'INVALID_CANVAS', 400)
    }
    if (!this.socket || this.socket.readyState >= WebSocket.CLOSING) {
      const url = new URL(`/api/canvases/${this.canvasId}/ws`, location.href)
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      this.socket = new WebSocket(url)
    }
    const socket = this.socket
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(disconnected, 15_000)
      function cleanup() {
        clearTimeout(timeout)
        socket.removeEventListener('open', send)
        socket.removeEventListener('message', receive)
        socket.removeEventListener('close', disconnected)
        socket.removeEventListener('error', disconnected)
      }
      function disconnected() {
        cleanup()
        socket.close()
        reject(new SaveConnectionError('保存连接中断，正在等待重新连接。'))
      }
      function send() {
        if (auth.status !== 'authenticated' || auth.csrfToken !== csrfToken) return disconnected()
        try {
          socket.send(JSON.stringify({ type: 'save', requestId, csrfToken, payload }))
        } catch { disconnected() }
      }
      function receive(event: MessageEvent) {
        if (auth.status !== 'authenticated' || auth.csrfToken !== csrfToken) return disconnected()
        let reply
        try { reply = JSON.parse(event.data) } catch { return disconnected() }
        if (reply?.requestId !== requestId) return disconnected()
        if (reply.type === 'saved' && reply.version === version + 1) {
          cleanup()
          resolve({ version: reply.version })
        } else if (reply.type === 'error' && typeof reply.code === 'string') {
          cleanup()
          if (reply.status === 401 || reply.code === 'CSRF_INVALID') expireSession(reply.message)
          reject(new PersistenceError(reply.message, reply.code, reply.status))
        } else disconnected()
      }
      socket.addEventListener('message', receive)
      socket.addEventListener('error', disconnected)
      socket.addEventListener('close', disconnected)
      if (socket.readyState === WebSocket.OPEN) send()
      else socket.addEventListener('open', send)
    })
  }
}
