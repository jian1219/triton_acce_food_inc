import { uploadFinanceRoyaltyFeeReceipt } from './supabase'

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
// Large phone photos are scaled down before upload so receipts stay readable but small.
const RESIZE_ABOVE_BYTES = 3 * 1024 * 1024
const RESIZE_MAX_SIDE = 2400

const readAsBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => {
    const result = String(reader.result ?? '')
    resolve(result.slice(result.indexOf(',') + 1))
  }
  reader.onerror = () => reject(new Error('Unable to read the image.'))
  reader.readAsDataURL(blob)
})

const shrinkImage = async (file) => {
  if (file.size <= RESIZE_ABOVE_BYTES) return { blob: file, contentType: file.type }
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, RESIZE_MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close?.()
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
  return blob ? { blob, contentType: 'image/jpeg' } : { blob: file, contentType: file.type }
}

/**
 * Uploads receipt images to a saved billing. `items` is a list of { file, part }.
 * Returns { uploaded, failures } where failures are readable "name: reason" strings.
 */
export async function uploadRoyaltyReceiptFiles(sessionToken, billingId, items, onProgress = () => {}) {
  let uploaded = 0
  const failures = []
  for (const [index, { file, part }] of items.entries()) {
    onProgress(`Uploading ${index + 1} of ${items.length}…`)
    try {
      const { blob, contentType } = await shrinkImage(file)
      if (blob.size > MAX_UPLOAD_BYTES) throw new Error('larger than 10 MB')
      const { error: uploadError } = await uploadFinanceRoyaltyFeeReceipt(sessionToken, {
        billingId,
        paymentPart: part,
        fileName: file.name,
        contentType,
        fileBase64: await readAsBase64(blob)
      })
      if (uploadError) throw uploadError
      uploaded += 1
    } catch (uploadError) {
      failures.push(`${file.name}: ${uploadError.message}`)
    }
  }
  onProgress('')
  return { uploaded, failures }
}
