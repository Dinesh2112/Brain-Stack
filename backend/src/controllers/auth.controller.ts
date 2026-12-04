import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import axios from 'axios';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import prisma from '../services/prisma.service';
import { getJwtSecret } from '../middleware/auth.middleware';

const signupSchema = z.object({
    email: z.string().trim().email('Invalid email address'),
    password: z.string().min(6, 'Password must be at least 6 characters'),
    name: z.string().trim().min(1).max(100).optional(),
});

const loginSchema = z.object({
    email: z.string().trim().email('Invalid email address'),
    password: z.string().min(1, 'Password is required'),
});

const googleLoginSchema = z.object({
    idToken: z.string().min(1, 'Google ID token is required'),
});

const FIREBASE_CERTS_URL =
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getFirebaseCerts(): Promise<Record<string, string>> {
    if (Date.now() < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
        return cachedCerts;
    }

    const response = await axios.get<Record<string, string>>(FIREBASE_CERTS_URL, {
        timeout: 10000,
    });
    const cacheControl = String(response.headers['cache-control'] || '');
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;

    cachedCerts = response.data || {};
    certsExpiresAt = Date.now() + maxAgeMs;
    return cachedCerts;
}

export class AuthController {
    async signup(req: Request, res: Response) {
        const parsed = signupSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                error: parsed.error.issues[0]?.message || 'Invalid signup payload'
            });
        }
        const { email, password, name } = parsed.data;

        try {
            const existingUser = await prisma.user.findUnique({ where: { email } });
            if (existingUser) {
                return res.status(400).json({ success: false, error: 'User already exists' });
            }

            const hashedPassword = await bcrypt.hash(password, 12);
            const user = await prisma.user.create({
                data: {
                    email,
                    password: hashedPassword,
                    name: name || email.split('@')[0],
                }
            });

            const token = jwt.sign(
                { userId: user.id },
                getJwtSecret(),
                { expiresIn: '7d' }
            );

            res.json({ success: true, token, user: { id: user.id, email: user.email, name: user.name } });
        } catch (error: any) {
            console.error('Signup error:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    }

    async login(req: Request, res: Response) {
        const parsed = loginSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                error: parsed.error.issues[0]?.message || 'Invalid login payload'
            });
        }
        const { email, password } = parsed.data;

        try {
            const user = await prisma.user.findUnique({ where: { email } });
            if (!user) {
                return res.status(400).json({ success: false, error: 'Invalid credentials' });
            }

            const isPasswordCorrect = await bcrypt.compare(password, user.password);
            if (!isPasswordCorrect) {
                return res.status(400).json({ success: false, error: 'Invalid credentials' });
            }

            const token = jwt.sign(
                { userId: user.id },
                getJwtSecret(),
                { expiresIn: '7d' }
            );

            res.json({ success: true, token, user: { id: user.id, email: user.email, name: user.name } });
        } catch (error: any) {
            console.error('Login error:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    }

    async googleLogin(req: Request, res: Response) {
        const parsed = googleLoginSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                error: parsed.error.issues[0]?.message || 'Google ID token is required'
            });
        }

        try {
            const decodedHeader = jwt.decode(parsed.data.idToken, { complete: true });
            const kid = decodedHeader?.header?.kid;
            if (!kid) {
                return res.status(401).json({ success: false, error: 'Invalid Google token header' });
            }

            const certs = await getFirebaseCerts();
            const certPem = certs[kid];
            if (!certPem) {
                return res.status(401).json({ success: false, error: 'Unrecognized Google signing key' });
            }

            const verified = jwt.verify(parsed.data.idToken, certPem, {
                algorithms: ['RS256'],
            }) as {
                aud?: string;
                iss?: string;
                sub?: string;
                email?: string;
                name?: string;
            };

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

            let user = await prisma.user.findUnique({ where: { email: verified.email } });
            if (!user) {
                const unusablePassword = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
                user = await prisma.user.create({
                    data: {
                        email: verified.email,
                        password: unusablePassword,
                        name: verified.name || verified.email.split('@')[0],
                    }
                });
            }

            const token = jwt.sign(
                { userId: user.id },
                getJwtSecret(),
                { expiresIn: '7d' }
            );

            res.json({ success: true, token, user: { id: user.id, email: user.email, name: user.name } });
        } catch (error: any) {
            console.error('Google login error:', error);
            res.status(401).json({ success: false, error: 'Google authentication failed' });
        }
    }
}

export const authController = new AuthController();
