import { Link, NavLink, Outlet } from 'react-router';
import { paths } from '../lib/routes.ts';

interface LogoProps {
  size?: number;
}

/** Two overlapping rings: one for each side of the conversation. */
export function Logo({ size = 28 }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <circle cx="12.5" cy="16" r="7.5" fill="none" stroke="var(--ink)" strokeWidth="2.2" />
      <circle cx="19.5" cy="16" r="7.5" fill="none" stroke="var(--coral)" strokeWidth="2.2" />
    </svg>
  );
}

const NAV_LINKS = [
  { to: paths.home, label: 'Talk', end: true },
  { to: paths.agents, label: 'Agents & Avatars', end: false },
  { to: paths.packs, label: 'Departments', end: false },
  { to: paths.channels, label: 'Channels & Voice', end: false },
  { to: paths.billing, label: 'Workspace & Billing', end: false },
  { to: paths.wizard, label: 'Guided Setup', end: false },
  { to: paths.conversations, label: 'Conversations', end: false },
  { to: paths.settings, label: 'Settings', end: false },
] as const;

/** The frame around every page except the live call. */
export function Shell() {
  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <Link className="brand" to={paths.home}>
          <Logo />
          <span>Tandem</span>
        </Link>
        <nav aria-label="Main">
          <ul className="topnav">
            {NAV_LINKS.map((link) => (
              <li key={link.to}>
                <NavLink to={link.to} end={link.end}>
                  {link.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      {/* Focusable from script only, so the skip link lands here in every browser. */}
      <main id="main" className="page" tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  );
}
