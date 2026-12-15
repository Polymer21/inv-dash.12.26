import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

type ShellContextValue = {
  actions: ReactNode;
  setActions: (node: ReactNode) => void;
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
};

const ShellContext = createContext<ShellContextValue | null>(null);

export function ShellProvider({ children }: { children: ReactNode }) {
  const [actions, setActionsState] = useState<ReactNode>(null);
  const [collapsed, setCollapsedState] = useState(() => {
    try {
      return localStorage.getItem("nav-collapsed") === "1";
    } catch {
      return false;
    }
  });
  const setActions = useCallback((node: ReactNode) => {
    setActionsState(node);
  }, []);
  const setCollapsed = useCallback((next: boolean) => {
    setCollapsedState(next);
    try {
      localStorage.setItem("nav-collapsed", next ? "1" : "0");
    } catch {
      /* ignore private-mode storage failures */
    }
  }, []);
  const value = useMemo(
    () => ({ actions, setActions, collapsed, setCollapsed }),
    [actions, setActions, collapsed, setCollapsed],
  );
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

export function useShell() {
  const value = useContext(ShellContext);
  if (!value) throw new Error("useShell must be used inside ShellProvider");
  return value;
}
