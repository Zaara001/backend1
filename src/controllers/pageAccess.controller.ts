import { Request, Response } from "express";
import { BlockablePage, AccessScope } from "@prisma/client";
import {
  getPageAccessService,
  upsertPageAccessService,
  deletePageAccessService,
  getBlockedPagesForUser,
} from "../services/pageAccess.service.js";

// ── ADMIN: GET /api/admin/settings/page-access ──
export const getPageAccess = async (req: Request, res: Response) => {
  try {
    const rules = await getPageAccessService();
    return res.status(200).json({ success: true, data: rules });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to fetch page access rules";
    return res.status(500).json({ success: false, message });
  }
};

// ── ADMIN: POST /api/admin/settings/page-access ──
export const upsertPageAccess = async (req: Request, res: Response) => {
  try {
    const { page, scope, scopeId, isBlocked } = req.body as {
      page: BlockablePage;
      scope: AccessScope;
      scopeId?: string;
      isBlocked: boolean;
    };

    const validPages: BlockablePage[] = [
      "DAILY_ATTENDANCE",
      "MONTHLY_REPORT",
      "ANALYTICS",
      "PROFILE",
    ];
    const validScopes: AccessScope[] = ["GLOBAL", "DEPARTMENT", "EMPLOYEE"];

    if (!validPages.includes(page)) {
      return res.status(400).json({ success: false, message: "Invalid page" });
    }
    if (!validScopes.includes(scope)) {
      return res.status(400).json({ success: false, message: "Invalid scope" });
    }
    if ((scope === "DEPARTMENT" || scope === "EMPLOYEE") && !scopeId) {
      return res
        .status(400)
        .json({
          success: false,
          message: "scopeId required for DEPARTMENT or EMPLOYEE scope",
        });
    }

    const rule = await upsertPageAccessService(
      page,
      scope,
      scopeId ?? null,
      isBlocked,
    );
    return res.status(200).json({ success: true, data: rule });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to update page access";
    return res.status(500).json({ success: false, message });
  }
};

// ── ADMIN: DELETE /api/admin/settings/page-access/:id ──
export const deletePageAccess = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    await deletePageAccessService(id);
    return res.status(200).json({ success: true });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to delete rule";
    return res.status(500).json({ success: false, message });
  }
};

// ── USER: GET /api/user/page-access ──
export const getUserPageAccess = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const blockedPages = await getBlockedPagesForUser(userId);
    return res.status(200).json({ success: true, data: blockedPages });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch access";
    return res.status(500).json({ success: false, message });
  }
};
