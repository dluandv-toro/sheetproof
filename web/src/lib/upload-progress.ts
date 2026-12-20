/** Pure helper mapping aggregate multipart XHR upload bytes to per-file progress states. */

export type FileUploadStatus = "queued" | "uploading" | "done";

export interface FileProgressEntry {
  percent: number;
  status: FileUploadStatus;
}

export interface UploadProgressSnapshot {
  overallPercent: number;
  files: FileProgressEntry[];
}

export function computePerFileProgress(
  sizes: number[],
  loaded: number,
  total: number,
): UploadProgressSnapshot {
  if (sizes.length === 0) {
    const overall =
      total > 0
        ? Math.min(100, Math.max(0, Math.round((loaded / total) * 100)))
        : 0;
    return { overallPercent: overall, files: [] };
  }

  const safeSizes = sizes.map((s) => (Number.isFinite(s) && s > 0 ? s : 0));
  const sumFileBytes = safeSizes.reduce((acc, s) => acc + s, 0);
  const ratio = total > 0 ? Math.min(1, Math.max(0, loaded / total)) : 0;
  const overallPercent = Math.round(ratio * 100);

  if (sumFileBytes === 0) {
    const done = ratio >= 1;
    return {
      overallPercent,
      files: safeSizes.map(() => ({
        percent: done ? 100 : overallPercent,
        status: done ? "done" : ratio > 0 ? "uploading" : "queued",
      })),
    };
  }

  // Project multipart byte progress linearly onto the exact file byte total.
  let remainingBytes = ratio * sumFileBytes;
  const files: FileProgressEntry[] = safeSizes.map((size) => {
    if (size === 0) {
      return {
        percent: ratio >= 1 ? 100 : remainingBytes > 0 ? 100 : 0,
        status: ratio >= 1 || remainingBytes > 0 ? "done" : "queued",
      };
    }
    if (remainingBytes >= size) {
      remainingBytes -= size;
      return { percent: 100, status: "done" };
    }
    if (remainingBytes > 0) {
      const pct = Math.min(
        99,
        Math.max(1, Math.round((remainingBytes / size) * 100)),
      );
      remainingBytes = 0;
      return { percent: pct, status: "uploading" };
    }
    return { percent: 0, status: "queued" };
  });

  return { overallPercent, files };
}
