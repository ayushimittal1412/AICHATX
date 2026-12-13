import projectModel from '../models/project.model.js';
import mongoose from 'mongoose';

export const createProject = async ({
    name, userId
}) => {
    if (!name) {
        throw new Error('Name is required')
    }
    if (!userId) {
        throw new Error('UserId is required')
    }

    let project;
    try {
        project = await projectModel.create({
            name,
            owner: userId,
            users: [ userId ]
        });
    } catch (error) {
        if (error.code === 11000) {
            throw new Error('Project name already exists');
        }
        throw error;
    }

    return project;

}


export const getAllProjectByUserId = async ({ userId }) => {
    if (!userId) {
        throw new Error('UserId is required')
    }

    const allUserProjects = await projectModel.find({
        users: userId
    })

    return allUserProjects
}

export const addUsersToProject = async ({ projectId, users, userId }) => {

    if (!projectId) {
        throw new Error("projectId is required")
    }

    if (!mongoose.Types.ObjectId.isValid(projectId)) {
        throw new Error("Invalid projectId")
    }

    if (!users) {
        throw new Error("users are required")
    }

    if (!Array.isArray(users) || users.some(userId => !mongoose.Types.ObjectId.isValid(userId))) {
        throw new Error("Invalid userId(s) in users array")
    }

    if (!userId) {
        throw new Error("userId is required")
    }

    if (!mongoose.Types.ObjectId.isValid(userId)) {
        throw new Error("Invalid userId")
    }


    const project = await projectModel.findOne({
        _id: projectId,
        owner: userId
    })

    if (!project) {
        const error = new Error("Only the project owner can add collaborators");
        error.status = 403;
        throw error;
    }

    const updatedProject = await projectModel.findOneAndUpdate({
        _id: projectId
    }, {
        $addToSet: {
            users: {
                $each: users
            }
        }
    }, {
        new: true
    })

    return updatedProject



}

export const getProjectByIdForUser = async ({ projectId, userId }) => {
    if (!mongoose.Types.ObjectId.isValid(projectId)) {
        const error = new Error("Invalid projectId");
        error.status = 400;
        throw error;
    }
    const project = await projectModel.findOne({
        _id: projectId,
        users: userId
    }).populate('users', '_id email');

    return project;
}

export const updateFileTree = async ({ projectId, fileTree, userId }) => {
    if (!projectId) {
        throw new Error("projectId is required")
    }

    if (!mongoose.Types.ObjectId.isValid(projectId)) {
        throw new Error("Invalid projectId")
    }

    if (!fileTree) {
        throw new Error("fileTree is required")
    }
    if (typeof fileTree !== 'object' || Array.isArray(fileTree)) {
        const error = new Error("fileTree must be an object");
        error.status = 400;
        throw error;
    }
    for (const [path, entry] of Object.entries(fileTree)) {
        if (path.includes('..') || path.startsWith('/') || !entry?.file || typeof entry.file.contents !== 'string') {
            const error = new Error("Invalid file tree");
            error.status = 400;
            throw error;
        }
    }

    const project = await projectModel.findOneAndUpdate({
        _id: projectId,
        users: userId
    }, {
        fileTree
    }, {
        new: true
    })

    return project;
}