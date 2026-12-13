import '../env.js';
import { GoogleGenAI } from '@google/genai'

const DEFAULT_MODEL = 'gemini-3.8-flash'
const MAX_PROMPT_LENGTH = 10000
const DEFAULT_REQUEST_TIMEOUT_MS = 90000
const MAX_TEMPORARY_RETRIES = 2
const RETRY_BASE_DELAY_MS = 1000
const RETIRED_MODELS = new Set([ 'gemini-1.5-flash' ])
const requestTimeoutMs = getTimeout(process.env.GOOGLE_AI_TIMEOUT_MS, DEFAULT_REQUEST_TIMEOUT_MS)

const systemInstruction = `You are an expert software developer. Respond with JSON only, using this shape:
{"text":"A concise explanation","fileTree":{"relative/path.ext":{"file":{"contents":"file contents"}}}}
For ordinary conversation, return {"text":"answer"} with no fileTree.
When generating a runnable application, include a valid package.json with all dependencies and a non-empty dev or start script.
For React applications, include package.json, index.html, src/main.jsx, and src/App.jsx, plus React and ReactDOM dependencies. Use a Vite dev script that binds to 0.0.0.0.
Return file contents as strings in the fileTree. File-tree keys must be relative paths using forward slashes. Do not include directory traversal, absolute paths, markdown fences, or non-JSON text.`

function getTimeout(value, fallback) {
    const parsed = Number(value)
    return Number.isInteger(parsed) && parsed >= 1000 && parsed <= 300000 ? parsed : fallback
}

class AIServiceError extends Error {
    constructor(message, status, code) {
        super(message)
        this.name = 'AIServiceError'
        this.status = status
        this.code = code
    }
}

const getApiKey = () => {
    const key = process.env.GOOGLE_AI_KEY?.trim()
    if (!key || /^(replace|your)[-_ ]/i.test(key)) {
        throw new AIServiceError('Gemini is not configured. Set GOOGLE_AI_KEY in backend/.env.', 503, 'AI_NOT_CONFIGURED')
    }
    return key
}

const getModel = () => {
    const configuredModel = process.env.GOOGLE_AI_MODEL?.trim()
    return configuredModel && !RETIRED_MODELS.has(configuredModel) ? configuredModel : DEFAULT_MODEL
}

export const getAIConfiguration = () => {
    const key = process.env.GOOGLE_AI_KEY?.trim()
    const configured = Boolean(key && !/^(replace|your)[-_ ]/i.test(key))
    return {
        configured,
        keyName: 'GOOGLE_AI_KEY',
        model: getModel(),
        requestTimeoutMs,
        maxRetries: MAX_TEMPORARY_RETRIES
    }
}

const getHttpStatus = error => Number(error?.status || error?.response?.status || error?.statusCode || 0)

const getProviderDetails = error => {
    const rawMessage = String(error?.message || '')
    try {
        const parsed = JSON.parse(rawMessage)
        const details = parsed?.error
        if (details && typeof details === 'object') {
            return {
                message: String(details.message || rawMessage),
                status: String(details.status || ''),
                code: String(details.reason || '')
            }
        }
    } catch {
        // The SDK may also return network errors that are not JSON.
    }
    return { message: rawMessage, status: '', code: '' }
}

const toPublicGeminiError = error => {
    if (error instanceof AIServiceError) return error

    const status = getHttpStatus(error)
    const details = getProviderDetails(error)
    const message = details.message.toLowerCase()
    const providerStatus = details.status.toLowerCase()
    const code = String(error?.code || error?.cause?.code || '').toUpperCase()

    if (code === 'AI_CONNECT_TIMEOUT' || code === 'UND_ERR_CONNECT_TIMEOUT' || code === 'ETIMEDOUT') {
        return new AIServiceError('Could not connect to Gemini before the connection timeout.', 504, 'AI_CONNECT_TIMEOUT')
    }
    if (status === 408 || error?.name === 'AbortError' || error?.cause?.name === 'AbortError' || code === 'ABORT_ERR') {
        return new AIServiceError(`Gemini did not respond within ${requestTimeoutMs}ms.`, 504, 'AI_RESPONSE_TIMEOUT')
    }
    if (/api.?key.*(not valid|invalid)|invalid.*api.?key|api_key_invalid/.test(message)) {
        return new AIServiceError(
            'Gemini rejected GOOGLE_AI_KEY. Verify that the backend key is valid and enabled for the Gemini Developer API.',
            503,
            'AI_INVALID_KEY'
        )
    }
    if (/quota|resource_exhausted/.test(message) || providerStatus === 'resource_exhausted') {
        return new AIServiceError(
            'Gemini quota was exceeded. Check the Google AI project quota and billing.',
            429,
            'AI_QUOTA_EXCEEDED'
        )
    }
    if (/rate.?limit/.test(message) || status === 429) {
        return new AIServiceError(
            'Gemini rate-limited this request after the configured retries. Try again shortly.',
            429,
            'AI_RATE_LIMITED'
        )
    }
    if (/model.*(not found|unsupported|not supported|not available)|unsupported.*model/.test(message) || status === 404) {
        return new AIServiceError(
            'The configured Gemini model is unavailable to this API project. Check GOOGLE_AI_MODEL.',
            503,
            'AI_MODEL_UNAVAILABLE'
        )
    }
    if (status === 401 || status === 403) {
        return new AIServiceError(
            'Gemini denied the configured API key. Check that it is enabled for the Gemini Developer API.',
            503,
            'AI_ACCESS_DENIED'
        )
    }
    if (status === 400) {
        return new AIServiceError(
            'Gemini rejected the request. Check the prompt and generation configuration.',
            502,
            'AI_REQUEST_REJECTED'
        )
    }
    if (status === 503 || providerStatus === 'unavailable' || status >= 500) {
        return new AIServiceError(
            'The Gemini service is temporarily unavailable after the configured retries. Try again shortly.',
            503,
            'AI_PROVIDER_UNAVAILABLE'
        )
    }
    if (['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EHOSTUNREACH'].includes(code)) {
        return new AIServiceError('Could not reach the Gemini API endpoint. Check backend network connectivity.', 502, 'AI_NETWORK_ERROR')
    }
    return new AIServiceError('Gemini generation failed. Check the backend configuration and try again.', 502, 'AI_REQUEST_FAILED')
}

const stripCodeFence = value => {
    const text = value.trim()
    const match = text.match(/^```(?:json|javascript|js|jsx|tsx|typescript)?\s*([\s\S]*?)\s*```$/i)
    return match ? match[1].trim() : text
}

const parseJsonResponse = value => {
    const text = stripCodeFence(value)
    try {
        return JSON.parse(text)
    } catch {
        let depth = 0
        let quoted = false
        let escaped = false
        let start = -1

        for (let index = 0; index < text.length; index += 1) {
            const character = text[index]
            if (quoted) {
                if (escaped) escaped = false
                else if (character === '\\') escaped = true
                else if (character === '"') quoted = false
                continue
            }
            if (character === '"') quoted = true
            else if (character === '{') {
                if (depth === 0) start = index
                depth += 1
            } else if (character === '}' && depth > 0) {
                depth -= 1
                if (depth === 0) {
                    try {
                        return JSON.parse(text.slice(start, index + 1))
                    } catch {
                        start = -1
                    }
                }
            }
        }
        throw new AIServiceError('Gemini returned malformed JSON. Try the request again.', 502, 'AI_MALFORMED_RESPONSE')
    }
}

const looksLikeFilePath = value => /^[\w.-]+(?:\/[\w.-]+)*\.[a-z0-9]+$/i.test(value)

const extractMarkdownFiles = text => {
    const fileTree = {}
    const codeBlock = /```([^\r\n`]*)\r?\n([\s\S]*?)```/g
    let match

    while ((match = codeBlock.exec(text)) !== null) {
        const infoPath = match[1].trim().split(/\s+/)
            .map(token => token.replace(/^(?:file|filename)=/i, ''))
            .find(looksLikeFilePath) || ''
        const heading = text.slice(0, match.index).trimEnd().split(/\r?\n/).pop() || ''
        const headingPath = heading.replace(/^#{1,6}\s*/, '').replace(/[`*]/g, '').trim()
        const headingMatch = headingPath.match(/[\w.-]+(?:\/[\w.-]+)*\.[a-z0-9]+/i)?.[0] || ''
        const path = [infoPath, headingMatch].find(Boolean)
        if (path) fileTree[path] = { file: { contents: match[2].replace(/\r?\n$/, '') } }
    }
    return fileTree
}

const normalizeFileTree = source => {
    let files = source
    if (typeof files === 'string') {
        try {
            files = JSON.parse(stripCodeFence(files))
        } catch {
            throw new AIServiceError('Gemini returned an invalid project file tree.', 502, 'AI_INVALID_FILE_TREE')
        }
    }

    if (Array.isArray(files)) {
        files = Object.fromEntries(files.map(file => [
            file?.path || file?.filename || file?.name,
            file
        ]))
    }
    if (!files || typeof files !== 'object' || Array.isArray(files)) {
        throw new AIServiceError('Gemini returned an invalid project file tree.', 502, 'AI_INVALID_FILE_TREE')
    }

    const normalized = {}
    for (const [rawPath, entry] of Object.entries(files)) {
        const path = rawPath.replace(/\\/g, '/')
        const segments = path.split('/')
        const contents = typeof entry === 'string'
            ? entry
            : entry?.file?.contents ?? entry?.contents ?? entry?.content
        if (
            !path ||
            path.startsWith('/') ||
            /^[a-zA-Z]:/.test(path) ||
            segments.some(segment =>
                !segment || segment === '.' || segment === '..' ||
                ['__proto__', 'prototype', 'constructor'].includes(segment)
            ) ||
            typeof contents !== 'string'
        ) {
            throw new AIServiceError('Gemini returned an invalid project file tree.', 502, 'AI_INVALID_FILE_TREE')
        }
        normalized[path] = { file: { contents: stripCodeFence(contents) } }
    }
    if (Object.keys(normalized).length === 0) {
        throw new AIServiceError('Gemini returned an empty project file tree.', 502, 'AI_INVALID_FILE_TREE')
    }
    return normalized
}

const isRunnableProjectPrompt = prompt =>
    /\b(?:create|build|generate|make|implement|scaffold|write)\b[\s\S]{0,100}\b(?:app|application|project|website|web\s?app|todo|to-do)\b/i.test(prompt)

const validateRunnableFileTree = (fileTree, prompt) => {
    const packageFile = fileTree['package.json']
    if (!packageFile) {
        throw new AIServiceError('Gemini did not generate package.json. No files were saved.', 502, 'AI_MISSING_PACKAGE_JSON')
    }

    let packageJson
    try {
        packageJson = JSON.parse(packageFile.file.contents)
    } catch {
        throw new AIServiceError('Gemini generated an invalid package.json. No files were saved.', 502, 'AI_INVALID_PACKAGE_JSON')
    }
    if (!packageJson || typeof packageJson !== 'object' || Array.isArray(packageJson)) {
        throw new AIServiceError('Gemini generated an invalid package.json. No files were saved.', 502, 'AI_INVALID_PACKAGE_JSON')
    }

    const scripts = packageJson.scripts || {}
    if (!['dev', 'start'].some(name => typeof scripts[name] === 'string' && scripts[name].trim())) {
        throw new AIServiceError('Generated package.json needs a non-empty dev or start script. No files were saved.', 502, 'AI_MISSING_START_SCRIPT')
    }

    if (/\breact\b/i.test(prompt)) {
        const paths = new Set(Object.keys(fileTree).map(path => path.toLowerCase()))
        const dependencies = {
            ...packageJson.dependencies,
            ...packageJson.devDependencies
        }
        const hasMain = ['src/main.jsx', 'src/main.js', 'src/main.tsx', 'src/main.ts'].some(path => paths.has(path))
        const hasApp = ['src/app.jsx', 'src/app.js', 'src/app.tsx', 'src/app.ts'].some(path => paths.has(path))
        if (
            !paths.has('index.html') ||
            !hasMain ||
            !hasApp ||
            typeof dependencies.react !== 'string' ||
            typeof dependencies['react-dom'] !== 'string'
        ) {
            throw new AIServiceError(
                'The React project is incomplete. Include index.html, src/main.jsx, src/App.jsx, and React dependencies. No files were saved.',
                502,
                'AI_INCOMPLETE_REACT_PROJECT'
            )
        }
    }
}

export const normalizeResponse = (responseText, prompt = '') => {
    let response
    try {
        response = parseJsonResponse(responseText)
    } catch (error) {
        const markdownFiles = extractMarkdownFiles(responseText)
        if (Object.keys(markdownFiles).length === 0) throw error
        response = { fileTree: markdownFiles }
    }
    if (!response || typeof response !== 'object' || Array.isArray(response)) {
        throw new AIServiceError('Gemini returned an invalid response shape.', 502, 'AI_MALFORMED_RESPONSE')
    }

    const normalized = {
        text: typeof response.text === 'string' ? response.text : 'Gemini generated a response.'
    }

    let source = response.fileTree ?? response.files
    if (source === undefined) {
        const pathEntries = Object.keys(response).some(looksLikeFilePath)
        if (pathEntries) source = response
    }
    if (source === undefined && typeof response.text === 'string') {
        const markdownFiles = extractMarkdownFiles(response.text)
        if (Object.keys(markdownFiles).length > 0) source = markdownFiles
    }
    if (source === undefined) {
        const markdownFiles = extractMarkdownFiles(responseText)
        if (Object.keys(markdownFiles).length > 0) source = markdownFiles
    }

    if (source !== undefined) {
        normalized.fileTree = normalizeFileTree(source)
        validateRunnableFileTree(normalized.fileTree, prompt)
    } else if (isRunnableProjectPrompt(prompt)) {
        throw new AIServiceError('Gemini did not return project files. No files were saved.', 502, 'AI_MISSING_FILE_TREE')
    }

    return normalized
}

const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))

const logGeminiFailure = (error, attempt) => {
    const status = getHttpStatus(error)
    const details = getProviderDetails(error)
    const safeProviderStatus = /^[A-Z0-9_]+$/i.test(details.status) ? details.status : 'unknown'
    const rawCode = details.code || error?.code || error?.cause?.code || ''
    const safeCode = /^[A-Z0-9_]+$/i.test(String(rawCode)) ? rawCode : 'none'
    console.warn(
        `Gemini attempt ${attempt} failed: HTTP ${status || 'n/a'}, provider=${safeProviderStatus}, code=${safeCode}.`
    )
}

export const generateResult = async prompt => {
    if (typeof prompt !== 'string' || !prompt.trim()) {
        throw new AIServiceError('Prompt is required.', 400, 'AI_PROMPT_REQUIRED')
    }

    const apiKey = getApiKey()
    const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
            apiVersion: 'v1beta',
            timeout: requestTimeoutMs,
            retryOptions: { attempts: 1 }
        }
    })
    const model = getModel()
    let result
    const deadline = Date.now() + requestTimeoutMs

    for (let attempt = 0; attempt <= MAX_TEMPORARY_RETRIES; attempt += 1) {
        const remainingMs = deadline - Date.now()
        if (remainingMs < 1000) {
            throw new AIServiceError(`Gemini did not respond within the ${requestTimeoutMs}ms request timeout.`, 504, 'AI_RESPONSE_TIMEOUT')
        }
        try {
            result = await ai.models.generateContent({
                model,
                contents: [ {
                    role: 'user',
                    parts: [ { text: prompt.trim().slice(0, MAX_PROMPT_LENGTH) } ]
                } ],
                config: {
                    systemInstruction,
                    responseMimeType: 'application/json',
                    maxOutputTokens: 8192,
                    httpOptions: { timeout: remainingMs }
                }
            })
            break
        } catch (error) {
            const status = getHttpStatus(error)
            const details = getProviderDetails(error)
            const isQuotaError = /quota|resource_exhausted/i.test(details.message) ||
                details.status.toLowerCase() === 'resource_exhausted'
            const retryable = status === 503 || (status === 429 && !isQuotaError)
            const hasRetriesLeft = attempt < MAX_TEMPORARY_RETRIES
            logGeminiFailure(error, attempt + 1)
            if (!retryable || !hasRetriesLeft) throw toPublicGeminiError(error)
            const backoffMs = RETRY_BASE_DELAY_MS * (2 ** attempt)
            if (Date.now() + backoffMs >= deadline) throw toPublicGeminiError(error)
            console.warn(`Retrying Gemini request after HTTP ${status} in ${backoffMs}ms.`)
            await delay(backoffMs)
        }
    }

    const responseText = result?.text
    if (typeof responseText !== 'string' || !responseText.trim()) {
        throw new AIServiceError('Gemini returned no text candidate for this prompt.', 502, 'AI_EMPTY_RESPONSE')
    }
    return JSON.stringify(normalizeResponse(responseText, prompt))
}
