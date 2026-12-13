import userModel from '../models/user.model.js';
import * as userService from '../services/user.service.js';
import { validationResult } from 'express-validator';
import {
    blacklistToken,
    REDIS_UNAVAILABLE_MESSAGE
} from '../services/redis.service.js';


export const createUserController = async (req, res) => {

    const errors = validationResult(req);

    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }
    try {
        const user = await userService.createUser(req.body);

        const token = await user.generateJWT();
        const safeUser = { _id: user._id, email: user.email };
        res.status(201).json({ user: safeUser, token });
    } catch (error) {
        res.status(error.status || 400).json({ error: error.message });
    }
}

export const loginController = async (req, res) => {
    const errors = validationResult(req);

    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }

    try {

        const { email, password } = req.body;

        const user = await userModel.findOne({ email }).select('+password');

        if (!user) {
            return res.status(401).json({
                errors: 'Invalid credentials'
            })
        }

        const isMatch = await user.isValidPassword(password);

        if (!isMatch) {
            return res.status(401).json({
                errors: 'Invalid credentials'
            })
        }

        const token = await user.generateJWT();

        res.status(200).json({ user: { _id: user._id, email: user.email }, token });


    } catch (err) {

        console.log(err);

        res.status(500).json({ error: 'Unable to log in' });
    }
}

export const profileController = async (req, res) => {
    const user = await userModel.findById(req.user.userId).select('_id email');
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.status(200).json({ user });

}

export const logoutController = async (req, res) => {
    try {

        const token = req.token;
        await blacklistToken(token, 60 * 60 * 24);
        res.clearCookie('token');

        res.status(200).json({
            message: 'Logged out successfully'
        });


    } catch (err) {
        if (err?.code === 'REDIS_UNAVAILABLE') {
            return res.status(503).json({ error: REDIS_UNAVAILABLE_MESSAGE });
        }
        console.error('Unable to log out:', err.message);
        res.status(500).json({ error: 'Unable to log out' });
    }
}

export const getAllUsersController = async (req, res) => {
    try {

        const loggedInUser = await userModel.findOne({
            email: req.user.email
        })

        const allUsers = await userService.getAllUsers({ userId: loggedInUser._id });

        return res.status(200).json({
            users: allUsers
        })

    } catch (err) {

        console.log(err)

        res.status(400).json({ error: err.message })

    }
}
