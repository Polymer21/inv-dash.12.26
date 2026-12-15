import { Navigate, Route, Routes } from "react-router-dom";
import { dashboards } from "./dashboards/registry";
import { SettingsPage } from "./dashboards/settings/SettingsPage";
import { AppShell } from "./shell/AppShell";

export function App() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<Navigate to="/inventory" replace />} />
        {dashboards.map((entry) => {
          const Page = entry.component;
          return Page ? <Route key={entry.id} path={entry.path} element={<Page />} /> : null;
        })}
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/inventory" replace />} />
      </Routes>
    </AppShell>
  );
}
