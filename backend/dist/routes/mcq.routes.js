"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const mcq_controller_1 = require("../controllers/mcq.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const multer_1 = __importDefault(require("multer"));
const upload = (0, multer_1.default)({
    storage: multer_1.default.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
});
const router = (0, express_1.Router)();
router.post('/generate-topic', auth_middleware_1.requireAuth, (req, res) => mcq_controller_1.mcqController.generateFromTopic(req, res));
router.post('/generate-url', auth_middleware_1.requireAuth, (req, res) => mcq_controller_1.mcqController.generateFromURL(req, res));
router.post('/generate-file', auth_middleware_1.requireAuth, upload.single('file'), (req, res) => mcq_controller_1.mcqController.generateFromFile(req, res));
exports.default = router;
//# sourceMappingURL=mcq.routes.js.map