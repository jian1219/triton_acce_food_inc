import { useState } from 'react'
import { BarChart3, BellRing, ChevronRight, FileSpreadsheet, Megaphone } from 'lucide-react'
import TafiOverviewAnalytics from './TAFI_Overview_Analytics'
import TafiOverviewAlerts from './TAFI_Overview_Alerts'
import TafiOverviewAnnouncement from './TAFI_Overview_Announcement'
import TafiOverviewReport from './TAFI_Overview_Report'

const overviewSections = [
  { id: 'report', label: 'Sales & Expense Report', hint: 'All branches, month vs month', icon: FileSpreadsheet },
  { id: 'branch-analytics', label: 'Branch Analytics', hint: 'One branch in detail', icon: BarChart3 },
  { id: 'workspace-info', label: 'Alerts & Tasks', hint: 'Stock, prices, requests', icon: BellRing },
  { id: 'announcements', label: 'Announcements', hint: 'News for every branch', icon: Megaphone }
]

export default function TafiOverview({ sessionToken, onNavigate }) {
  const [activeSection, setActiveSection] = useState('report')

  return (
    <div className="branch-overview-layout">
      <div
        className="branch-overview-content"
        role="region"
        aria-label="TAFI Overview content"
        tabIndex={0}
      >
        {activeSection === 'report' ? (
          <TafiOverviewReport sessionToken={sessionToken} />
        ) : activeSection === 'workspace-info' ? (
          <TafiOverviewAlerts sessionToken={sessionToken} onNavigate={onNavigate} />
        ) : activeSection === 'announcements' ? (
          <TafiOverviewAnnouncement />
        ) : (
          <TafiOverviewAnalytics sessionToken={sessionToken} />
        )}
      </div>

      <aside className="branch-overview-navigation-panel" id="tafi-overview-navigation">
        <header className="branch-overview-nav-header">
          <div>
            <p>TAFI ADMIN</p>
            <h2>Overview</h2>
          </div>
        </header>
        <nav className="branch-overview-section-nav" aria-label="Overview sections">
          {overviewSections.map(({ id, label, hint, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`branch-overview-section-button${activeSection === id ? ' active' : ''}`}
              aria-current={activeSection === id ? 'page' : undefined}
              onClick={() => setActiveSection(id)}
            >
              <span className="branch-overview-section-icon">
                <Icon size={18} aria-hidden="true" />
              </span>
              <span className="branch-overview-section-label">
                {label}
                <small className="tafi-overview-section-hint">{hint}</small>
              </span>
              <ChevronRight className="branch-overview-section-arrow" size={15} aria-hidden="true" />
            </button>
          ))}
        </nav>
      </aside>
    </div>
  )
}
