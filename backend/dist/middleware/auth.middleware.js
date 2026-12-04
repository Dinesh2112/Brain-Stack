"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getJwtSecret = getJwtSecret;
exports.requireAuth = requireAuth;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
function getJwtSecret() {
    const secret = process.env.JWT_SECRET;
    if (secret)
        return secret;
    if (process.env.NODE_ENV === 'production') {
        throw new Error('JWT_SECRET environment variable is required in production');
    }
    return 'dev-only-insecure-secret';
}
function requireAuth(req, res, next) {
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
        const decoded = jsonwebtoken_1.default.verify(token, getJwtSecret());
        if (!decoded?.userId) {
            return res.status(401).json({
                success: false,
                error: 'Invalid authentication token. Please log in again.'
            });
        }
        req.userId = decoded.userId;
        next();
    }
    catch {
        return res.status(401).json({
            success: false,
            error: 'Session expired or invalid. Please log in again.'
        });
    }
}
//# sourceMappingURL=auth.middleware.js.map