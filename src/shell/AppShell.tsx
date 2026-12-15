import { NavLink, useLocation } from "react-router-dom";
import { useEffect, useState, type ReactNode } from "react";
import { dashboards } from "../dashboards/registry";
import { Chevrons, GearIcon, GridIcon, WorkspaceMark } from "../components/Icons";
import { useShell } from "./ShellContext";

function useNarrow() {
  const [narrow, setNarrow] = useState(() => window.matchMedia("(max-width: 768px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 768px)");
    const onChange = () => setNarrow(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return narrow;
}

export function AppShell({ children }: { children: ReactNode }) {
  const { actions, collapsed, setCollapsed } = useShell();
  const { pathname } = useLocation();
  const narrow = useNarrow();
  const [menuOpen, setMenuOpen] = useState(false);
  const current = dashboards.find((entry) => entry.path === pathname);
  const pageTitle = pathname.startsWith("/settings") ? "Settings" : (current?.pageTitle ?? "Inventory Tracking");

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!narrow) setMenuOpen(false);
  }, [narrow]);

  return (
    <div className={`app${collapsed ? " collapsed" : ""}${menuOpen ? " nav-open" : ""}`} data-palette="dashboard-default">
      {menuOpen ? <button type="button" className="nav-backdrop" aria-label="Close navigation" onClick={() => setMenuOpen(false)} /> : null}
      <nav className={`sidenav${collapsed ? " collapsed" : ""}`} aria-label="Dashboards">
        <div className="nav-head">
          <WorkspaceMark />
          <div className="ws-copy">
            <div className="ws-title">Workspace</div>
            <div className="ws-sub">Dashboards hub</div>
          </div>
          <button
            type="button"
            className="collapse-btn"
            aria-label={narrow ? "Close navigation" : collapsed ? "Expand navigation" : "Collapse navigation"}
            aria-expanded={narrow ? menuOpen : !collapsed}
            onClick={() => (narrow ? setMenuOpen(false) : setCollapsed(!collapsed))}
          >
            <Chevrons direction={collapsed ? "right" : "left"} />
          </button>
        </div>
        <div className="nav-scroll">
          <div className="nav-label">Dashboards</div>
          {dashboards.map((entry) =>
            entry.component ? (
              <NavLink key={entry.id} to={entry.path} className={({ isActive }) => `nav-item${isActive ? " active" : ""}`}>
                <GridIcon />
                <span className="nav-text">{entry.title}</span>
              </NavLink>
            ) : (
              <div key={entry.id} className="nav-item upcoming" aria-disabled="true" title="Coming soon">
                <GridIcon outlined />
                <span className="copy nav-text">
                  <span>{entry.title}</span>
                  <span className="soon">Coming soon</span>
                </span>
              </div>
            ),
          )}
          <button type="button" className="new-dash" onClick={() => undefined}>
            <svg className="icon-16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3.3 8h9.4M8 3.3v9.4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
            <span className="nav-text">New dashboard</span>
          </button>
        </div>
        <div className="nav-foot">
          <NavLink to="/settings" className={({ isActive }) => `nav-item${isActive ? " active" : ""}`}>
            <GearIcon />
            <span className="nav-text">Settings</span>
          </NavLink>
        </div>
      </nav>
      <div className="column">
        <header className="topbar">
          <button type="button" className="menu-btn" aria-label="Open navigation" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
            <svg className="icon-16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2.5 4h11M2.5 8h11M2.5 12h11" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </button>
          <div className="crumb">
            <span className="crumb-parent">Dashboards</span>
            <span className="crumb-sep">/</span>
            <span className="crumb-current">{pageTitle}</span>
          </div>
          <div className="top-actions">{actions}</div>
        </header>
        <div className="page">{children}</div>
      </div>
    </div>
  );
}
