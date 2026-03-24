import { Request, Response } from "express";
import { importBiometricFileService } from "../services/import.service.js";

// POST /api/admin/import
// Accepts: multipart/form-data with field name "file"
// Accepts .xlsx, .xls, .csv files
export const importBiometricFile = async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message:
          "No file uploaded. Please upload an Excel (.xlsx, .xls) or CSV file.",
      });
    }

    const allowedMimetypes = [
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", // .xlsx
      "application/vnd.ms-excel", // .xls
      "text/csv",
      "application/csv",
      "text/plain",
    ];

    if (!allowedMimetypes.includes(req.file.mimetype)) {
      return res.status(400).json({
        success: false,
        message:
          "Invalid file type. Only Excel (.xlsx, .xls) and CSV files are accepted.",
      });
    }

    const result = await importBiometricFileService(
      req.file.buffer,
      req.file.mimetype,
    );

    return res.status(200).json({
      success: true,
      message: `Import complete. ${result.imported} record(s) imported successfully.`,
      data: {
        totalRows: result.totalRows,
        imported: result.imported,
        skippedNotFound: result.skippedNotFound,
        skippedInvalidDate: result.skippedInvalidDate,
        errors: result.errors,
      },
    });
  } catch (error: any) {
    console.error("Import Error:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to import file",
    });
  }
};
