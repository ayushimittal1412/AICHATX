import { useState, useEffect, useContext } from 'react'
import axios from '../config/axios'
import { useNavigate } from 'react-router-dom'
import { UserContext } from '../context/user.context'

const Home = () => {
    const [isModalOpen, setIsModalOpen] = useState(false)
    const [projectName, setProjectName] = useState('')
    const [projects, setProjects] = useState([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const navigate = useNavigate()
    const { setUser } = useContext(UserContext)

    const logout = async () => {
        try {
            await axios.get('/users/logout')
        } catch {
            // Local logout should still succeed if the server is unavailable.
        }
        localStorage.removeItem('token')
        setUser(null)
        navigate('/login', { replace: true })
    }

    const loadProjects = async () => {
        setLoading(true)
        setError('')
        try {
            const response = await axios.get('/projects/all')
            setProjects(response.data.projects || [])
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to load projects')
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        loadProjects()
    }, [])

    async function createProject(event) {
        event.preventDefault()
        const name = projectName.trim()
        if (!name) {
            setError('Project name is required')
            return
        }
        try {
            const response = await axios.post('/projects/create', { name })
            const created = response.data.project
            setProjects(previous => [created, ...previous])
            setProjectName('')
            setIsModalOpen(false)
            setError('')
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to create project')
        }
    }

    return (
        <main className="p-4">
            <div className="mb-4 flex justify-end">
                <button onClick={logout} className="rounded border border-slate-300 px-3 py-2">Logout</button>
            </div>
            {error && <p className="mb-4 rounded bg-red-100 p-3 text-red-700" role="alert">{error}</p>}
            <div className="projects flex flex-wrap gap-3">
                <button
                    onClick={() => setIsModalOpen(true)}
                    className="project p-4 border border-slate-300 rounded-md"
                >
                    New Project
                    <i className="ri-link ml-2"></i>
                </button>
                {loading && <p className="p-4">Loading projects...</p>}
                {!loading && projects.length === 0 && (
                    <p className="p-4 text-slate-500">No projects yet. Create one to get started.</p>
                )}
                {projects.map(project => (
                    <div
                        key={project._id}
                        onClick={() => navigate(`/project/${project._id}`)}
                        className="project flex flex-col gap-2 cursor-pointer p-4 border border-slate-300 rounded-md min-w-52 hover:bg-slate-200"
                    >
                        <h2 className="font-semibold">{project.name}</h2>
                        <div className="flex gap-2">
                            <p><small><i className="ri-user-line"></i> Collaborators</small>:</p>
                            {project.users?.length || 0}
                        </div>
                    </div>
                ))}
            </div>

            {isModalOpen && (
                <div className="fixed inset-0 flex items-center justify-center bg-black bg-opacity-50">
                    <div className="bg-white p-6 rounded-md shadow-md w-1/3">
                        <h2 className="text-xl mb-4">Create New Project</h2>
                        <form onSubmit={createProject}>
                            <div className="mb-4">
                                <label className="block text-sm font-medium text-gray-700" htmlFor="project-name">Project Name</label>
                                <input
                                    id="project-name"
                                    onChange={event => setProjectName(event.target.value)}
                                    value={projectName}
                                    type="text"
                                    maxLength={80}
                                    className="mt-1 block w-full p-2 border border-gray-300 rounded-md"
                                    required
                                />
                            </div>
                            <div className="flex justify-end">
                                <button type="button" className="mr-2 px-4 py-2 bg-gray-300 rounded-md" onClick={() => setIsModalOpen(false)}>Cancel</button>
                                <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded-md">Create</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </main>
    )
}

export default Home
