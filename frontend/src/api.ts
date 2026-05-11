import { Message, ModelId } from './types'

async function readApiError(res: Response) {
  const text = await res.text()
  try {
    const json = JSON.parse(text)
    const message = json?.error?.message
    const type = json?.error?.type
    if (message && type) return `${message} (${type})`
    if (message) return message
  } catch {
    // 非 JSON 错误体直接透传文本
  }
  return text || res.statusText
}

// 流式对话，通过后端 Koa 服务转发，避免在浏览器暴露 API Key。
export async function streamChat(
  history: Message[],
  text: string,
  images: { mimeType: string; base64: string }[],
  model: ModelId,
  onDelta: (delta: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const res = await fetch('/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ history, text, images, model }),
    signal,
  })

  if (!res.ok) {
    const err = await readApiError(res)
    throw new Error(`API error ${res.status}: ${err}`)
  }

  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let full = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    const chunk = decoder.decode(value, { stream: true })
    full += chunk
    onDelta(chunk)
  }

  return full
}

// 使用后端 Koa 服务调用 openai.images.generate / images.edit。
export async function generateImage(
  prompt: string,
  images: { mimeType: string; base64: string }[],
  signal?: AbortSignal,
): Promise<string> {
  const res = await fetch('/api/images/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, images }),
    signal,
  })

  if (!res.ok) {
    const err = await readApiError(res)
    throw new Error(`API error ${res.status}: ${err}`)
  }

  const json = await res.json()
  return json.b64_json as string
}
