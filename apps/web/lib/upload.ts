import { z } from 'zod';
import { ApiRequestError, API_BASE_URL } from './api';
import { UploadItemSchema, type UploadItem } from './schemas';

/** Extensions the API accepts. The server still checks file content; this only saves a failed round trip. */
export const ACCEPTED_EXTENSIONS = ['pdf', 'docx', 'png', 'jpg', 'jpeg', 'tif', 'tiff'] as const;

export function splitByExtension(files: File[]): { accepted: File[]; unsupported: File[] } {
  const accepted: File[] = [];
  const unsupported: File[] = [];
  for (const file of files) {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if ((ACCEPTED_EXTENSIONS as readonly string[]).includes(ext)) accepted.push(file);
    else unsupported.push(file);
  }
  return { accepted, unsupported };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/**
 * Uploads a batch with XMLHttpRequest, because fetch cannot report upload progress. Progress is the fraction of
 * bytes sent. Processing happens afterwards on the server, so per-file status comes from the response.
 */
export function uploadDocuments(projectId: string, files: File[], onProgress: (fraction: number) => void): Promise<UploadItem[]> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    for (const file of files) form.append('files', file);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE_URL}/api/projects/${projectId}/documents`);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => {
      const json = parseJson(xhr.responseText);
      if (xhr.status < 200 || xhr.status >= 300) {
        const err = z.object({ error: z.object({ code: z.string(), message: z.string() }) }).safeParse(json);
        reject(
          err.success
            ? new ApiRequestError(xhr.status, err.data.error.code, err.data.error.message)
            : new ApiRequestError(xhr.status, 'http_error', `Upload failed with status ${String(xhr.status)}`),
        );
        return;
      }
      const parsed = z.object({ data: z.array(UploadItemSchema) }).safeParse(json);
      if (!parsed.success) {
        reject(new ApiRequestError(xhr.status, 'invalid_response', 'The server returned an unexpected response'));
        return;
      }
      resolve(parsed.data.data);
    };
    xhr.onerror = () => {
      reject(new ApiRequestError(0, 'network_error', 'The upload did not reach the server.'));
    };
    xhr.send(form);
  });
}
