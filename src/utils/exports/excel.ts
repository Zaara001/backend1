import ExcelJS from "exceljs";
import { FileResponse } from "../../types/file.types.js";

interface ExcelOptions {
  include?: {
    loginLogout?: boolean;
    workingHours?: boolean;
    monthlySummary?: boolean;
    analyticsCharts?: boolean;
  };
}

const ALL_COLUMNS = [
  { header: "Employee ID", key: "employeeId", width: 15 },
  { header: "Name", key: "name", width: 30 },
  { header: "Department", key: "department", width: 22 },
  { header: "Date", key: "date", width: 15 },
  { header: "Check In", key: "checkIn", width: 12 },
  { header: "Check Out", key: "checkOut", width: 12 },
  { header: "Working Hrs", key: "workingHours", width: 14 },
  { header: "Status", key: "status", width: 14 },
];

export const generateExcel = async (
  rows: any[],
  options?: ExcelOptions,
): Promise<FileResponse> => {
  const include = options?.include ?? {};

  if (!rows || rows.length === 0) {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("Attendance Report");
    const buf = Buffer.from(await workbook.xlsx.writeBuffer());
    return {
      buffer: buf,
      fileName: "attendance-report.xlsx",
      contentType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };
  }

  const isEmployeeReport = rows.some((r) => r.employeeHeader);
  const dataRows = rows.filter((r) => !r.departmentHeader && !r.employeeHeader);
  const firstData = dataRows[0] ?? {};
  const hasDeptColumn = !isEmployeeReport && "department" in firstData;

  // For employee report: only Date, Check In, Check Out, Hours, Status
  const EMPLOYEE_COLUMNS = [
    { header: "Date", key: "date", width: 15 },
    { header: "Check In", key: "checkIn", width: 13 },
    { header: "Check Out", key: "checkOut", width: 13 },
    { header: "Working Hrs", key: "workingHours", width: 14 },
    { header: "Status", key: "status", width: 14 },
  ];

  // Build active columns based on available data & include flags
  const activeColumns = isEmployeeReport
    ? EMPLOYEE_COLUMNS
    : ALL_COLUMNS.filter((col) => {
        if (col.key === "department" && !hasDeptColumn) return false;
        if (
          (col.key === "checkIn" || col.key === "checkOut") &&
          include.loginLogout === false
        )
          return false;
        if (col.key === "workingHours" && include.workingHours === false)
          return false;
        return true;
      });

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Attendance Report");

  // ── Title row ──
  sheet.addRow(["Attendance Report"]);
  sheet.mergeCells(1, 1, 1, activeColumns.length);
  const titleCell = sheet.getCell("A1");
  titleCell.font = { bold: true, size: 16, color: { argb: "FFFFFFFF" } };
  titleCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1E3A5F" },
  };
  titleCell.alignment = { horizontal: "center", vertical: "middle" };
  sheet.getRow(1).height = 32;

  sheet.addRow([]); // spacer

  // ── Employee info block (only for single-employee reports) ──
  let headerRowIndex = 3;
  if (isEmployeeReport) {
    const empInfo = rows.find((r) => r.employeeHeader);
    if (empInfo) {
      const infoRows = [
        ["Employee", empInfo.name ?? ""],
        ["Emp ID", empInfo.employeeId ?? ""],
        ["Department", empInfo.department ?? ""],
        ["Location", empInfo.location ?? "—"],
      ];
      infoRows.forEach(([label, value]) => {
        const r = sheet.addRow([label, value]);
        r.getCell(1).font = {
          bold: true,
          color: { argb: "FF2D6A9F" },
          size: 9,
        };
        r.getCell(1).fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF0F7FF" },
        };
        r.getCell(2).font = { size: 9, color: { argb: "FF1A1A2E" } };
        r.getCell(2).alignment = { horizontal: "left" };
        r.height = 16;
      });
      sheet.addRow([]); // spacer after info block
      headerRowIndex = 3 + infoRows.length + 1; // title(1) + spacer(1) + infoRows + spacer(1)
    }
  }

  // ── Column header row ──
  const headerRow = sheet.addRow(activeColumns.map((c) => c.header));
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF2D6A9F" },
    };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = {
      top: { style: "thin", color: { argb: "FFB0C4DE" } },
      bottom: { style: "thin", color: { argb: "FFB0C4DE" } },
      left: { style: "thin", color: { argb: "FFB0C4DE" } },
      right: { style: "thin", color: { argb: "FFB0C4DE" } },
    };
  });
  sheet.getRow(headerRowIndex).height = 20;

  // Set column widths
  activeColumns.forEach((col, i) => {
    sheet.getColumn(i + 1).width = col.width;
  });

  // ── Data rows ──
  let rowIndex = headerRowIndex + 1;
  let isAltRow = false;

  rows.forEach((row) => {
    if (row.employeeHeader) return; // already rendered above as info block
    if (row.departmentHeader) {
      // ── Department header row (merged, bold, teal) ──
      sheet.addRow([row.departmentHeader]);
      sheet.mergeCells(rowIndex, 1, rowIndex, activeColumns.length);
      const deptCell = sheet.getCell(rowIndex, 1);
      deptCell.value = row.departmentHeader;
      deptCell.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
      deptCell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF16A085" },
      };
      deptCell.alignment = {
        horizontal: "left",
        vertical: "middle",
        indent: 1,
      };
      deptCell.border = {
        top: { style: "medium", color: { argb: "FF0E6655" } },
        bottom: { style: "medium", color: { argb: "FF0E6655" } },
        left: { style: "medium", color: { argb: "FF0E6655" } },
        right: { style: "medium", color: { argb: "FF0E6655" } },
      };
      sheet.getRow(rowIndex).height = 22;
      isAltRow = false;
    } else {
      // ── Regular data row ──
      const values = activeColumns.map((col) => row[col.key] ?? "");
      const dataRow = sheet.addRow(values);
      const bgColor = isAltRow ? "FFF0F7FF" : "FFFFFFFF";

      dataRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        const colKey = activeColumns[colNumber - 1]?.key;
        const isNameOrDept = colKey === "name" || colKey === "department";

        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: bgColor },
        };
        cell.alignment = {
          horizontal: isNameOrDept ? "left" : "center",
          vertical: "middle",
          wrapText: isNameOrDept,
        };
        cell.border = {
          top: { style: "hair", color: { argb: "FFD0E4F5" } },
          bottom: { style: "hair", color: { argb: "FFD0E4F5" } },
          left: { style: "hair", color: { argb: "FFD0E4F5" } },
          right: { style: "hair", color: { argb: "FFD0E4F5" } },
        };

        // Color status cell
        if (activeColumns[Number(cell.col) - 1]?.key === "status") {
          const statusVal = String(cell.value ?? "").toUpperCase();
          if (statusVal === "PRESENT") {
            cell.font = { color: { argb: "FF1A7A3C" }, bold: true };
          } else if (statusVal === "ABSENT") {
            cell.font = { color: { argb: "FFC0392B" }, bold: true };
          }
        }
      });

      sheet.getRow(rowIndex).height = 18;
      isAltRow = !isAltRow;
    }

    rowIndex++;
  });

  // ── Monthly Summary sheet (only if explicitly requested) ──
  if (include.monthlySummary && dataRows.length > 0) {
    const summarySheet = workbook.addWorksheet("Monthly Summary");

    const summaryMap: Record<
      string,
      {
        employeeId: string;
        name: string;
        department: string;
        totalDays: number;
        present: number;
        absent: number;
        shortDays: number;
        totalHours: number;
      }
    > = {};

    // Track current department from departmentHeader sentinel rows
    // (grouped rows don't carry r.department directly)
    let currentDept = "";
    rows.forEach((r) => {
      if (r.departmentHeader) {
        currentDept = String(r.departmentHeader)
          .replace(/^Department:\s*/i, "")
          .trim();
        return;
      }
      const key = r.employeeId ?? r.name;
      const dept = r.department || currentDept || "";
      if (!summaryMap[key]) {
        summaryMap[key] = {
          employeeId: r.employeeId ?? "",
          name: r.name ?? "",
          department: dept,
          totalDays: 0,
          present: 0,
          absent: 0,
          shortDays: 0,
          totalHours: 0,
        };
      }
      const entry = summaryMap[key];
      entry.totalDays++;
      const status = String(r.status ?? "").toUpperCase();
      if (status === "PRESENT") entry.present++;
      else if (status === "ABSENT") entry.absent++;
      const hours = parseFloat(r.workingHours);
      if (!isNaN(hours)) {
        entry.totalHours += hours;
        if (hours < 9 && status === "PRESENT") entry.shortDays++;
      }
    });

    const summaryHeaders = [
      "Employee ID",
      "Name",
      "Department",
      "Total Days",
      "Present",
      "Absent",
      "Short Days (<9h)",
      "Total Hours",
    ];

    summarySheet.addRow(["Monthly Summary"]);
    summarySheet.mergeCells(1, 1, 1, summaryHeaders.length);
    const sTitleCell = summarySheet.getCell("A1");
    sTitleCell.font = { bold: true, size: 16, color: { argb: "FFFFFFFF" } };
    sTitleCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF1E3A5F" },
    };
    sTitleCell.alignment = { horizontal: "center", vertical: "middle" };
    summarySheet.getRow(1).height = 32;

    summarySheet.addRow([]);

    const sHeaderRow = summarySheet.addRow(summaryHeaders);
    sHeaderRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF2D6A9F" },
      };
      cell.alignment = { horizontal: "center", vertical: "middle" };
    });

    [18, 30, 22, 12, 12, 12, 12, 14].forEach((w, i) => {
      summarySheet.getColumn(i + 1).width = w;
    });

    Object.values(summaryMap).forEach((s, idx) => {
      const sRow = summarySheet.addRow([
        s.employeeId,
        s.name,
        s.department,
        s.totalDays,
        s.present,
        s.absent,
        s.shortDays,
        s.totalHours.toFixed(2),
      ]);
      const bg = idx % 2 === 0 ? "FFFFFFFF" : "FFF0F7FF";
      sRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        const isNameOrDept = colNumber === 2 || colNumber === 3;
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: bg },
        };
        cell.alignment = {
          horizontal: isNameOrDept ? "left" : "center",
          vertical: "middle",
          wrapText: isNameOrDept,
        };
      });
    });
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  const buffer = Buffer.from(arrayBuffer);

  return {
    buffer,
    fileName: "attendance-report.xlsx",
    contentType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  };
};
