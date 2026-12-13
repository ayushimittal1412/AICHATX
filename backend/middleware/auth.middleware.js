import jwt from "jsonwebtoken";
import {
    isTokenBlacklisted,
    REDIS_UNAVAILABLE_MESSAGE
} from "../services/redis.service.js";


export const authUser = async (req, res, next) => {
    try {
        const authorization = req.headers.authorization;
        const bearerToken = authorization?.startsWith('Bearer ')
            ? authorization.slice(7).trim()
            : null;
        const token = req.cookies?.token || bearerToken;

        if (!token) {
            return res.status(401).json({ error: 'Unauthorized' });
        }

        if (!process.env.JWT_SECRET) {
            return res.status(500).json({ error: 'Server authentication is not configured' });
        }

        try {
            if (await isTokenBlacklisted(token)) {
                res.clearCookie('token');
                return res.status(401).json({ error: 'Unauthorized' });
            }
        } catch {
            return res.status(503).json({ error: REDIS_UNAVAILABLE_MESSAGE });
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (!decoded?.userId) {
            return res.status(401).json({ error: 'Unauthorized' });
        }
        req.user = decoded;
        req.token = token;
        next();
    } catch {
        res.clearCookie('token');
        return res.status(401).json({ error: 'Unauthorized or invalid token' });
    }
}