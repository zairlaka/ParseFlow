import { z } from 'zod';
import {
  ProjectSchema,
  ReviewFlagSchema,
  SettingsViewSchema,
  type AiSettingsPatch,
  type ResolveFlag,
} from '@parseflow/shared';
import { API_BASE_URL, apiRequest } from './api';
import {
  ActivityListSchema,
  DocumentListSchema,
  FieldRowSchema,
  FlagDetailSchema,
  FlagListSchema,
  NoteSchema,
} from './schemas';
import { AiRunSchema, DataAdminStatusSchema, DocumentPageSchema, DocumentSchema } from '@parseflow/shared';
import type { ChangeFlagStatus, FlagStatus } from '@parseflow/shared';

export const projectsQueryKey = ['projects'] as const;
export const settingsQueryKey = ['settings'] as const;
export const projectKey = (id: string) => ['project', id] as const;
export const documentsKey = (id: string) => ['documents', id] as const;
export const aiRunsKey = (id: string) => ['ai-runs', id] as const;
export const fieldsKey = (id: string) => ['fields', id] as const;
export const flagsKey = (id: string, status?: FlagStatus, documentId?: string) => ['flags', id, status ?? 'all', documentId ?? 'any'] as const;
export const flagKey = (id: string, flagId: string) => ['flag', id, flagId] as const;
export const activityKey = (id: string) => ['activity', id] as const;
export const pagesKey = (id: string, documentId: string) => ['pages', id, documentId] as const;

export type AiModeChoice = 'disabled' | 'fallback' | 'enhanced' | null;

export const listProjects = () => apiRequest('/api/projects', z.array(ProjectSchema));
export const getProject = (id: string) => apiRequest(`/api/projects/${id}`, ProjectSchema);
export const getSettings = () => apiRequest('/api/settings', SettingsViewSchema);

export const dataAdminKey = ['data-admin'] as const;
export const ResetResultSchema = z.object({
  projectsDeleted: z.number(),
  documentsDeleted: z.number(),
  filesDeleted: z.number(),
  filesFailed: z.number(),
});
export const SeedResultSchema = z.object({
  projectId: z.string(),
  uploaded: z.number(),
  duplicates: z.number(),
  rejected: z.number(),
});
export const getDataAdminStatus = () => apiRequest('/api/data-admin/status', DataAdminStatusSchema);
export const resetDatabase = (confirm: string) => apiRequest('/api/data-admin/reset', ResetResultSchema, { method: 'POST', body: { confirm } });
export const loadSampleProject = (confirm: string) => apiRequest('/api/data-admin/seed', SeedResultSchema, { method: 'POST', body: { confirm } });
export const listDocuments = (id: string) => apiRequest(`/api/projects/${id}/documents`, DocumentListSchema);
export const listAiRuns = (id: string) => apiRequest(`/api/projects/${id}/documents/ai-runs`, z.array(AiRunSchema));
export const listFields = (id: string) => apiRequest(`/api/projects/${id}/fields`, z.array(FieldRowSchema));
export const listFlags = (id: string, status?: FlagStatus, documentId?: string) => {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (documentId) params.set('documentId', documentId);
  const query = params.toString();
  return apiRequest(`/api/projects/${id}/flags${query ? `?${query}` : ''}`, FlagListSchema);
};
export const changeFlagStatus = (id: string, flagId: string, body: ChangeFlagStatus) =>
  apiRequest(`/api/projects/${id}/flags/${flagId}/status`, ReviewFlagSchema, { method: 'POST', body });
export const getFlag = (id: string, flagId: string) => apiRequest(`/api/projects/${id}/flags/${flagId}`, FlagDetailSchema);
export const listActivity = (id: string) => apiRequest(`/api/projects/${id}/activity`, ActivityListSchema);

export const resolveFlag = (id: string, flagId: string, body: ResolveFlag) =>
  apiRequest(`/api/projects/${id}/flags/${flagId}/resolve`, ReviewFlagSchema, { method: 'POST', body });
export const addFlagNote = (id: string, flagId: string, text: string) =>
  apiRequest(`/api/projects/${id}/flags/${flagId}/notes`, NoteSchema, { method: 'POST', body: { body: text } });
export const reprocessDocument = (id: string, documentId: string) =>
  apiRequest(`/api/projects/${id}/documents/${documentId}/reprocess`, DocumentSchema, { method: 'POST' });
export const setProjectAiMode = (id: string, aiMode: AiModeChoice) =>
  apiRequest(`/api/projects/${id}`, ProjectSchema, { method: 'PATCH', body: { aiMode } });
export const updateAiSettings = (patch: AiSettingsPatch) =>
  apiRequest('/api/settings/ai', SettingsViewSchema, { method: 'PATCH', body: patch });

/** Export is a file download. The browser fetches it directly, so the server's Content-Disposition is honoured. */
export function exportUrl(id: string, format: 'json' | 'csv'): string {
  return `${API_BASE_URL}/api/projects/${id}/export?format=${format}`;
}

export const listPages = (id: string, documentId: string) =>
  apiRequest(`/api/projects/${id}/documents/${documentId}/pages`, z.array(DocumentPageSchema));

/** The browser opens this URL directly. Inline shows PDFs and images in the page; without it the file downloads. */
export function documentFileUrl(id: string, documentId: string, inline: boolean): string {
  return `${API_BASE_URL}/api/projects/${id}/documents/${documentId}/file${inline ? '?disposition=inline' : ''}`;
}
