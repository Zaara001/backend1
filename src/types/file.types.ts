export interface FileResponse {
  buffer: Buffer | Uint8Array;
  fileName: string;
  contentType: string;
}
