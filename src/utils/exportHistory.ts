export interface ExportHistoryEntry {
  id: string;
  label: string;
  format: "excel" | "pdf" | "csv";
  department?: string;
  dateRange?: string;
  timestamp: number; // ms epoch
}

const KEY = "attendx_export_history";
const MAX_ENTRIES = 20;

export const getExportHistory = (): ExportHistoryEntry[] => {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as ExportHistoryEntry[]) : [];
  } catch {
    return [];
  }
};

export const addExportHistory = (
  entry: Omit<ExportHistoryEntry, "id" | "timestamp">,
) => {
  try {
    const history = getExportHistory();
    const newEntry: ExportHistoryEntry = {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
    };
    const updated = [newEntry, ...history].slice(0, MAX_ENTRIES);
    localStorage.setItem(KEY, JSON.stringify(updated));
    // Dispatch a custom event so other components can react
    window.dispatchEvent(new Event("exportHistoryUpdated"));
  } catch {
    // localStorage unavailable — silently ignore
  }
};

export const clearExportHistory = () => {
  try {
    localStorage.removeItem(KEY);
    window.dispatchEvent(new Event("exportHistoryUpdated"));
  } catch {}
};
