import { Parser } from "json2csv";
import { FileResponse } from "../../types/file.types.js";

export const generateCSV = async (rows: any[]): Promise<FileResponse> => {
  if (!rows || rows.length === 0) {
    return {
      buffer: Buffer.from("No data available"),
      fileName: "attendance-report.csv",
      contentType: "text/csv",
    };
  }

  // Separate department header rows from data rows
  const dataRows = rows.filter((r) => !r.departmentHeader);
  const hasDeptHeaders = rows.some((r) => r.departmentHeader);

  if (hasDeptHeaders) {
    // Build CSV manually so department header rows are included as plain text lines
    const fields = Object.keys(dataRows[0] || {});
    const headerLine = fields.join(",");

    const lines: string[] = [headerLine];

    rows.forEach((row) => {
      if (row.departmentHeader) {
        // Plain text row: "Department: Engineering" in first column, rest empty
        const emptyCols = fields
          .slice(1)
          .map(() => "")
          .join(",");
        lines.push(
          `"${row.departmentHeader}"${emptyCols ? "," + emptyCols : ""}`,
        );
      } else {
        const line = fields
          .map((f) => {
            const val = row[f] ?? "";
            const str = String(val).replace(/"/g, '""');
            return `"${str}"`;
          })
          .join(",");
        lines.push(line);
      }
    });

    return {
      buffer: Buffer.from(lines.join("\n")),
      fileName: "attendance-report.csv",
      contentType: "text/csv",
    };
  }

  // No department headers — use json2csv normally
  const parser = new Parser({ fields: Object.keys(dataRows[0]) });
  const csv = parser.parse(dataRows);

  return {
    buffer: Buffer.from(csv),
    fileName: "attendance-report.csv",
    contentType: "text/csv",
  };
};
