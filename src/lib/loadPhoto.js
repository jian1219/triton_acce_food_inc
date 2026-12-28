// Opens a photo file for drawing on a canvas, the right way up. An <img> is used and not
// createImageBitmap(file, { imageOrientation: 'from-image' }): browsers from before 2023 refuse
// that option, so every chosen photo failed there. Call release() when done.
export async function loadPhoto(file) {
  const url = URL.createObjectURL(file)
  const image = new Image()
  image.src = url
  try {
    await image.decode()
  } catch {
    URL.revokeObjectURL(url)
    throw new Error(`${file.name || 'This file'} is not a photo that can be opened. Use JPG, PNG or WEBP.`)
  }
  return { image, width: image.naturalWidth, height: image.naturalHeight, release: () => URL.revokeObjectURL(url) }
}
