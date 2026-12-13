import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import Markdown from 'markdown-to-jsx'
import axios from '../config/axios'
import { disconnectSocket, initializeSocket, sendMessage } from '../config/socket'
import { getWebContainer } from '../config/webContainer'
import { UserContext } from '../context/user.context'

const isFileEntry = entry => entry?.file && typeof entry.file.contents === 'string'
const WEBCONTAINER_BOOT_TIMEOUT_MS = 60000
const getPathSegments = path => {
    if (typeof path !== 'string') return null
    const normalizedPath = path.replace(/\\/g, '/')
    if (normalizedPath.startsWith('/') || /^[a-zA-Z]:/.test(normalizedPath)) return null
    const segments = normalizedPath.split('/')
    if (segments.some(segment =>
        !segment || segment === '.' || segment === '..' ||
        ['__proto__', 'prototype', 'constructor'].includes(segment)
    )) return null
    return segments
}

const isValidFileTree = tree => {
    if (!tree || typeof tree !== 'object' || Array.isArray(tree)) return false
    const files = Object.entries(tree)
    return files.length > 0 && files.every(([path, entry]) =>
        path.trim() && getPathSegments(path) && isFileEntry(entry)
    )
}

const inspectRunnablePackage = fileTree => {
    if (!isFileEntry(fileTree['package.json'])) {
        return { valid: false, error: 'package.json is missing' }
    }

    let packageJson
    try {
        packageJson = JSON.parse(fileTree['package.json'].file.contents)
    } catch {
        return { valid: false, error: 'package.json contains invalid JSON' }
    }
    if (!packageJson || typeof packageJson !== 'object' || Array.isArray(packageJson)) {
        return { valid: false, error: 'package.json must contain a JSON object' }
    }

    const scripts = packageJson.scripts || {}
    const script = typeof scripts.dev === 'string' && scripts.dev.trim()
        ? 'dev'
        : typeof scripts.start === 'string' && scripts.start.trim() ? 'start' : null
    if (!script) {
        return { valid: false, error: 'package.json must define a non-empty "dev" or "start" script' }
    }
    return { valid: true, script }
}

const toWebContainerTree = fileTree => {
    const tree = {}
    for (const [path, entry] of Object.entries(fileTree)) {
        const segments = getPathSegments(path)
        if (!segments || !isFileEntry(entry)) {
            throw new Error(`Invalid project file path: ${path}`)
        }
        let directory = tree
        for (const segment of segments.slice(0, -1)) {
            const existing = directory[segment]
            if (existing && !existing.directory) {
                throw new Error(`A file conflicts with the directory path "${segment}"`)
            }
            if (!existing) directory[segment] = { directory: {} }
            directory = directory[segment].directory
        }
        const fileName = segments[segments.length - 1]
        if (Object.prototype.hasOwnProperty.call(directory, fileName)) {
            throw new Error(`Duplicate or conflicting file path: ${path}`)
        }
        directory[fileName] = entry
    }
    return tree
}

const Project = () => {
    const { projectId } = useParams()
    const { user } = useContext(UserContext)
    const messageBox = useRef(null)
    const runProcess = useRef(null)
    const previewReady = useRef(false)
    const runToken = useRef(0)
    const mountedProjectId = useRef(null)
    const pendingFileWrites = useRef(new Map())
    const projectMountPromise = useRef(null)
    const fileTreeSaveQueue = useRef(Promise.resolve())

    const [project, setProject] = useState(null)
    const [loadingProject, setLoadingProject] = useState(true)
    const [messages, setMessages] = useState([])
    const [message, setMessage] = useState('')
    const [fileTree, setFileTree] = useState({})
    const fileTreeRef = useRef({})
    const [currentFile, setCurrentFile] = useState(null)
    const [openFiles, setOpenFiles] = useState([])
    const [webContainer, setWebContainer] = useState(null)
    const [isWebContainerLoading, setIsWebContainerLoading] = useState(true)
    const [iframeUrl, setIframeUrl] = useState(null)
    const [status, setStatus] = useState('')
    const [isGenerating, setIsGenerating] = useState(false)
    const [error, setError] = useState('')
    const [collaboratorError, setCollaboratorError] = useState('')
    const [webContainerError, setWebContainerError] = useState('')
    const [socketError, setSocketError] = useState('')
    const [isModalOpen, setIsModalOpen] = useState(false)
    const [isNewFileModalOpen, setIsNewFileModalOpen] = useState(false)
    const [newFileName, setNewFileName] = useState('')
    const [newFileError, setNewFileError] = useState('')
    const [isSidePanelOpen, setIsSidePanelOpen] = useState(false)
    const [users, setUsers] = useState([])
    const [selectedUsers, setSelectedUsers] = useState(new Set())

    const saveFileTree = useCallback(async nextTree => {
        const save = fileTreeSaveQueue.current.then(async () => {
            try {
                await axios.put('/projects/update-file-tree', { projectId, fileTree: nextTree })
                return true
            } catch (requestError) {
                setError(requestError.response?.data?.error || 'Unable to save project files')
                return false
            }
        })
        fileTreeSaveQueue.current = save.then(() => undefined, () => undefined)
        return save
    }, [projectId])

    const setProjectFileTree = useCallback(nextTree => {
        fileTreeRef.current = nextTree
        setFileTree(nextTree)
    }, [])

    const writeFileToContainer = useCallback(async (fileName, contents) => {
        if (!webContainer) return Promise.reject(new Error('WebContainer is not ready'))
        const pendingMount = projectMountPromise.current
        if (
            mountedProjectId.current !== projectId &&
            pendingMount?.projectId === projectId &&
            pendingMount.webContainer === webContainer
        ) {
            await pendingMount.promise
        }
        if (mountedProjectId.current !== projectId) {
            return Promise.reject(new Error('The active project is not mounted in WebContainer'))
        }
        const segments = getPathSegments(fileName)
        if (!segments) return Promise.reject(new Error(`Invalid project file path: ${fileName}`))

        const projectRoot = webContainer.workdir.replace(/\/+$/, '')
        const filePath = `${projectRoot}/${segments.join('/')}`
        const previousWrite = pendingFileWrites.current.get(fileName) || Promise.resolve()
        const writeContents = async () => {
            const directory = segments.slice(0, -1).join('/')
            if (directory) {
                await webContainer.fs.mkdir(`${projectRoot}/${directory}`, { recursive: true })
            }
            await webContainer.fs.writeFile(filePath, contents)
            const writtenContents = await webContainer.fs.readFile(filePath, 'utf8')
            if (writtenContents !== contents) {
                throw new Error(`WebContainer did not save ${fileName} correctly`)
            }
        }
        const write = previousWrite.then(writeContents, writeContents)
        pendingFileWrites.current.set(fileName, write)
        return write.finally(() => {
            if (pendingFileWrites.current.get(fileName) === write) {
                pendingFileWrites.current.delete(fileName)
            }
        })
    }, [projectId, webContainer])

    useEffect(() => {
        let active = true
        mountedProjectId.current = null
        const loadProject = async () => {
            setLoadingProject(true)
            mountedProjectId.current = null
            projectMountPromise.current = null
            setProject(null)
            setProjectFileTree({})
            setError('')
            try {
                const projectResponse = await axios.get(`/projects/get-project/${projectId}`)
                if (!active) return
                const loadedProject = projectResponse.data?.project
                if (!loadedProject || typeof loadedProject !== 'object') {
                    throw new Error('The server returned no project data')
                }
                setProject(loadedProject)
                setProjectFileTree(loadedProject.fileTree && typeof loadedProject.fileTree === 'object'
                    ? loadedProject.fileTree
                    : {})
                setLoadingProject(false)
            } catch (requestError) {
                if (active) {
                    setError(requestError.response?.data?.error || requestError.message || 'Unable to load project')
                    setLoadingProject(false)
                }
            }
        }
        loadProject()
        axios.get('/users/all')
            .then(response => {
                if (active) {
                    setUsers(Array.isArray(response.data?.users) ? response.data.users : [])
                    setCollaboratorError('')
                }
            })
            .catch(requestError => {
                if (active) {
                    setUsers([])
                    setCollaboratorError(requestError.response?.data?.error || 'Unable to load collaborator list')
                }
            })
        return () => {
            active = false
        }
    }, [projectId, setProjectFileTree])

    useEffect(() => {
        let active = true
        const timeout = setTimeout(() => {
            if (active) {
                setIsWebContainerLoading(false)
                setWebContainerError('WebContainer did not become ready within 60 seconds. Check the browser connection and reload the project page.')
            }
        }, WEBCONTAINER_BOOT_TIMEOUT_MS)

        getWebContainer()
            .then(container => {
                clearTimeout(timeout)
                if (active) {
                    setWebContainer(container)
                    setWebContainerError('')
                    setIsWebContainerLoading(false)
                }
            })
            .catch(containerError => {
                clearTimeout(timeout)
                if (active) {
                    setWebContainerError(`${containerError.message || 'WebContainer failed to initialize'}. Check the browser connection and reload the project page.`)
                    setIsWebContainerLoading(false)
                }
            })
        return () => {
            active = false
            clearTimeout(timeout)
        }
    }, [])

    useEffect(() => {
        if (loadingProject || !webContainer) return undefined

        const initialTree = fileTreeRef.current
        if (!isValidFileTree(initialTree)) return undefined

        let active = true
        const existingMount = projectMountPromise.current
        let mountPromise
        try {
            mountPromise = existingMount?.projectId === projectId &&
                existingMount.webContainer === webContainer
                ? existingMount.promise
                : webContainer.mount(toWebContainerTree(initialTree))
        } catch (mountError) {
            setWebContainerError(`Unable to load project files into WebContainer: ${mountError.message || 'mount failed'}`)
            return undefined
        }

        projectMountPromise.current = { projectId, webContainer, promise: mountPromise }
        mountPromise.then(() => {
            if (active) {
                mountedProjectId.current = projectId
                setWebContainerError('')
            }
        }).catch(mountError => {
            if (active) {
                setWebContainerError(`Unable to load project files into WebContainer: ${mountError.message || 'mount failed'}`)
            }
        })

        return () => {
            active = false
        }
    }, [loadingProject, projectId, webContainer])

    useEffect(() => {
        if (!webContainer) return undefined

        const unsubscribe = webContainer.on('server-ready', (port, url) => {
            previewReady.current = true
            setStatus(`Preview ready on port ${port}`)
            setIframeUrl(url)
            setError('')
        })
        return unsubscribe
    }, [webContainer])

    useEffect(() => {
        if (!project) return undefined

        const client = initializeSocket(projectId)
        const onMessage = async data => {
            if (!data?.sender || typeof data.message !== 'string') return
            if (data.sender._id === 'ai') {
                setIsGenerating(false)
                setStatus(current => current === 'Generating with AI...' ? '' : current)
                let parsed
                try {
                    parsed = JSON.parse(data.message)
                } catch {
                    setError('AI returned malformed response data')
                    setMessages(previous => [...previous, data])
                    return
                }
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                    setError('AI returned malformed response data')
                    setMessages(previous => [...previous, data])
                    return
                }
                if (parsed.success === false || parsed.error) {
                    const errorMessage = parsed.error?.message || parsed.text || 'AI generation failed'
                    setError(errorMessage)
                    setMessages(previous => [...previous, { ...data, message: errorMessage }])
                    return
                }
                if (parsed.fileTree !== undefined) {
                    if (!isValidFileTree(parsed.fileTree)) {
                        setError('AI returned an invalid or empty file tree')
                    } else {
                        try {
                            const packageStatus = inspectRunnablePackage(parsed.fileTree)
                            if (!packageStatus.valid) throw new Error(packageStatus.error)
                            const webContainerTree = toWebContainerTree(parsed.fileTree)
                            setProjectFileTree(parsed.fileTree)
                            const firstFile = Object.keys(parsed.fileTree).find(file => isFileEntry(parsed.fileTree[file]))
                            setCurrentFile(firstFile || null)
                            setOpenFiles(firstFile ? [firstFile] : [])
                            const container = webContainer || await getWebContainer()
                            await container.mount(webContainerTree)
                            mountedProjectId.current = projectId
                            setWebContainer(container)
                            setWebContainerError('')
                            setError('')
                        } catch (containerError) {
                            setError(containerError.message || 'Unable to load generated files')
                        }
                    }
                }
                setMessages(previous => [...previous, {
                    ...data,
                    message: typeof parsed.text === 'string' ? parsed.text : data.message
                }])
                return
            }
            setMessages(previous => [...previous, data])
        }
        const onConnectionError = connectionError => {
            setSocketError(connectionError.message || 'Real-time connection failed')
            setIsGenerating(false)
            setStatus('')
        }
        const onConnect = () => setSocketError('')
        const onAIGenerationStatus = event => {
            const generating = Boolean(event?.generating)
            setIsGenerating(generating)
            setStatus(current => {
                if (generating) return 'Generating with AI...'
                return current === 'Generating with AI...' ? '' : current
            })
        }
        client.on('project-message', onMessage)
        client.on('ai-generation-status', onAIGenerationStatus)
        client.on('connect_error', onConnectionError)
        client.on('connect', onConnect)

        return () => {
            client.off('project-message', onMessage)
            client.off('ai-generation-status', onAIGenerationStatus)
            client.off('connect_error', onConnectionError)
            client.off('connect', onConnect)
            disconnectSocket()
        }
    }, [project, projectId, saveFileTree, setProjectFileTree, webContainer])

    useEffect(() => {
        return () => {
            runToken.current += 1
            if (runProcess.current) {
                runProcess.current.kill()
                runProcess.current = null
            }
            previewReady.current = false
        }
    }, [projectId])

    useEffect(() => {
        if (messageBox.current) {
            messageBox.current.scrollTop = messageBox.current.scrollHeight
        }
    }, [messages])

    useEffect(() => {
        const firstFile = Object.keys(fileTree).find(file => isFileEntry(fileTree[file]))
        setCurrentFile(current => isFileEntry(fileTree[current]) ? current : firstFile || null)
        setOpenFiles(current => {
            const existing = current.filter(file => isFileEntry(fileTree[file]))
            return existing.length > 0 ? existing : firstFile ? [firstFile] : []
        })
    }, [fileTree])

    const send = () => {
        const text = message.trim()
        if (!text) return
        const aiPrompt = text.match(/@ai\b/i)?.[0]
            ? text.replace(/@ai\b/i, '').trim()
            : ''
        if (aiPrompt && isGenerating) return
        if (aiPrompt) {
            setIsGenerating(true)
            setStatus('Generating with AI...')
            setError('')
        }
        sendMessage('project-message', { message: text })
        setMessages(previous => [...previous, { sender: user, message: text }])
        setMessage('')
    }

    const updateFile = (fileName, contents) => {
        const nextTree = {
            ...fileTreeRef.current,
            [fileName]: { file: { contents } }
        }
        setError('')
        setProjectFileTree(nextTree)
        void saveFileTree(nextTree)
        writeFileToContainer(fileName, contents).catch(writeError => {
            setError(`Unable to update the live preview: ${writeError.message || 'WebContainer file write failed'}`)
        })
    }

    const createFile = async event => {
        event.preventDefault()
        const path = newFileName.trim()
        if (!path || !getPathSegments(path)) {
            setNewFileError('Enter a valid relative file path')
            return
        }
        if (Object.prototype.hasOwnProperty.call(fileTree, path)) {
            setNewFileError('A file with that name already exists')
            return
        }
        const nextTree = { ...fileTreeRef.current, [path]: { file: { contents: '' } } }
        setProjectFileTree(nextTree)
        setCurrentFile(path)
        setOpenFiles(previous => [...new Set([...previous, path])])
        if (await saveFileTree(nextTree)) {
            try {
                if (mountedProjectId.current !== projectId && webContainer) {
                    const mountPromise = webContainer.mount(toWebContainerTree(nextTree))
                    projectMountPromise.current = { projectId, webContainer, promise: mountPromise }
                    await mountPromise
                    mountedProjectId.current = projectId
                } else {
                    await writeFileToContainer(path, '')
                }
            } catch (writeError) {
                setError(`Unable to update the live preview: ${writeError.message || 'WebContainer file write failed'}`)
            }
            setNewFileName('')
            setNewFileError('')
            setIsNewFileModalOpen(false)
        }
    }

    const toggleUser = id => {
        setSelectedUsers(previous => {
            const next = new Set(previous)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
    }

    const addCollaborators = async () => {
        if (selectedUsers.size === 0) return
        try {
            const response = await axios.put('/projects/add-user', {
                projectId,
                users: [...selectedUsers]
            })
            setProject(response.data.project)
            setSelectedUsers(new Set())
            setIsModalOpen(false)
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to add collaborators')
        }
    }

    const runProject = async () => {
        if (isGenerating) {
            setError('Wait for AI generation to finish before running the project')
            return
        }
        if (!webContainer) {
            setError('WebContainer is not ready')
            return
        }
        const packageStatus = inspectRunnablePackage(fileTree)
        if (!packageStatus.valid) {
            setError(packageStatus.error)
            return
        }
        const currentRun = ++runToken.current
        try {
            setError('')
            setIframeUrl(null)
            previewReady.current = false
            setStatus('Preparing files...')
            if (!isValidFileTree(fileTree)) {
                throw new Error('Add or generate valid project files before running the preview')
            }
            if (runProcess.current) {
                runProcess.current.kill()
                runProcess.current = null
            }
            await Promise.all(pendingFileWrites.current.values())
            await webContainer.mount(toWebContainerTree(fileTree))
            if (currentRun !== runToken.current) return
            mountedProjectId.current = projectId

            const script = packageStatus.script
            setStatus('Installing dependencies...')
            const installProcess = await webContainer.spawn('npm', ['install'])
            if (currentRun !== runToken.current) {
                installProcess.kill()
                return
            }
            runProcess.current = installProcess
            let installOutput = ''
            const installOutputPromise = installProcess.output.pipeTo(new WritableStream({
                write(chunk) {
                    if (currentRun !== runToken.current) return
                    installOutput = `${installOutput}${chunk}`.slice(-2000)
                    setStatus(String(chunk).trim().slice(-300) || 'Installing dependencies...')
                }
            }))
            const installExitCode = await installProcess.exit
            await installOutputPromise
            if (currentRun !== runToken.current) return
            runProcess.current = null
            if (installExitCode !== 0) {
                throw new Error(`npm install failed with exit code ${installExitCode}${installOutput ? `: ${installOutput.trim().slice(-500)}` : ''}`)
            }

            setStatus(`Running npm run ${script}...`)
            const startProcess = await webContainer.spawn('npm', ['run', script], {
                env: { CHOKIDAR_USEPOLLING: 'true' }
            })
            if (currentRun !== runToken.current) {
                startProcess.kill()
                return
            }
            runProcess.current = startProcess
            runProcess.current.output.pipeTo(new WritableStream({
                write(chunk) {
                    if (currentRun !== runToken.current) return
                    setStatus(String(chunk).trim().slice(-500))
                }
            })).catch(outputError => {
                if (currentRun === runToken.current) {
                    setError(outputError.message || 'Unable to read project output')
                }
            })
            runProcess.current.exit.then(exitCode => {
                if (runProcess.current === startProcess) runProcess.current = null
                if (currentRun === runToken.current && !previewReady.current) {
                    setError(`The ${script} script exited with code ${exitCode} before a preview server was ready`)
                    setStatus('')
                } else if (currentRun === runToken.current && exitCode !== 0) {
                    setError(`The ${script} script exited with code ${exitCode} after the preview server started`)
                    setStatus('')
                    setIframeUrl(null)
                }
            }).catch(processError => {
                if (currentRun === runToken.current) {
                    setError(processError.message || 'The project process stopped unexpectedly')
                }
            })
        } catch (runError) {
            if (currentRun === runToken.current) {
                setError(runError.message || 'Unable to run project')
                setStatus('')
            }
        }
    }

    const runnablePackage = inspectRunnablePackage(fileTree)

    if (loadingProject) {
        return (
            <main className="h-screen flex items-center justify-center">
                <p role="status">Loading project...</p>
            </main>
        )
    }
    if (!project) {
        return (
            <main className="h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
                <p className="text-red-600" role="alert">{error || 'Unable to open this project.'}</p>
                <button className="rounded bg-slate-800 px-4 py-2 text-white" onClick={() => window.location.reload()}>
                    Try again
                </button>
            </main>
        )
    }

    return (
        <main className="flex h-screen min-h-0 w-screen min-w-0 flex-col overflow-hidden md:flex-row">
            {error && <div className="pointer-events-none fixed top-2 left-1/2 z-50 -translate-x-1/2 rounded bg-red-100 px-4 py-2 text-red-700">{error}</div>}
            <section className="left relative flex h-[42vh] min-h-64 w-full shrink-0 flex-row bg-slate-300 md:h-screen md:w-96 md:min-w-96">
                <header className="flex justify-between items-center p-2 px-4 w-full bg-slate-100 absolute z-10 top-0">
                    {project.owner === user?._id || project.owner?._id === user?._id ? (
                        <button className="flex gap-2" onClick={() => setIsModalOpen(true)}>
                            <i className="ri-add-fill mr-1"></i><p>Add collaborator</p>
                        </button>
                    ) : <p className="font-semibold">{project.name}</p>}
                    <button
                        onClick={() => setIsSidePanelOpen(value => !value)}
                        className="p-2"
                        aria-label="Toggle collaborators"
                        aria-expanded={isSidePanelOpen}
                    >
                        <i className="ri-group-fill"></i>
                    </button>
                </header>
                <div className={`conversation-area relative flex h-full min-h-0 min-w-0 flex-col pt-14 pb-10 transition-[width] ${isSidePanelOpen ? 'w-1/2 shrink-0 md:w-2/3' : 'w-full flex-1'}`}>
                    <div ref={messageBox} className="message-box p-1 flex-grow flex flex-col gap-1 overflow-auto max-h-full scrollbar-hide">
                        {messages.length === 0 && !isGenerating && (
                            <p className="m-auto p-3 text-center text-sm text-slate-600">
                                No messages yet. Send a message to start chatting.
                            </p>
                        )}
                        {isGenerating && (
                            <p role="status" className="p-2 text-sm text-slate-600">
                                AI is generating files. Run is disabled until generation finishes.
                            </p>
                        )}
                        {messages.map((msg, index) => (
                            <div key={index} className={`${msg.sender?._id === user?._id ? 'ml-auto' : ''} message flex w-fit min-w-0 max-w-[90%] flex-col break-words rounded-md bg-slate-50 p-2`}>
                                <small className="break-all text-xs opacity-65">{msg.sender?.email}</small>
                                {msg.sender?._id === 'ai' ? (
                                    <Markdown className="text-sm">{msg.message}</Markdown>
                                ) : <p className="text-sm">{msg.message}</p>}
                            </div>
                        ))}
                    </div>
                    <div className="inputField w-full flex absolute bottom-0">
                        <input
                            value={message}
                            onChange={event => setMessage(event.target.value)}
                            onKeyDown={event => event.key === 'Enter' && send()}
                            className="min-w-0 flex-grow border-none p-2 px-4 outline-none"
                            placeholder="Enter message"
                        />
                        <button
                            onClick={send}
                            disabled={isGenerating && /@ai\b/i.test(message)}
                            className="shrink-0 bg-slate-950 px-5 text-white disabled:opacity-50"
                        >
                            <i className="ri-send-plane-fill"></i>
                        </button>
                    </div>
                </div>
                {isSidePanelOpen && (
                <aside className="sidePanel relative z-20 flex h-full min-h-0 w-1/2 min-w-0 shrink-0 flex-col gap-2 overflow-y-auto border-l border-slate-300 bg-slate-50 pt-14 md:w-1/3">
                    <header className="flex items-center justify-between bg-slate-200 p-2 px-3">
                        <h1 className="font-semibold text-lg">Collaborators</h1>
                        <button onClick={() => setIsSidePanelOpen(false)} className="shrink-0 p-2" aria-label="Close collaborators">
                            <i className="ri-close-fill"></i>
                        </button>
                    </header>
                    <div className="users flex min-h-0 flex-col gap-2 overflow-y-auto">
                        {project.users?.map(member => (
                            <div key={member._id} className="user p-2 flex gap-2 items-center">
                                <div className="aspect-square rounded-full w-fit h-fit flex items-center justify-center p-5 text-white bg-slate-600">
                                    <i className="ri-user-fill absolute"></i>
                                </div>
                                <h1 className="min-w-0 break-all font-semibold text-sm md:text-base">{member.email}</h1>
                            </div>
                        ))}
                    </div>
                </aside>
                )}
            </section>

            <section className="right flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-y-auto bg-red-50 md:h-full md:flex-row md:overflow-hidden">
                <div className="explorer max-h-24 w-full shrink-0 overflow-auto bg-slate-200 md:h-full md:max-h-none md:w-52 md:max-w-64">
                    <div className="file-tree w-full">
                        {Object.keys(fileTree).length === 0 && (
                            <p className="p-3 text-sm text-slate-600">No files yet. Ask @ai to generate files or create one.</p>
                        )}
                        {Object.keys(fileTree).map(file => (
                            <button
                                key={file}
                                onClick={() => {
                                    setCurrentFile(file)
                                    setOpenFiles(previous => [...new Set([...previous, file])])
                                }}
                                className="tree-element cursor-pointer p-2 px-4 flex items-center gap-2 bg-slate-300 w-full"
                            >
                                <p className="font-semibold text-sm truncate">{file}</p>
                            </button>
                        ))}
                    </div>
                </div>
                <div className="code-editor flex min-h-[18rem] min-w-0 flex-1 flex-col md:h-full">
                    <div className="top flex justify-between w-full">
                        <div className="files flex overflow-auto">
                            {openFiles.map(file => (
                                <button
                                    key={file}
                                    onClick={() => setCurrentFile(file)}
                                    className={`open-file cursor-pointer p-2 px-4 flex items-center w-fit gap-2 ${currentFile === file ? 'bg-slate-400' : 'bg-slate-300'}`}
                                >
                                    <p className="font-semibold text-sm">{file}</p>
                                </button>
                            ))}
                        </div>
                        <div className="actions flex items-center gap-2">
                            {status && <small className="max-w-48 truncate">{status}</small>}
                            {isWebContainerLoading && <small role="status">Initializing preview runtime...</small>}
                            {Object.keys(fileTree).length > 0 && !runnablePackage.valid && !isGenerating && (
                                <small role="status" className="max-w-48 truncate text-amber-800" title={runnablePackage.error}>
                                    {runnablePackage.error}
                                </small>
                            )}
                            <button
                                onClick={runProject}
                                disabled={isWebContainerLoading || !webContainer || isGenerating || !runnablePackage.valid}
                                className="p-2 px-4 bg-slate-700 text-white disabled:opacity-50"
                            >
                                Run
                            </button>
                            <button onClick={() => { setNewFileError(''); setIsNewFileModalOpen(true) }} className="p-2 px-3 bg-slate-300 text-slate-900">New file</button>
                        </div>
                    </div>
                    <div className="bottom flex min-h-0 min-w-0 flex-1 overflow-auto">
                        {isFileEntry(fileTree[currentFile]) && (
                            <textarea
                                value={fileTree[currentFile].file.contents}
                                onChange={event => updateFile(currentFile, event.target.value)}
                                className="min-h-0 min-w-0 w-full flex-1 resize-none outline-none p-4 font-mono text-sm"
                                spellCheck="false"
                            />
                        )}
                        {!isFileEntry(fileTree[currentFile]) && (
                            <div className="flex flex-1 items-center justify-center p-6 text-center text-slate-600">
                                {Object.keys(fileTree).length === 0
                                    ? 'The project has no files yet.'
                                    : 'Select a file from the explorer to start editing.'}
                            </div>
                        )}
                    </div>
                </div>
                {iframeUrl && (
                    <div className="flex h-64 min-h-64 w-full shrink-0 flex-col md:h-full md:min-h-0 md:w-96 md:min-w-96">
                        <div className="address-bar"><input value={iframeUrl} readOnly className="w-full p-2 px-4 bg-slate-200" /></div>
                        <iframe title="Project preview" src={iframeUrl} className="w-full h-full"></iframe>
                    </div>
                )}
            </section>

            {isNewFileModalOpen && (
                <div className="fixed inset-0 z-40 flex items-center justify-center bg-black bg-opacity-50">
                    <form onSubmit={createFile} className="relative w-96 max-w-full rounded-md bg-white p-4">
                        <header className="mb-4 flex items-center justify-between">
                            <h2 className="text-xl font-semibold">Create file</h2>
                            <button type="button" onClick={() => setIsNewFileModalOpen(false)} className="p-2" aria-label="Close">
                                <i className="ri-close-fill"></i>
                            </button>
                        </header>
                        <label htmlFor="new-file-name" className="mb-2 block text-sm font-medium">File path</label>
                        <input
                            id="new-file-name"
                            value={newFileName}
                            onChange={event => setNewFileName(event.target.value)}
                            className="mb-3 w-full rounded border border-slate-300 p-2"
                            placeholder="src/App.jsx"
                            autoFocus
                        />
                        {newFileError && <p className="mb-3 text-sm text-red-600" role="alert">{newFileError}</p>}
                        <button type="submit" className="w-full rounded bg-blue-600 px-4 py-2 text-white">Create file</button>
                    </form>
                </div>
            )}

            {isModalOpen && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-40">
                    <div className="bg-white p-4 rounded-md w-96 max-w-full relative">
                        <header className="flex justify-between items-center mb-4">
                            <h2 className="text-xl font-semibold">Select User</h2>
                            <button onClick={() => setIsModalOpen(false)} className="p-2"><i className="ri-close-fill"></i></button>
                        </header>
                        <div className="users-list flex flex-col gap-2 mb-16 max-h-96 overflow-auto">
                            {collaboratorError && <p className="text-sm text-red-600" role="alert">{collaboratorError}</p>}
                            {users.map(member => (
                                <div
                                    key={member._id}
                                    className={`user cursor-pointer hover:bg-slate-200 ${selectedUsers.has(member._id) ? 'bg-slate-200' : ''} p-2 flex gap-2 items-center`}
                                    onClick={() => toggleUser(member._id)}
                                >
                                    <h1 className="font-semibold">{member.email}</h1>
                                </div>
                            ))}
                        </div>
                        <button onClick={addCollaborators} className="absolute bottom-4 left-1/2 transform -translate-x-1/2 px-4 py-2 bg-blue-600 text-white rounded-md">
                            Add Collaborators
                        </button>
                    </div>
                </div>
            )}
            {(webContainerError || socketError) && (
                <div className="pointer-events-none fixed bottom-2 right-2 z-30 max-w-sm space-y-1">
                    {webContainerError && <p className="rounded bg-amber-100 px-3 py-2 text-sm text-amber-900" role="status">Preview unavailable: {webContainerError}</p>}
                    {socketError && <p className="rounded bg-amber-100 px-3 py-2 text-sm text-amber-900" role="status">Live collaboration unavailable: {socketError}</p>}
                </div>
            )}
        </main>
    )
}

export default Project
