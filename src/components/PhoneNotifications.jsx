import { useCallback, useEffect, useState } from 'react'
import { Bell, BellOff, Send } from 'lucide-react'
import { supabase } from '../lib/client'
import { Alert, Button } from './ui'
import { isInstalledApp, isNativeApp } from '../lib/nativeApp'

// Public half of the push key pair (the private half is only on the server).
const VAPID_PUBLIC_KEY = 'BE3vqFTSM0oP5rB_3sTPeLpHbt58BW5Dtia9fKgkt0pHZ-B9aeIvyPhhIPtmUpSenu0Z-KFAVf8shesPCvVWAfs'

const supported = () => typeof window !== 'undefined'
  && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

const isIos = () => typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent)
const isInstalled = isInstalledApp

function keyBytes(base64) {
  const padded = `${base64}${'='.repeat((4 - (base64.length % 4)) % 4)}`.replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0))
}

async function registration() {
  const existing = await navigator.serviceWorker.getRegistration('/')
  if (!existing) await navigator.serviceWorker.register('/sw.js')
  return navigator.serviceWorker.ready
}

async function saveSubscription(subscription) {
  const { keys } = subscription.toJSON()
  const { error } = await supabase.rpc('app_save_push_subscription', {
    p_endpoint: subscription.endpoint,
    p_p256dh: keys?.p256dh,
    p_auth: keys?.auth,
    p_app_path: window.location.pathname,
  })
  if (error) throw new Error(error.message)
}

// "Phone notifications" panel: turn on, send a test, turn off. When notifications are already on,
// opening it links this phone to whoever is signed in now.
export default function PhoneNotifications() {
  const [state, setState] = useState(() => (supported() ? 'checking' : 'unsupported'))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState({ tone: 'red', text: '' })

  const refresh = useCallback(async () => {
    if (!supported()) return
    try {
      const reg = await registration()
      const subscription = await reg.pushManager.getSubscription()
      if (subscription && Notification.permission === 'granted') {
        await saveSubscription(subscription)
        setState('on')
      } else {
        setState(Notification.permission === 'denied' ? 'blocked' : 'off')
      }
    } catch (error) {
      setState('off')
      setMessage({ tone: 'red', text: error.message })
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const turnOn = async () => {
    setBusy(true)
    setMessage({ tone: 'red', text: '' })
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'blocked' : 'off')
        return
      }
      const reg = await registration()
      const subscription = await reg.pushManager.getSubscription()
        ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) })
      await saveSubscription(subscription)
      setState('on')
      setMessage({ tone: 'green', text: 'Notifications are on for this phone.' })
    } catch (error) {
      setMessage({ tone: 'red', text: error.message })
    } finally {
      setBusy(false)
    }
  }

  const turnOff = async () => {
    setBusy(true)
    setMessage({ tone: 'red', text: '' })
    try {
      const reg = await registration()
      const subscription = await reg.pushManager.getSubscription()
      if (subscription) {
        await supabase.rpc('app_delete_push_subscription', { p_endpoint: subscription.endpoint })
        await subscription.unsubscribe()
      }
      setState('off')
      setMessage({ tone: 'green', text: 'Notifications are off for this phone.' })
    } catch (error) {
      setMessage({ tone: 'red', text: error.message })
    } finally {
      setBusy(false)
    }
  }

  const sendTest = async () => {
    setBusy(true)
    const { error } = await supabase.rpc('app_send_test_push')
    setBusy(false)
    setMessage(error
      ? { tone: 'red', text: error.message }
      : { tone: 'green', text: 'Test sent. It should arrive in a few seconds.' })
  }

  if (state === 'unsupported' && isNativeApp()) {
    return (
      <p className="text-sm text-slate-600">
        Notifications are not in the Triton Employee app yet; they come in a later update. Until then, open
        triton-acce-food-inc.netlify.app/employee in Chrome (Android) to turn them on there.
      </p>
    )
  }
  if (state === 'unsupported') {
    return (
      <p className="text-sm text-slate-600">
        {isIos() && !isInstalled()
          ? 'On iPhone, add this app to the Home Screen first (Share → Add to Home Screen), then open it from there to turn on notifications.'
          : 'This browser cannot show notifications. Use Chrome on Android, or the installed app on iPhone (iOS 16.4 or newer).'}
      </p>
    )
  }

  return (
    <div className="space-y-3">
      <p className="flex gap-3 text-sm text-slate-600">
        {state === 'on' ? <Bell className="mt-0.5 size-5 shrink-0 text-emerald-600" /> : <BellOff className="mt-0.5 size-5 shrink-0 text-slate-400" />}
        <span>
          {state === 'checking' && 'Checking…'}
          {state === 'on' && 'On. This phone is notified when a request needs you, and when your own request is decided.'}
          {state === 'off' && 'Get a notification on this phone when a request needs you, and when your own request is decided.'}
          {state === 'blocked' && 'Notifications are blocked for this site. Allow them in the phone’s settings for this app or browser, then come back.'}
        </span>
      </p>
      <Alert tone={message.tone}>{message.text}</Alert>
      {state === 'off' && <Button tone="dark" icon={Bell} loading={busy} className="w-full" onClick={turnOn}>Turn on notifications</Button>}
      {state === 'on' && (
        <div className="grid grid-cols-2 gap-2">
          <Button tone="subtle" icon={Send} loading={busy} onClick={sendTest}>Send a test</Button>
          <Button tone="subtle" icon={BellOff} disabled={busy} onClick={turnOff}>Turn off</Button>
        </div>
      )}
    </div>
  )
}
