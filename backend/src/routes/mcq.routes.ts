import { Router } from 'express';
import { mcqController } from '../controllers/mcq.controller';
import { requireAuth } from '../middleware/auth.middleware';
import multer from 'multer';

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
});
const router = Router();

router.post('/generate-topic', requireAuth, (req, res) => mcqController.generateFromTopic(req, res));
router.post('/generate-url', requireAuth, (req, res) => mcqController.generateFromURL(req, res));
router.post('/generate-file', requireAuth, upload.single('file'), (req, res) => mcqController.generateFromFile(req, res));

export default router;
