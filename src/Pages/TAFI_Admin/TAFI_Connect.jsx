import { useShownTab } from '../../lib/hiddenSections'
import { lazy, Suspense, useState } from 'react'
import { Compass, FileText, Megaphone, MessageCircle } from 'lucide-react'

const TafiConnectDiscovery = lazy(() => import('./TAFI_Connect_Discovery'))
const TafiConnectAnnouncement = lazy(() => import('./TAFI_Connect_Announcement'))
const TafiConnectPost = lazy(() => import('./TAFI_Connect_Post'))
const TafiConnectMemo = lazy(() => import('./TAFI_Connect_Memo'))

const sections = [
	{ id: 'discovery', label: 'Discovery', icon: Compass },
	{ id: 'announcements', label: 'Announcement', icon: Megaphone },
	{ id: 'memo', label: 'Memo', icon: FileText },
	{ id: 'employee-posts', label: 'Employee Posts', icon: MessageCircle }
]

export default function TafiConnect({ sessionToken }) {
	const [activeSection, setActiveSection] = useShownTab('tafi-connect', useState('discovery'))

	return (
		<div className="tafi-connect-workspace">
			<div className="tafi-connect-section-tabs" role="group" aria-label="TAFI Connect sections">
				{sections.map(({ id, label, icon: Icon }) => (
					<button
						data-part={`tafi-connect#${id}`}
						key={id}
						type="button"
						className={`tafi-connect-section-tab${activeSection === id ? ' active' : ''}`}
						aria-pressed={activeSection === id}
						onClick={() => setActiveSection(id)}
					>
						<Icon size={17} aria-hidden="true" />
						{label}
					</button>
				))}
			</div>

			<div className="tafi-connect-section-content">
				<Suspense fallback={<p className="other-deduction-message" role="status">Loading TAFI Connect section…</p>}>
					{activeSection === 'discovery' ? (
						<TafiConnectDiscovery sessionToken={sessionToken} />
					) : activeSection === 'announcements' ? (
						<TafiConnectAnnouncement sessionToken={sessionToken} />
					) : activeSection === 'memo' ? (
						<TafiConnectMemo sessionToken={sessionToken} />
					) : (
						<TafiConnectPost sessionToken={sessionToken} />
					)}
				</Suspense>
			</div>
		</div>
	)
}
