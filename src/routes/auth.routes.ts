import { Router } from "express";
import { login, refresh, logout } from "../controllers/auth.controller.js";

const router = Router();

router.post("/login", login);
router.post("/refresh", refresh);
router.post("/logout", logout);

// /register intentionally removed — users are provisioned by admin only.

export default router;
