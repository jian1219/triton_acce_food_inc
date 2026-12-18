import { useCallback, useEffect, useState } from 'react'
import { LIVE, useLiveRefresh } from './liveUpdates'

/*
  Employee faces for the employee lists (migration 20261218410000_employee_photo_thumbnails).
  useEmployeePhotoThumbs(load, key) calls load() -> { data, error } with rows that carry
  content_type, thumb_base64 and updated_at plus the key column (employee_id or employee_code),
  and returns { [key]: { url, updatedAt } }. It reloads when any profile photo changes.
*/
export function useEmployeePhotoThumbs(load, keyColumn, enabled = true) {
  const [thumbs, setThumbs] = useState({})

  const reload = useCallback(async () => {
    if (!enabled) return
    const { data, error } = await load()
    if (error) return // faces are extra: the list still works with placeholders
    setThumbs(Object.fromEntries((data ?? []).map((row) => [
      row[keyColumn],
      { url: `data:${row.content_type};base64,${row.thumb_base64}`, updatedAt: row.updated_at },
    ])))
  }, [load, keyColumn, enabled])

  useEffect(() => { reload() }, [reload])
  useLiveRefresh(enabled ? [LIVE.employeePhotos] : [], reload)

  return thumbs
}

// A small square JPEG (base64, no prefix) of a photo file, for the lists. Null if it cannot be made.
export async function makePhotoThumb(file, size = 192) {
  try {
    const bitmap = await createImageBitmap(file)
    const side = Math.min(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const context = canvas.getContext('2d')
    // Centre crop, a little toward the top where the face usually is.
    const sx = (bitmap.width - side) / 2
    const sy = Math.max(0, (bitmap.height - side) / 3)
    context.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size)
    bitmap.close?.()
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82)
    return dataUrl.slice(dataUrl.indexOf(',') + 1)
  } catch {
    return null
  }
}
