import { Request, Response } from "express";
import { exportReportService } from "../services/export.service.js";

export const exportReportController = async (req: Request, res: Response) => {
  try {
    const result = await exportReportService(req.body);

    res.setHeader("Content-Type", result.contentType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=${result.fileName}`,
    );

    return res.send(result.buffer);
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};
