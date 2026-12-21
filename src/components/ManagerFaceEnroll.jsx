import { lazy, Suspense, useEffect, useState } from 'react'
import { ChevronRight, Loader2, ScanFace, X } from 'lucide-react'
import { supabase } from '../lib/client'
import { LIVE } from '../lib/liveUpdates'
import { useLoad } from '../Pages/Employee_Account/employeeUi'

// "Enroll faces" in the Branch Admin and Store Manager phone apps: their own branch's employees,
// with the same screens as the TAFI Admin app's Faces tab. Shown only while the Super Admin has it
// turned on for the branch (Super Admin > Manager face enrollment; migration
// 20261221120000_manager_face_enroll). Turning it off closes the screen here at once.

const TafiAppFaces = lazy(() => import('../Pages/TAFI_Admin_App/TAFI_App_Faces'))

async function loadStatus() {
  const { data, error } = await supabase.rpc('manager_face_enroll_status')
  if (error) throw new Error(error.message)
  return data
}

export default function ManagerFaceEnroll() {
  const status = useLoad(loadStatus, [], { live: [LIVE.managerFaceEnroll] })
  const [open, setOpen] = useState(false)
  const enabled = status.data?.enabled === true

  useEffect(() => {
    if (!enabled) setOpen(false)
  }, [enabled])

  if (!enabled) return null
  const branch = { branch_id: status.data.branch_id, branch_name: status.data.branch_name }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="flex w-full items-center gap-4 rounded-3xl bg-white p-4 text-left shadow-sm ring-1 ring-slate-200/70 active:scale-[0.99]">
        <span className="grid size-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-600"><ScanFace className="size-6" /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-slate-900">Enroll faces</span>
          <span className="block text-xs text-slate-500">Enroll or check your employees&apos; faces for the attendance tablet</span>
        </span>
        <ChevronRight className="size-5 text-slate-300" />
      </button>

      {open && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-100">
          <div className="mx-auto max-w-xl px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-semibold text-slate-700">Enroll faces · {branch.branch_name}</p>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close"
                className="grid size-9 place-items-center rounded-full bg-white text-slate-600 shadow-sm ring-1 ring-slate-200">
                <X className="size-4" />
              </button>
            </div>
            <Suspense fallback={<p className="flex items-center justify-center gap-2 p-6 text-sm text-slate-500"><Loader2 className="size-4 animate-spin" /> Loading…</p>}>
              <TafiAppFaces fixedBranch={branch} onExit={() => setOpen(false)} />
            </Suspense>
          </div>
        </div>
      )}
    </>
  )
}
