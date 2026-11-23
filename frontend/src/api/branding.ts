import { deleteResource, getBlob, getJson, patchJson, putJson } from './client'

export interface Branding { company_name: string | null; has_logo: boolean; logo_width: number | null; logo_height: number | null; updated_at: string | null }

export const getBranding = (signal?: AbortSignal) => getJson<Branding>('/api/settings/branding', signal)
export const saveBrandingName = (company_name: string | null) => patchJson<Branding>('/api/settings/branding', { company_name })
export const uploadBrandingLogo = (data: string) => putJson<Branding>('/api/settings/branding/logo', { data })
export const getBrandingLogo = (signal?: AbortSignal) => getBlob('/api/settings/branding/logo', signal)
export async function deleteBrandingLogo(): Promise<void> { await deleteResource('/api/settings/branding/logo') }
