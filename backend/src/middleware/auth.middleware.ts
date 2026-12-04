import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

export interface AuthenticatedRequest extends Request {
    userId?: string;
}

export function getJwtSecret(): string {
    const secret = process.env.JWT_SECRET;
    if (secret) return secret;
    if (process.env.NODE_ENV === 'production') {
        throw new Error('JWT_SECRET environment variable is required in production');
    }
    return 'dev-only-insecure-secret';
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
            success: false,
            error: 'Authentication required. Please log in to continue.'
        });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
        return res.status(401).json({
            success: false,
            error: 'Authentication required. Please log in to continue.'
        });
    }

    try {
        const decoded = jwt.verify(token, getJwtSecret()) as { userId?: string };
        if (!decoded?.userId) {
            return res.status(401).json({
                success: false,
                error: 'Invalid authentication token. Please log in again.'
            });
        }
        req.userId = decoded.userId;
        next();
    } catch {
        return res.status(401).json({
            success: false,
            error: 'Session expired or invalid. Please log in again.'
        });
    }
}
