import { z } from 'zod';
import { ProjectSchema, SettingsViewSchema } from '@parseflow/shared';
import { apiRequest } from './api';

export const projectsQueryKey = ['projects'] as const;
export const settingsQueryKey = ['settings'] as const;

export const listProjects = () => apiRequest('/api/projects', z.array(ProjectSchema));
export const getProject = (id: string) => apiRequest(`/api/projects/${id}`, ProjectSchema);
export const getSettings = () => apiRequest('/api/settings', SettingsViewSchema);
