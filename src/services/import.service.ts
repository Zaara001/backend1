import ExcelJS from "exceljs";
import { prisma } from "../config/prisma.js";
import { AttendanceStatus } from "@prisma/client";
import { parse as csvParse } from "json2csv";

const COLUMN_MAP: Record<string, string> = {
  "emp code": "employeeId",
  empcode: "employeeId",
  "employee code": "employeeId",
  "employee id": "employeeId",
  employeeid: "employeeId",
  "emp id": "employeeId",
  empid: "employeeId",
  id: "employeeId",
  "staff id": "employeeId",
  staffid: "employeeId",
  "user id": "employeeId",
  userid: "employeeId",
  date: "date",
  "att date": "date",
  "attendance date": "date",
  attdate: "date",
  "punch date": "date",
  punchdate: "date",
  "work date": "date",
  workdate: "date",
  "swipe date": "date",
  swipedate: "date",
  "log date": "date",
  logdate: "date",
  "tran date": "date",
  trandate: "date",
  "transaction date": "date",
  "in time": "checkIn",
  intime: "checkIn",
  "check in": "checkIn",
  checkin: "checkIn",
  "time in": "checkIn",
  timein: "checkIn",
  "punch in": "checkIn",
  punchin: "checkIn",
  "entry time": "checkIn",
  "first in": "checkIn",
  "out time": "checkOut",
  outtime: "checkOut",
  "check out": "checkOut",
  checkout: "checkOut",
  "time out": "checkOut",
  timeout: "checkOut",
  "punch out": "checkOut",
  punchout: "checkOut",
  "exit time": "checkOut",
  "last out": "checkOut",
  name: "name",
  "employee name": "name",
  "emp name": "name",
  empname: "name",
  "staff name": "name",
};

const normalizeHeader = (header: string): string =>
  header
    .trim()
    .toLowerCase()
    .replace(/\r?\n/g, " ")
    .replace(/[.,()/\\[\\]{}]+/g, "")
    .replace(/[\s_\-]+/g, " ")
    .trim();

const detectColumns = (
  headers: string[],
): { mapping: Record<string, string>; unrecognized: string[] } => {
  const mapping: Record<string, string> = {};
  const unrecognized: string[] = [];

  for (const header of headers) {
    const normalized = normalizeHeader(header);
    const internalKey = COLUMN_MAP[normalized];
    if (internalKey) {
      if (!mapping[internalKey]) {
        mapping[internalKey] = header;
      }
    } else {
      unrecognized.push(header);
    }
  }

  return { mapping, unrecognized };
};

const parseDate = (raw: string | number | Date | null): Date | null => {
  if (!raw) return null;

  if (typeof raw === "number") {
    const excelEpoch = new Date(Date.UTC(1899, 11, 30));
    const ms = raw * 24 * 60 * 60 * 1000;
    const d = new Date(excelEpoch.getTime() + ms);
    return new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
    );
  }

  if (raw instanceof Date) {
    return new Date(
      Date.UTC(raw.getUTCFullYear(), raw.getUTCMonth(), raw.getUTCDate()),
    );
  }

  const str = String(raw).trim();

  const dmy = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
  if (dmy) {
    const [, d, m, y] = dmy;
    return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  }

  const ymd = str.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})$/);
  if (ymd) {
    const [, y, m, d] = ymd;
    return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  }

  const mdy = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
  if (mdy) {
    const [, a, b, y] = mdy;
    if (Number(a) > 12) {
      return new Date(Date.UTC(Number(y), Number(b) - 1, Number(a)));
    }
    return new Date(Date.UTC(Number(y), Number(a) - 1, Number(b)));
  }

  const fallback = new Date(str);
  if (!isNaN(fallback.getTime())) {
    return new Date(
      Date.UTC(fallback.getFullYear(), fallback.getMonth(), fallback.getDate()),
    );
  }

  return null;
};

const parseTimeToUTC = (
  timeRaw: string | number | Date | null,
  dateUTC: Date,
): Date | null => {
  if (!timeRaw) return null;

  let hours = 0;
  let minutes = 0;

  if (timeRaw instanceof Date) {
    hours = timeRaw.getUTCHours();
    minutes = timeRaw.getUTCMinutes();
  } else if (typeof timeRaw === "number") {
    if (timeRaw < 1) {
      const totalMinutes = Math.round(timeRaw * 24 * 60);
      hours = Math.floor(totalMinutes / 60);
      minutes = totalMinutes % 60;
    } else {
      hours = Math.floor(timeRaw);
      minutes = Math.round((timeRaw - hours) * 100);
      if (minutes >= 60) {
        const totalMinutes = Math.round(timeRaw * 24 * 60);
        hours = Math.floor(totalMinutes / 60);
        minutes = totalMinutes % 60;
      }
    }
  } else {
    const str = String(timeRaw).trim();

    if (str === "--:--" || str === "-- : --" || str === "") return null;

    const matchFull = str.match(/^(\d{1,2}):(\d{2}):\d{2}$/);
    if (matchFull) {
      hours = Number(matchFull[1]);
      minutes = Number(matchFull[2]);
    } else {
      const match = str.match(/^(\d{1,2}):(\d{2})/);
      if (!match) return null;
      hours = Number(match[1]);
      minutes = Number(match[2]);
    }
  }

  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;

  const istOffsetMinutes = 5 * 60 + 30;

  const result = new Date(dateUTC);
  result.setUTCHours(hours, minutes, 0, 0);
  result.setUTCMinutes(result.getUTCMinutes() - istOffsetMinutes);

  return result;
};

const determineStatus = (
  checkIn: Date | null,
  checkOut: Date | null,
): { status: AttendanceStatus } => {
  if (!checkIn) {
    return { status: AttendanceStatus.ABSENT };
  }

  const utcHour = checkIn.getUTCHours();
  const utcMinute = checkIn.getUTCMinutes();
  const totalUTCMins = utcHour * 60 + utcMinute;
  const windowStart = 2 * 60;
  const windowEnd = 14 * 60;

  if (totalUTCMins < windowStart || totalUTCMins > windowEnd) {
    return { status: AttendanceStatus.ABSENT };
  }

  return { status: AttendanceStatus.PRESENT };
};

const calcWorkingHours = (
  checkIn: Date | null,
  checkOut: Date | null,
): number | null => {
  if (!checkIn || !checkOut) return null;
  const diffMs = checkOut.getTime() - checkIn.getTime();
  if (diffMs <= 0) return null;
  return Number((diffMs / (1000 * 60 * 60)).toFixed(2));
};

const extractDateStr = (v: any): string | null => {
  if (!v) return null;

  if (v instanceof Date && !isNaN(v.getTime())) {
    const y = v.getUTCFullYear();
    if (y < 2000 || y > 2100) return null;
    const m = String(v.getUTCMonth() + 1).padStart(2, "0");
    const d = String(v.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  const str = String(v).trim();
  if (/^\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{4}$/.test(str)) return str;
  if (/^\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2}$/.test(str)) return str;

  return null;
};

const readExcel = async (
  buffer: Buffer<ArrayBufferLike>,
): Promise<{
  headers: string[];
  rows: Record<string, any>[];
  reportDate: string | null;
}> => {
  const workbook = new ExcelJS.Workbook();
  const arrayBuffer = buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  ) as ArrayBuffer;
  await workbook.xlsx.load(arrayBuffer);

  const worksheet = workbook.worksheets[0];
  if (!worksheet) throw new Error("Excel file has no sheets");

  interface SheetRow {
    rowIndex: number;
    originals: any[];
    strings: string[];
  }
  const allRows: SheetRow[] = [];

  worksheet.eachRow((row, rowIndex) => {
    const originals: any[] = [];
    const strings: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell) => {
      originals.push(cell.value);
      strings.push(String(cell.value ?? "").trim());
    });
    allRows.push({ rowIndex, originals, strings });
  });

  let reportDate: string | null = null;

  for (const { strings, originals } of allRows) {
    if (reportDate) break;

    for (let i = 0; i < strings.length; i++) {
      if (/^date\s*[:\-]/i.test(strings[i])) {
        for (let j = i + 1; j < originals.length; j++) {
          const d = extractDateStr(originals[j]);
          if (d) {
            reportDate = d;
            break;
          }
        }
        if (reportDate) break;
      }
      if (!reportDate) {
        const d = extractDateStr(originals[i]);
        if (d) {
          reportDate = d;
          break;
        }
      }
    }
  }

  const EMP_VARIANTS = [
    "empcode",
    "emp code",
    "employee code",
    "emp id",
    "employee id",
    "userid",
    "user id",
    "staff id",
    "staffid",
  ];

  let headerRowIndex = -1;
  let headers: string[] = [];

  for (const { rowIndex, strings } of allRows) {
    const norm = strings.map((s) => normalizeHeader(s));
    if (norm.some((n) => EMP_VARIANTS.includes(n))) {
      headerRowIndex = rowIndex;
      headers = strings;
      break;
    }
  }

  if (headerRowIndex === -1) {
    headers = allRows[0]?.strings ?? [];
    headerRowIndex = allRows[0]?.rowIndex ?? 1;
  }

  const empCodeHeader = headers.find((h) =>
    EMP_VARIANTS.includes(normalizeHeader(h)),
  );

  const rows: Record<string, any>[] = [];

  for (const { rowIndex, strings, originals } of allRows) {
    if (rowIndex <= headerRowIndex) continue;

    const firstCell = strings[0] ?? "";
    if (/^total/i.test(firstCell.trim())) break;
    if (strings.some((s) => /^total\s+(present|absent|for)/i.test(s.trim())))
      break;

    if (!strings.some((s) => s !== "")) continue;

    const rowObj: Record<string, any> = {};
    headers.forEach((header, idx) => {
      if (header) rowObj[header] = originals[idx] ?? null;
    });

    if (empCodeHeader) {
      const empVal = String(rowObj[empCodeHeader] ?? "").trim();
      if (!empVal) continue;
    }

    rows.push(rowObj);
  }

  return { headers, rows, reportDate };
};

const readCSV = async (
  buffer: Buffer<ArrayBufferLike>,
): Promise<{ headers: string[]; rows: Record<string, any>[] }> => {
  const text = buffer.toString("utf-8");
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");

  if (lines.length < 2)
    throw new Error("CSV file is empty or has no data rows");

  const headers = lines[0]
    .split(",")
    .map((h) => h.trim().replace(/^"|"$/g, ""));
  const rows: Record<string, any>[] = [];

  for (let i = 1; i < lines.length; i++) {
    const values = lines[i]
      .split(",")
      .map((v) => v.trim().replace(/^"|"$/g, ""));
    const rowObj: Record<string, any> = {};
    headers.forEach((header, idx) => {
      rowObj[header] = values[idx] ?? null;
    });

    const hasValue = Object.values(rowObj).some(
      (v) => v !== null && v !== undefined && String(v).trim() !== "",
    );
    if (hasValue) rows.push(rowObj);
  }

  return { headers, rows };
};

export interface ImportResult {
  success: boolean;
  totalRows: number;
  imported: number;
  skippedNotFound: number;
  skippedInvalidDate: number;
  errors: { row: number; reason: string }[];
}

export const importBiometricFileService = async (
  buffer: Buffer<ArrayBufferLike>,
  mimetype: string,
): Promise<ImportResult> => {
  let headers: string[];
  let rows: Record<string, any>[];
  let reportDate: string | null = null;

  const isCSV =
    mimetype === "text/csv" ||
    mimetype === "application/csv" ||
    mimetype === "text/plain";

  if (isCSV) {
    ({ headers, rows } = await readCSV(buffer));
  } else {
    ({ headers, rows, reportDate } = await readExcel(buffer));
  }

  if (rows.length === 0) {
    throw new Error("File has no data rows");
  }

  const { mapping } = detectColumns(headers);

  if (!mapping["employeeId"]) {
    throw new Error(
      "Could not detect Employee ID column. Please ensure the file has a column like 'Emp Code', 'Employee ID', or 'EmpID'.",
    );
  }

  if (!mapping["date"] && !reportDate) {
    throw new Error(
      "Could not detect Date column. Please ensure the file has a column like 'Date', 'Att Date', or 'Punch Date'.",
    );
  }

  const result: ImportResult = {
    success: true,
    totalRows: rows.length,
    imported: 0,
    skippedNotFound: 0,
    skippedInvalidDate: 0,
    errors: [],
  };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNum = i + 2;

    const rawEmployeeId = row[mapping["employeeId"]];
    const rawDate = mapping["date"]
      ? row[mapping["date"]]
      : (reportDate ?? null);
    const rawCheckIn = mapping["checkIn"] ? row[mapping["checkIn"]] : null;
    const rawCheckOut = mapping["checkOut"] ? row[mapping["checkOut"]] : null;

    if (!rawEmployeeId) continue;

    const rawEmpStr = String(rawEmployeeId).trim();
    const employeeIdStr = rawEmpStr.replace(/\.0+$/, "");

    const dateUTC = parseDate(rawDate);
    if (!dateUTC) {
      result.skippedInvalidDate++;
      result.errors.push({ row: rowNum, reason: `Invalid date: "${rawDate}"` });
      continue;
    }

    let user = await prisma.user.findUnique({
      where: { employeeId: employeeIdStr },
    });
    if (!user && /^\d+$/.test(employeeIdStr)) {
      const padded = employeeIdStr.padStart(4, "0");
      user = await prisma.user.findUnique({ where: { employeeId: padded } });
    }

    if (!user) {
      result.skippedNotFound++;
      continue;
    }

    if (user.status !== "ACTIVE") {
      result.skippedNotFound++;
      continue;
    }

    const checkIn = parseTimeToUTC(rawCheckIn, dateUTC);
    let checkOut = parseTimeToUTC(rawCheckOut, dateUTC);

    if (checkIn && checkOut && checkOut.getTime() < checkIn.getTime()) {
      checkOut = new Date(checkOut.getTime() + 24 * 60 * 60 * 1000);
    }

    const { status } = determineStatus(checkIn, checkOut);
    const workingHours = calcWorkingHours(checkIn, checkOut);

    // If no checkIn, skip — don't create any record.
    // The cron job will mark employees with no record as ABSENT at midnight.
    // This way they correctly show as NOT_CHECKED_IN during the day.
    if (!checkIn) {
      result.imported++;
      continue;
    }

    // checkIn present → upsert with full data
    await prisma.attendance.upsert({
      where: {
        userId_date: {
          userId: user.id,
          date: dateUTC,
        },
      },
      update: {
        checkIn,
        checkOut,
        status,
        workingHours,
        isAutoClosed: false,
      },
      create: {
        userId: user.id,
        date: dateUTC,
        checkIn,
        checkOut,
        status,
        workingHours: workingHours ?? undefined,
        isAutoClosed: false,
      },
    });

    result.imported++;
  }

  return result;
};
