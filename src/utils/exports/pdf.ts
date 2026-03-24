import PDFDocument from "pdfkit";
import { FileResponse } from "../../types/file.types.js";

interface PDFOptions {
  analyticsCharts?: boolean;
  monthlySummary?: boolean;
}

// ── Colours ──
const COLOR_HEADER_BG = "#1E3A5F";
const COLOR_DEPT_BG = "#16A085";
const COLOR_COL_HDR_BG = "#2D6A9F";
const COLOR_ALT_ROW = "#F0F7FF";
const COLOR_WHITE = "#FFFFFF";
const COLOR_TEXT = "#1A1A2E";
const COLOR_PRESENT = "#1A7A3C";
const COLOR_ABSENT = "#C0392B";
const COLOR_SHORT_DAY = "#E67E22"; // amber — worked but less than 9h
const COLOR_BORDER = "#B0C4DE";

const MARGIN = 40;
const PAGE_WIDTH = 595.28; // A4
const USABLE_WIDTH = PAGE_WIDTH - MARGIN * 2;

interface ColDef {
  label: string;
  key: string;
  width: number; // fraction of USABLE_WIDTH
}

const ALL_COLS: ColDef[] = [
  { label: "Emp ID", key: "employeeId", width: 0.09 },
  { label: "Name", key: "name", width: 0.22 },
  { label: "Department", key: "department", width: 0.16 },
  { label: "Date", key: "date", width: 0.11 },
  { label: "Check In", key: "checkIn", width: 0.1 },
  { label: "Check Out", key: "checkOut", width: 0.1 },
  { label: "Work Hrs", key: "workingHours", width: 0.1 },
  { label: "Status", key: "status", width: 0.12 },
];

function drawRect(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  w: number,
  h: number,
  fillColor: string,
  borderColor?: string,
) {
  doc.save();
  doc.rect(x, y, w, h).fillColor(fillColor).fill();
  if (borderColor) {
    doc.rect(x, y, w, h).strokeColor(borderColor).lineWidth(0.5).stroke();
  }
  doc.restore();
}

function drawText(
  doc: PDFKit.PDFDocument,
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  options: {
    color?: string;
    bold?: boolean;
    fontSize?: number;
    align?: "left" | "center" | "right";
    noEllipsis?: boolean;
  } = {},
) {
  const {
    color = COLOR_TEXT,
    bold = false,
    fontSize = 8,
    align = "center",
    noEllipsis = false,
  } = options;
  doc.save();
  doc
    .font(bold ? "Helvetica-Bold" : "Helvetica")
    .fontSize(fontSize)
    .fillColor(color)
    .text(text, x + 3, y + (h - fontSize) / 2 + 1, {
      width: w - 6,
      align,
      lineBreak: noEllipsis,
      ellipsis: !noEllipsis,
    });
  doc.restore();
}

export const generatePDF = async (
  rows: any[],
  options?: PDFOptions,
): Promise<FileResponse> => {
  const { analyticsCharts = false, monthlySummary = false } = options || {};

  const doc = new PDFDocument({ margin: MARGIN, size: "A4" });
  const buffers: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => buffers.push(chunk));

  if (!rows || rows.length === 0) {
    doc.fontSize(12).text("No data available.", MARGIN, MARGIN);
    doc.end();
    return new Promise((resolve) => {
      doc.on("end", () =>
        resolve({
          buffer: Buffer.concat(buffers),
          fileName: "attendance-report.pdf",
          contentType: "application/pdf",
        }),
      );
    });
  }

  const isEmployeeReport = rows.some((r) => r.employeeHeader);
  const dataRows = rows.filter((r) => !r.departmentHeader && !r.employeeHeader);
  const hasDeptHeaders = rows.some((r) => r.departmentHeader);
  const hasDeptColumn =
    !hasDeptHeaders && !isEmployeeReport && "department" in (dataRows[0] ?? {});

  // Employee report: slim columns — no emp ID / name / dept repeated
  const EMPLOYEE_COLS: ColDef[] = [
    { label: "Date", key: "date", width: 0.18 },
    { label: "Check In", key: "checkIn", width: 0.18 },
    { label: "Check Out", key: "checkOut", width: 0.18 },
    { label: "Work Hrs", key: "workingHours", width: 0.18 },
    { label: "Status", key: "status", width: 0.28 },
  ];

  // Decide which columns to show based on what's in the data
  const activeCols = isEmployeeReport
    ? EMPLOYEE_COLS
    : ALL_COLS.filter((col) => {
        if (col.key === "department" && !hasDeptColumn) return false;
        if (
          (col.key === "checkIn" || col.key === "checkOut") &&
          !("checkIn" in (dataRows[0] ?? {}))
        )
          return false;
        if (
          col.key === "workingHours" &&
          !("workingHours" in (dataRows[0] ?? {}))
        )
          return false;
        return true;
      });

  // Recalculate widths proportionally to fill USABLE_WIDTH
  const totalFraction = activeCols.reduce((sum, c) => sum + c.width, 0);
  const colWidths = activeCols.map(
    (c) => (c.width / totalFraction) * USABLE_WIDTH,
  );

  const ROW_H = 18;
  const HDR_H = 22;
  const DEPT_H = 20;
  const TITLE_H = 40;

  let y = MARGIN;

  function ensureSpace(needed: number) {
    if (y + needed > doc.page.height - MARGIN) {
      doc.addPage();
      y = MARGIN;
      drawColumnHeaders();
    }
  }

  function drawPageTitle() {
    drawRect(doc, MARGIN, y, USABLE_WIDTH, TITLE_H, COLOR_HEADER_BG);
    drawText(doc, "Attendance Report", MARGIN, y, USABLE_WIDTH, TITLE_H, {
      color: COLOR_WHITE,
      bold: true,
      fontSize: 16,
      align: "center",
    });
    y += TITLE_H + 8;
  }

  function drawColumnHeaders() {
    let x = MARGIN;
    drawRect(
      doc,
      MARGIN,
      y,
      USABLE_WIDTH,
      HDR_H,
      COLOR_COL_HDR_BG,
      COLOR_BORDER,
    );
    activeCols.forEach((col, i) => {
      if (i > 0) {
        doc
          .save()
          .moveTo(x, y)
          .lineTo(x, y + HDR_H)
          .strokeColor(COLOR_BORDER)
          .lineWidth(0.5)
          .stroke()
          .restore();
      }
      drawText(doc, col.label, x, y, colWidths[i], HDR_H, {
        color: COLOR_WHITE,
        bold: true,
        fontSize: 8,
      });
      x += colWidths[i];
    });
    y += HDR_H;
  }

  drawPageTitle();

  // ── Employee info card (single-employee reports only) ──
  if (isEmployeeReport) {
    const empInfo = rows.find((r: any) => r.employeeHeader);
    if (empInfo) {
      const INFO_H = 17;
      const fields: [string, string][] = [
        ["Employee", empInfo.name ?? "—"],
        ["Emp ID", empInfo.employeeId ?? "—"],
        ["Department", empInfo.department ?? "—"],
        ["Location", empInfo.location ?? "—"],
      ];
      fields.forEach(([label, value]) => {
        drawRect(doc, MARGIN, y, USABLE_WIDTH, INFO_H, "#EFF6FF", "#BFDBFE");
        drawText(doc, `${label}:`, MARGIN + 4, y, 90, INFO_H, {
          bold: true,
          fontSize: 8,
          color: "#2D6A9F",
          align: "left",
        });
        drawText(doc, value, MARGIN + 94, y, USABLE_WIDTH - 94, INFO_H, {
          fontSize: 8,
          color: "#1A1A2E",
          align: "left",
        });
        y += INFO_H;
      });
      y += 10;
    }
  }

  drawColumnHeaders();

  let altRow = false;

  rows.forEach((row) => {
    if (row.employeeHeader) return; // already rendered as info card above
    if (row.departmentHeader) {
      ensureSpace(DEPT_H + 2);
      y += 2;
      drawRect(doc, MARGIN, y, USABLE_WIDTH, DEPT_H, COLOR_DEPT_BG, "#0E6655");
      drawText(
        doc,
        row.departmentHeader,
        MARGIN + 6,
        y,
        USABLE_WIDTH - 6,
        DEPT_H,
        {
          color: COLOR_WHITE,
          bold: true,
          fontSize: 9,
          align: "left",
        },
      );
      y += DEPT_H;
      altRow = false;
    } else {
      ensureSpace(ROW_H);
      const bg = altRow ? COLOR_ALT_ROW : COLOR_WHITE;
      let x = MARGIN;

      drawRect(doc, MARGIN, y, USABLE_WIDTH, ROW_H, bg, COLOR_BORDER);

      activeCols.forEach((col, i) => {
        if (i > 0) {
          doc
            .save()
            .moveTo(x, y)
            .lineTo(x, y + ROW_H)
            .strokeColor(COLOR_BORDER)
            .lineWidth(0.3)
            .stroke()
            .restore();
        }

        const val = String(row[col.key] ?? "");

        let textColor = COLOR_TEXT;
        if (col.key === "status") {
          const s = val.toUpperCase();
          if (s === "PRESENT") textColor = COLOR_PRESENT;
          else if (s === "ABSENT") textColor = COLOR_ABSENT;
        }

        drawText(doc, val, x, y, colWidths[i], ROW_H, {
          color: textColor,
          bold: col.key === "status",
          fontSize: 8,
          align:
            col.key === "name" || col.key === "department" ? "left" : "center",
          noEllipsis: col.key === "name",
        });

        x += colWidths[i];
      });

      y += ROW_H;
      altRow = !altRow;
    }
  });

  // ── Monthly Summary (only if explicitly requested) ──
  if (monthlySummary && dataRows.length > 0) {
    doc.addPage();
    y = MARGIN;

    // Title
    drawRect(doc, MARGIN, y, USABLE_WIDTH, TITLE_H, COLOR_HEADER_BG);
    drawText(doc, "Monthly Summary", MARGIN, y, USABLE_WIDTH, TITLE_H, {
      color: COLOR_WHITE,
      bold: true,
      fontSize: 16,
      align: "center",
    });
    y += TITLE_H + 12;

    // Build per-employee summary, tracking dept from departmentHeader rows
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

    const summaryEntries = Object.values(summaryMap);

    // Column definitions
    const sCols = [
      { label: "Emp ID", key: "employeeId", w: 0.09 },
      { label: "Name", key: "name", w: 0.24 },
      { label: "Department", key: "department", w: 0.17 },
      { label: "Total Days", key: "totalDays", w: 0.1 },
      { label: "Present", key: "present", w: 0.1 },
      { label: "Absent", key: "absent", w: 0.1 },
      { label: "Short Days", key: "shortDays", w: 0.1 },
      { label: "Total Hrs", key: "totalHours", w: 0.1 },
    ];
    const sTotalFrac = sCols.reduce((s, c) => s + c.w, 0);
    const sColWidths = sCols.map((c) => (c.w / sTotalFrac) * USABLE_WIDTH);

    const S_HDR_H = 22;
    const S_ROW_H = 18;

    // Draw summary column headers
    function drawSummaryHeaders() {
      let x = MARGIN;
      drawRect(
        doc,
        MARGIN,
        y,
        USABLE_WIDTH,
        S_HDR_H,
        COLOR_COL_HDR_BG,
        COLOR_BORDER,
      );
      sCols.forEach((col, i) => {
        if (i > 0) {
          doc
            .save()
            .moveTo(x, y)
            .lineTo(x, y + S_HDR_H)
            .strokeColor(COLOR_BORDER)
            .lineWidth(0.5)
            .stroke()
            .restore();
        }
        drawText(doc, col.label, x, y, sColWidths[i], S_HDR_H, {
          color: COLOR_WHITE,
          bold: true,
          fontSize: 8,
        });
        x += sColWidths[i];
      });
      y += S_HDR_H;
    }

    drawSummaryHeaders();

    let altRow = false;
    summaryEntries.forEach((emp) => {
      if (y + S_ROW_H > doc.page.height - MARGIN) {
        doc.addPage();
        y = MARGIN;
        drawSummaryHeaders();
      }
      const bg = altRow ? COLOR_ALT_ROW : COLOR_WHITE;
      let x = MARGIN;
      drawRect(doc, MARGIN, y, USABLE_WIDTH, S_ROW_H, bg, COLOR_BORDER);

      sCols.forEach((col, i) => {
        if (i > 0) {
          doc
            .save()
            .moveTo(x, y)
            .lineTo(x, y + S_ROW_H)
            .strokeColor(COLOR_BORDER)
            .lineWidth(0.3)
            .stroke()
            .restore();
        }
        let val = "";
        if (col.key === "totalHours") {
          val = emp.totalHours.toFixed(2);
        } else {
          val = String((emp as any)[col.key] ?? "");
        }

        let color = COLOR_TEXT;
        if (col.key === "present") color = COLOR_PRESENT;
        if (col.key === "absent" && emp.absent > 0) color = COLOR_ABSENT;
        if (col.key === "shortDays" && emp.shortDays > 0)
          color = COLOR_SHORT_DAY;

        drawText(doc, val, x, y, sColWidths[i], S_ROW_H, {
          color,
          bold: col.key === "present" || col.key === "absent",
          fontSize: 8,
          align:
            col.key === "name" || col.key === "department" ? "left" : "center",
          noEllipsis: col.key === "name",
        });
        x += sColWidths[i];
      });

      y += S_ROW_H;
      altRow = !altRow;
    });

    // Totals row
    if (summaryEntries.length > 0) {
      if (y + S_ROW_H + 4 > doc.page.height - MARGIN) {
        doc.addPage();
        y = MARGIN;
      }
      y += 4;
      drawRect(
        doc,
        MARGIN,
        y,
        USABLE_WIDTH,
        S_ROW_H,
        COLOR_COL_HDR_BG,
        COLOR_BORDER,
      );
      const totalPresent = summaryEntries.reduce((s, e) => s + e.present, 0);
      const totalAbsent = summaryEntries.reduce((s, e) => s + e.absent, 0);
      const totalShort = summaryEntries.reduce((s, e) => s + e.shortDays, 0);
      const totalHrs = summaryEntries.reduce((s, e) => s + e.totalHours, 0);
      const totals: Record<string, string> = {
        employeeId: "",
        name: "TOTALS",
        department: `${summaryEntries.length} employees`,
        totalDays: "",
        present: String(totalPresent),
        absent: String(totalAbsent),
        shortDays: String(totalShort),
        totalHours: totalHrs.toFixed(2),
      };
      let x = MARGIN;
      sCols.forEach((col, i) => {
        drawText(doc, totals[col.key] ?? "", x, y, sColWidths[i], S_ROW_H, {
          color: COLOR_WHITE,
          bold: true,
          fontSize: 8,
        });
        x += sColWidths[i];
      });
      y += S_ROW_H;
    }
  }

  // ── Analytics Charts (only if explicitly requested) ──
  if (analyticsCharts && dataRows.length > 0) {
    doc.addPage();
    y = MARGIN;

    // ── Page title ──
    drawRect(doc, MARGIN, y, USABLE_WIDTH, TITLE_H, COLOR_HEADER_BG);
    drawText(doc, "Analytics Charts", MARGIN, y, USABLE_WIDTH, TITLE_H, {
      color: COLOR_WHITE,
      bold: true,
      fontSize: 16,
      align: "center",
    });
    y += TITLE_H + 20;

    // ── Build summary stats from data ──
    const totalRecords = dataRows.length;
    const presentCount = dataRows.filter(
      (r) => String(r.status ?? "").toUpperCase() === "PRESENT",
    ).length;
    const absentCount = dataRows.filter(
      (r) => String(r.status ?? "").toUpperCase() === "ABSENT",
    ).length;
    const notCheckedInCount = totalRecords - presentCount - absentCount;

    // Attendance by department
    // Rows may come in two shapes:
    //  (a) Flat rows with r.department set  — MONTHLY_ALL / CUSTOM with specific dept
    //  (b) Grouped rows with departmentHeader sentinel rows and no r.department field
    //      — CUSTOM "All Departments" / DEPARTMENT_MONTHLY
    // We handle both by tracking the current dept from departmentHeader rows.
    const deptMap: Record<
      string,
      { present: number; absent: number; total: number }
    > = {};
    let currentDept = "Unknown";
    rows.forEach((r) => {
      if (r.departmentHeader) {
        // e.g. "Department: Engineering" → extract "Engineering"
        currentDept =
          String(r.departmentHeader)
            .replace(/^Department:\s*/i, "")
            .trim() || "Unknown";
        return;
      }
      // For flat rows use r.department; for grouped rows fall back to currentDept
      const dept = r.department ?? currentDept;
      if (!deptMap[dept]) deptMap[dept] = { present: 0, absent: 0, total: 0 };
      deptMap[dept].total++;
      const s = String(r.status ?? "").toUpperCase();
      if (s === "PRESENT") deptMap[dept].present++;
      else if (s === "ABSENT") deptMap[dept].absent++;
    });
    const deptEntries = Object.entries(deptMap).sort(
      (a, b) => b[1].total - a[1].total,
    );

    // Working hours distribution
    const workingHoursData = dataRows
      .map((r) => parseFloat(r.workingHours))
      .filter((h) => !isNaN(h) && h > 0);
    const avgHours =
      workingHoursData.length > 0
        ? workingHoursData.reduce((a, b) => a + b, 0) / workingHoursData.length
        : 0;
    const maxHours =
      workingHoursData.length > 0 ? Math.max(...workingHoursData) : 0;
    const minHours =
      workingHoursData.length > 0 ? Math.min(...workingHoursData) : 0;
    const fullDays = workingHoursData.filter((h) => h >= 9).length;
    const shortDays = workingHoursData.filter((h) => h > 0 && h < 9).length;

    // ── Helper: section title ──
    function drawSectionTitle(title: string) {
      drawRect(doc, MARGIN, y, USABLE_WIDTH, 22, COLOR_COL_HDR_BG);
      drawText(doc, title, MARGIN + 8, y, USABLE_WIDTH - 8, 22, {
        color: COLOR_WHITE,
        bold: true,
        fontSize: 10,
        align: "left",
      });
      y += 22 + 10;
    }

    // ── 1. Attendance Overview Summary Cards ──
    drawSectionTitle("1. Attendance Overview");

    const cardW = (USABLE_WIDTH - 10) / 3;
    const cardH = 52;
    const cardData = [
      {
        label: "Present",
        value: presentCount,
        color: COLOR_PRESENT,
        pct:
          totalRecords > 0
            ? ((presentCount / totalRecords) * 100).toFixed(1)
            : "0",
      },
      {
        label: "Absent",
        value: absentCount,
        color: COLOR_ABSENT,
        pct:
          totalRecords > 0
            ? ((absentCount / totalRecords) * 100).toFixed(1)
            : "0",
      },
      {
        label: "Total Records",
        value: totalRecords,
        color: COLOR_COL_HDR_BG,
        pct: "100.0",
      },
    ];

    cardData.forEach((card, i) => {
      const cx = MARGIN + i * (cardW + 5);
      drawRect(doc, cx, y, cardW, cardH, COLOR_ALT_ROW, COLOR_BORDER);
      // Left color bar
      drawRect(doc, cx, y, 4, cardH, card.color);
      // Value
      doc
        .save()
        .font("Helvetica-Bold")
        .fontSize(22)
        .fillColor(card.color)
        .text(String(card.value), cx + 12, y + 8, {
          width: cardW - 16,
          align: "center",
        })
        .restore();
      // Label
      doc
        .save()
        .font("Helvetica")
        .fontSize(8)
        .fillColor("#555555")
        .text(card.label, cx + 12, y + 32, {
          width: cardW - 16,
          align: "center",
        })
        .restore();
      // Percentage
      doc
        .save()
        .font("Helvetica")
        .fontSize(7)
        .fillColor("#888888")
        .text(`${card.pct}%`, cx + 12, y + 42, {
          width: cardW - 16,
          align: "center",
        })
        .restore();
    });
    y += cardH + 20;

    // ── 2. Attendance Rate Bar Chart by Department ──
    if (deptEntries.length > 0) {
      if (y + 160 > doc.page.height - MARGIN) {
        doc.addPage();
        y = MARGIN;
      }
      drawSectionTitle("2. Attendance Rate by Department");

      const BAR_H = 16;
      const BAR_GAP = 6;
      const LABEL_W = 110;
      const BAR_AREA = USABLE_WIDTH - LABEL_W - 50;

      deptEntries.slice(0, 10).forEach(([dept, stats]) => {
        if (y + BAR_H + BAR_GAP > doc.page.height - MARGIN) {
          doc.addPage();
          y = MARGIN;
        }

        const rate = stats.total > 0 ? stats.present / stats.total : 0;
        const barW = Math.max(2, rate * BAR_AREA);
        const barColor =
          rate >= 0.8
            ? COLOR_PRESENT
            : rate >= 0.6
              ? COLOR_SHORT_DAY
              : COLOR_ABSENT;

        // Dept label
        doc
          .save()
          .font("Helvetica")
          .fontSize(8)
          .fillColor(COLOR_TEXT)
          .text(
            dept.length > 18 ? dept.slice(0, 17) + "…" : dept,
            MARGIN,
            y + 4,
            { width: LABEL_W, align: "left" },
          )
          .restore();

        // Background track
        drawRect(
          doc,
          MARGIN + LABEL_W,
          y,
          BAR_AREA,
          BAR_H,
          "#E8EEF4",
          COLOR_BORDER,
        );
        // Filled bar
        if (barW > 0) drawRect(doc, MARGIN + LABEL_W, y, barW, BAR_H, barColor);

        // Rate label
        doc
          .save()
          .font("Helvetica-Bold")
          .fontSize(8)
          .fillColor(barColor)
          .text(
            `${(rate * 100).toFixed(0)}%  (${stats.present}/${stats.total})`,
            MARGIN + LABEL_W + BAR_AREA + 4,
            y + 4,
            { width: 46, align: "left" },
          )
          .restore();

        y += BAR_H + BAR_GAP;
      });
      y += 14;
    }

    // ── 3. Working Hours Stats ──
    if (workingHoursData.length > 0) {
      if (y + 120 > doc.page.height - MARGIN) {
        doc.addPage();
        y = MARGIN;
      }
      drawSectionTitle("3. Working Hours Summary");

      const statsData = [
        { label: "Average Hours", value: avgHours.toFixed(2), unit: "hrs/day" },
        { label: "Max Hours", value: maxHours.toFixed(2), unit: "hrs" },
        { label: "Min Hours", value: minHours.toFixed(2), unit: "hrs" },
        {
          label: "Full Days (≥9h)",
          value: String(fullDays),
          unit: `of ${workingHoursData.length}`,
        },
        { label: "Short Days (<9h)", value: String(shortDays), unit: "days" },
      ];

      const statCardW = (USABLE_WIDTH - 16) / 5;
      const statCardH = 46;
      statsData.forEach((s, i) => {
        const cx = MARGIN + i * (statCardW + 4);
        drawRect(doc, cx, y, statCardW, statCardH, COLOR_ALT_ROW, COLOR_BORDER);
        drawRect(doc, cx, y, statCardW, 3, COLOR_COL_HDR_BG);
        doc
          .save()
          .font("Helvetica-Bold")
          .fontSize(14)
          .fillColor(COLOR_COL_HDR_BG)
          .text(s.value, cx + 2, y + 10, {
            width: statCardW - 4,
            align: "center",
          })
          .restore();
        doc
          .save()
          .font("Helvetica")
          .fontSize(7)
          .fillColor("#777777")
          .text(s.label, cx + 2, y + 27, {
            width: statCardW - 4,
            align: "center",
          })
          .restore();
        doc
          .save()
          .font("Helvetica")
          .fontSize(6)
          .fillColor("#999999")
          .text(s.unit, cx + 2, y + 37, {
            width: statCardW - 4,
            align: "center",
          })
          .restore();
      });
      y += statCardH + 20;
    }

    // ── 4. Hours Distribution Bar Chart ──
    if (workingHoursData.length > 0) {
      if (y + 120 > doc.page.height - MARGIN) {
        doc.addPage();
        y = MARGIN;
      }
      drawSectionTitle("4. Working Hours Distribution");

      // Bucket into ranges
      const buckets: Record<string, number> = {
        "< 4h": 0,
        "4–6h": 0,
        "6–8h": 0,
        "8–9h": 0,
        "9–10h": 0,
        "> 10h": 0,
      };
      workingHoursData.forEach((h) => {
        if (h < 4) buckets["< 4h"]++;
        else if (h < 6) buckets["4–6h"]++;
        else if (h < 8) buckets["6–8h"]++;
        else if (h < 9) buckets["8–9h"]++;
        else if (h <= 10) buckets["9–10h"]++;
        else buckets["> 10h"]++;
      });

      const bucketEntries = Object.entries(buckets);
      const maxBucketVal = Math.max(...bucketEntries.map(([, v]) => v), 1);
      const CHART_H = 60;
      const bucketW = USABLE_WIDTH / bucketEntries.length;
      const barColors = [
        COLOR_ABSENT,
        COLOR_ABSENT,
        COLOR_SHORT_DAY,
        COLOR_SHORT_DAY,
        COLOR_PRESENT,
        COLOR_PRESENT,
      ];

      bucketEntries.forEach(([label, count], i) => {
        const bx = MARGIN + i * bucketW;
        const barHeight =
          count > 0 ? Math.max(4, (count / maxBucketVal) * CHART_H) : 0;
        const barY = y + CHART_H - barHeight;

        // Bar
        if (barHeight > 0)
          drawRect(doc, bx + 4, barY, bucketW - 8, barHeight, barColors[i]);
        // Count label above bar
        if (count > 0) {
          doc
            .save()
            .font("Helvetica-Bold")
            .fontSize(7)
            .fillColor(barColors[i])
            .text(String(count), bx + 4, barY - 10, {
              width: bucketW - 8,
              align: "center",
            })
            .restore();
        }
        // X-axis label
        doc
          .save()
          .font("Helvetica")
          .fontSize(7)
          .fillColor(COLOR_TEXT)
          .text(label, bx + 4, y + CHART_H + 4, {
            width: bucketW - 8,
            align: "center",
          })
          .restore();
      });

      // X-axis line
      doc
        .save()
        .moveTo(MARGIN, y + CHART_H)
        .lineTo(MARGIN + USABLE_WIDTH, y + CHART_H)
        .strokeColor(COLOR_BORDER)
        .lineWidth(0.5)
        .stroke()
        .restore();

      y += CHART_H + 22;
    }

    // ── Footer ──
    if (y + 20 > doc.page.height - MARGIN) {
      doc.addPage();
      y = MARGIN;
    }
    doc
      .save()
      .font("Helvetica")
      .fontSize(7)
      .fillColor("#AAAAAA")
      .text(`Generated on ${new Date().toLocaleString("en-IN")}`, MARGIN, y, {
        width: USABLE_WIDTH,
        align: "right",
      })
      .restore();
  }

  doc.end();

  return new Promise((resolve) => {
    doc.on("end", () => {
      resolve({
        buffer: Buffer.concat(buffers),
        fileName: "attendance-report.pdf",
        contentType: "application/pdf",
      });
    });
  });
};
