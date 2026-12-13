import './env.js';
import http from 'http';
import app from './app.js';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import projectModel from './models/project.model.js';
import userModel from './models/user.model.js';
import { generateResult } from './services/ai.service.js';
import {
    ensureRedisConnected,
    isTokenBlacklisted,
    REDIS_UNAVAILABLE_MESSAGE,
    RedisUnavailableError
} from './services/redis.service.js';
import * as projectService from './services/project.service.js';

const port = process.env.PORT || 3000;



const server = http.createServer(app);
const aiGenerationsInFlight = new Set();
const io = new Server(server, {
    cors: {
        origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',').map(value => value.trim()) : [ 'http://localhost:5173' ],
        credentials: true
    }
});


io.use(async (socket, next) => {

    try {

        const token = socket.handshake.auth?.token;
        const projectId = socket.handshake.query.projectId;
        if (!token) return next(new Error('Authentication error'));
        if (!process.env.JWT_SECRET) return next(new Error('Server authentication is not configured'));
        if (!mongoose.Types.ObjectId.isValid(projectId)) {
            return next(new Error('Invalid projectId'));
        }
        try {
            if (await isTokenBlacklisted(token)) {
                return next(new Error('Authentication error'));
            }
        } catch (error) {
            if (error instanceof RedisUnavailableError) {
                return next(new Error(REDIS_UNAVAILABLE_MESSAGE));
            }
            return next(error);
        }
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (!decoded?.userId) return next(new Error('Authentication error'));
        const user = await userModel.findById(decoded.userId).select('_id email');
        if (!user) return next(new Error('Authentication error'));
        const project = await projectModel.findOne({ _id: projectId, users: user._id });
        if (!project) return next(new Error('Project access denied'));
        socket.user = decoded;
        socket.project = project;
        socket.userProfile = user;
        next();
    } catch (error) {
        next(error);
    }

})


io.on('connection', socket => {
    socket.roomId = socket.project._id.toString()
    socket.join(socket.roomId);

    socket.on('project-message', async data => {
        if (!data || typeof data.message !== 'string' || !data.message.trim()) return;
        const message = data.message.trim().slice(0, 10000);
        const outgoing = {
            message,
            sender: {
                _id: socket.userProfile._id,
                email: socket.userProfile.email
            }
        };
        socket.broadcast.to(socket.roomId).emit('project-message', outgoing);
        const aiIsPresentInMessage = message.toLowerCase().includes('@ai');
        if (aiIsPresentInMessage) {
            const prompt = message.replace(/@ai/i, '').trim();
            if (!prompt) return;

            if (aiGenerationsInFlight.has(socket.roomId)) {
                const text = 'An AI request is already running for this project. Wait for it to finish before sending another.';
                io.to(socket.roomId).emit('project-message', {
                    message: JSON.stringify({
                        success: false,
                        text,
                        error: { code: 'AI_REQUEST_IN_PROGRESS', message: text }
                    }),
                    sender: { _id: 'ai', email: 'AI' }
                });
                return;
            }

            aiGenerationsInFlight.add(socket.roomId);
            io.to(socket.roomId).emit('ai-generation-status', { generating: true });
            try {
                const result = await generateResult(prompt);
                const generated = JSON.parse(result);
                if (generated.fileTree) {
                    let savedProject;
                    try {
                        savedProject = await projectService.updateFileTree({
                            projectId: socket.project._id.toString(),
                            fileTree: generated.fileTree,
                            userId: socket.userProfile._id
                        });
                    } catch (error) {
                        const code = /^[A-Z0-9_]+$/.test(String(error?.code || '')) ? error.code : 'PROJECT_FILE_SAVE_FAILED';
                        console.error(`Generated file persistence failed (${error?.name || 'Error'}, ${code}).`);
                        throw Object.assign(new Error('Generated files could not be saved to MongoDB. Check project access and database availability.'), {
                            code: 'PROJECT_FILE_SAVE_FAILED',
                            status: 503
                        });
                    }
                    if (!savedProject) {
                        throw Object.assign(new Error('Generated files could not be saved because the project was not found or access was denied.'), {
                            code: 'PROJECT_FILE_SAVE_FAILED',
                            status: 403
                        });
                    }
                    generated.fileTree = savedProject.fileTree;
                }

                io.to(socket.roomId).emit('project-message', {
                    message: JSON.stringify({
                        success: true,
                        text: generated.text,
                        ...(generated.fileTree ? { fileTree: generated.fileTree } : {})
                    }),
                    sender: { _id: 'ai', email: 'AI' }
                });
            } catch (error) {
                const code = /^[A-Z0-9_]+$/.test(String(error?.code || '')) ? error.code : 'AI_GENERATION_FAILED';
                const text = error?.message || 'Gemini generation failed.';
                io.to(socket.roomId).emit('project-message', {
                    message: JSON.stringify({
                        success: false,
                        text,
                        error: { code, status: error?.status || 502, message: text }
                    }),
                    sender: { _id: 'ai', email: 'AI' }
                });
            } finally {
                aiGenerationsInFlight.delete(socket.roomId);
                io.to(socket.roomId).emit('ai-generation-status', { generating: false });
            }
        }
    })

    socket.on('disconnect', () => {
        console.log('user disconnected');
        socket.leave(socket.roomId)
    });
});




server.listen(port, () => {
    console.log(`Server is running on port ${port}`);
    ensureRedisConnected().catch(() => {
        console.error(`${REDIS_UNAVAILABLE_MESSAGE} Reconnection will continue in the background.`);
    });
})