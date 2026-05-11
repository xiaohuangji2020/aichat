import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Koa from 'koa'
import Router from '@koa/router'
import bodyParser from 'koa-bodyparser'
import cors from '@koa/cors'
import OpenAI from 'openai'
import dotenv from 'dotenv'

type ImageAttachment = {
  name?: string
  mimeType: string
  base64: string
}

type ChatMessage = {
  role: 'user' | 'assistant'
  content: string
  images?: ImageAttachment[]
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.basename(__dirname) === 'dist'
  ? path.resolve(__dirname, '../..')
  : path.resolve(__dirname, '../..')

dotenv.config({ path: path.join(rootDir, '.env.local') })
dotenv.config({ path: path.join(rootDir, '.env') })
dotenv.config()

function resolveBaseURL() {
  const raw = process.env.OPENAI_BASE_URL || process.env.VITE_API_BASE_URL
  if (!raw) return undefined
  return raw.replace(/\/$/, '').endsWith('/v1') ? raw.replace(/\/$/, '') : `${raw.replace(/\/$/, '')}/v1`
}

const port = Number(process.env.PORT || 3001)

function requireOpenAIConfig() {
  if (!process.env.OPENAI_API_KEY && !process.env.VITE_API_KEY) {
    throw new Error('缺少 OPENAI_API_KEY')
  }
}

function createOpenAIClient() {
  requireOpenAIConfig()
  return new OpenAI({
    apiKey: process.env.OPENAI_API_KEY || process.env.VITE_API_KEY,
    baseURL: resolveBaseURL(),
    maxRetries: 0,
  })
}

function imageToDataUrl(img: ImageAttachment) {
  return `data:${img.mimeType};base64,${img.base64}`
}

function base64ToFile(img: ImageAttachment, index: number) {
  const bytes = Buffer.from(img.base64, 'base64')
  const filename = img.name || `image${index}.png`
  return new File([bytes], filename, { type: img.mimeType })
}

function buildResponsesInput(history: ChatMessage[], text: string, images: ImageAttachment[]) {
  const input = history.map(message => {
    if (message.role === 'user' && message.images?.length) {
      return {
        role: 'user' as const,
        content: [
          ...message.images.map(img => ({
            type: 'input_image' as const,
            image_url: imageToDataUrl(img),
            detail: 'auto' as const,
          })),
          ...(message.content ? [{ type: 'input_text' as const, text: message.content }] : []),
        ],
      }
    }

    return {
      role: message.role,
      content: message.content,
    }
  })

  if (images.length > 0) {
    input.push({
      role: 'user',
      content: [
        ...images.map(img => ({
          type: 'input_image' as const,
          image_url: imageToDataUrl(img),
          detail: 'auto' as const,
        })),
        ...(text ? [{ type: 'input_text' as const, text }] : []),
      ],
    })
  } else {
    input.push({ role: 'user', content: text })
  }

  return input
}

function logSdkResult(label: string, result: unknown) {
  console.log(`[${label}]`, JSON.stringify(result, null, 2))
}

function getApiKey() {
  return process.env.OPENAI_API_KEY || process.env.VITE_API_KEY || ''
}

function keySummary() {
  const key = getApiKey()
  return {
    length: key.length,
    prefix: key ? `${key.slice(0, 7)}...` : '',
  }
}

function buildChatMessages(history: ChatMessage[], text: string, images: ImageAttachment[]) {
  const messages = history.map(message => {
    if (message.role === 'user' && message.images?.length) {
      return {
        role: 'user' as const,
        content: [
          ...message.images.map(img => ({
            type: 'image_url' as const,
            image_url: { url: imageToDataUrl(img) },
          })),
          ...(message.content ? [{ type: 'text' as const, text: message.content }] : []),
        ],
      }
    }

    return {
      role: message.role,
      content: message.content,
    }
  })

  if (images.length > 0) {
    messages.push({
      role: 'user',
      content: [
        ...images.map(img => ({
          type: 'image_url' as const,
          image_url: { url: imageToDataUrl(img) },
        })),
        ...(text ? [{ type: 'text' as const, text }] : []),
      ],
    })
  } else {
    messages.push({ role: 'user', content: text })
  }

  return messages
}

async function fetchJson(pathname: string, body: unknown) {
  requireOpenAIConfig()
  const baseURL = resolveBaseURL()
  if (!baseURL) throw new Error('缺少 OPENAI_BASE_URL')

  const url = `${baseURL}${pathname}`
  const headers = {
    Authorization: `Bearer ${getApiKey()}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
  console.log('[debug.fetch.request]', JSON.stringify({
    url,
    headers: {
      Authorization: `Bearer ${keySummary().prefix}`,
      'Content-Type': headers['Content-Type'],
      Accept: headers.Accept,
    },
    key: keySummary(),
    body,
  }, null, 2))

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  const text = await res.text()
  let json: unknown = text

  try {
    json = JSON.parse(text)
  } catch {
    // 保留原始文本
  }

  console.log('[debug.fetch.response]', JSON.stringify({ status: res.status, body: json }, null, 2))
  return { status: res.status, body: json }
}

async function fetchChatCompletionsStream(body: unknown) {
  requireOpenAIConfig()
  const baseURL = resolveBaseURL()
  if (!baseURL) throw new Error('缺少 OPENAI_BASE_URL')

  const url = `${baseURL}/chat/completions`
  const headers = {
    Authorization: `Bearer ${getApiKey()}`,
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  }
  console.log('[debug.fetch.chat-stream.request]', JSON.stringify({
    url,
    headers: {
      Authorization: `Bearer ${keySummary().prefix}`,
      'Content-Type': headers['Content-Type'],
      Accept: headers.Accept,
    },
    key: keySummary(),
    body,
  }, null, 2))

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })

  const text = await res.text()
  console.log('[debug.fetch.chat-stream.raw]', JSON.stringify({ status: res.status, body: text }, null, 2))

  if (!res.ok) {
    try {
      return { status: res.status, body: JSON.parse(text) }
    } catch {
      return { status: res.status, body: text }
    }
  }

  let full = ''
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('data:')) continue
    const data = trimmed.slice(5).trim()
    if (data === '[DONE]') break
    try {
      const json = JSON.parse(data)
      const delta = json.choices?.[0]?.delta?.content
      if (delta) full += delta
    } catch {
      // 忽略非 JSON 行
    }
  }

  return { status: res.status, body: { text: full, raw: text } }
}

function errorBody(error: unknown) {
  if (error instanceof OpenAI.APIError) {
    const upstream = error.error as { message?: string; type?: string } | undefined
    return {
      status: error.status || 500,
      body: {
        error: {
          message: upstream?.message || error.message,
          type: upstream?.type || error.name,
          upstream_status: error.status,
          request_id: error.request_id,
        },
      },
    }
  }

  if (error instanceof Error) {
    return {
      status: 500,
      body: { error: { message: error.message, type: error.name } },
    }
  }

  return {
    status: 500,
    body: { error: { message: String(error), type: 'unknown_error' } },
  }
}

function getImageBase64(result: OpenAI.Images.ImagesResponse) {
  const b64 = result.data?.[0]?.b64_json
  if (!b64) throw new Error('图片接口没有返回 b64_json')
  return b64
}

const app = new Koa()
const router = new Router()

app.use(cors())
app.use(bodyParser({ jsonLimit: '25mb' }))

router.get('/api/health', ctx => {
  ctx.body = { ok: true }
})

router.get('/api/config', ctx => {
  ctx.body = {
    baseURL: resolveBaseURL(),
    hasApiKey: Boolean(process.env.OPENAI_API_KEY || process.env.VITE_API_KEY),
  }
})

router.post('/api/debug/sdk-responses', async ctx => {
  try {
    const openai = createOpenAIClient()
    const body = ctx.request.body as { history?: ChatMessage[]; text?: string; images?: ImageAttachment[]; model?: string }
    const response = await openai.responses.create({
      model: body.model || 'gpt-5.5',
      input: buildResponsesInput(body.history || [], body.text || '', body.images || []),
    })
    logSdkResult('debug.sdk.responses', response)
    ctx.body = response
  } catch (error) {
    const apiError = errorBody(error)
    console.log('[debug.sdk.responses.error]', JSON.stringify(apiError.body, null, 2))
    ctx.status = apiError.status
    ctx.body = apiError.body
  }
})

router.post('/api/debug/fetch-responses', async ctx => {
  try {
    const body = ctx.request.body as { history?: ChatMessage[]; text?: string; images?: ImageAttachment[]; model?: string }
    const result = await fetchJson('/responses', {
      model: body.model || 'gpt-5.5',
      input: buildResponsesInput(body.history || [], body.text || '', body.images || []),
    })
    ctx.status = result.status
    ctx.body = result.body
  } catch (error) {
    const apiError = errorBody(error)
    ctx.status = apiError.status
    ctx.body = apiError.body
  }
})

router.post('/api/debug/sdk-chat', async ctx => {
  try {
    const openai = createOpenAIClient()
    const body = ctx.request.body as { history?: ChatMessage[]; text?: string; images?: ImageAttachment[]; model?: string }
    const response = await openai.chat.completions.create({
      model: body.model || 'gpt-5.5',
      messages: buildChatMessages(body.history || [], body.text || '', body.images || []),
      stream: false,
    })
    logSdkResult('debug.sdk.chat', response)
    ctx.body = response
  } catch (error) {
    const apiError = errorBody(error)
    console.log('[debug.sdk.chat.error]', JSON.stringify(apiError.body, null, 2))
    ctx.status = apiError.status
    ctx.body = apiError.body
  }
})

router.post('/api/debug/fetch-chat', async ctx => {
  try {
    const body = ctx.request.body as { history?: ChatMessage[]; text?: string; images?: ImageAttachment[]; model?: string }
    const result = await fetchJson('/chat/completions', {
      model: body.model || 'gpt-5.5',
      messages: buildChatMessages(body.history || [], body.text || '', body.images || []),
      stream: false,
    })
    ctx.status = result.status
    ctx.body = result.body
  } catch (error) {
    const apiError = errorBody(error)
    ctx.status = apiError.status
    ctx.body = apiError.body
  }
})

router.post('/api/debug/fetch-chat-stream', async ctx => {
  try {
    const body = ctx.request.body as { history?: ChatMessage[]; text?: string; images?: ImageAttachment[]; model?: string }
    const result = await fetchChatCompletionsStream({
      model: body.model || 'gpt-5.5',
      messages: buildChatMessages(body.history || [], body.text || '', body.images || []),
      stream: true,
    })
    ctx.status = result.status
    ctx.body = result.body
  } catch (error) {
    const apiError = errorBody(error)
    ctx.status = apiError.status
    ctx.body = apiError.body
  }
})

router.post('/api/compat/chat/completions', async ctx => {
  try {
    const result = await fetchChatCompletionsStream(ctx.request.body)
    ctx.status = result.status
    ctx.body = result.body
  } catch (error) {
    const apiError = errorBody(error)
    ctx.status = apiError.status
    ctx.body = apiError.body
  }
})

router.post('/api/chat/stream', async ctx => {
  try {
    const openai = createOpenAIClient()

    const body = ctx.request.body as {
      history?: ChatMessage[]
      text?: string
      images?: ImageAttachment[]
      model?: string
    }
    const history = body.history || []
    const text = body.text || ''
    const images = body.images || []
    const model = body.model || 'gpt-5.5'
    console.log('[chat.request]', JSON.stringify({
      baseURL: resolveBaseURL(),
      model,
      text,
      imageCount: images.length,
      historyCount: history.length,
    }, null, 2))

    const response = await openai.responses.create({
      model,
      input: buildResponsesInput(history, text, images),
    })
    logSdkResult('responses.create', response)

    ctx.status = 200
    ctx.type = 'text/plain; charset=utf-8'
    ctx.body = response.output_text
  } catch (error) {
    const apiError = errorBody(error)
    console.log('[chat.error]', JSON.stringify(apiError.body, null, 2))
    ctx.status = apiError.status
    ctx.body = apiError.body
  }
})

router.post('/api/images/generate', async ctx => {
  try {
    const openai = createOpenAIClient()

    const body = ctx.request.body as {
      prompt?: string
      images?: ImageAttachment[]
    }
    const prompt = body.prompt?.trim() || ''
    const images = body.images || []

    if (!prompt) {
      ctx.status = 400
      ctx.body = { error: { message: 'prompt 不能为空', type: 'bad_request' } }
      return
    }

    if (images.length > 0) {
      const result = await openai.images.edit({
        model: 'gpt-image-2',
        prompt,
        image: images.map(base64ToFile),
      })
      logSdkResult('images.edit', result)
      ctx.body = { b64_json: getImageBase64(result) }
      return
    }

    const result = await openai.images.generate({
      model: 'gpt-image-2',
      prompt,
    })
    logSdkResult('images.generate', result)
    ctx.body = { b64_json: getImageBase64(result) }
  } catch (error) {
    const apiError = errorBody(error)
    ctx.status = apiError.status
    ctx.body = apiError.body
  }
})

app.use(router.routes())
app.use(router.allowedMethods())

app.listen(port, () => {
  console.log(`Koa API server listening on http://localhost:${port}`)
})
