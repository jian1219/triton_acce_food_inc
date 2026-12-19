// Supplier names are compared without commas, periods, extra spaces or capital letters, so
// "Pryce Gases Inc." in the inventory matches "Pryce Gases, Inc." in the Supplier Masterlist.
export const supplierKey = (name) => String(name ?? '')
  .toLowerCase()
  .replace(/[.,]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()

export const sameSupplier = (first, second) => {
  const key = supplierKey(first)
  return key !== '' && key === supplierKey(second)
}
