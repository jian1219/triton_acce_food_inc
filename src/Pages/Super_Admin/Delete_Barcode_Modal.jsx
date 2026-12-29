import { useEffect, useState } from 'react'
import { Alert, Button, Modal } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'

// Super Admin: delete a TAFI barcode item, also one that still has stock. Says first what will
// happen. Migration 20261229150000_super_admin_delete_barcode.

const number = (value) => Number(value).toLocaleString('en-PH')

// item: { barcode, stock_no, item_description }. onDeleted(message)
export default function DeleteBarcodeModal({ item, onClose, onDeleted }) {
  const [check, setCheck] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let current = true
    controlApi.checkTafiBarcodeDelete(item.barcode)
      .then((result) => { if (current) setCheck(result) })
      .catch((err) => { if (current) setError(err.message) })
    return () => { current = false }
  }, [item.barcode])

  const remove = async () => {
    setBusy(true)
    setError('')
    try {
      await controlApi.deleteTafiBarcode(item.barcode, check.count)
      onDeleted(`Barcode ${item.barcode} (${item.item_description}) deleted.`)
    } catch (err) {
      setError(err.message)
      setBusy(false)
      // The count or a delivery may have changed: show how it is now.
      controlApi.checkTafiBarcodeDelete(item.barcode).then(setCheck).catch(() => {})
    }
  }

  const blocked = Boolean(check?.preparing_for)
  const count = Number(check?.count ?? 0)

  return (
    <Modal open title="Delete this barcode?" description={`${item.barcode} · ${item.stock_no}`} onClose={busy ? undefined : onClose} width="max-w-md"
      footer={<>
        <Button tone="ghost" onClick={onClose} disabled={busy}>{blocked ? 'Close' : 'Cancel'}</Button>
        {!blocked && <Button tone="danger" loading={busy} disabled={!check} onClick={remove}>Delete barcode</Button>}
      </>}>
      <div className="space-y-3 text-sm text-slate-600">
        <p className="font-semibold text-slate-900">{item.item_description}</p>
        {!check && !error && <p role="status">Checking this barcode…</p>}
        {blocked && (
          <Alert tone="amber">
            This barcode is on a delivery being prepared for {check.preparing_for}. Finish that delivery or take the item off it first.
          </Alert>
        )}
        {check && !blocked && (
          <>
            {count > 0 && (
              <Alert tone="amber">
                It still has <strong>{number(count)} {check.unit_of_measure}</strong> in stock. Deleting takes this out of the TAFI stock count.
              </Alert>
            )}
            <p>
              {check.keeps_history
                ? 'It was already used in a delivery, so past deliveries and the stock card are kept. The barcode leaves the barcode lists, and comes back only if stock is received on it again.'
                : 'It was never delivered, so the barcode and its stock-in records are removed completely. This cannot be undone.'}
            </p>
          </>
        )}
        <Alert>{error}</Alert>
      </div>
    </Modal>
  )
}
