"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.authController = exports.AuthController = void 0;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const crypto_1 = __importDefault(require("crypto"));
const axios_1 = __importDefault(require("axios"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const zod_1 = require("zod");
const prisma_service_1 = __importDefault(require("../services/prisma.service"));
const auth_middleware_1 = require("../middleware/auth.middleware");
const signupSchema = zod_1.z.object({
    email: zod_1.z.string().trim().email('Invalid email address'),
    password: zod_1.z.string().min(6, 'Password must be at least 6 characters'),
    name: zod_1.z.string().trim().min(1).max(100).optional(),
});
const loginSchema = zod_1.z.object({
    email: zod_1.z.string().trim().email('Invalid email address'),
    password: zod_1.z.string().min(1, 'Password is required'),
});
const googleLoginSchema = zod_1.z.object({
    idToken: zod_1.z.string().min(1, 'Google ID token is required'),
});
const FIREBASE_CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let cachedCerts = {};
let certsExpiresAt = 0;
async function getFirebaseCerts() {
    if (Date.now() < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
        return cachedCerts;
    }
    const response = await axios_1.default.get(FIREBASE_CERTS_URL, {
        timeout: 10000,
    });
    const cacheControl = String(response.headers['cache-control'] || '');
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
    cachedCerts = response.data || {};
    certsExpiresAt = Date.now() + maxAgeMs;
    return cachedCerts;
}
class AuthController {
    async signup(req, res) {
        const parsed = signupSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                error: parsed.error.issues[0]?.message || 'Invalid signup payload'
            });
        }
        const { email, password, name } = parsed.data;
        try {
            const existingUser = await prisma_service_1.default.user.findUnique({ where: { email } });
            if (existingUser) {
                return res.status(400).json({ success: false, error: 'User already exists' });
            }
            const hashedPassword = await bcryptjs_1.default.hash(password, 12);
            const user = await prisma_service_1.default.user.create({
                data: {
                    email,
                    password: hashedPassword,
                    name: name || email.split('@')[0],
                }
            });
            const token = jsonwebtoken_1.default.sign({ userId: user.id }, (0, auth_middleware_1.getJwtSecret)(), { expiresIn: '7d' });
            res.json({ success: true, token, user: { id: user.id, email: user.email, name: user.name } });
        }
        catch (error) {
            console.error('Signup error:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    }
    async login(req, res) {
        const parsed = loginSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                error: parsed.error.issues[0]?.message || 'Invalid login payload'
            });
        }
        const { email, password } = parsed.data;
        try {
            const user = await prisma_service_1.default.user.findUnique({ where: { email } });
            if (!user) {
                return res.status(400).json({ success: false, error: 'Invalid credentials' });
            }
            const isPasswordCorrect = await bcryptjs_1.default.compare(password, user.password);
            if (!isPasswordCorrect) {
                return res.status(400).json({ success: false, error: 'Invalid credentials' });
            }
            const token = jsonwebtoken_1.default.sign({ userId: user.id }, (0, auth_middleware_1.getJwtSecret)(), { expiresIn: '7d' });
            res.json({ success: true, token, user: { id: user.id, email: user.email, name: user.name } });
        }
        catch (error) {
            console.error('Login error:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    }
    async googleLogin(req, res) {
        const parsed = googleLoginSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                error: parsed.error.issues[0]?.message || 'Google ID token is required'
            });
        }
        try {
            const decodedHeader = jsonwebtoken_1.default.decode(parsed.data.idToken, { complete: true });
            const kid = decodedHeader?.header?.kid;
            if (!kid) {
                return res.status(401).json({ success: false, error: 'Invalid Google token header' });
            }
            const certs = await getFirebaseCerts();
            const certPem = certs[kid];
            if (!certPem) {
                return res.status(401).json({ success: false, error: 'Unrecognized Google signing key' });
            }
            const verified = jsonwebtoken_1.default.verify(parsed.data.idToken, certPem, {
                algorithms: ['RS256'],
            });
            const expectedProjectId = process.env.FIREBASE_PROJECT_ID;
            if (expectedProjectId && verified.aud !== expectedProjectId) {
                return res.status(401).json({ success: false, error: 'Google token audience mismatch' });
            }
            if (!verified.sub || !verified.aud || verified.iss !== `https://securetoken.google.com/${verified.aud}`) {
                return res.status(401).json({ success: false, error: 'Invalid Google token issuer' });
            }
            if (!verified.email) {
                return res.status(400).json({ success: false, error: 'Google account has no verified email' });
            }
            let user = await prisma_service_1.default.user.findUnique({ where: { email: verified.email } });
            if (!user) {
                const unusablePassword = await bcryptjs_1.default.hash(crypto_1.default.randomBytes(32).toString('hex'), 10);
                user = await prisma_service_1.default.user.create({
                    data: {
                        email: verified.email,
                        password: unusablePassword,
                        name: verified.name || verified.email.split('@')[0],
                    }
                });
            }
            const token = jsonwebtoken_1.default.sign({ userId: user.id }, (0, auth_middleware_1.getJwtSecret)(), { expiresIn: '7d' });
            res.json({ success: true, token, user: { id: user.id, email: user.email, name: user.name } });
        }
        catch (error) {
            console.error('Google login error:', error);
            res.status(401).json({ success: false, error: 'Google authentication failed' });
        }
    }
}
exports.AuthController = AuthController;
exports.authController = new AuthController();
//# sourceMappingURL=auth.controller.js.map