import { supabase } from './client'

// Watermarked camera photos (see supabase/migrations/20261219090000_watermark_camera_photos.sql).
async function call(fn, args) {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data
}

export const cameraPhotoApi = {
  upload: ({ takenAt, latitude, longitude, accuracy, locationLabel, fileBase64, thumbBase64 }) =>
    call('app_upload_camera_photo', {
      p_taken_at: takenAt,
      p_latitude: latitude ?? null,
      p_longitude: longitude ?? null,
      p_accuracy_m: accuracy ?? null,
      p_location_label: locationLabel || null,
      p_file_base64: fileBase64,
      p_thumb_base64: thumbBase64,
    }),
  list: ({ scope = 'mine', before = null, limit = 30 } = {}) =>
    call('app_list_camera_photos', { p_scope: scope, p_before: before, p_limit: limit }),
  get: async (id) => (await call('app_get_camera_photo', { p_photo_id: id }))?.[0] ?? null,
  remove: (id) => call('app_delete_camera_photo', { p_photo_id: id }),
}

// Street-level place name for a position, from OpenStreetMap. '' when it cannot be found.
export async function placeName(latitude, longitude) {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&accept-language=en&lat=${latitude}&lon=${longitude}`
    const response = await fetch(url, { headers: { Accept: 'application/json' } })
    if (!response.ok) return ''
    const { address = {} } = await response.json()
    const parts = [
      address.road,
      address.village || address.suburb || address.quarter || address.neighbourhood || address.hamlet,
      address.city || address.town || address.municipality,
      address.state || address.province || address.region,
    ].filter(Boolean)
    return [...new Set(parts)].join(', ')
  } catch {
    return ''
  }
}
